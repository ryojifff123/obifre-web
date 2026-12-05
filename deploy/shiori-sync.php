<?php
declare(strict_types=1);
if(PHP_SAPI!=='cli'){http_response_code(404);exit;}
$root=realpath(getenv('OBIFRE_ROOT')?:'');
if(!$root||!is_file($root.'/api/bootstrap.php')){fwrite(STDERR,"Set OBIFRE_ROOT to the OBIFRE website directory.\n");exit(1);}
$_SERVER['DOCUMENT_ROOT']=$root;
require $root.'/api/bootstrap.php';

function sync_command(array $command,int $timeout=90): string {
    $task=proc_open($command,[0=>['file','/dev/null','r'],1=>['pipe','w'],2=>['file','/dev/null','a']],$pipes);
    if(!is_resource($task))throw new RuntimeException('PDF parser not available');
    $stream=$pipes[1];
    stream_set_blocking($stream,false);
    $deadline=microtime(true)+$timeout;
    $text='';
    $exit=-1;
    try{
        do{
            $text.=stream_get_contents($stream);
            if(strlen($text)>16000000||microtime(true)>$deadline)throw new RuntimeException('PDF parser limit reached');
            $status=proc_get_status($task);
            if(!$status['running']){$exit=$status['exitcode'];break;}
            usleep(30000);
        }while(true);
        $text.=stream_get_contents($stream);
    }finally{
        fclose($stream);
        if($exit===-1)proc_terminate($task);
        proc_close($task);
    }
    if($exit!==0)throw new RuntimeException('PDF tool failed');
    return $text;
}

function sync_pdf_text(string $file,string $tool): array {
    $text=sync_command([$tool,'-layout',$file,'-']);
    if (!preg_match('//u',$text)) throw new RuntimeException('PDF text encoding is invalid');
    $pages=explode("\f",$text);
    if(end($pages)==='')array_pop($pages);
    if(!$pages)throw new RuntimeException('No PDF pages');
    $ocr=getenv('OBIFRE_TESSERACT')?:'';
    $raster=getenv('OBIFRE_PDFTOPPM')?:'';
    if (is_executable($ocr)&&is_executable($raster)) {
        $languages=getenv('OBIFRE_OCR_LANG')?:'jpn+eng';
        foreach ($pages as $index=>$page) {
            if (trim($page)!=='') continue;
            $number=(string)($index+1);
            $image=tempnam(sys_get_temp_dir(),'obifre-ocr-');
            if ($image===false) continue;
            try {
                $png=sync_command([$raster,'-f',$number,'-l',$number,'-r','150','-png','-singlefile',$file],25);
                if (file_put_contents($image,$png)!==strlen($png)) throw new RuntimeException('OCR image write failed');
                $recognized=sync_command([$ocr,$image,'stdout','-l',$languages],45);
                if (preg_match('//u',$recognized)) $pages[$index]=trim($recognized);
            } catch(Throwable) {
                // Keep a blank page in the index so the unrecognized page is visible in counts.
            } finally {
                unlink($image);
            }
        }
    }
    return $pages;
}

function sync_pdf(PDO $db,string $type,string $id,string $title,string $file,string $tool): void {
    $digest=hash_file('sha256',$file);
    if(!$digest)throw new RuntimeException('Source file unavailable');
    $lookup=$db->prepare('SELECT digest,title FROM shiori_synced_pages WHERE source_type=? AND source_id=? LIMIT 1');
    $lookup->execute([$type,$id]);
    $old=$lookup->fetch();
    if($old&&$old['digest']===$digest&&$old['title']===$title)return;
    $pages=sync_pdf_text($file,$tool);
    $db->beginTransaction();
    try{
        $wipe=$db->prepare('DELETE FROM shiori_synced_pages WHERE source_type=? AND source_id=?');
        $wipe->execute([$type,$id]);
        $insert=$db->prepare('INSERT INTO shiori_synced_pages(source_type,source_id,page_number,title,digest,extracted) VALUES (?,?,?,?,?,?)');
        foreach($pages as $index=>$page){
            preg_match('/^.{0,22000}/us',trim($page),$snippet);
            $insert->execute([$type,$id,$index+1,$title,$digest,$snippet[0]??'']);
        }
        $db->commit();
    } catch(Throwable $error) {
        $db->rollBack();
        throw $error;
    }
}

