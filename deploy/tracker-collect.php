<?php
declare(strict_types=1);
if(PHP_SAPI!=='cli'){http_response_code(404);exit;}
$root=getenv('OBIFRE_PUBLIC_ROOT') ?: __DIR__.'/../api/..';
require_once $root.'/api/tracker-lib.php';
try{
    $db=obifre_db();
    if((int)$db->query("SELECT GET_LOCK('obifre_tracker_collect',0)")->fetchColumn()!==1) exit;
    $data=tracker_aircraft();
    $q=$db->prepare('INSERT INTO tracker_positions(registration,observed_at,latitude,longitude,altitude_ft,ground_speed_kt) VALUES(?,?,?,?,?,?) ON DUPLICATE KEY UPDATE id=id');
    foreach($data['ac'] as $a){
        if(!is_numeric($a['lat']??null)||!is_numeric($a['lon']??null)||!is_numeric($a['seen_pos']??null)||$a['seen_pos']<0||$a['seen_pos']>60||abs($a['lat'])>90||abs($a['lon'])>180)continue;
        $t=(int)floor($data['now']/1000-$a['seen_pos']);
        $q->execute([$a['r'],gmdate('Y-m-d H:i:s',$t),$a['lat'],$a['lon'],is_numeric($a['alt_baro']??null)?$a['alt_baro']:null,is_numeric($a['gs']??null)?$a['gs']:null]);
    }
    $db->query("SELECT RELEASE_LOCK('obifre_tracker_collect')");
    echo "Collection complete\n";
}catch(Throwable $e){fwrite(STDERR,"Collection failed\n");exit(1);}
