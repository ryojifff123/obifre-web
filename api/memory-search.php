<?php
declare(strict_types=1);

function shiori_document_search(PDO $db,array $terms): array {
    if(!$terms)return [];
    $conditions=implode(' OR ',array_fill(0,count($terms),"CONCAT_WS(' ',d.title,d.category,p.extracted) LIKE ? ESCAPE '!'"));
    $q=$db->prepare("SELECT d.id,d.title,d.created_at,p.page_number,p.extracted
        FROM shiori_document_pages p JOIN shiori_documents d ON d.id=p.document_id
        WHERE p.extracted<>'' AND ($conditions) ORDER BY d.created_at DESC,p.page_number LIMIT 12");
    $q->execute(array_map(static fn($term)=>'%'.strtr($term,['!'=>'!!','%'=>'!%','_'=>'!_']).'%',$terms));
    $results=[];
    foreach($q as $row){
        $offset=false;
        foreach($terms as $term){$offset=stripos($row['extracted'],$term);if($offset!==false)break;}
        $text=$row['extracted'];
        if($offset!==false && $offset>160){
            $start=$offset-120;
            while($start>0 && (ord($text[$start])&192)===128)$start--;
            $text=substr($text,$start);
        }
        preg_match('/^.{0,400}/us',$text,$match);
        $results[]=['type'=>'memory','title'=>$row['title'],'date'=>$row['created_at'],'page'=>(int)$row['page_number'],
            'text'=>trim($match[0]??''),'link'=>'../memory/index.html?id='.$row['id'].'&page='.(int)$row['page_number']];
    }
    return $results;
}

function shiori_synced_search(PDO $db,array $terms): array {
    if(!$terms)return [];
    $tests=implode(' OR ',array_fill(0,count($terms),"CONCAT_WS(' ',p.title,p.extracted) LIKE ? ESCAPE '!'"));
    $q=$db->prepare("SELECT p.source_type,p.source_id,p.page_number,p.title,p.extracted,p.checked_at,p.digest
       FROM shiori_synced_pages p LEFT JOIN obifre_contents c ON p.source_type='share' AND c.id=p.source_id AND c.kind='pdf'
       WHERE p.extracted<>'' AND (p.source_type='library' OR (c.id IS NOT NULL AND CAST(SHA2(c.file_data,256) AS BINARY)=CAST(p.digest AS BINARY)))
       AND ($tests) ORDER BY p.checked_at DESC,p.page_number LIMIT 10");
    $q->execute(array_map(static fn($term)=>'%'.strtr($term,['!'=>'!!','%'=>'!%','_'=>'!_']).'%',$terms));
    $found=[];
    $libraryDigests=[];
    $configFile=dirname(__DIR__).'/library/config.php';
    $libraryConfig=is_file($configFile)?require $configFile:[];
    $storage=is_array($libraryConfig)&&isset($libraryConfig['storage'])?realpath($libraryConfig['storage']):false;
    foreach($q as $row){
        if ($row['source_type']==='library') {
            $id=$row['source_id'];
            if (!$storage||!preg_match('/^[a-f0-9]{32}$/D',$id)) continue;
            if (!array_key_exists($id,$libraryDigests)) {
                $file=$storage.'/'.$id.'.pdf';
                $libraryDigests[$id]=is_file($file)&&is_file($storage.'/'.$id.'.json')?hash_file('sha256',$file):false;
            }
            if ($libraryDigests[$id]!==$row['digest']) continue;
        }
        $text=$row['extracted'];
        foreach($terms as $term){
            $position=stripos($text,$term);
            if($position!==false){
                $start=max(0,$position-100);
                while($start>0&&(ord($text[$start])&192)===128)$start--;
                $text=substr($text,$start);break;
            }
        }
        preg_match('/^.{0,400}/us',$text,$match);
        $link=$row['source_type']==='share'
            ? '../library/index.html?content='.$row['source_id'].'&page='.(int)$row['page_number']
            : '../library/index.html?book='.$row['source_id'].'&page='.(int)$row['page_number'];
        $found[]=['type'=>$row['source_type']==='share'?'pdf':'library','title'=>$row['title'],
            'date'=>$row['checked_at'],'page'=>(int)$row['page_number'],'text'=>trim($match[0]??''),'link'=>$link];
    }
    return $found;
}
