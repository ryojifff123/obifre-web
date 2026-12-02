/**
 * OBIFRE → ConoHa NAV LOG同期
 *
 * 既存のNAV LOG生成GASプロジェクトに追加する。
 * Script Properties:
 *   OBIFRE_NAVLOG_SYNC_SECRET = ConoHaの非公開設定と同じランダムな32文字以上の秘密鍵
 *
 * 初回のみ installNavlogSyncTrigger() を手動実行して権限を許可。
 * 以後5分ごとに、Driveの指定フォルダ内にある「確定」NAV LOGだけを同期する。
 */
const OBIFRE_NAVLOG_SYNC = {
  API_URL: 'https://obifre.and-otterslab.com/api/navlog.php',
  FOLDER_ID: PropertiesService.getScriptProperties().getProperty('OBIFRE_NAVLOG_FOLDER_ID') || 'SET_OBIFRE_NAVLOG_FOLDER_ID',
  SHEET_NAME: 'NAVLOGVer.2.1',
  INFO_SHEET: '訓練計画情報',
  HANDLER: 'syncConfirmedNavlogs'
};

function installNavlogSyncTrigger() {
  ScriptApp.getProjectTriggers()
    .filter(t => t.getHandlerFunction() === OBIFRE_NAVLOG_SYNC.HANDLER)
    .forEach(t => ScriptApp.deleteTrigger(t));
  ScriptApp.newTrigger(OBIFRE_NAVLOG_SYNC.HANDLER).timeBased().everyMinutes(5).create();
  Logger.log('NAV LOG同期トリガーを5分間隔で設定しました。');
}

