<?php
declare(strict_types=1);
require_once __DIR__.'/session.php';

// GAS sends only confirmed NAV LOG copies. The HMAC secret stays in the
// private OBIFRE config and Apps Script Script Properties; never commit it.
try {
    obifre_method('POST');
    obifre_require_writes();
    $cfg = obifre_config();
    $secret = $cfg['navlog_sync_secret'] ?? '';
    $signature = $_SERVER['HTTP_X_OBIFRE_SIGNATURE'] ?? '';
    if (!is_string($secret) || strlen($secret) < 32 ||
        !is_string($signature) || !preg_match('/^[a-f0-9]{64}$/D', $signature)) {
        obifre_json(['error'=>'NAV LOG同期の認証設定がありません'], 503);
    }
    $raw = file_get_contents('php://input', false, null, 0, 4194305);
    if ($raw === false || strlen($raw) > 4194304) obifre_json(['error'=>'入力が大きすぎます'], 413);
    $expected = hash_hmac('sha256', $raw, $secret);
    if (!hash_equals($expected, $signature)) obifre_json(['error'=>'同期認証に失敗しました'], 401);
    $body = json_decode($raw, true, 64, JSON_THROW_ON_ERROR);
    if (!is_array($body) || !is_array($body['plans'] ?? null) || count($body['plans']) > 500) {
        obifre_json(['error'=>'NAV LOGデータの形式が不正です'], 400);
    }
    $db = obifre_db();
    $db->beginTransaction();
    $find = $db->prepare('SELECT source_id FROM navlog_plans WHERE source_id = ? LIMIT 1');
    $insert = $db->prepare('INSERT INTO navlog_plans
        (source_id, training_date, aircraft, team, author, start_time, end_time, legs, status, synced_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, UTC_TIMESTAMP(6))');
    $update = $db->prepare('UPDATE navlog_plans SET
        training_date=?, aircraft=?, team=?, author=?, start_time=?, end_time=?, legs=?, status=?, synced_at=UTC_TIMESTAMP(6)
        WHERE source_id=?');
    $count = 0;
    foreach ($body['plans'] as $plan) {
        if (!is_array($plan)) obifre_json(['error'=>'NAV LOGレコードが不正です'], 400);
        $source = $plan['source_id'] ?? '';
        $date = $plan['training_date'] ?? '';
        $aircraft = $plan['aircraft'] ?? '';
        $team = $plan['team'] ?? '';
        $author = $plan['author'] ?? '';
        $start = $plan['start_time'] ?? '';
        $end = $plan['end_time'] ?? '';
        $legs = $plan['legs'] ?? null;
        if (!is_string($source) || !preg_match('/^[a-zA-Z0-9_-]{10,128}$/D', $source) ||
            !is_string($date) || !preg_match('/^\d{4}-\d{2}-\d{2}$/D', $date) ||
            !is_string($aircraft) || $aircraft === '' || strlen($aircraft) > 100 ||
            !is_string($team) || strlen($team) > 100 ||
            !is_string($author) || $author === '' || strlen($author) > 100 ||
            !is_string($start) || !preg_match('/^(?:[01]\d|2[0-3]):[0-5]\d$/D', $start) ||
            !is_string($end) || !preg_match('/^(?:[01]\d|2[0-3]):[0-5]\d$/D', $end) ||
            $end <= $start || !is_array($legs) || count($legs) < 1 || count($legs) > 6 ||
            ($plan['status'] ?? '') !== '確定') {
            obifre_json(['error'=>'確定済みNAV LOGの必須項目を確認してください'], 400);
        }
        $encoded = json_encode($legs, JSON_UNESCAPED_UNICODE | JSON_THROW_ON_ERROR);
        $find->execute([$source]);
        if ($find->fetchColumn()) {
            $update->execute([$date, $aircraft, $team, $author, $start, $end, $encoded, '確定', $source]);
        } else {
            $insert->execute([$source, $date, $aircraft, $team, $author, $start, $end, $encoded, '確定']);
        }
        $count++;
    }
    $db->prepare("UPDATE navlog_sync_state SET last_success_at=UTC_TIMESTAMP(6), status='success', message=? WHERE id=1")
       ->execute([$count.'件を同期しました']);
    $db->commit();
    obifre_json(['ok'=>true, 'received'=>$count]);
} catch (Throwable $error) {
    if (isset($db) && $db instanceof PDO && $db->inTransaction()) $db->rollBack();
    error_log('OBIFRE NAV LOG sync failed: '.get_class($error));
    obifre_json(['error'=>'NAV LOG同期に失敗しました'], 503);
}
