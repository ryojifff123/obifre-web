<?php
declare(strict_types=1);
require_once __DIR__.'/session.php';
require_once __DIR__.'/tracker-lib.php';
try {
    obifre_method('GET');
    obifre_require_role('flight');
    session_write_close();
    $action=$_GET['action']??'live';
    if($action==='live'){
        obifre_json(tracker_aircraft());
    }
    $date=tracker_date($_GET['date']??null);
    if($action==='positions'){
        $start=new DateTimeImmutable($date->format('Y-m-d').' 00:00:00',new DateTimeZone('Asia/Tokyo'));
        $utc=new DateTimeZone('UTC');
        $q=obifre_db()->prepare('SELECT registration, observed_at, latitude, longitude, altitude_ft, ground_speed_kt FROM tracker_positions WHERE observed_at >= ? AND observed_at < ? ORDER BY observed_at, registration');
        $q->execute([$start->setTimezone($utc)->format('Y-m-d H:i:s'),$start->modify('+1 day')->setTimezone($utc)->format('Y-m-d H:i:s')]);
        $rows=[];
        foreach($q as $row){
            $row['observed_at']=str_replace(' ','T',$row['observed_at']).'Z';
            foreach(['latitude','longitude','altitude_ft','ground_speed_kt'] as $k) if($row[$k]!==null)$row[$k]=(float)$row[$k];
            $rows[]=$row;
        }
        obifre_json(['positions'=>$rows]);
    }
    $age=(new DateTimeImmutable('today',new DateTimeZone('UTC')))->getTimestamp()-$date->getTimestamp();
    if($age<86400) obifre_json(['error'=>'UTC基準で昨日以前を指定してください'],400);
    $allowFetch=$age<=604800;
    $day=$date->format('Y-m-d');
    if($action==='history'){
        $targets=($_GET['test']??'')==='ado'?['JA01HD','JA07AN','JA11AN']:tracker_regs();
        $aircraft=[];
        foreach($targets as $reg){
            try{
                $d=tracker_history_cached("flights/reg/$reg?from=$day&to=$day",$allowFetch,fn($v)=>is_array($v['flights']??null)&&count($v['flights'])>0);
                $f=$d['flights']??null;
                $aircraft[]=is_array($f)?['reg'=>$reg,'status'=>$f?'observed':'not_observed','flights'=>$f,'coverage'=>$d['coverage']??null]:['reg'=>$reg,'status'=>'unknown_format'];
            }catch(Throwable $e){$aircraft[]=['reg'=>$reg,'status'=>$e->getCode()===404&&!$allowFetch?'not_archived':'error'];}
        }
        obifre_json(['date'=>$day,'timeBasis'=>'UTC','aircraft'=>$aircraft]);
    }
    if($action==='track'){
        $icao=$_GET['icao']??'';
        if(!is_string($icao)||!preg_match('/^[0-9a-f]{6}$/iD',$icao)) obifre_json(['error'=>'ICAOコードを確認してください'],400);
        $d=tracker_history_cached("history/".strtolower($icao)."/$day",$allowFetch,fn($v)=>is_array($v['trace']??null)&&count($v['trace'])>0&&is_numeric($v['timestamp']??null));
        if(!is_array($d['trace']??null)||!is_numeric($d['timestamp']??null)) obifre_json(['error'=>'航跡形式不明'],502);
        obifre_json(['timestamp'=>$d['timestamp'],'trace'=>array_map(fn($p)=>array_slice($p,0,6),array_filter($d['trace'],'is_array'))]);
    }
    obifre_json(['error'=>'不明な操作'],400);
}catch(InvalidArgumentException $e){obifre_json(['error'=>$e->getMessage()],400);}
catch(Throwable $e){if($e->getCode()===404) obifre_json(['error'=>'保存済み航跡がありません'],404);obifre_failure($e);}
