/** FLIGHT PLANNING ASSISTANT — Code.gs
 * NAVLOG生成・地点取得・訓練計画連携の準備
 */

// ============================================================
// 1. 設定・Webアプリ
// ============================================================

/** FLIGHT PLANNING ASSISTANT / Phase 1
* この段階では NAVLOGVer.2.1 に書き込みません。
* 既存数式を保護し、地点候補の読み取りとルートUIを提供します。
*/
const CONFIG = {
  SPREADSHEET_ID: PropertiesService.getScriptProperties().getProperty('OBIFRE_SPREADSHEET_ID') || 'SET_OBIFRE_SPREADSHEET_ID',
  AIRPORT_SHEETS: ['空港情報'],
  POINT_SHEETS: ['CheckPoint情報', '地名情報', 'Vrep情報', 'VORDME'],
  // 列見出しが自動検出できない場合、シート別に0始まりの列番号を指定する。
  // 例：'空港情報': {name:0, code:1, lat:2, lon:3}
  COLUMN_OVERRIDES: {}
};

function doGet() {
  return HtmlService.createHtmlOutputFromFile('index')
    .setTitle('FLIGHT PLANNING ASSISTANT')
    .setXFrameOptionsMode(HtmlService.XFrameOptionsMode.ALLOWALL);
}


// ============================================================
// 2. 地点カタログ・座標処理
// ============================================================

function getCatalog() {
  const ss = SpreadsheetApp.openById(CONFIG.SPREADSHEET_ID);
  const result = { airports: [], points: [], warnings: [] };
  const specs = [['空港情報', 'airport', 0, 1, 4, 5], ['CheckPoint情報', 'point', 0, 1, 3, 4], ['地名情報', 'point', 0, 1, 3, 4], ['Vrep情報', 'point', 0, 1, 3, 4], ['VORDME', 'point', 0, 1, 3, 4]];
  specs.forEach(([name, type, nameCol, coordCol, latCol, lonCol]) => {
    const sh = ss.getSheetByName(name);
    if (!sh) {
      result.warnings.push(name + ' が見つかりません');
      return;
    }
    const rows = sh.getDataRange().getDisplayValues();
    rows.slice(2).forEach((r, i) => {
      const nameValue = String(r[nameCol] || '').trim();
      if (!nameValue)
        return;
      let lat = coord_(r[latCol]), lon = coord_(r[lonCol]);
      // Excel由来の緯度経度の式が正常に動いていない場合はB列のDMSを使用
      const raw = String(r[coordCol] || '');
      if ((!Number.isFinite(lat) || !Number.isFinite(lon) || Math.abs(lat) > 90 || Math.abs(lon) > 180) && raw) {
        const m = raw.match(/(\d+[^NSEW南北東西]*[NS南北])\s*(\d+[^NSEW南北東西]*[EW東西])/i);
        if (m) {
          lat = coord_(m[1]);
          lon = coord_(m[2]);
        }
      }
      if (!Number.isFinite(lat) || !Number.isFinite(lon) || Math.abs(lat) > 90 || Math.abs(lon) > 180)
        return;
      const item = { id: name + ':' + (i + 3), name: nameValue, code: type === 'airport' ? nameValue : '', lat, lon, source: name };
      (type === 'airport' ? result.airports : result.points).push(item);
    });
  });
  result.airports = unique_(result.airports);
  result.points = unique_(result.points);
  return result;
}

function unique_(list) { const seen = new Set(); return list.filter(p => { const key = p.code || p.name; if (seen.has(key))
  return false; seen.add(key); return true; }); }

function readPoints_(ss, name, out, warnings) {
  const sh = ss.getSheetByName(name);
  if (!sh) {
    warnings.push('シートがありません: ' + name);
    return;
  }
  const data = sh.getDataRange().getDisplayValues();
  if (!data.length)
    return;
  const override = CONFIG.COLUMN_OVERRIDES[name];
  let mapping = override, header = 0;
  if (!mapping) {
    for (let i = 0; i < Math.min(8, data.length); i++) {
      const cells = data[i].map(x => String(x).toLowerCase().replace(/[\s\u3000_()（）]/g, ''));
      const find = regex => cells.findIndex(v => regex.test(v));
      const lat = find(/^(緯度|latitude|lat|北緯)/), lon = find(/^(経度|longitude|lon|lng|東経)/);
      const nm = find(/(地点名|空港名|名称|地名|name|checkpoint|point)/);
      const code = find(/(icao|空港コード|地点コード|識別符号|code)/);
      if (lat >= 0 && lon >= 0 && (nm >= 0 || code >= 0)) {
        mapping = { name: nm, code, lat, lon };
        header = i;
        break;
      }
    }
  }
  if (!mapping) {
    warnings.push(name + '：緯度・経度の列を特定できません。Code.gs の COLUMN_OVERRIDES に列番号を設定してください。');
    return;
  }
  for (let r = header + 1; r < data.length; r++) {
    const row = data[r];
    const nm = mapping.name >= 0 ? String(row[mapping.name] || '').trim() : '';
    const code = mapping.code >= 0 ? String(row[mapping.code] || '').trim() : '';
    const lat = coord_(row[mapping.lat]), lon = coord_(row[mapping.lon]);
    if (!nm && !code)
      continue;
    if (!Number.isFinite(lat) || !Number.isFinite(lon) || Math.abs(lat) > 90 || Math.abs(lon) > 180)
      continue;
    out.push({ id: name + ':' + (r + 1), name: nm || code, code, lat, lon, source: name });
  }
  if (!out.some(p => p.source === name))
    warnings.push(name + '：有効な地点座標が取得できませんでした。');
}

