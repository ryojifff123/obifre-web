<?php
declare(strict_types=1);
require_once __DIR__.'/bootstrap.php';
function obifre_native_request(): bool {
    return ($_SERVER['HTTP_X_OBIFRE_NATIVE'] ?? '') === '1';
}

$origin = $_SERVER['HTTP_ORIGIN'] ?? '';
$native = obifre_native_request() || ($_SERVER['REQUEST_METHOD'] ?? '') === 'OPTIONS';
if ($native) {
    try {
        $origins = obifre_config()['native_origins'] ?? [];
        if (!in_array($origin, ['capacitor://localhost','https://localhost'], true) || !in_array($origin, $origins, true)) {
            obifre_json(['error'=>'この接続元は許可されていません'], 403);
        }
        header('Vary: Origin');
        header('Access-Control-Allow-Origin: '.$origin);
        header('Access-Control-Allow-Methods: GET, POST, PUT, DELETE, OPTIONS');
        header('Access-Control-Allow-Headers: Content-Type, X-CSRF-Token, X-Obifre-Native, X-Obifre-Session');
        if (($_SERVER['REQUEST_METHOD'] ?? '') === 'OPTIONS') {
            http_response_code(204);
            exit;
        }
    } catch (Throwable $error) {
        obifre_failure($error);
    }
}
ini_set('session.use_strict_mode','1');
ini_set('session.gc_maxlifetime','43200');
ini_set('session.use_only_cookies','1');
session_set_cookie_params(['lifetime'=>0,'path'=>'/','secure'=>true,'httponly'=>true,'samesite'=>'Strict']);
session_name('OBIFRESESSID');
if ($native) {
    // Native WebViews send an opaque token explicitly to avoid third-party cookies.
    ini_set('session.use_cookies','0');
    $token = $_SERVER['HTTP_X_OBIFRE_SESSION'] ?? '';
    if ($token !== '') {
        if (!preg_match('/^[a-zA-Z0-9,-]{22,128}$/D', $token)) obifre_json(['error'=>'セッションが無効です'], 401);
        session_id($token);
    }
}
if (!session_start()) obifre_json(['error'=>'セッションを開始できません'], 503);
if (!empty($_SESSION['roles']) && (bool)($_SESSION['native'] ?? false) !== $native) {
    session_abort();
    obifre_json(['error'=>'セッションが無効です'], 401);
}
if (isset($_SESSION['expires']) && $_SESSION['expires'] <= time()) $_SESSION = [];
function obifre_require_role(string $role): void {
    if (empty($_SESSION['roles'])) obifre_json(['error'=>'ログインしてください'], 401);
    if (empty($_SESSION['roles'][$role])) obifre_json(['error'=>'アクセス権限がありません'], 403);
}
function obifre_require_csrf(): void {
    $expected = $_SESSION['csrf'] ?? '';
    $actual = $_SERVER['HTTP_X_CSRF_TOKEN'] ?? '';
    if (!$expected || !hash_equals($expected,$actual)) obifre_json(['error'=>'Forbidden'],403);
}
function obifre_start_authenticated_session(array $roles): string {
    if (!session_regenerate_id(true)) throw new RuntimeException('Could not rotate session');
    $_SESSION = ['roles'=>$roles,'csrf'=>bin2hex(random_bytes(32)),'expires'=>time()+43200,'native'=>obifre_native_request()];
    return $_SESSION['csrf'];
}
