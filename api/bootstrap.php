<?php
declare(strict_types=1);
ini_set('display_errors', '0');
function obifre_db(): PDO {
    static $pdo = null;
    if ($pdo instanceof PDO) return $pdo;
    // Configuration must be outside the public document root.
    $path = getenv('OBIFRE_CONFIG_PATH');
    if (!$path || !is_file($path)) throw new RuntimeException('Database configuration unavailable');
    $cfg = require $path;
    $pdo = new PDO(
        'mysql:host='.$cfg['host'].';dbname='.$cfg['database'].';charset=utf8mb4',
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
    echo json_encode($body, JSON_UNESCAPED_UNICODE | JSON_THROW_ON_ERROR);
    exit;
}