function coord_(value) {
  if (typeof value === 'number')
    return value;
  const s = String(value || '').trim().replace(/,/g, '');
  if (!s)
    return NaN;
  // 度分秒 (例: 42°44′30″ / 42 44 30) に対応。小数の度も可。
  const sign = /[SW南西]/i.test(s) ? -1 : 1;
  const nums = s.match(/\d+(?:\.\d+)?/g);
  if (!nums)
    return NaN;
  if (nums.length >= 2)
    return sign * (+nums[0] + (+nums[1]) / 60 + (+(nums[2] || 0)) / 3600);
  return sign * Number(nums[0]);
}


// ============================================================
// 3. NAVLOG生成・PDF出力
// ============================================================

/** 既存NAV LOGにルートを入力して計算。元ファイルは変更しない。最大5区間。 */
function generateNavLog(route) {
  if (!Array.isArray(route) || route.length < 2 || route.length > 6)
    throw new Error('現在は出発・目的を含めて2～6地点（最大5区間）に対応しています。');
  const catalog = getCatalog(), all = [...catalog.airports, ...catalog.points];
  const chosen = route.map(id => all.find(p => p.id === id));
  if (chosen.some(x => !x))
    throw new Error('地点一覧にない地点が含まれています。再読み込みしてください。');
  if (!catalog.airports.some(p => p.id === chosen[0].id) || !catalog.airports.some(p => p.id === chosen[chosen.length - 1].id))
    throw new Error('出発地と目的地は空港を指定してください。');
  if (new Set(route).size !== route.length)
    throw new Error('同じ地点が重複しています。');
  const source = DriveApp.getFileById(CONFIG.SPREADSHEET_ID);
  const copy = source.makeCopy('NAVLOG_' + Utilities.formatDate(new Date(), Session.getScriptTimeZone(), 'yyyyMMdd_HHmmss'));
  try {
    const ss = SpreadsheetApp.openById(copy.getId()), sh = ss.getSheetByName('NAVLOGVer.2.1');
    if (!sh)
      throw new Error('NAVLOGVer.2.1 が見つかりません');
    // Each generated copy receives its own metadata sheet automatically.
    // This avoids requiring a one-time manual setup on the source template.
    ensureTrainingInfoSheet_(ss);
    const rows = [6, 10, 14, 18, 22];
    // 先に飛行段階を設定（TOのプルダウン候補が段階に依存する可能性がある）
    rows.forEach((r, i) => sh.getRange('A' + r).setValue(i >= chosen.length - 1 ? 'NONE' : i === 0 ? 'DEPARTURE' : i === chosen.length - 2 ? 'APPROACH' : 'CRUISE'));
    sh.getRange('A26').setValue('NONE');
    SpreadsheetApp.flush();
    // CheckPoint情報だけにある地点を、計算用コピーの地名情報へ追加する。
    // NAV LOGのVLOOKUPは地名情報を参照するため、入力規則の解除だけでは不十分。
    syncCheckPoints_(ss, chosen.slice(1, -1));
    SpreadsheetApp.flush();
    // 入力規則の候補文字列と照合。空港コードだけでなく日本語名称も試す。
    writeValidated_(sh.getRange('D6'), chosen[0]);
    rows.forEach((r, i) => {
      const cell = sh.getRange('E' + r);
      if (i < chosen.length - 1)
        writeValidated_(cell, chosen[i + 1], ss);
      else
        cell.clearContent();
    });
    sh.getRange('E26').clearContent();
    SpreadsheetApp.flush();
    const result = { url: ss.getUrl(), id: ss.getId(), route: chosen.map(p => p.code || p.name), warning: '高度・風・温度・燃料等はテンプレートの既存値です。計算値を飛行に使う前に必ず確認してください。' };
    // スプシ計算を反映してから、NAV LOGシートのみPDF化する
    try {
      Utilities.sleep(1200);
      const pdf = exportNavLogPdf_(ss, sh);
      result.pdfUrl = pdf.getUrl();
      result.pdfName = pdf.getName();
    }
    catch (pdfError) {
      // PDF変換だけ失敗した場合も、生成済みスプシは残す
      result.pdfError = String(pdfError.message || pdfError);
    }
    return result;
  }
  catch (e) {
    copy.setTrashed(true);
    throw e;
  }
}

