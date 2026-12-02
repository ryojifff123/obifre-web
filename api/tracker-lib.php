<?php
declare(strict_types=1);
require_once __DIR__.'/bootstrap.php';
function tracker_regs(): array {
    return array_merge(array_map(fn($n)=>sprintf('JA%03dC',$n),range(10,19)),['JA21HF','JA22HG','JA23HK','JA011T']);
}
function tracker_fetch(string $path): array {
    $key=obifre_config()['flyitaly_api_key']??'';
    if (!$key) throw new RuntimeException('Missing FlyItaly key');
    $ch=curl_init('https://api.flyitalyadsb.com/v2/'.$path);
    curl_setopt_array($ch,[CURLOPT_RETURNTRANSFER=>true,CURLOPT_HTTPHEADER=>['X-Api-Key: '.$key],CURLOPT_CONNECTTIMEOUT=>3,CURLOPT_TIMEOUT=>8,CURLOPT_FOLLOWLOCATION=>false]);
    $raw=curl_exec($ch); $status=curl_getinfo($ch,CURLINFO_HTTP_CODE); curl_close($ch);
    if ($status!==200 || !is_string($raw)) throw new RuntimeException('Upstream error', $status);
    $data=json_decode($raw,true,512,JSON_THROW_ON_ERROR);
    if (!is_array($data)) throw new RuntimeException('Invalid response');
    return $data;
}
function tracker_aircraft_uncached(): array {
    $found=[];$groups=[];
    foreach(array_chunk(tracker_regs(),5) as $group){
        try {
            $d=tracker_fetch('reg/'.implode(',',$group));
            $rows=$d['ac']??(isset($d['r'])?[$d]:$d);
            if(!is_array($rows)||!array_is_list($rows)) throw new RuntimeException('Invalid aircraft response');
            foreach($rows as $a){
                $r=strtoupper(str_replace('-','',trim((string)($a['r']??''))));
                if(!in_array($r,$group,true)) continue;
                $a['r']=$r;
                if(!isset($found[$r])||($a['seen_pos']??INF)<($found[$r]['seen_pos']??INF)) $found[$r]=array_intersect_key($a,array_flip(['r','t','lat','lon','alt_baro','gs','track','seen_pos']));
            }
            $groups[]=['registrations'=>$group,'ok'=>true,'count'=>count($rows)];
        } catch(Throwable $e){$groups[]=['registrations'=>$group,'ok'=>false,'count'=>null];}
    }
    $ok=count(array_filter($groups,fn($g)=>$g['ok']));
    if(!$ok) throw new RuntimeException('All upstream requests failed');
    return ['ac'=>array_values($found),'now'=>(int)(microtime(true)*1000),'diagnostics'=>['matchedCount'=>count($found),'groups'=>$groups,'missing'=>array_values(array_diff(tracker_regs(),array_keys($found))),'partial'=>$ok!==count($groups)]];
}
function tracker_date($date): DateTimeImmutable {
    $d=is_string($date)?DateTimeImmutable::createFromFormat('!Y-m-d',$date,new DateTimeZone('UTC')):false;
    if(!$d||$d->format('Y-m-d')!==$date) throw new InvalidArgumentException('日付を確認してください');
    return $d;
}

function tracker_aircraft(): array {
    $path=sys_get_temp_dir().'/obifre-tracker-'.hash('sha256',__DIR__).'.json';
    $fp=fopen($path,'c+');
    if(!$fp) throw new RuntimeException('Cache unavailable');
    try {
        if(!flock($fp,LOCK_EX)) throw new RuntimeException('Cache lock unavailable');
        $cached=json_decode(stream_get_contents($fp),true);
        if(is_array($cached)&&isset($cached['now'])&&microtime(true)*1000-$cached['now']<55000) return $cached;
        $data=tracker_aircraft_uncached();
        rewind($fp);ftruncate($fp,0);fwrite($fp,json_encode($data,JSON_THROW_ON_ERROR));fflush($fp);
        return $data;
    } finally {flock($fp,LOCK_UN);fclose($fp);}
}

/* Persistent cache of completed UTC-day history. No API keys are stored. */
function tracker_history_cached(string $path, bool $allowFetch, callable $valid): array {
    $db=obifre_db();
    $key=hash('sha256',$path);
    $q=$db->prepare('SELECT payload FROM tracker_history_cache WHERE cache_key=?');
    $q->execute([$key]);
    $raw=$q->fetchColumn();
    if(is_string($raw)){
        $data=json_decode($raw,true,512,JSON_THROW_ON_ERROR);
        if(is_array($data)&&$valid($data)) return $data;
    }
    if(!$allowFetch) throw new RuntimeException('No archived history',404);
    $lock='trk_'.substr($key,0,56);
    $l=$db->prepare('SELECT GET_LOCK(?,10)');$l->execute([$lock]);
    if((int)$l->fetchColumn()!==1) throw new RuntimeException('History busy',503);
    try {
        $q->execute([$key]);$raw=$q->fetchColumn();
        if(is_string($raw)){
            $data=json_decode($raw,true,512,JSON_THROW_ON_ERROR);
            if(is_array($data)&&$valid($data)) return $data;
        }
        $data=tracker_fetch($path);
        if($valid($data)){
            $save=$db->prepare('INSERT INTO tracker_history_cache(cache_key,request_path,payload) VALUES(?,?,?) ON DUPLICATE KEY UPDATE payload=VALUES(payload)');
            $save->execute([$key,$path,json_encode($data,JSON_THROW_ON_ERROR)]);
        }
        return $data;
    } finally {
        $u=$db->prepare('SELECT RELEASE_LOCK(?)');$u->execute([$lock]);
    }
}
