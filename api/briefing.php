<?php
declare(strict_types=1);
require_once __DIR__.'/session.php';
require_once __DIR__.'/assist-errors.php';
require_once __DIR__.'/tracker-lib.php';

// Shared, per-installation cache. Failures also have a short retry delay.
function briefing_cache(string $key, int $ttl, callable $load): array {
    $path = sys_get_temp_dir().'/obifre-briefing-'.hash('sha256', __DIR__.'|'.$key);
    $file = fopen($path, 'c+');
    if (!$file) throw new RuntimeException('Cache unavailable');
    try {
        if (!flock($file, LOCK_EX)) throw new RuntimeException('Cache unavailable');
        $entry = json_decode(stream_get_contents($file), true);
        if (is_array($entry) && time() - $entry['checked'] < ($entry['ok'] ? $ttl : 60)) return $entry;
        try {
            $entry = ['ok'=>true, 'checked'=>time(), 'data'=>$load()];
        } catch (Throwable $error) {
            $entry = ['ok'=>false, 'checked'=>time(), 'data'=>null];
        }
        $json = json_encode($entry, JSON_THROW_ON_ERROR);
        rewind($file);
        ftruncate($file, 0);
        fwrite($file, $json);
        fflush($file);
        return $entry;
    } finally {
        fclose($file);
    }
}

function briefing_weather(string $station, string $kind): array {
    return briefing_cache($kind.'|'.$station, 300, static function () use ($station, $kind): array {
        $url = 'https://aviationweather.gov/api/data/'.$kind.'?'.http_build_query(['ids'=>$station,'format'=>'json']);
        $ch = curl_init($url);
        curl_setopt_array($ch, [
            CURLOPT_RETURNTRANSFER=>true, CURLOPT_FOLLOWLOCATION=>false,
            CURLOPT_CONNECTTIMEOUT=>3, CURLOPT_TIMEOUT=>8, CURLOPT_USERAGENT=>'OBIFRE briefing weather'
        ]);
        $raw = curl_exec($ch);
        $status = curl_getinfo($ch, CURLINFO_HTTP_CODE);
        curl_close($ch);
        if ($status === 204) return [];
        if ($status !== 200 || !is_string($raw)) throw new RuntimeException('Weather unavailable');
        $rows = json_decode($raw, true, 32, JSON_THROW_ON_ERROR);
        if (!is_array($rows) || !array_is_list($rows)) throw new RuntimeException('Invalid weather response');
        return array_slice($rows, 0, 2);
    });
}

try {
    $method = obifre_method('GET','POST');
    obifre_require_role('flight');
    if ($method === 'POST') {
        obifre_require_role('board');
        obifre_require_csrf();
        obifre_require_writes();
    }
    session_write_close();
    $action = $_GET['action'] ?? 'plans';
    if ($method === 'GET' && $action === 'weather') {
        $station = $_GET['station'] ?? '';
        $kind = $_GET['kind'] ?? '';
        if (!is_string($station) || !preg_match('/^RJ[A-Z]{2}$/D', $station) ||
            !in_array($kind, ['metar','taf'], true)) obifre_json(['error'=>'空港コード・資料種別を確認してください'],400);
        obifre_json(['station'=>$station, 'kind'=>$kind, 'source'=>'https://aviationweather.gov/', ...briefing_weather($station,$kind)]);
    }
    if ($method === 'GET' && $action === 'traffic') {
        $config=obifre_config();
        if (empty($config['flyitaly_api_key'])) obifre_json(['enabled'=>false,'reason'=>'provider_unconfigured']);
        $radius = $config['briefing_traffic_radius_km'] ?? 250;
        if (!is_int($radius) || $radius < 1 || $radius > 600) obifre_json(['enabled'=>false,'reason'=>'radius_disabled']);
        $entry = briefing_cache('traffic|'.$radius,60,static function () use ($radius): array {
            $response = tracker_fetch('lat/43.35/lon/142.8/dist/'.$radius);
            if (!is_array($response['ac'] ?? null) || !array_is_list($response['ac'])) throw new RuntimeException('Invalid traffic');
            $fields = array_flip(['hex','flight','r','t','lat','lon','alt_baro','gs','track','seen_pos','category']);
            $aircraft = [];
            foreach ($response['ac'] as $row) {
                if (!is_array($row) || !is_numeric($row['lat'] ?? null) || !is_numeric($row['lon'] ?? null)) continue;
                $aircraft[] = array_intersect_key($row,$fields);
            }
            return $aircraft;
        });
        obifre_json(['enabled'=>true,'radiusKm'=>$radius,'training'=>tracker_regs(),'source'=>'https://flyitalyadsb.com/', ...$entry]);
    }
    if ($method === 'GET' && $action === 'plans') {
        $rows = obifre_db()->query("SELECT source_id, training_date, team, aircraft, start_time, end_time,
            legs, synced_at FROM navlog_plans WHERE status='確定' ORDER BY training_date DESC, start_time DESC LIMIT 150")->fetchAll();
        foreach ($rows as &$row) $row['legs'] = json_decode($row['legs'],true,32,JSON_THROW_ON_ERROR);
        obifre_json(['plans'=>$rows]);
    }
    if ($action !== 'scripts') obifre_json(['error'=>'資料種別を確認してください'],404);
    // Shared history uses the existing board audience. There is no per-team identity in access-code sessions.
    if ($method === 'GET') obifre_require_role('board');
    $source = $_GET['plan'] ?? '';
    if (!is_string($source) || $source === '' || strlen($source) > 191) obifre_json(['error'=>'NAV LOGを確認してください'],400);
    $db = obifre_db();
    if ($method === 'GET') {
        $q = $db->prepare('SELECT id, team_snapshot, payload, saved_at FROM briefing_scripts WHERE plan_source_id=? ORDER BY id DESC LIMIT 20');
        $q->execute([$source]);
        $rows = $q->fetchAll();
        foreach ($rows as &$row) $row['payload'] = json_decode($row['payload'],true,32,JSON_THROW_ON_ERROR);
        obifre_json(['scripts'=>$rows]);
    }

    $body = obifre_body(524288);
    if (!is_array($body->sections ?? null) || count($body->sections) < 1 || count($body->sections) > 30) {
        obifre_json(['error'=>'台本は1〜30項目で保存してください'],400);
    }
    $sections = [];
    foreach ($body->sections as $item) {
        if (!is_object($item)) obifre_json(['error'=>'台本の形式を確認してください'],400);
        foreach (['key'=>60,'title'=>240,'text'=>9000,'evidence'=>8000] as $field=>$limit) {
            if (!is_string($item->$field ?? null) || strlen($item->$field)>$limit) obifre_json(['error'=>'台本の形式・文字数を確認してください'],400);
        }
        $sections[] = ['key'=>$item->key,'title'=>$item->title,'text'=>$item->text,'evidence'=>$item->evidence,
            'manual'=>($item->manual ?? false)===true,'reviewed'=>($item->reviewed ?? false)===true];
    }
    $q = $db->prepare("INSERT INTO briefing_scripts (plan_source_id, team_snapshot, payload)
        SELECT source_id, COALESCE(team,''), ? FROM navlog_plans WHERE source_id=? AND status='確定'");
    $q->execute([json_encode(['sections'=>$sections],JSON_THROW_ON_ERROR|JSON_UNESCAPED_UNICODE),$source]);
    if (!$q->rowCount()) obifre_json(['error'=>'確定済みNAV LOGが見つかりません'],404);
    obifre_json(['id'=>$db->lastInsertId()],201);
} catch (Throwable $error) {
    assist_error($error);
}
