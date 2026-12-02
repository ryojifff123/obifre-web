<?php
declare(strict_types=1);
require_once __DIR__.'/bootstrap.php';
ini_set('session.use_strict_mode','1');
ini_set('session.use_only_cookies','1');
session_set_cookie_params(['lifetime'=>0,'path'=>'/','secure'=>true,'httponly'=>true,'samesite'=>'Strict']);
session_start();
function obifre_require_role(string $role): void {
    if (empty($_SESSION['roles'][$role])) obifre_json(['error'=>'Unauthorized'],401);
}
function obifre_require_csrf(): void {
    $expected = $_SESSION['csrf'] ?? '';
    $actual = $_SERVER['HTTP_X_CSRF_TOKEN'] ?? '';
    if (!$expected || !hash_equals($expected,$actual)) obifre_json(['error'=>'Forbidden'],403);
}
function obifre_start_authenticated_session(array $roles): string {
    session_regenerate_id(true);
    $_SESSION = ['roles'=>$roles,'csrf'=>bin2hex(random_bytes(32))];
    return $_SESSION['csrf'];
}
