<?php
declare(strict_types=1);
require_once __DIR__.'/session.php';
obifre_require_role('admin');
obifre_method('GET');
session_write_close();
try {
    $db = obifre_db();
    $tables = ['team_task_boards','flight_plans','flight_positions','navlog_plans','navlog_sync_state'];
    $counts = [];
    foreach ($tables as $table) $counts[$table] = (int)$db->query('SELECT COUNT(*) FROM '.$table)->fetchColumn();
    obifre_json(['ok'=>true,'counts'=>$counts]);
} catch (Throwable $e) {
    error_log('OBIFRE health check failed');
    obifre_json(['ok'=>false,'error'=>'Database unavailable'],503);
}
