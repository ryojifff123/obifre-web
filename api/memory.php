<?php
declare(strict_types=1);
require_once __DIR__.'/session.php';
require_once __DIR__.'/assist-errors.php';
require_once __DIR__.'/memory-search.php';
require_once __DIR__.'/shiori-core.php';

function memory_input(mixed $value,int $limit,bool $allowEmpty=false): string {
    if(!is_string($value)||strlen($value)>$limit||!preg_match('//u',$value)||(!$allowEmpty&&trim($value)===''))
        obifre_json(['error'=>'入力内容を確認してください'],400);
    return trim($value);
}
function memory_id(mixed $value): string {
    if(!is_string($value)||!preg_match('/^[a-f0-9]{32}$/D',$value))obifre_json(['error'=>'資料IDが不正です'],400);
    return $value;
}
function memory_document(PDO $db,string $id): array {
    $q=$db->prepare('SELECT id,title,category,filename,kind,pages_expected FROM shiori_documents WHERE id=?');
    $q->execute([$id]);
    $row=$q->fetch();
    if(!$row)obifre_json(['error'=>'資料が見つかりません'],404);
    return $row;
}
try{
    $method=obifre_method('GET','POST');
    obifre_require_role('board');
    $admin=!empty($_SESSION['roles']['admin']);
    if($method==='POST'){obifre_require_csrf();obifre_require_writes();}
    session_write_close();
    $db=obifre_db();
    $action=$_GET['action']??'list';
    if($method==='GET'){
        if($action==='list'){
            $rows=$db->query("SELECT d.id,d.title,d.category,d.filename,d.kind,d.pages_expected,
                (SELECT COUNT(*) FROM shiori_document_pages p WHERE p.document_id=d.id) AS scanned,
                (SELECT COUNT(*) FROM shiori_document_pages p WHERE p.document_id=d.id AND p.extracted<>'') AS indexed
                FROM shiori_documents d ORDER BY d.created_at DESC LIMIT 200")->fetchAll();
            obifre_json(['documents'=>$rows,'admin'=>$admin]);
        }
        if($action==='search'){
            $query=memory_input($_GET['q']??'',400);
            $terms=array_slice(preg_split('/[\s、。]+/u',$query,-1,PREG_SPLIT_NO_EMPTY)?:[],0,8);
            $terms=shiori_core_expand_terms($terms);
            obifre_json(['sources'=>[...shiori_document_search($db,$terms),...shiori_synced_search($db,$terms)]]);
        }
        $id=memory_id($_GET['id']??null);
        $document=memory_document($db,$id);
        if($action==='file'){
            $q=$db->prepare('SELECT original FROM shiori_documents WHERE id=?');
            $q->execute([$id]);
            $bytes=$q->fetchColumn();
            if(!is_string($bytes))obifre_json(['error'=>'原本が見つかりません'],404);
            header('Content-Type: application/octet-stream');
            header('Content-Disposition: attachment; filename*=UTF-8\'\''.rawurlencode($document['filename']));
            header('X-Content-Type-Options: nosniff');
            header('Cache-Control: no-store');
            echo $bytes;
            exit;
        }
        if($action==='page'){
            $number=filter_var($_GET['page']??null,FILTER_VALIDATE_INT,['options'=>['min_range'=>1,'max_range'=>10000]]);
            if(!$number)obifre_json(['error'=>'ページ番号が不正です'],400);
            $q=$db->prepare('SELECT extracted FROM shiori_document_pages WHERE document_id=? AND page_number=?');
            $q->execute([$id,$number]);
            $value=$q->fetchColumn();
            if(!is_string($value))obifre_json(['error'=>'索引データがありません'],404);
            obifre_json(['document'=>$document,'page'=>$number,'text'=>$value]);
        }
        obifre_json(['error'=>'操作を確認してください'],404);
    }
    if($action==='upload'){
        $file=$_FILES['file']??null;
        $kind=strtolower(pathinfo((string)($file['name']??''),PATHINFO_EXTENSION));
        if(!is_array($file)||($file['error']??null)!==UPLOAD_ERR_OK||!in_array($kind,['pdf','docx','pptx','txt','png','jpg','jpeg','webp'],true)||
            !is_uploaded_file($file['tmp_name'])||$file['size']>8*1024*1024)
            obifre_json(['error'=>'対応形式のファイル（8 MiB以下）を選んでください'],400);
        $bytes=file_get_contents($file['tmp_name']);
        if(!is_string($bytes)||$bytes==='')obifre_json(['error'=>'原本を読み取れません'],400);
        $matches=match($kind){
            'pdf'=>str_starts_with($bytes,'%PDF-'),
            'docx','pptx'=>str_starts_with($bytes,"PK\x03\x04"),
            'png'=>str_starts_with($bytes,"\x89PNG\r\n\x1a\n"),
            'jpg','jpeg'=>str_starts_with($bytes,"\xff\xd8\xff"),
            'webp'=>substr($bytes,0,4)==='RIFF'&&substr($bytes,8,4)==='WEBP',
            'txt'=>preg_match('//u',$bytes)===1&&!str_contains($bytes,"\0"),
            default=>false
        };
        if(!$matches)obifre_json(['error'=>'ファイルの実形式が拡張子と一致しません'],415);
        $filename=memory_input(basename((string)$file['name']),250);
        $title=memory_input($_POST['title']??pathinfo($filename,PATHINFO_FILENAME),200);
        $category=memory_input($_POST['category']??'未分類',100);
        $digest=hash('sha256',$bytes);
        $q=$db->prepare('INSERT INTO shiori_documents(id,title,category,filename,kind,original,digest) VALUES (?,?,?,?,?,?,?) ON DUPLICATE KEY UPDATE id=id');
        $q->execute([bin2hex(random_bytes(16)),$title,$category,$filename,$kind,$bytes,$digest]);
        $find=$db->prepare('SELECT id,pages_expected FROM shiori_documents WHERE digest=?');
        $find->execute([$digest]);
        obifre_json(['document'=>$find->fetch(),'already_exists'=>$q->rowCount()===0],201);
    }
    $body=obifre_body(525000);
    $id=memory_id($body->id??null);
    if(in_array($action,['delete','metadata'],true)&&!$admin)obifre_json(['error'=>'資料の管理には管理者権限が必要です'],403);
    if($action==='delete'){
        $q=$db->prepare('DELETE FROM shiori_documents WHERE id=?');$q->execute([$id]);obifre_json(['ok'=>true]);
    }
    if($action==='metadata'){
        $q=$db->prepare('UPDATE shiori_documents SET title=?,category=? WHERE id=?');
        $q->execute([memory_input($body->title??null,200),memory_input($body->category??null,100),$id]);
        obifre_json(['ok'=>true]);
    }
    if($action==='index'){
        $count=$body->total??null;
        $pages=$body->pages??null;
        if(!is_int($count)||$count<1||$count>10000||!is_array($pages)||count($pages)>12||!$pages)
            obifre_json(['error'=>'ページ情報が不正です'],400);
        $entries=[];
        foreach($pages as $page){
            if(!is_object($page)||!is_int($page->number??null)||$page->number<1||$page->number>$count)
                obifre_json(['error'=>'ページ番号が不正です'],400);
            $entries[]=[$id,$page->number,memory_input($page->text??null,40000,true)];
        }
        $db->beginTransaction();
        $q=$db->prepare('SELECT pages_expected FROM shiori_documents WHERE id=? FOR UPDATE');$q->execute([$id]);
        $previous=$q->fetch();
        if(!$previous||($previous['pages_expected']!==null&&(int)$previous['pages_expected']!==$count)){
            $db->rollBack();obifre_json(['error'=>'原本または解析ページ数が変わりました'],409);
        }
        $q=$db->prepare('UPDATE shiori_documents SET pages_expected=? WHERE id=?');$q->execute([$count,$id]);
        $q=$db->prepare("INSERT INTO shiori_document_pages(document_id,page_number,extracted) VALUES (?,?,?)
            ON DUPLICATE KEY UPDATE extracted=IF(VALUES(extracted)='',extracted,VALUES(extracted)),checked_at=CURRENT_TIMESTAMP");
        foreach($entries as $entry)$q->execute($entry);
        $db->commit(); obifre_json(['ok'=>true]);
    }
    obifre_json(['error'=>'操作を確認してください'],404);
}catch(Throwable $error){
    if(isset($db)&&$db->inTransaction())$db->rollBack();
    assist_error($error);
}
