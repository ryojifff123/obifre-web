<?php
declare(strict_types=1);
require_once __DIR__.'/session.php';
require_once __DIR__.'/shiori-provider.php';

function shiori_excerpt(string $value,int $limit=420): string {
    preg_match('/^.{0,'.$limit.'}/us',$value,$match);
    return trim($match[0]??'');
}

function shiori_terms(string $q): array {
    return array_slice(array_values(array_unique(preg_split('/[\p{Z}\s、。！？?]+/u',trim($q),-1,PREG_SPLIT_NO_EMPTY)?:[])),0,8);
}

function shiori_public_message(mixed $value): string {
    if(!is_string($value)||trim($value)===''||strlen($value)>800||preg_match(
        '/https?:|[\w.+-]+@[\w.-]+|(?:[0-9][ .()\-]*){7,}|\bJA[0-9][A-Z0-9]{3,5}\b|(?:api.{0,4}key|token|password|パスワード|アクセスコード|住所|電話番号)/iu',
        $value
    )) obifre_json(['error'=>'公開情報だけで書き直してください。連絡先、機体登録記号、URL、認証情報は送れません'],422);
    return trim($value);
}

function shiori_search(PDO $db,array $roles,array $terms): array {
    $found=[];
    $match=static function (string $value) use($terms): bool {
        foreach($terms as $word) if(stripos($value,$word)!==false)return true;
        return false;
    };
    if (!empty($roles['board'])) {
        $q=$db->prepare('SELECT data FROM team_task_boards WHERE board_id=?');
        $q->execute(['班タスク共有ボード-7f3b2a9c']);
        $board=json_decode($q->fetchColumn()?:'{}',true,128,JSON_THROW_ON_ERROR);
        foreach(['reflections'=>['班別ふりかえり','reflection'],'sharedAnnouncements'=>['発表共有事項','sharing'],'mtgTopics'=>['MTG','mtg']] as $key=>[$title,$view]){
            foreach(array_reverse($board[$key]??[]) as $item){
                $body=(string)($item['body']??$item['text']??'');
                $label=(string)($item['training']??$item['title']??'');
                $date=(string)($item['date']??'');
                if($match($label.' '.$date.' '.$body))$found[]=['title'=>$title.($label!==''?' · '.$label:''),'date'=>$date,'text'=>shiori_excerpt($body),'link'=>'../tasks.html?date='.rawurlencode($date).'#'.$view];
                if(count($found)>=8)break 2;
            }
        }
        $where=implode(' OR ',array_fill(0,count($terms),"CONCAT_WS(' ',title,genre,description,created_at) LIKE ? ESCAPE '!'"));
        $params=array_map(static fn($term)=>'%'.strtr($term,['!'=>'!!','%'=>'!%','_'=>'!_']).'%',$terms);
        $q=$db->prepare("SELECT id,title,genre,description,created_at FROM obifre_contents WHERE $where ORDER BY created_at DESC LIMIT 6");
        $q->execute($params);
        foreach($q as $item)$found[]=['title'=>$item['title'],'date'=>$item['created_at'],'text'=>shiori_excerpt($item['description']),'link'=>'../contents/index.html?id='.$item['id']];
        $where=implode(' OR ',array_fill(0,count($terms),"p.body LIKE ? ESCAPE '!'"));
        $q=$db->prepare("SELECT c.id,c.title,c.created_at,p.page_number,p.body FROM shiori_knowledge_pages p JOIN obifre_contents c ON c.id=p.content_id AND c.kind='pdf' AND CAST(SHA2(c.file_data,256) AS BINARY)=CAST(p.source_sha AS BINARY) WHERE $where ORDER BY c.created_at DESC LIMIT 6");
        $q->execute($params);
        foreach($q as $item)$found[]=['title'=>$item['title'],'date'=>$item['created_at'],'page'=>(int)$item['page_number'],'text'=>shiori_excerpt($item['body']),'link'=>'../library/index.html?content='.rawurlencode($item['id']).'&page='.(int)$item['page_number']];
    }
    if (!empty($roles['flight'])) {
        foreach($db->query("SELECT training_date,aircraft,team,legs FROM navlog_plans WHERE status='確定' ORDER BY training_date DESC LIMIT 150") as $item){
            $legs=json_decode($item['legs'],true);
            $route=implode(' / ',array_map(static fn($leg)=>($leg['from']['name']??'').'→'.($leg['to']['name']??''),is_array($legs)?$legs:[]));
            if($match($item['training_date'].' '.$item['aircraft'].' '.$item['team'].' '.$route))
                $found[]=['title'=>'確定NAV LOG · '.$item['aircraft'],'date'=>$item['training_date'],'text'=>shiori_excerpt($route),'link'=>'../flight.html'];
            if(count($found)>=24)break;
        }
    }
    if (!empty($roles['flight']) && !empty($roles['board'])) {
        $where=implode(' OR ',array_fill(0,count($terms),"CONCAT_WS(' ',team_snapshot,saved_at,payload) LIKE ? ESCAPE '!'"));
        $q=$db->prepare("SELECT team_snapshot,saved_at,payload FROM briefing_scripts WHERE $where ORDER BY id DESC LIMIT 4");
        $q->execute($params);
        foreach($q as $item){
            $payload=json_decode($item['payload'],true,32,JSON_THROW_ON_ERROR);
            foreach($payload['sections']??[] as $section){
                if(!$match($section['title'].' '.$section['text'].' '.$item['saved_at'].' '.$item['team_snapshot']))continue;
                $found[]=['title'=>'保存台本 · '.$section['title'],'date'=>$item['saved_at'],'text'=>shiori_excerpt($section['text']),'link'=>'../tracker/index.html#briefing'];
                break;
            }
        }
    }
    return $found;
}

