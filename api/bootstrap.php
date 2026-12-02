<?php
declare(strict_types=1);
ini_set('display_errors', '0');
function obifre_config(): array {
    static $config;
    if (isset($config)) return $config;
    $path = getenv('OBIFRE_CONFIG_PATH');
    $path = $path ? realpath($path) : false;
    $root = realpath($_SERVER['DOCUMENT_ROOT'] ?? '') ?: null;
    if (!$path || !is_file($path) || ($root && ($path === $root || str_starts_with($path, $root.'/')))) {
        throw new RuntimeException('Private configuration unavailable');
    }
    return $config = require $path;
}

function obifre_db(): PDO {
    static $pdo;
    if ($pdo instanceof PDO) return $pdo;
    $cfg = obifre_config();
    $pdo = new PDO(
        'mysql:host='.$cfg['host'].';port='.(int)($cfg['port'] ?? 3306).';dbname='.$cfg['database'].';charset=utf8mb4',
        $cfg['username'], $cfg['password'],
        [PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION,
         PDO::ATTR_DEFAULT_FETCH_MODE => PDO::FETCH_ASSOC,
         PDO::ATTR_EMULATE_PREPARES => false]
    );
    $pdo->exec("SET time_zone = '+00:00'");
    return $pdo;
}
function obifre_json(array $body, int $status = 200): void {
    http_response_code($status);
    header('Content-Type: application/json; charset=utf-8');
    header('Cache-Control: no-store');
    header('X-Content-Type-Options: nosniff');
    echo json_encode($body, JSON_UNESCAPED_UNICODE | JSON_THROW_ON_ERROR);
    exit;
}

function obifre_method(string ...$allowed): string {
    $method = $_SERVER['REQUEST_METHOD'] ?? '';
    if (!in_array($method, $allowed, true)) {
        header('Allow: '.implode(', ', $allowed));
        obifre_json(['error'=>'許可されていない操作です'], 405);
    }
    return $method;
}

function obifre_body(int $limit = 4194304): object {
    if (strtolower(trim(explode(';', $_SERVER['CONTENT_TYPE'] ?? '')[0])) !== 'application/json') {
        obifre_json(['error'=>'JSONを指定してください'], 415);
    }
    $raw = file_get_contents('php://input', false, null, 0, $limit + 1);
    if ($raw === false) obifre_json(['error'=>'入力を読み込めません'], 400);
    if (strlen($raw) > $limit) obifre_json(['error'=>'データが大きすぎます'], 413);
    $body = json_decode($raw);
    if (!is_object($body)) obifre_json(['error'=>'入力形式が不正です'], 400);
    return $body;
}

function obifre_failure(Throwable $error): void {
    error_log('OBIFRE request failed: '.get_class($error).' '.$error->getCode());
    obifre_json(['error'=>'サーバーに接続できません'], 503);
}

function obifre_require_writes(): void {
    if ((obifre_config()['writes_enabled'] ?? false) !== true) {
        obifre_json(['error'=>'書き込みは切替作業のため停止中です'], 503);
    }
}
