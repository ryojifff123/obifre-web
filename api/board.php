<?php
declare(strict_types=1);
require_once __DIR__.'/session.php';
require_once __DIR__.'/board-directory.php';

const BOARD_ID = '班タスク共有ボード-7f3b2a9c';

function board_row(PDO $db, bool $lock = false): array {
    $query = $db->prepare('SELECT data, updated_at FROM team_task_boards WHERE board_id = ?'.($lock ? ' FOR UPDATE' : ''));
    $query->execute([BOARD_ID]);
    $row = $query->fetch();
    if (!$row) obifre_json(['error'=>'共有ボードが見つかりません'], 404);
    $data=json_decode($row['data'], false, 512, JSON_THROW_ON_ERROR);
    $data->directory=board_directory($data);
    board_bind_directory($data);
    return [
        'data'=>$data,
        'version'=>hash('sha256', 'directory-v1'.serialize($row)),
    ];
}

try {
    $method = obifre_method('GET', 'PUT');
    $names = $method === 'GET' && ($_GET['view'] ?? '') === 'names';
    if (!$names || empty($_SESSION['roles']['flight'])) {
        obifre_require_role('board');
    }
    if ($method === 'PUT') obifre_require_csrf();
    session_write_close();
    $db = obifre_db();
    if ($method === 'GET') {
        if (!$names && (obifre_config()['writes_enabled'] ?? false) === true) {
            $exists=$db->prepare('SELECT 1 FROM team_task_boards WHERE board_id=?');
            $exists->execute([BOARD_ID]);
            if (!$exists->fetchColumn()) {
                $seed=board_seed();
                $seed->directory=board_directory($seed);
                $insert=$db->prepare('INSERT INTO team_task_boards (board_id,data,updated_at) VALUES (?,?,UTC_TIMESTAMP(6)) ON DUPLICATE KEY UPDATE board_id=board_id');
                $insert->execute([BOARD_ID,json_encode($seed,JSON_UNESCAPED_UNICODE|JSON_THROW_ON_ERROR)]);
            }
        }
        $row = board_row($db);
        if ($names) {
            $data = $row['data'];
            obifre_json([
                'members'=>$data->members ?? [],
                'groups'=>array_map(static fn($group) => ['name'=>$group->name ?? ''], $data->groups ?? []),
                'instructors'=>$data->instructors ?? [],
                'trainingNames'=>$data->trainingNames ?? [],
            ]);
        }
        obifre_json($row);
    }
    obifre_require_writes();
    $body = obifre_body();
    if (!is_string($body->version ?? null) || !is_object($body->data ?? null) ||
        !is_array($body->data->members ?? null) || !is_array($body->data->tasks ?? null)) {
        obifre_json(['error'=>'ボードデータを確認してください'], 400);
    }
    foreach (['groups','instructors','deadlineTasks','reflections','mtgTopics','sharedAnnouncements',
        'trainingNames','deletedInstructors','flightTemplate','preflightTemplate'] as $collection) {
        if (isset($body->data->$collection) && !is_array($body->data->$collection)) {
            obifre_json(['error'=>'ボードデータを確認してください'], 400);
        }
    }
    foreach (['members','instructors','trainingNames','deletedInstructors'] as $collection) {
        foreach ($body->data->$collection ?? [] as $name) {
            if (!is_string($name)) obifre_json(['error'=>'登録名を確認してください'], 400);
        }
    }
    $db->beginTransaction();
    $current = board_row($db, true);
    if ($current['version'] !== $body->version) {
        $db->rollBack();
        obifre_json(['error'=>'別の端末が更新しました。未同期の編集を確認してください'], 409);
    }
    $body->data->directory ??= $current['data']->directory;
    if (!board_directory_valid($body->data,$current['data']->directory)) {
        $db->rollBack();
        obifre_json(['error'=>'名簿を変更するには最新版が必要です。画面を更新してください'], 409);
    }
    board_bind_directory($body->data);
    $query = $db->prepare('UPDATE team_task_boards SET data = ?, updated_at = UTC_TIMESTAMP(6) WHERE board_id = ?');
    $query->execute([json_encode($body->data, JSON_UNESCAPED_UNICODE | JSON_THROW_ON_ERROR), BOARD_ID]);
    $next = board_row($db);
    $db->commit();
    obifre_json($next);
} catch (Throwable $error) {
    obifre_failure($error);
}