try {
    obifre_method('POST');
    if(empty($_SESSION['roles']['board']) && empty($_SESSION['roles']['flight'])) obifre_json(['error'=>'ログインしてください'],401);
    obifre_require_csrf();
    $roles=$_SESSION['roles'];
    $session=session_id();
    $body=obifre_body(180000);
    $action=$_GET['action']??'search';
    if ($action==='admin' || $action==='index') {
        obifre_require_role('admin');
        if ($action==='index') obifre_require_writes();
    }
    session_write_close();
    $db=obifre_db();
    if ($action==='admin') {
        $settings=obifre_config()['shiori_ai']??[];
        $q=$db->prepare('SELECT requests,prompt_tokens,completion_tokens FROM shiori_ai_usage WHERE usage_date=? AND scope_key=?');
        $q->execute([gmdate('Y-m-d'),str_repeat('0',64)]);
        $stats=$q->fetch()?:[];
        $pages=$db->query("SELECT COUNT(*) FROM shiori_knowledge_pages p JOIN obifre_contents c ON c.id=p.content_id AND c.kind='pdf' AND CAST(SHA2(c.file_data,256) AS BINARY)=CAST(p.source_sha AS BINARY)")->fetchColumn();
        obifre_json(['enabled'=>($settings['enabled']??false)===true,'model'=>$settings['model']??'openai/gpt-oss-120b',
            'requests'=>(int)($stats['requests']??0),'input'=>(int)($stats['prompt_tokens']??0),
            'output'=>(int)($stats['completion_tokens']??0),'pages'=>(int)$pages]);
    }
    if ($action==='index') {
        $id=$body->id??null; $page=$body->page??null; $text=$body->text??null;
        if(!is_string($id)||!preg_match('/^[a-f0-9-]{36}$/D',$id)||!is_int($page)||$page<1||$page>10000||!is_string($text)||strlen($text)>24000)
            obifre_json(['error'=>'資料ID・ページ・本文を確認してください'],400);
        $q=$db->prepare("SELECT SHA2(file_data,256) FROM obifre_contents WHERE id=? AND kind='pdf'");
        $q->execute([$id]); $sha=$q->fetchColumn();
        if(!$sha)obifre_json(['error'=>'共有PDFが見つかりません'],404);
        if(trim($text)===''){
            $q=$db->prepare('DELETE FROM shiori_knowledge_pages WHERE content_id=? AND page_number=?');$q->execute([$id,$page]);
        } else {
            $q=$db->prepare('INSERT INTO shiori_knowledge_pages VALUES (?,?,?,?) ON DUPLICATE KEY UPDATE source_sha=VALUES(source_sha),body=VALUES(body)');
            $q->execute([$id,$page,$sha,$text]);
        }
        obifre_json(['ok'=>true]);
    }
    if(!in_array($action,['search','answer','chat'],true))obifre_json(['error'=>'操作を確認してください'],404);
    $question=$body->question??null;
    if(!is_string($question)||strlen($question)>800||!($terms=shiori_terms($question)))
        obifre_json(['error'=>'検索語を入力してください'],400);
    if($action==='search') obifre_json(['sources'=>shiori_search($db,$roles,$terms)]);
    $settings=obifre_config()['shiori_ai']??[];
    if($action==='chat') {
        if(($body->publicConsent??false)!==true)obifre_json(['error'=>'公開情報の外部送信を確認してください'],422);
        if(($settings['enabled']??false)!==true||($settings['allow_public_chat']??false)!==true||empty($settings['key'])) {
            obifre_json(['error'=>'自由会話のAI接続は未設定です。「内部資料を検索」は使えます'],503);
        }
        $messages=[];
        if(isset($body->previous) && $body->previous!=='')$messages[]=shiori_public_message($body->previous);
        $messages[]=shiori_public_message($question);
        obifre_json([...shiori_ai_summary($db,$settings,[],$session,$messages),'sources'=>[]]);
    }
    if(($settings['enabled']??false)!==true||empty($settings['key'])) obifre_json(['error'=>'AIは現在無効です。OBIFRE内の資料検索は使えます'],503);

    // Only manually approved public excerpts in private configuration. No raw question or internal search results leave OBIFRE.
    $approved=[]; $links=[];
    foreach($settings['approved_public']??[] as $i=>$item){
        if(($item['approved']??false)!==true||!is_string($item['title']??null)||!is_string($item['excerpt']??null))continue;
        if(!is_string($item['url']??null)||!filter_var($item['url'],FILTER_VALIDATE_URL)||parse_url($item['url'],PHP_URL_SCHEME)!=='https'||parse_url($item['url'],PHP_URL_USER)!==null)continue;
        foreach($terms as $term)if(stripos($item['title'].' '.($item['keywords']??''),$term)!==false){
            $approved[]=['id'=>count($approved)+1,'title'=>shiori_excerpt($item['title'],100),'text'=>shiori_excerpt($item['excerpt'],450)];
            $links[]=['title'=>$item['title'],'link'=>$item['url']]; break;
        }
        if(count($approved)>=3)break;
    }
    if(!$approved)obifre_json(['error'=>'外部AIで整理できる公開資料がありません'],422);
    obifre_json([...shiori_ai_summary($db,$settings,$approved,$session),'sources'=>$links]);
} catch(ShioriProviderError $error) {
    error_log('SHIORI Groq status '.(int)$error->getCode());
    obifre_json(['error'=>$error->getMessage()],$error->getCode()===429?429:503);
} catch(PDOException $error) {
    if ($error->getCode()==='42S02') {
        obifre_json(['error'=>'SHIORI用のテーブルが見つかりません。hi325_obifreでナレッジ追加SQLを確認してください'],503);
    }
    obifre_failure($error);
} catch(Throwable $error) {
    obifre_failure($error);
}
