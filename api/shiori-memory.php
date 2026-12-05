<?php
declare(strict_types=1);

function shiori_memory_save(PDO $db,string $question,string $reply): void {
    if(preg_match('/password|パスワード|暗証|token|api.?key|secret|認証コード|AIza[\w-]+|gsk_[\w-]+/iu',$question))return;
    $correction=preg_match('/訂正|修正|前言撤回|ではなく|じゃなく/u',$question)===1;
    $q=$db->prepare('INSERT INTO shiori_shared_memory(question,reply,correction) VALUES (?,?,?)');
    $q->execute([$question,$reply,(int)$correction]);
}

function shiori_memory_search(PDO $db,array $terms): array {
    if(!$terms)return [];
    $parts=array_fill(0,count($terms),"CONCAT_WS(' ',question,reply) LIKE ? ESCAPE '!'");
    $sql='SELECT question,reply,correction,created_at FROM shiori_shared_memory WHERE '.implode(' OR ',$parts).' ORDER BY correction DESC,id DESC LIMIT 5';
    $params=array_map(static fn(string $word)=>'%'.strtr($word,['!'=>'!!','%'=>'!%','_'=>'!_']).'%',$terms);
    $q=$db->prepare($sql);
    $q->execute($params);
    return $q->fetchAll();
}