/** CheckPoint情報の地点を計算用コピーの地名情報に登録する（元ファイルは不変更）。
* NAV LOGの通常区間は地名情報の座標を参照するため、地点名だけ追加しても不可。
*/
function syncCheckPoints_(ss, waypoints) {
  const cp = ss.getSheetByName('CheckPoint情報');
  const names = ss.getSheetByName('地名情報');
  if (!cp || !names)
    throw new Error('CheckPoint情報または地名情報シートがありません。');
  const cpData = cp.getRange(3, 1, Math.max(1, cp.getLastRow() - 2), 5).getValues();
  const cpByName = new Map(cpData.filter(r => r[0]).map(r => [String(r[0]).trim(), r]));
  const namesData = names.getRange(3, 1, Math.max(1, names.getLastRow() - 2), 1).getDisplayValues().flat();
  const existing = new Set(namesData.map(x => String(x).trim()).filter(Boolean));
  let next = 3 + namesData.reduce((last, v, i) => String(v).trim() ? i + 1 : last, 0);
  for (const point of waypoints) {
    if (point.source !== 'CheckPoint情報' || existing.has(point.name))
      continue;
    const r = cpByName.get(point.name);
    if (!r)
      throw new Error('CheckPoint情報に地点「' + point.name + '」が見つかりません。');
    if (next > 1000)
      throw new Error('地名情報の参照範囲(A3:A1000)が満杯です。');
    if (next > names.getMaxRows())
      names.insertRowsAfter(names.getMaxRows(), next - names.getMaxRows());
    // A:名称 B:緯度経度の原文 C:説明 D:緯度 E:経度
    if (!isFinite(Number(r[3])) || !isFinite(Number(r[4])))
      throw new Error('CheckPoint情報の「' + point.name + '」に有効な緯度経度がありません。');
    names.getRange(next, 1, 1, 5).setValues([[r[0], r[1], r[2], Number(r[3]), Number(r[4])]]);
    // 補助計算列F以降の式も直前の登録地点を参考に複製する。
    if (next > 3 && names.getLastColumn() >= 6) {
      const width = names.getLastColumn() - 5;
      names.getRange(next - 1, 6, 1, width).copyTo(names.getRange(next, 6, 1, width), SpreadsheetApp.CopyPasteType.PASTE_FORMULA, false);
    }
    existing.add(point.name);
    next++;
  }
}

/** 候補に存在する値だけ書き込む。入力規則を解除しない。 */
function writeValidated_(cell, point, ss) {
  const candidates = [point.name, point.code].filter(Boolean).map(x => String(x).trim());
  const rule = cell.getDataValidation();
  if (!rule) {
    cell.setValue(candidates[0]);
    return;
  }
  const type = rule.getCriteriaType();
  const args = rule.getCriteriaValues();
  let options = [];
  if (type === SpreadsheetApp.DataValidationCriteria.VALUE_IN_RANGE) {
    options = args[0].getDisplayValues().flat().map(v => String(v).trim()).filter(Boolean);
  }
  else if (type === SpreadsheetApp.DataValidationCriteria.VALUE_IN_LIST) {
    options = args[0].map(v => String(v).trim());
  }
  else {
    throw new Error(cell.getA1Notation() + ' の入力規則がリスト形式ではありません。');
  }
  const value = candidates.find(v => options.includes(v));
  if (!value) {
    // 地名情報に追加済みのCheckPointは、計算用コピーの当該セルだけに許可する。
    // 既存のプルダウン候補や元ファイルの入力規則は変更しない。
    if (ss && point.source === 'CheckPoint情報' &&
      ss.getSheetByName('地名情報').getRange('A3:A1000').getDisplayValues().flat().includes(point.name)) {
      const allowed = [...new Set([...options, point.name])];
      cell.setDataValidation(SpreadsheetApp.newDataValidation().requireValueInList(allowed, true).setAllowInvalid(false).build());
      cell.setValue(point.name);
      return;
    }
    throw new Error(cell.getA1Notation() + ' のプルダウンに「' + candidates.join(' / ') + '」がありません。候補例: ' + options.slice(0, 12).join('、') + '。地点名の対応付けが必要です。');
  }
  cell.setValue(value);
}

