<?php
declare(strict_types=1);
if (PHP_SAPI!=='cli') { http_response_code(404); exit; }
if (!in_array($argc,[4,5],true) || !filter_var($argv[2],FILTER_VALIDATE_IP) || !in_array($argv[3],['board','flight','admin'],true) || ($argc===5&&$argv[4]!=='--status')) {
    fwrite(STDERR,"Usage: php obifre-unlock-login.php WEBSITE_ROOT IP ROLE [--status]\n");
    exit(2);
}
$root=realpath($argv[1]);
if (!$root || !is_file($root.'/api/bootstrap.php')) exit(2);
$_SERVER['DOCUMENT_ROOT']=$root;
require $root.'/api/bootstrap.php';
$dir=realpath(obifre_config()['login_rate_dir'] ?? '');
if (!$dir || $dir===$root || str_starts_with($dir,$root.'/')) exit(2);
$file=fopen($dir.'/'.hash('sha256',$argv[3]."\0".$argv[2]).'.json','c+');
if (!$file || !flock($file,LOCK_EX)) exit(1);
if ($argc===5) {
    $entry=json_decode(stream_get_contents($file),true)?:[];
    $wait=(int)($entry['count']??0)>=10?max(0,(int)($entry['until']??0)-time()):0;
    echo json_encode(['locked'=>$wait>0,'retryAfter'=>$wait],JSON_THROW_ON_ERROR)."\n";
    fclose($file);
    exit;
}
if (!ftruncate($file,0) || !fflush($file)) exit(1);
fclose($file);
echo "Login throttle reset.\n";
