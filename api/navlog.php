<?php
declare(strict_types=1);
require_once __DIR__.'/session.php';

// Signed Google Apps Script ingestion. No browser session or public write token.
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
    if (!hash_equals(hash_hmac('sha256', $raw, $secret), $signature)) {
        obifre_json(['error'=>'同期認証に失敗しました'], 401);
    }
    $body = json_decode($raw, true, 64, JSON_THROW_ON_ERROR);
    if (!is_array($body) || !is_array($body['plans'] ?? null) || count($body['plans']) > 500 ||
        !is_array($body['warnings'] ?? []) || !is_array($body['active_source_ids'] ?? null) ||
        count($body['active_source_ids']) > 5000) {
        obifre_json(['error'=>'NAV LOGデータの形式が不正です'], 400);
    }

    // Validate the complete batch before opening a transaction.
    $activeSourceIds = [];
    foreach ($body['active_source_ids'] as $sourceId) {
        if (!is_string($sourceId) || strlen($sourceId) < 10 || strlen($sourceId) > 255) {
            obifre_json(['error'=>'NAV LOG同期対象の一覧が不正です'], 400);
        }
        $activeSourceIds[$sourceId] = true;
    }
    $activeSourceIds = array_keys($activeSourceIds);
    $syncWarnings = array_values(array_filter($body['warnings'] ?? [], 'is_string'));
    $syncWarnings = array_slice(array_map(static fn($v) => mb_substr($v, 0, 500), $syncWarnings), 0, 50);
    $valid = [];
    foreach ($body['plans'] as $plan) {
        if (!is_array($plan)) obifre_json(['error'=>'NAV LOGレコードが不正です'], 400);
        $sourceId = $plan['source_id'] ?? '';
        $status = $plan['status'] ?? '';
        if (is_string($sourceId) && strlen($sourceId) >= 10 && strlen($sourceId) <= 255 &&
            in_array($status, ['取消', '作成中'], true)) {
            $valid[] = ['source_id'=>$sourceId, 'status'=>$status, 'status_only'=>true];
            continue;
        }
        $p = [
            'source_id'=>$plan['source_id'] ?? '',
            'source_name'=>$plan['source_name'] ?? '',
            'training_date'=>$plan['training_date'] ?? '',
            'team'=>$plan['team'] ?? '',
            'author'=>$plan['author'] ?? '',
            'aircraft'=>$plan['aircraft'] ?? '',
            'start_time'=>$plan['start_time'] ?? '',
            'end_time'=>$plan['end_time'] ?? '',
            'status'=>$plan['status'] ?? '',
            'total_ete'=>$plan['total_ete'] ?? null,
            'legs'=>$plan['legs'] ?? null,
            'warnings'=>$plan['warnings'] ?? [],
            'source_updated_at'=>$plan['source_updated_at'] ?? null,
        ];
        if (!is_string($p['source_id']) || strlen($p['source_id']) < 10 || strlen($p['source_id']) > 255 ||
            !is_string($p['source_name']) || $p['source_name'] === '' ||
            !is_string($p['training_date']) || !preg_match('/^\d{4}-\d{2}-\d{2}$/D', $p['training_date']) ||
            !is_string($p['aircraft']) || $p['aircraft'] === '' ||
            !is_string($p['team']) || !is_string($p['author']) || $p['author'] === '' ||
            !is_string($p['start_time']) || !preg_match('/^(?:[01]\d|2[0-3]):[0-5]\d$/D', $p['start_time']) ||
            !is_string($p['end_time']) || !preg_match('/^(?:[01]\d|2[0-3]):[0-5]\d$/D', $p['end_time']) ||
            $p['end_time'] <= $p['start_time'] || $p['status'] !== '確定' ||
            !is_array($p['legs']) || count($p['legs']) < 1 || count($p['legs']) > 6 ||
            !is_array($p['warnings'])) {
            obifre_json(['error'=>'確定済みNAV LOGの必須項目を確認してください'], 400);
        }
        if ($p['total_ete'] !== null && !is_numeric($p['total_ete'])) {
            obifre_json(['error'=>'総ETEの形式が不正です'], 400);
        }
        $valid[] = $p;
    }

    $db = obifre_db();
    $db->beginTransaction();
    $find = $db->prepare('SELECT source_id FROM navlog_plans WHERE source_id = ? LIMIT 1');
    $insert = $db->prepare('INSERT INTO navlog_plans
        (source_id, source_name, training_date, team, author, aircraft, start_time, end_time,
         status, total_ete, legs, warnings, source_updated_at, synced_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, UTC_TIMESTAMP(6))');
    $update = $db->prepare('UPDATE navlog_plans SET
        source_name=?, training_date=?, team=?, author=?, aircraft=?, start_time=?, end_time=?,
        status=?, total_ete=?, legs=?, warnings=?, source_updated_at=?, synced_at=UTC_TIMESTAMP(6)
        WHERE source_id=?');
    $count = 0;
    foreach ($valid as $p) {
        if (!empty($p['status_only'])) {
            $db->prepare('UPDATE navlog_plans SET status=?, synced_at=UTC_TIMESTAMP(6) WHERE source_id=?')
               ->execute([$p['status'], $p['source_id']]);
            $count++;
            continue;
        }
        $legs = json_encode($p['legs'], JSON_UNESCAPED_UNICODE | JSON_THROW_ON_ERROR);
        $warnings = json_encode($p['warnings'], JSON_UNESCAPED_UNICODE | JSON_THROW_ON_ERROR);
        $find->execute([$p['source_id']]);
        if ($find->fetchColumn()) {
            $update->execute([$p['source_name'], $p['training_date'], $p['team'], $p['author'],
                $p['aircraft'], $p['start_time'], $p['end_time'], $p['status'], $p['total_ete'],
                $legs, $warnings, $p['source_updated_at'], $p['source_id']]);
        } else {
            $insert->execute([$p['source_id'], $p['source_name'], $p['training_date'], $p['team'],
                $p['author'], $p['aircraft'], $p['start_time'], $p['end_time'], $p['status'],
                $p['total_ete'], $legs, $warnings, $p['source_updated_at']]);
        }
        $count++;
    }
    // Mark copies that disappeared from both monitored Drive folders as deleted.
    // Keep their rows for audit; the FLIGHT feed only shows status='確定'.
    if (count($activeSourceIds)) {
        $placeholders = implode(',', array_fill(0, count($activeSourceIds), '?'));
        $deleteQuery = $db->prepare("UPDATE navlog_plans SET status='削除', synced_at=UTC_TIMESTAMP(6) WHERE source_id NOT IN ($placeholders) AND status <> '削除'");
        $deleteQuery->execute($activeSourceIds);
    } else {
        $deleteQuery = $db->prepare("UPDATE navlog_plans SET status='削除', synced_at=UTC_TIMESTAMP(6) WHERE status <> '削除'");
        $deleteQuery->execute();
    }
    $deleted = $deleteQuery->rowCount();
    $message = $count.'件を同期しました / 削除扱い '.$deleted.'件';
    if (count($syncWarnings)) $message .= ' / スキップ・警告 '.count($syncWarnings).'件: '.implode(' | ', $syncWarnings);
    $db->prepare("UPDATE navlog_sync_state SET last_attempt_at=UTC_TIMESTAMP(6), last_success_at=UTC_TIMESTAMP(6), status='success', message=? WHERE id=1")
       ->execute([mb_substr($message, 0, 6000)]);
    $db->commit();
    obifre_json(['ok'=>true, 'received'=>$count]);
} catch (Throwable $error) {
    if (isset($db) && $db instanceof PDO && $db->inTransaction()) $db->rollBack();
    if (isset($db) && $db instanceof PDO && !$db->inTransaction()) {
        try {
            $db->prepare("UPDATE navlog_sync_state SET last_attempt_at=UTC_TIMESTAMP(6), status='error', message=? WHERE id=1")
               ->execute(['同期失敗: '.get_class($error)]);
        } catch (Throwable $ignored) { /* Keep the original failure response. */ }
    }
    error_log('OBIFRE NAV LOG sync failed: '.get_class($error));
    obifre_json(['error'=>'NAV LOG同期に失敗しました'], 503);
}
