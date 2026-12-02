/**
 * NAVLOGVer.2.1 → ConoHa MySQL sender
 * Compatible with the existing NavlogSync.gs helpers:
 *   SYNC_CONFIG, readSyncNavlog_(), collectSharedNavlogs_()
 *
 * Script Properties:
 *   OBIFRE_NAVLOG_SYNC_SECRET = same random secret as private ConoHa config
 *
 * Keep writes_enabled=false until this sender and the secret are configured.
 */
const CONOHA_NAVLOG_SYNC_URL_ = 'https://obifre.and-otterslab.com/api/navlog.php';

function syncNavlogsToConoha() {
  const lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    const secret = PropertiesService.getScriptProperties()
      .getProperty('OBIFRE_NAVLOG_SYNC_SECRET');
    if (!secret || secret.length < 32) {
      throw new Error('スクリプトプロパティ OBIFRE_NAVLOG_SYNC_SECRET（32文字以上）が未設定です');
    }

    const folder = DriveApp.getFolderById(SYNC_CONFIG.FOLDER_ID);
    const files = folder.getFilesByType(MimeType.GOOGLE_SHEETS);
    const plans = [];
    const warnings = [];
    const activeSourceIds = [];

    while (files.hasNext()) {
      const file = files.next();
      try {
        const ss = SpreadsheetApp.openById(file.getId());
        const nav = ss.getSheetByName(SYNC_CONFIG.NAVLOG_SHEET);
        if (!nav) continue;

        // Include every NAVLOG spreadsheet in the active set, regardless of status.
        activeSourceIds.push(file.getId());

        const info = ss.getSheetByName(SYNC_CONFIG.INFO_SHEET);
        if (!info) {
          warnings.push(file.getName() + ': 訓練計画情報シートがありません');
          plans.push({source_id: file.getId(), status: '作成中'});
          continue;
        }

        const status = String(info.getRange('B7').getDisplayValue() || '').trim();
        if (status !== '確定') {
          plans.push({
            source_id: file.getId(),
            status: status === '取消' ? '取消' : '作成中'
          });
          continue;
        }

        const p = readSyncNavlog_(ss);
        const date = conohaNormalizeDate_(p.date);
        const start = conohaNormalizeTime_(p.start);
        const end = conohaNormalizeTime_(p.end);

        if (!date || !start || !end || end <= start ||
            !String(p.sourceName || '').trim() ||
            !String(p.team || '').trim() ||
            !String(p.author || '').trim() ||
            !String(p.aircraft || '').trim() ||
            !Array.isArray(p.legs) || p.legs.length < 1 || p.legs.length > 6) {
          warnings.push(file.getName() + ': 訓練日・班・記入者・機体・時刻・経路を確認してください');
          plans.push({source_id: file.getId(), status: '作成中'});
          continue;
        }

        plans.push({
          source_id: String(p.sourceId),
          source_name: String(p.sourceName),
          training_date: date,
          team: String(p.team),
          author: String(p.author),
          aircraft: String(p.aircraft),
          start_time: start,
          end_time: end,
          status: '確定',
          total_ete: p.totalEte === '' ? null : p.totalEte,
          legs: p.legs,
          warnings: Array.isArray(p.warnings) ? p.warnings : [],
          source_updated_at: Utilities.formatDate(file.getLastUpdated(), 'UTC', 'yyyy-MM-dd HH:mm:ss')
        });
      } catch (err) {
        warnings.push(file.getName() + ': ' + String(err && err.message || err));
        plans.push({source_id: file.getId(), status: '作成中'});
      }
    }

    const payload = JSON.stringify({
      plans: plans,
      warnings: warnings.slice(0, 50),
      active_source_ids: activeSourceIds
    });
    const signature = conohaHmacHex_(payload, secret);
    const response = UrlFetchApp.fetch(CONOHA_NAVLOG_SYNC_URL_, {
      method: 'post',
      contentType: 'application/json',
      payload: payload,
      headers: {'X-Obifre-Signature': signature},
      muteHttpExceptions: true
    });

    const code = response.getResponseCode();
    const body = response.getContentText();
    if (code < 200 || code >= 300) {
      throw new Error('ConoHa同期失敗 HTTP ' + code + ': ' + body.slice(0, 500));
    }
    const result = JSON.parse(body);
    console.log('ConoHa NAV LOG同期成功: ' + JSON.stringify({
      received: result.received,
      active: activeSourceIds.length,
      warnings: warnings.length
    }));
    return result;
  } finally {
    lock.releaseLock();
  }
}

function installConohaNavlogTrigger() {
  ScriptApp.getProjectTriggers()
    .filter(t => t.getHandlerFunction() === 'syncNavlogsToConoha')
    .forEach(t => ScriptApp.deleteTrigger(t));
  ScriptApp.newTrigger('syncNavlogsToConoha').timeBased().everyMinutes(5).create();
  console.log('ConoHa NAV LOG同期を5分間隔に設定しました');
}

function conohaNormalizeDate_(value) {
  const s = String(value || '').trim()
    .replace(/[.年]/g, '/').replace(/月/g, '/').replace(/日/g, '');
  const m = s.match(/^(\d{4})\/(\d{1,2})\/(\d{1,2})$/);
  if (!m) return '';
  const y = Number(m[1]), mo = Number(m[2]), d = Number(m[3]);
  const date = new Date(Date.UTC(y, mo - 1, d));
  if (date.getUTCFullYear() !== y || date.getUTCMonth() !== mo - 1 || date.getUTCDate() !== d) return '';
  return m[1] + '-' + m[2].padStart(2, '0') + '-' + m[3].padStart(2, '0');
}

function conohaNormalizeTime_(value) {
  const m = String(value || '').trim().match(/^(\d{1,2}):(\d{2})$/);
  if (!m || Number(m[1]) > 23 || Number(m[2]) > 59) return '';
  return m[1].padStart(2, '0') + ':' + m[2];
}

function conohaHmacHex_(text, secret) {
  return Utilities.computeHmacSha256Signature(text, secret)
    .map(b => (b < 0 ? b + 256 : b).toString(16).padStart(2, '0'))
    .join('');
}
