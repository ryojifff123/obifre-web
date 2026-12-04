<?php
declare(strict_types=1);
require_once __DIR__.'/session.php';

const CONTENT_FIELDS = 'id, kind, title, author, genre, description, external_url, mime, created_at';
const CONTENT_TARGETS = ['reflection'=>'reflections','sharing'=>'sharedAnnouncements','mtg'=>'mtgTopics'];
const CONTENT_LIMIT = 8 * 1024 * 1024;

function content_fail(string $message, int $status = 400): void {
    obifre_json(['error'=>$message], $status);
}

function content_id(mixed $id): string {
    if (!is_string($id) || !preg_match('/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/D', $id)) {
        content_fail('資料IDが不正です');
    }
    return $id;
}

function content_text(mixed $value, int $limit, bool $optional = false): string {
    $value = is_string($value) ? trim($value) : '';
    if ((!$optional && $value === '') || !mb_check_encoding($value, 'UTF-8') || mb_strlen($value) > $limit) {
        content_fail('タイトル・投稿者・課目・説明の入力を確認してください');
    }
    return $value;
}

function content_metadata(array $input): array {
    return [content_text($input['title'] ?? null, 180), content_text($input['author'] ?? null, 120),
        content_text($input['genre'] ?? null, 100, true), content_text($input['description'] ?? null, 4000, true)];
}

function content_url(mixed $value): string {
    $url = is_string($value) ? trim($value) : '';
    if (strlen($url) > 2048 || !filter_var($url, FILTER_VALIDATE_URL) ||
        !in_array(strtolower(parse_url($url, PHP_URL_SCHEME) ?? ''), ['http','https'], true) ||
        parse_url($url, PHP_URL_USER) !== null) {
        content_fail('外部URLにはHTTPまたはHTTPSのURLを入力してください');
    }
    return $url;
}

function content_target(array $input): array {
    $type = $input['target_type'] ?? null;
    $id = $input['target_id'] ?? null;
    if (!is_string($type) || !isset(CONTENT_TARGETS[$type]) || !is_string($id) ||
        $id === '' || !mb_check_encoding($id, 'UTF-8') || mb_strlen($id) > 191) {
        content_fail('紐づけ先が不正です');
    }
    return [$type, $id];
}

function content_board(PDO $db, bool $lock = false): array {
    $query = $db->prepare('SELECT data FROM team_task_boards WHERE board_id = ?'.($lock ? ' FOR UPDATE' : ''));
    $query->execute(['班タスク共有ボード-7f3b2a9c']);
    return json_decode($query->fetchColumn() ?: '{}', true, 512, JSON_THROW_ON_ERROR) ?: [];
}

function content_target_info(array $board, string $type, string $id): ?array {
    foreach (($board[CONTENT_TARGETS[$type]] ?? []) as $record) {
        if ((string)($record['id'] ?? '') !== $id) continue;
        return ['target_type'=>$type, 'target_id'=>$id, 'date'=>$record['date'] ?? '',
            'title'=>mb_substr((string)($record['training'] ?? $record['text'] ?? $record['body'] ?? ''), 0, 100)];
    }
    return null;
}

function content_upload(string $kind): array {
    $upload = $_FILES['file'] ?? [];
    if (($upload['error'] ?? null) !== UPLOAD_ERR_OK || !is_uploaded_file($upload['tmp_name'] ?? '') ||
        ($upload['size'] ?? 0) < 1 || $upload['size'] > CONTENT_LIMIT) {
        content_fail('約8.4 MB以下のファイルを選択してください', 413);
    }
    $mime = (new finfo(FILEINFO_MIME_TYPE))->file($upload['tmp_name']);
    $allowed = $kind === 'pdf' ? ['application/pdf'] : ['image/png','image/jpeg','image/webp','image/gif'];
    if (!in_array($mime, $allowed, true)) content_fail('対応していないファイル形式です', 415);
    $file = file_get_contents($upload['tmp_name']);
    if ($file === false) content_fail('ファイルを読み込めません', 422);
    return [$mime,$file];
}