$db=obifre_db();
$tool=getenv('OBIFRE_PDFTOTEXT')?:'/usr/bin/pdftotext';
if(!is_executable($tool)){fwrite(STDERR,"pdftotext is unavailable.\n");exit(1);}
if((int)$db->query("SELECT GET_LOCK('obifre_shiori_sync',0)")->fetchColumn()!==1)exit(0);
$failures=0;
try{
    try {
        $memory=$db->query("SELECT d.id FROM shiori_documents d
            WHERE d.kind='pdf' AND (d.pages_expected IS NULL OR EXISTS (
              SELECT 1 FROM shiori_document_pages p WHERE p.document_id=d.id AND p.extracted='' AND p.checked_at < UTC_TIMESTAMP()-INTERVAL 1 DAY
            ) OR d.pages_expected>(SELECT COUNT(*) FROM shiori_document_pages p WHERE p.document_id=d.id))");
        $original=$db->prepare('SELECT original FROM shiori_documents WHERE id=?');
        $pageWrite=$db->prepare("INSERT INTO shiori_document_pages(document_id,page_number,extracted) VALUES (?,?,?)
            ON DUPLICATE KEY UPDATE extracted=IF(extracted='',VALUES(extracted),extracted),checked_at=CURRENT_TIMESTAMP");
        foreach ($memory as $entry) {
            $temp=tempnam(sys_get_temp_dir(),'obifre-memory-');
            if ($temp===false) {$failures++;continue;}
            try {
                $original->execute([$entry['id']]);
                $bytes=$original->fetchColumn();
                if (!is_string($bytes)||file_put_contents($temp,$bytes)!==strlen($bytes)) throw new RuntimeException('Document read failed');
                unset($bytes);
                $pages=sync_pdf_text($temp,$tool);
                $db->beginTransaction();
                $lock=$db->prepare('SELECT pages_expected FROM shiori_documents WHERE id=? FOR UPDATE');
                $lock->execute([$entry['id']]);
                $document=$lock->fetch();
                if (!$document||($document['pages_expected']!==null&&(int)$document['pages_expected']!==count($pages))) throw new RuntimeException('Document changed');
                $db->prepare('UPDATE shiori_documents SET pages_expected=? WHERE id=?')->execute([count($pages),$entry['id']]);
                foreach ($pages as $index=>$text) {
                    preg_match('/^.{0,22000}/us',trim($text),$match);
                    $pageWrite->execute([$entry['id'],$index+1,$match[0]??'']);
                }
                $db->commit();
            } catch(Throwable) {
                if ($db->inTransaction()) $db->rollBack();
                $failures++;
            } finally { unlink($temp); }
        }
    } catch(PDOException $error) {
        if ($error->getCode()!=='42S02') throw $error;
    }
    $q=$db->query("SELECT id,title FROM obifre_contents WHERE kind='pdf'");
    $share=$q->fetchAll();
    $fileQuery=$db->prepare("SELECT file_data FROM obifre_contents WHERE id=? AND kind='pdf'");
    foreach($share as $item){
        $temp=tempnam(sys_get_temp_dir(),'obifre-memory-');
        if($temp===false){$failures++;continue;}
        try{
            $fileQuery->execute([$item['id']]);
            $bytes=$fileQuery->fetchColumn();
            if(!is_string($bytes)||file_put_contents($temp,$bytes)!==strlen($bytes))throw new RuntimeException('Cannot read source');
            unset($bytes);
            sync_pdf($db,'share',$item['id'],$item['title'],$temp,$tool);
        }catch(Throwable){$failures++;}
        finally{unlink($temp);}
    }
    $db->exec("DELETE p FROM shiori_synced_pages p LEFT JOIN obifre_contents c ON c.id=p.source_id AND c.kind='pdf'
        WHERE p.source_type='share' AND c.id IS NULL");

    $configFile=$root.'/library/config.php';
    $config=is_file($configFile)?require $configFile:[];
    $storage=isset($config['storage'])?realpath($config['storage']):false;
    if($storage && is_readable($storage)){
        $seen=[];
        $files=glob($storage.'/*.json');
        if($files===false)throw new RuntimeException('Library listing failed');
        foreach($files as $metadata){
            $id=basename($metadata,'.json');
            if(!preg_match('/^[a-f0-9]{32}$/D',$id))continue;
            $file=$storage.'/'.$id.'.pdf';
            if(!is_file($file))continue;
            $seen[]=$id;
            try{
                $item=json_decode(file_get_contents($metadata),true,32,JSON_THROW_ON_ERROR);
                $title=$item['name']??null;
                if(!is_string($title)||$title==='')throw new RuntimeException('Metadata unavailable');
                sync_pdf($db,'library',$id,$title,$file,$tool);
            }catch(Throwable){$failures++;}
        }
        $known=$db->query("SELECT DISTINCT source_id FROM shiori_synced_pages WHERE source_type='library'")->fetchAll(PDO::FETCH_COLUMN);
        $remove=$db->prepare("DELETE FROM shiori_synced_pages WHERE source_type='library' AND source_id=?");
        foreach(array_diff($known,$seen) as $stale)$remove->execute([$stale]);
    }
    fwrite(STDOUT,"SHIORI synchronization completed. Failed documents: ".$failures."\n");
} finally {
    $db->query("SELECT RELEASE_LOCK('obifre_shiori_sync')");
}
