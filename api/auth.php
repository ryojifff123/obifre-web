<?php
declare(strict_types=1);
require_once __DIR__.'/session.php';

function session_response(): void {
    $result = ['roles'=>(object)($_SESSION['roles'] ?? []), 'csrf'=>$_SESSION['csrf'] ?? null];
    if (obifre_native_request()) $result['sessionToken'] = session_id();
    obifre_json($result);
}

function check_code(string $role, string $code): ?string {
    $cfg = obifre_config();
    $hash = $cfg['access_hashes'][$role] ?? null;
    if (!is_string($hash) || password_get_info($hash)['algo'] === null) {
        obifre_json(['error'=>'アクセスコードが設定されていません'], 503);
    }
    $directory = realpath($cfg['login_rate_dir'] ?? '') ?: null;
    $root = realpath($_SERVER['DOCUMENT_ROOT'] ?? '') ?: null;
    if (!$directory || ($root && ($directory === $root || str_starts_with($directory, $root.'/')))) {
        throw new RuntimeException('Private login rate directory unavailable');
    }
    $key = hash('sha256', $role."\0".($_SERVER['REMOTE_ADDR'] ?? ''));
    $file = fopen($directory.'/'.$key.'.json', 'c+');
    if (!$file || !flock($file, LOCK_EX)) throw new RuntimeException('Login throttle unavailable');
    try {
        $attempt = json_decode(stream_get_contents($file), true) ?: [];
        $now = time();
        if (($attempt['until'] ?? 0) <= $now) $attempt = ['until'=>$now + 900, 'count'=>0];
        if ($attempt['count'] >= 10) {
            $seconds=$attempt['until']-$now;
            header('Retry-After: '.$seconds);
            obifre_json(['error'=>'試行回数が上限に達しました。約'.(int)ceil($seconds/60).'分後に再試行してください',
                'retryAfter'=>$seconds],429);
        }
        $memberId=null;
        if ($role==='board' && preg_match('/^obm_[A-Za-z0-9_-]{43}$/D',$code)) {
            $id=$cfg['member_access_digests'][hash('sha256',$code)] ?? null;
            if (is_string($id) && preg_match('/^[A-Za-z0-9_-]{1,100}$/D',$id)) $memberId=$id;
        }
        $valid=$memberId!==null || password_verify($code,$hash);
        $attempt['count']=$valid?0:$attempt['count']+1;
        rewind($file);
        if (!ftruncate($file, 0) || fwrite($file, json_encode($attempt)) === false || !fflush($file)) {
            throw new RuntimeException('Login throttle write failed');
        }
        if (!$valid) obifre_json(['error'=>'アクセスコードを確認してください'],401);
        return $memberId;
    } finally {
        fclose($file);
    }
}

try {
    if (obifre_method('GET', 'POST') === 'GET') {
        $_SESSION['csrf'] ??= bin2hex(random_bytes(32));
        session_response();
    }
    obifre_require_csrf();
    $body = obifre_body(4096);
    if (($body->action ?? '') === 'logout') {
        $_SESSION = [];
        if (!session_regenerate_id(true)) throw new RuntimeException('Could not rotate session');
        session_response();
    }
    $role = $body->role ?? '';
    $code = $body->code ?? '';
    if (($body->action ?? '') !== 'login' || !in_array($role, ['board','flight','admin'], true) ||
        !is_string($code) || $code === '' || strlen($code) > 72) {
        obifre_json(['error'=>'入力を確認してください'], 400);
    }
    if (obifre_native_request() && !in_array($role, ['board','flight'], true)) obifre_json(['error'=>'アクセス権限がありません'], 403);
    $memberId=check_code($role,$code);
    if ($role==='flight') $memberId=$_SESSION['member_id'] ?? null;
    $roles = $_SESSION['roles'] ?? [];
    $roles[$role] = true;
    if ($role === 'admin') $roles += ['board'=>true, 'flight'=>true];
    obifre_start_authenticated_session($roles);
    if ($memberId!==null) $_SESSION['member_id']=$memberId;
    session_response();
} catch (Throwable $error) {
    obifre_failure($error);
}