function syncConfirmedNavlogs() {
  const lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try {
  const secret = PropertiesService.getScriptProperties().getProperty('OBIFRE_NAVLOG_SYNC_SECRET');
  if (!secret || secret.length < 32) throw new Error('OBIFRE_NAVLOG_SYNC_SECRET が未設定です。');
  const catalog = getCatalog();
  const allPoints = [...catalog.airports, ...catalog.points];
  // makeCopy(name) keeps copies beside the source template. Also scan the
  // explicit shared folder used by the existing testSharedNavlogs() helper.
  const folderIds = new Set([OBIFRE_NAVLOG_SYNC.FOLDER_ID]);
  const parents = DriveApp.getFileById(CONFIG.SPREADSHEET_ID).getParents();
  while (parents.hasNext()) folderIds.add(parents.next().getId());
  const filesById = new Map();
  for (const folderId of folderIds) {
    const files = DriveApp.getFolderById(folderId).getFilesByType(MimeType.GOOGLE_SHEETS);
    while (files.hasNext()) {
      const file = files.next();
      filesById.set(file.getId(), file);
    }
  }
  const plans = [];
  const fileWarnings = [...(catalog.warnings || [])];
  const activeSourceIds = [];
  for (const file of filesById.values()) {
    const ss = SpreadsheetApp.openById(file.getId());
    const nav = ss.getSheetByName(OBIFRE_NAVLOG_SYNC.SHEET_NAME);
    if (!nav) continue;
    // Keep every NAV LOG copy in the active set, including legacy copies that
    // have not received the metadata sheet yet. Never mislabel those as deleted.
    activeSourceIds.push(file.getId());
    const info = ss.getSheetByName(OBIFRE_NAVLOG_SYNC.INFO_SHEET);
    if (!info) {
      fileWarnings.push(file.getName() + ': 訓練計画情報シートがありません');
      plans.push({source_id: file.getId(), status: '作成中'});
      continue;
    }
    const meta = info.getRange('B2:B8').getDisplayValues().flat();
    const planStatus = String(meta[5] || '').trim() || '作成中';
    if (planStatus !== '確定') {
      // If a previously confirmed plan is cancelled or reopened, reflect that
      // status so FLIGHT no longer treats the old copy as a confirmed plan.
      plans.push({source_id: file.getId(), status: ['取消', '作成中'].includes(planStatus) ? planStatus : '作成中'});
      continue;
    }
    let legs;
    try {
      legs = readConfirmedNavlogLegs_(nav, allPoints);
    } catch (error) {
      fileWarnings.push(file.getName() + ': ' + String(error.message || error));
      console.warn('NAV LOGをスキップ: ' + file.getName() + ' / ' + String(error.message || error));
      plans.push({source_id: file.getId(), status: '作成中'});
      continue;
    }
    if (!legs.length) {
      fileWarnings.push(file.getName() + ': NAV LOGの区間がありません');
      plans.push({source_id: file.getId(), status: '作成中'});
      continue;
    }
    const date = normalizeNavlogDate_(meta[0]);
    const start = normalizeNavlogTime_(meta[4]);
    const end = normalizeNavlogTime_(meta[6]);
    if (!date || !start || !end || end <= start || !meta[3] || !meta[2]) {
      console.warn('必須情報不足のためスキップ: ' + file.getName());
      fileWarnings.push(file.getName() + ': 訓練日・班・記入者・機体・開始/終了時刻を確認してください');
      plans.push({source_id: file.getId(), status: '作成中'});
      continue;
    }
    plans.push({
      source_id: file.getId(),
      source_name: file.getName(),
      training_date: date,
      team: String(meta[1] || ''),
      author: String(meta[2]),
      aircraft: String(meta[3]),
      start_time: start,
      end_time: end,
      status: '確定',
      total_ete: legs[legs.length - 1].cumulativeEte,
      legs: legs,
      warnings: [...(catalog.warnings || []), ...fileWarnings],
      source_updated_at: Utilities.formatDate(file.getLastUpdated(), 'UTC', 'yyyy-MM-dd HH:mm:ss')
    });
  }
  const payload = JSON.stringify({plans: plans, warnings: fileWarnings.slice(0, 50), active_source_ids: activeSourceIds});
  const signature = bytesToHex_(Utilities.computeHmacSha256Signature(payload, secret));
  const response = UrlFetchApp.fetch(OBIFRE_NAVLOG_SYNC.API_URL, {
    method: 'post',
    contentType: 'application/json',
    payload: payload,
    headers: {'X-Obifre-Signature': signature},
    muteHttpExceptions: true
  });
  const code = response.getResponseCode();
  if (code < 200 || code >= 300) {
    throw new Error('ConoHa同期失敗 HTTP ' + code + ': ' + response.getContentText().slice(0, 300));
  }
  const result = JSON.parse(response.getContentText());
  console.log('NAV LOG同期完了: ' + result.received + '件 / スキップ: ' + fileWarnings.length + '件');
  return result;
  } finally {
    lock.releaseLock();
  }
}
function readConfirmedNavlogLegs_(nav, allPoints) {
  const rows = [6, 10, 14, 18, 22, 26];
  const data = nav.getRange('A1:AB29').getDisplayValues();
  const locate = name => {
    const key = normalizeNavlogName_(name);
    const matches = allPoints.filter(p =>
      normalizeNavlogName_(p.name) === key || (p.code && normalizeNavlogName_(p.code) === key)
    );
    if (!matches.length) throw new Error('地点座標が見つかりません: ' + name);
    if (matches.some(p => p.lat !== matches[0].lat || p.lon !== matches[0].lon)) {
      throw new Error('地点座標が一意ではありません: ' + name);
    }
    return {name: matches[0].name, lat: matches[0].lat, lon: matches[0].lon};
  };
  const legs = [];
  for (const row of rows) {
    const v = data[row - 1];
    if (!v[0] || v[0] === 'NONE') continue;
    const ete = String(v[19] || '').split('/').map(x => x.trim());
    if (ete.length !== 2 || ete.some(x => !x || !Number.isFinite(Number(x)))) {
      throw new Error('ETE取得エラー: ' + row + '行目 / ' + nav.getParent().getName());
    }
    const details = data.slice(row, row + 2).map(d => ({
      point: d[4],
      marker: d[5],
      altitudeRaw: normalizeNavlogNumber_(d[6]),
      ete: parseNavlogEte_(d[19])
    }));
    legs.push({
      phase: v[0],
      from: locate(v[3]),
      to: locate(v[4]),
      altitudeRaw: normalizeNavlogNumber_(v[6]),
      ete: Number(ete[0]),
      cumulativeEte: Number(ete[1]),
      details: details
    });
  }
  return legs;
}

function normalizeNavlogNumber_(value) {
  const s = String(value || '').replace(/,/g, '').replace(/\s*(?:ft|NM|min)$/i, '').trim();
  return s && Number.isFinite(Number(s)) ? String(Number(s)) : '';
}

function parseNavlogEte_(value) {
  const first = String(value || '').split('/')[0].replace(/,/g, '').trim();
  return first && Number.isFinite(Number(first)) ? Number(first) : null;
}

function normalizeNavlogName_(value) {
  return String(value || '').normalize('NFKC').replace(/\s+/g, '').toLowerCase();
}

function normalizeNavlogDate_(value) {
  const s = String(value || '').trim().replace(/[.年]/g, '/').replace(/月/g, '/').replace(/日/g, '');
  const m = s.match(/^(\d{4})\/(\d{1,2})\/(\d{1,2})$/);
  if (!m) return '';
  return m[1] + '-' + m[2].padStart(2, '0') + '-' + m[3].padStart(2, '0');
}

function normalizeNavlogTime_(value) {
  const m = String(value || '').trim().match(/^(\d{1,2}):(\d{2})$/);
  return m ? m[1].padStart(2, '0') + ':' + m[2] : '';
}

function bytesToHex_(bytes) {
  return bytes.map(b => (b < 0 ? b + 256 : b).toString(16).padStart(2, '0')).join('');
}