/** NAVLOGVer.2.1 のみをPDF出力し、Googleドライブに保存する。 */
function exportNavLogPdf_(ss, sheet) {
  const base = 'https://docs.google.com/spreadsheets/d/' + encodeURIComponent(ss.getId()) + '/export';
  const params = { format: 'pdf', gid: sheet.getSheetId(), size: 'A3', portrait: 'false', fitw: 'true',
    gridlines: 'false', sheetnames: 'false', printtitle: 'false', pagenumbers: 'false',
    fzr: 'false', top_margin: '0.25', bottom_margin: '0.25', left_margin: '0.25', right_margin: '0.25' };
  const query = Object.keys(params).map(k => encodeURIComponent(k) + '=' + encodeURIComponent(params[k])).join('&');
  const response = UrlFetchApp.fetch(base + '?' + query, {
    headers: { Authorization: 'Bearer ' + ScriptApp.getOAuthToken() },
    muteHttpExceptions: true
  });
  if (response.getResponseCode() !== 200) {
    throw new Error('PDF変換に失敗しました（HTTP ' + response.getResponseCode() + '）。' + response.getContentText().slice(0, 200));
  }
  const blob = response.getBlob().setName(ss.getName() + '.pdf');
  const file = DriveApp.createFile(blob);
  return file;
}


// ============================================================
// 4. 訓練計画情報の設定
// ============================================================

/** NAV LOGコピーに同期用の入力シートを自動作成する。既存入力は変更しない。 */
function ensureTrainingInfoSheet_(ss) {
  if (ss.getSheetByName('訓練計画情報')) return;
  const sh = ss.insertSheet('訓練計画情報');
  sh.getRange('A1:B8').setValues([
    ['項目', '入力欄'],
    ['訓練日', ''],
    ['班', ''],
    ['記入者', ''],
    ['使用機体', ''],
    ['飛行開始予定', ''],
    ['計画状態', '作成中'],
    ['訓練終了予定', '']
  ]);
  sh.getRange('A1:B1')
    .setBackground('#102b49')
    .setFontColor('#ffffff')
    .setFontWeight('bold');
  sh.getRange('B2:B8').setBackground('#eaf2ff');
  sh.getRange('B2').setNumberFormat('yyyy/mm/dd');
  sh.getRange('B6').setNumberFormat('HH:mm');
  sh.getRange('B8').setNumberFormat('HH:mm');
  sh.getRange('B7').setDataValidation(SpreadsheetApp.newDataValidation()
    .requireValueInList(['作成中', '確定', '取消'], true)
    .setAllowInvalid(false)
    .build());
  sh.setColumnWidth(1, 180);
  sh.setColumnWidth(2, 220);
  sh.setFrozenRows(1);
}

function setupTrainingInfo() {
  const ss = SpreadsheetApp.openById(CONFIG.SPREADSHEET_ID);
  if (ss.getSheetByName('訓練計画情報')) {
    Logger.log('設定済みです');
    return;
  }
  const sh = ss.insertSheet('訓練計画情報');
  sh.getRange('A1:B8').setValues([
    ['項目', '入力欄'],
    ['訓練日', ''],
    ['班', ''],
    ['記入者', ''],
    ['使用機体', ''],
    ['飛行開始予定', ''],
    ['計画状態', '作成中'],
    ['訓練終了予定', '']
  ]);
  sh.getRange('A1:B1')
    .setBackground('#102b49')
    .setFontColor('#ffffff')
    .setFontWeight('bold');
  sh.getRange('B2:B8').setBackground('#eaf2ff');
  sh.getRange('B2').setNumberFormat('yyyy/mm/dd');
  sh.getRange('B6').setNumberFormat('HH:mm');
  sh.getRange('B8').setNumberFormat('HH:mm');
  sh.getRange('B7').setDataValidation(SpreadsheetApp.newDataValidation()
    .requireValueInList(['作成中', '確定', '取消'], true)
    .setAllowInvalid(false)
    .build());
  sh.setColumnWidth(1, 180);
  sh.setColumnWidth(2, 220);
  sh.setFrozenRows(1);
  Logger.log('訓練計画情報シートを作成しました');
}


// ============================================================
// 5. 接続・読み取りテスト
// ============================================================

function testCatalog() { const c = getCatalog(); Logger.log(JSON.stringify({ airports: c.airports.slice(0, 5), points: c.points.slice(0, 5), warnings: c.warnings }, null, 2)); }

