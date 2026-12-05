<?php
declare(strict_types=1);

function shiori_memory_is_correction(string $question): bool {
    return preg_match('/訂正|修正|前言撤回|ではなく|じゃなく|今後は|次回は|次から|反省|指摘/u',$question)===1;
}

function shiori_memory_save(PDO $db,string $question,string $reply): void {
    if(preg_match('/password|パスワード|暗証|token|api.?key|secret|認証コード|AIza[\w-]+|gsk_[\w-]+/iu',$question))return;
    $correction=shiori_memory_is_correction($question);
    $q=$db->prepare('INSERT INTO shiori_shared_memory(question,reply,correction) VALUES (?,?,?)');
    $q->execute([$question,$reply,(int)$correction]);
}

function shiori_memory_search(PDO $db,array $terms,?string $memberId=null): array {
    if(!$terms)return [];
    $parts=array_fill(0,count($terms),"CONCAT_WS(' ',question,reply) LIKE ? ESCAPE '!'");
    $where=implode(' OR ',$parts);
    $source=$memberId===null?'shiori_shared_memory':'shiori_private_memory';
    $scope=$memberId===null
        ?" AND (question LIKE '回期共有：%' OR question LIKE '全体共有：%' OR question LIKE '回期共有:%' OR question LIKE '全体共有:%')"
        :' AND member_id = ?';
    $sql='SELECT question,reply,correction,created_at FROM '.$source.' WHERE ('.$where.')'.$scope.' ORDER BY correction DESC,id DESC LIMIT 5';
    $params=array_map(static fn(string $word)=>'%'.strtr($word,['!'=>'!!','%'=>'!%','_'=>'!_']).'%',$terms);
    if($memberId!==null)$params[]=$memberId;
    $q=$db->prepare($sql);
    $q->execute($params);
    return $q->fetchAll();
}

function shiori_memory_context(array $memory): string {
    $history=[];
    foreach($memory as $event){
        $question=shiori_excerpt($event['question'],300);
        $reply=shiori_excerpt($event['reply'],170);
        if(preg_match('/password|パスワード|暗証|token|api.?key|secret|シークレット|認証コード|アクセスコード|AIza[\w-]+|gsk_[\w-]+/iu',$question.' '.$reply))continue;
        $history[]=[
            'date'=>$event['created_at'],
            'question'=>$question,
            'reply'=>$event['correction']?'':$reply,
            'correction'=>(bool)$event['correction'],
        ];
    }
    return $history ? json_encode($history,JSON_UNESCAPED_UNICODE|JSON_THROW_ON_ERROR) : '';
}

function shiori_private_save(PDO $db,string $memberId,string $question,string $reply,string $category='chat'): void {
    if (preg_match('/password|パスワード|暗証|token|api.?key|secret|認証コード|obm_[\w-]+|AIza[\w-]+|AQ\.[\w-]+|gsk_[\w-]+/iu',$question.' '.$reply)) return;
    $correction=shiori_memory_is_correction($question);
    $q=$db->prepare('SELECT 1 FROM shiori_private_memory WHERE member_id=? AND question=? AND reply=? AND category=? LIMIT 1');
    $q->execute([$memberId,$question,$reply,$category]);
    if ($q->fetchColumn()) return;
    $q=$db->prepare('INSERT INTO shiori_private_memory(member_id,question,reply,correction,category) VALUES (?,?,?,?,?)');
    $q->execute([$memberId,$question,$reply,(int)$correction,$category]);
}