function content_insert_link(PDO $db, string $content, string $type, string $id): void {
    $query = $db->prepare('INSERT INTO obifre_content_links (content_id,target_type,target_id)
        VALUES (?, ?, ?) ON DUPLICATE KEY UPDATE target_id=VALUES(target_id)');
    $query->execute([$content, $type, $id]);
}

try {
    $method = obifre_method('GET', 'POST', 'PUT', 'DELETE');
    obifre_require_role('board');
    if ($method !== 'GET') obifre_require_csrf();
    $action = $_GET['action'] ?? '';
    if ($method === 'PUT' || $method === 'DELETE' || ($method === 'POST' && $action === 'edit')) {
        obifre_require_role('admin');
    }
    $admin = !empty($_SESSION['roles']['admin']);
    session_write_close();

    $db = obifre_db();
    if ($method === 'GET' && $action === 'file') {
        $q = $db->prepare('SELECT kind,mime,file_data FROM obifre_contents WHERE id=?');
        $q->execute([content_id($_GET['id'] ?? null)]);
        $row = $q->fetch();
        if (!$row || $row['file_data'] === null ||
            !in_array($row['mime'], ['application/pdf','image/png','image/jpeg','image/webp','image/gif'], true)) {
            content_fail('ファイルが見つかりません', 404);
        }
        header('Content-Type: '.$row['mime']);
        header('Content-Disposition: inline');
        header('X-Content-Type-Options: nosniff');
        header('Cache-Control: private, no-store');
        header('Content-Length: '.strlen($row['file_data']));
        echo $row['file_data'];
        exit;
    }
    if ($method === 'GET' && $action === 'links') {
        $board = content_board($db);
        if (isset($_GET['id'])) {
            $q = $db->prepare('SELECT target_type,target_id FROM obifre_content_links WHERE content_id=?');
            $q->execute([content_id($_GET['id'])]);
            $links = [];
            foreach ($q as $row) {
                $target = content_target_info($board, $row['target_type'], $row['target_id']);
                if ($target) $links[] = $target;
            }
            obifre_json(['links'=>$links]);
        }
        [$type,$id] = content_target($_GET);
        if (!content_target_info($board, $type, $id)) content_fail('共有項目が見つかりません', 404);
        $q = $db->prepare('SELECT c.id,c.title,c.kind FROM obifre_content_links l
            JOIN obifre_contents c ON c.id=l.content_id WHERE l.target_type=? AND l.target_id=? ORDER BY c.title');
        $q->execute([$type,$id]);
        obifre_json(['items'=>$q->fetchAll()]);
    }
    if ($method === 'GET' && $action === '') {
        if (isset($_GET['id'])) {
            $q = $db->prepare('SELECT '.CONTENT_FIELDS.' FROM obifre_contents WHERE id=?');
            $q->execute([content_id($_GET['id'])]);
            $item = $q->fetch();
            if (!$item) content_fail('資料が見つかりません', 404);
            obifre_json(['item'=>$item,'admin'=>$admin]);
        }
        $q = $db->query('SELECT '.CONTENT_FIELDS.' FROM obifre_contents ORDER BY created_at DESC,id DESC');
        obifre_json(['items'=>$q->fetchAll(),'admin'=>$admin]);
    }

    obifre_require_writes();
    if ($method === 'POST' && $action === 'link') {
        $body = (array)obifre_body(8192);
        [$type,$target] = content_target($body);
        $id = content_id($body['id'] ?? null);
        $db->beginTransaction();
        if (!content_target_info(content_board($db, true), $type, $target)) {
            content_fail('紐づける前に共有項目を保存してください', 404);
        }
        $q = $db->prepare('SELECT id FROM obifre_contents WHERE id=? FOR UPDATE');
        $q->execute([$id]);
        if (!$q->fetchColumn()) content_fail('資料が見つかりません', 404);
        if (!empty($body['remove'])) {
            $db->prepare('DELETE FROM obifre_content_links WHERE content_id=? AND target_type=? AND target_id=?')
                ->execute([$id,$type,$target]);
        } else {
            content_insert_link($db,$id,$type,$target);
        }
        $db->commit();
        obifre_json(['ok'=>true]);
    }
    if ($method === 'POST' && $action === '') {
        $kind = $_POST['kind'] ?? '';
        if (!in_array($kind, ['pdf','image','url'], true)) content_fail('資料の種別を選択してください');
        $meta = content_metadata($_POST);
        $file = null;
        $mime = null;
        $url = null;
        if ($kind === 'url') {
            $url = content_url($_POST['external_url'] ?? null);
        } else {
            [$mime,$file] = content_upload($kind);
        }
        $db->beginTransaction();
        $target = isset($_POST['target_type']) ? content_target($_POST) : null;
        if ($target && !content_target_info(content_board($db, true), ...$target)) {
            content_fail('紐づける前に共有項目を保存してください', 404);
        }
        $id = $db->query('SELECT UUID()')->fetchColumn();
        $q = $db->prepare('INSERT INTO obifre_contents
            (id,kind,title,author,genre,description,external_url,mime,file_data) VALUES (?,?,?,?,?,?,?,?,?)');
        $q->execute([$id,$kind,...$meta,$url,$mime,$file]);
        if ($target) content_insert_link($db,$id,...$target);
        $db->commit();
        obifre_json(['id'=>$id], 201);
    }
    if (($method === 'PUT' && $action === '') || ($method === 'POST' && $action === 'edit')) {
        $input = $method === 'PUT' ? (array)obifre_body(32768) : $_POST;
        $id = content_id($input['id'] ?? null);
        $q = $db->prepare('SELECT kind FROM obifre_contents WHERE id=?');
        $q->execute([$id]);
        $kind = $q->fetchColumn();
        if (!$kind) content_fail('資料が見つかりません', 404);
        $url = $kind === 'url' ? content_url($input['external_url'] ?? null) : null;
        $params = [...content_metadata($input),$url];
        $sql = 'UPDATE obifre_contents SET title=?,author=?,genre=?,description=?,external_url=?';
        if ($kind !== 'url' && isset($_FILES['file']) && $_FILES['file']['error'] !== UPLOAD_ERR_NO_FILE) {
            array_push($params, ...content_upload($kind));
            $sql .= ',mime=?,file_data=?';
        }
        $db->prepare($sql.' WHERE id=?')->execute([...$params,$id]);
        obifre_json(['ok'=>true]);
    }
    if ($method === 'DELETE' && $action === '') {
        $q = $db->prepare('DELETE FROM obifre_contents WHERE id=?');
        $q->execute([content_id($_GET['id'] ?? null)]);
        if (!$q->rowCount()) content_fail('資料が見つかりません', 404);
        obifre_json(['ok'=>true]);
    }
    content_fail('操作が見つかりません', 404);
} catch (Throwable $error) {
    if (isset($db) && $db->inTransaction()) $db->rollBack();
    obifre_failure($error);
}