function testPdfPermission() {
  const response = UrlFetchApp.fetch('https://www.google.com', { muteHttpExceptions: true });
  Logger.log('HTTP Status: ' + response.getResponseCode());
}

function testSharedNavlogs() {
  const folder = DriveApp.getFolderById('1WU4SktPoXywHkd3yzIXkY-nLSPHAiDnZ');
  const files = folder.getFilesByType(MimeType.GOOGLE_SHEETS);
  const result = [];
  while (files.hasNext()) {
    const file = files.next();
    const ss = SpreadsheetApp.openById(file.getId());
    if (ss.getSheetByName('NAVLOGVer.2.1')) {
      result.push({
        name: file.getName(),
        id: file.getId(),
        updatedAt: file.getLastUpdated()
      });
    }
  }
  Logger.log(JSON.stringify(result, null, 2));
}

function testReadNavlog() {
  const ss = SpreadsheetApp.openById(CONFIG.SPREADSHEET_ID);
  const sh = ss.getSheetByName('NAVLOGVer.2.1');
  const range = sh.getRange('A1:AZ32');
  const values = range.getDisplayValues();
  values.forEach((row, i) => {
    const cells = row.map((v, j) => {
      if (v === '')
        return null;
      return sh.getRange(i + 1, j + 1)
        .getA1Notation() + '=' + v;
    }).filter(Boolean);
    Logger.log(cells.join(' | '));
  });
}

function testTrainingPlan() {
  const ss = SpreadsheetApp.openById(CONFIG.SPREADSHEET_ID);
  const nav = ss.getSheetByName('NAVLOGVer.2.1');
  const info = ss.getSheetByName('訓練計画情報');
  const meta = info.getRange('B2:B8')
    .getDisplayValues().flat();
  const rows = nav.getRange('A1:AB29')
    .getDisplayValues();
  const legs = [];
  for (const r of [6, 10, 14, 18, 22, 26]) {
    const v = rows[r - 1];
    if (!v[0] || v[0] === 'NONE')
      continue;
    const ete = v[19].split('/').map(x => x.trim());
    if (ete.length !== 2 ||
      ete.some(x => !x || !Number.isFinite(Number(x)))) {
      throw new Error('ETE取得エラー：' + r + '行目');
    }
    legs.push({
      phase: v[0],
      from: v[3],
      to: v[4],
      altitude: v[6],
      distance: v[17],
      ete: Number(ete[0]),
      cumulativeEte: Number(ete[1]),
      details: rows.slice(r + 1, r + 3).map(d => ({
        point: d[4],
        marker: d[5],
        altitude: d[6],
        distance: d[17],
        ete: d[19]
      }))
    });
  }
  const result = {
    sourceId: ss.getId(),
    date: meta[0],
    team: meta[1],
    author: meta[2],
    aircraft: meta[3],
    start: meta[4],
    status: meta[5],
    end: meta[6],
    totalEte: legs.length
      ? legs[legs.length - 1].cumulativeEte
      : null,
    legs: legs
  };
  Logger.log(JSON.stringify(result, null, 2));
}

/** NAVLOGの変針点と地点カタログの座標を照合するテスト。 */
function testNavlogCoordinates() {
  const ss = SpreadsheetApp.openById(CONFIG.SPREADSHEET_ID);
  const sh = ss.getSheetByName('NAVLOGVer.2.1');

  const catalog = getCatalog();
  const all = [...catalog.airports, ...catalog.points];

  const normalize = v =>
    String(v || '').normalize('NFKC')
      .replace(/\s+/g, '').toLowerCase();

  const findPoint = name => {
    const key = normalize(name);
    const matches = all.filter(p =>
      normalize(p.name) === key ||
      normalize(p.code) === key
    );

    if (!matches.length) {
      return { name, error: '座標未取得' };
    }

    const p = matches[0];
    if (matches.some(q =>
      q.lat !== p.lat || q.lon !== p.lon
    )) {
      return { name, error: '座標候補が複数あります' };
    }

    return {
      name,
      lat: p.lat,
      lon: p.lon,
      source: p.source
    };
  };

  const result = [];
  for (const r of [6, 10, 14, 18, 22, 26]) {
    const phase = sh.getRange('A' + r).getDisplayValue();
    if (!phase || phase === 'NONE') continue;

    const from = sh.getRange('D' + r).getDisplayValue();
    const to = sh.getRange('E' + r).getDisplayValue();
    result.push({
      phase,
      from: findPoint(from),
      to: findPoint(to)
    });
  }

  Logger.log(JSON.stringify(result, null, 2));
}