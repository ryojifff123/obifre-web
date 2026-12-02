<?php
declare(strict_types=1);
require_once __DIR__.'/session.php';

const FLIGHT_FIELDS = ['flight_date','aircraft','team','author','instructor','training_type',
    'start_time','end_time','route','status'];

function flight_row(array $row): array {
    $row['version'] = hash('sha256', serialize($row));
    $row['route'] = $row['route'] !== null
        ? json_decode($row['route'], false, 512, JSON_THROW_ON_ERROR) : null;
    return $row;
}

function flight_plan(PDO $db, string $id, bool $lock = false): ?array {
    $query = $db->prepare('SELECT id, '.implode(', ', FLIGHT_FIELDS).', updated_at FROM flight_plans WHERE id = ?'.
        ($lock ? ' FOR UPDATE' : ''));
    $query->execute([$id]);
    $row = $query->fetch();
    return $row ? flight_row($row) : null;
}

function flight_values(object $body): array {
    $row = $body->plan ?? null;
    if (!is_object($row) || !in_array($row->training_type ?? '', ['LCL','NAV'], true) ||
        !in_array($row->status ?? '', ['draft','confirmed','changed','cancelled'], true)) {
        obifre_json(['error'=>'訓練種別と状態を確認してください'], 400);
    }
    foreach (array_diff(FLIGHT_FIELDS, ['route']) as $field) {
        if (!is_string($row->$field ?? null) || strlen($row->$field) > 255) {
            obifre_json(['error'=>'計画の入力内容を確認してください'], 400);
        }
    }
    $date = preg_match('/^\d{4}-\d{2}-\d{2}$/D', $row->flight_date)
        ? DateTimeImmutable::createFromFormat('!Y-m-d', $row->flight_date) : false;
    if (!$date || $date->format('Y-m-d') !== $row->flight_date || trim($row->aircraft) === '' ||
        trim($row->author) === '' || !preg_match('/^(?:[01]\d|2[0-3]):[0-5]\d$/D', $row->start_time) ||
        !preg_match('/^(?:[01]\d|2[0-3]):[0-5]\d$/D', $row->end_time) || $row->end_time <= $row->start_time) {
        obifre_json(['error'=>'日付・時刻・機体・入力者を確認してください'], 400);
    }
    $route = $row->route ?? null;
    if (($row->training_type === 'LCL' && (!is_object($route) || !is_string($route->area ?? null) ||
        !is_numeric($route->low ?? null) || !is_numeric($route->high ?? null) ||
        $route->low < 0 || $route->high < $route->low)) ||
        ($row->training_type === 'NAV' && (!is_array($route) || count($route) < 2))) {
        obifre_json(['error'=>'経路の入力内容を確認してください'], 400);
    }
    if (is_array($route)) {
        foreach ($route as $point) {
            if (!is_object($point) || !is_numeric($point->lat ?? null) || !is_numeric($point->lon ?? null) ||
                abs((float)$point->lat) > 90 || abs((float)$point->lon) > 180 ||
                !is_string($point->name ?? null) || !is_numeric($point->alt ?? null) || $point->alt < 0) {
                obifre_json(['error'=>'経路の地点を確認してください'], 400);
            }
        }
    }
    $row->route = json_encode($route, JSON_UNESCAPED_UNICODE | JSON_THROW_ON_ERROR);
    return array_map(static fn($field) => $row->$field, FLIGHT_FIELDS);
}

try {
    $method = obifre_method('GET', 'POST', 'PUT', 'DELETE');
    obifre_require_role('flight');
    if ($method !== 'GET') obifre_require_csrf();
    session_write_close();
    $db = obifre_db();
    if ($method === 'GET') {
        $date = $_GET['date'] ?? null;
        if ($date !== null) {
            $day = is_string($date) && preg_match('/^\d{4}-\d{2}-\d{2}$/D', $date)
                ? DateTimeImmutable::createFromFormat('!Y-m-d', $date) : false;
            if (!$day || $day->format('Y-m-d') !== $date) obifre_json(['error'=>'日付を確認してください'], 400);
            $manual = $db->prepare('SELECT aircraft, author, team, status FROM flight_plans WHERE flight_date = ?');
            $manual->execute([$date]);
            $automatic = $db->prepare("SELECT aircraft, author, team, status FROM navlog_plans
                WHERE training_date = ? AND status = '確定'");
            $automatic->execute([$date]);
            obifre_json(['plans'=>$manual->fetchAll(), 'navlog'=>$automatic->fetchAll()]);
        }
        $db->beginTransaction();
        $columns = implode(', ', FLIGHT_FIELDS);
        $plans = $db->query("SELECT id, $columns, updated_at FROM flight_plans ORDER BY id")->fetchAll();
        $navlog = $db->query("SELECT source_id, training_date, aircraft, team, author, start_time, end_time,
            legs, status, synced_at FROM navlog_plans WHERE status = '確定' ORDER BY source_id")->fetchAll();
        $sync = $db->query('SELECT last_success_at, status, message FROM navlog_sync_state WHERE id = 1')->fetch();
        $db->commit();
        foreach ($navlog as &$row) $row['legs'] = json_decode($row['legs']);
        unset($row);
        obifre_json(['plans'=>array_map('flight_row', $plans), 'navlog'=>$navlog, 'sync'=>$sync ?: null]);
    }
    obifre_require_writes();
    $body = obifre_body(1048576);
    $id = $body->id ?? null;
    if (!is_string($id) || !preg_match('/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/iD', $id)) {
        obifre_json(['error'=>'計画IDを確認してください'], 400);
    }
    $values = $method === 'DELETE' ? [] : flight_values($body);
    $db->beginTransaction();
    if ($method !== 'POST') {
        $current = flight_plan($db, $id, true);
        if (!$current || $current['version'] !== ($body->version ?? null)) {
            $db->rollBack();
            obifre_json(['error'=>'別の端末が更新しました。最新の計画を確認してください'], 409);
        }
    }
    if ($method === 'DELETE') {
        $db->prepare('DELETE FROM flight_plans WHERE id = ?')->execute([$id]);
        $db->commit();
        obifre_json(['ok'=>true]);
    }
    if ($method === 'POST') {
        $columns = implode(', ', FLIGHT_FIELDS);
        $params = implode(', ', array_fill(0, count(FLIGHT_FIELDS), '?'));
        $query = $db->prepare("INSERT INTO flight_plans ($columns, id, updated_at) VALUES ($params, ?, UTC_TIMESTAMP(6))");
    } else {
        $assignments = implode(', ', array_map(static fn($field) => "$field = ?", FLIGHT_FIELDS));
        $query = $db->prepare("UPDATE flight_plans SET $assignments, updated_at = UTC_TIMESTAMP(6) WHERE id = ?");
    }
    $query->execute([...$values, $id]);
    $plan = flight_plan($db, $id);
    $db->commit();
    obifre_json(['plan'=>$plan], $method === 'POST' ? 201 : 200);
} catch (Throwable $error) {
    if ($error instanceof PDOException && ($error->errorInfo[1] ?? null) === 1062) {
        obifre_json(['error'=>'同じ計画IDが既に登録されています'], 409);
    }
    obifre_failure($error);
}
