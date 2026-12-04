(() => {
  'use strict';
  const $ = id => document.getElementById(id);
  const node = (tag, text) => Object.assign(document.createElement(tag), {textContent: text ?? ''});
  const api = (action, query = {}, body) => Obifre.request(
    'briefing.php?' + new URLSearchParams({action, ...query}), body ? 'POST' : 'GET', body);
  const jst = value => {
    const iso = typeof value === 'string' && /^\d{4}-\d\d-\d\d /.test(value) ? value.replace(' ', 'T') + 'Z' : value;
    const date = new Date(typeof iso === 'number' && iso < 1e12 ? iso * 1000 : iso ?? NaN);
    return Number.isNaN(+date) ? '要確認' : date.toLocaleString('ja-JP', {timeZone:'Asia/Tokyo'}) + ' JST';
  };
  const required = value => value === null || value === undefined || value === '' ? '要確認' : String(value);
  const valid = point => Number.isFinite(point?.lat) && Number.isFinite(point?.lon) &&
    Math.abs(point.lat) <= 90 && Math.abs(point.lon) <= 180;
  const altitude = value => /^[+-]?\d+(?:\.\d+)?$/.test(String(value ?? '').trim()) ? Number(value) : null;
  const stations = legs => [...new Set(legs.flatMap(leg => [leg.from, leg.to]).map(point =>
    String(point?.icao || point?.name || '').toUpperCase().match(/\bRJ[A-Z]{2}\b/)?.[0]).filter(Boolean))].slice(0, 8);
  const makeMap = id => {
    if (!window.L) {
      $(id).textContent = '地図を取得できません';
      return null;
    }
    const map = L.map(id).setView([43.35,142.8],7);
    L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
      attribution:'© OpenStreetMap contributors'
    }).addTo(map);
    return {map,layer:L.layerGroup().addTo(map)};
  };
  let plan, plans, map, weather = [], sections = [], mode = 'edit', generation = 0, weatherGeneration = 0, presentIndex = 0;
  let trafficMap, trafficData, trafficBusy = false;
  const trails = new Map();
  const message = text => { $('shioriMessage').textContent = text; };
  const status = text => { $('briefStatus').textContent = text; };
  const legsOf = p => Array.isArray(p?.legs) ? p.legs : [];
  const plannedMinutes = p => {
    const legs = legsOf(p);
    const times = legs.map(leg => altitude(leg.ete));
    return times.length && times.every(time => time !== null && time > 0) ? times.reduce((a,b)=>a+b,0) : null;
  };
  const names = p => legsOf(p).flatMap((leg,index) => index ? [required(leg.to?.name)] : [required(leg.from?.name), required(leg.to?.name)]);
  const reportText = () => weather.map(item => {
    const prefix = item.station + ' ' + item.kind.toUpperCase() + ' / AviationWeather.gov';
    if (!item.ok || !item.data?.length) return prefix + '\n要確認（未取得）';
    return item.data.map(value => [
      prefix,
      required(value.rawOb || value.rawTAF),
      '発表・観測 ' + jst(value.issueTime ?? value.obsTime ?? value.reportTime),
      '取得 ' + jst(item.checked),
      ...(item.kind === 'taf' ? ['有効 ' + jst(value.validTimeFrom) + ' ～ ' + jst(value.validTimeTo)] : []),
      ...(item.kind === 'metar' ? ['風 ' + required(value.wdir) + '° / ' + required(value.wspd) + ' kt · 視程 ' + required(value.visib) + ' SM',
        '最も低いBKN/OVC ' + required((value.clouds || []).filter(c => ['BKN','OVC'].includes(c.cover) && Number.isFinite(c.base)).map(c => c.base).sort((a,b) => a-b)[0]) + ' ft AGL'] : [])
    ].join('\n')).join('\n');
  }).join('\n\n');
  const template = (key, title, text, evidence = '') => ({key,title,text,evidence,manual:false,reviewed:false});
  function generate() {
    const route = names(plan).join(' → ') || '要確認';
    const routeEvidence = legsOf(plan).map(leg =>
      required(leg.from?.name) + ' → ' + required(leg.to?.name) + ' · ' + required(altitude(leg.altitudeRaw)) + ' ft').join('\n');
    const planEvidence = '確定NAV LOG · ' + plan.training_date + ' · 同期 ' + jst(plan.synced_at);
    const currentWeather = reportText().slice(0,2400);
    const noted = $('briefNotam').value.trim();
    const snapshot = trafficData?.ok && Date.now()/1000-trafficData.checked <= 120
      ? 'FlyItalyADSB · ' + jst(trafficData.checked) + ' · エリア内の受信 ' + trafficData.data.length + '件（観測のみ）'
      : '現在の交通情報は要確認です。';
    return [
      template('purpose','訓練目的','今回の訓練目的を説明します。具体的な到達目標は要確認です。',planEvidence),
      template('plan','飛行計画','訓練日は' + plan.training_date + '、使用機体は' + required(plan.aircraft) + 'です。予定時刻は日本時間で' + required(plan.start_time?.slice(0,5)) + 'から' + required(plan.end_time?.slice(0,5)) + 'です。',planEvidence),
      template('route','経路および計画高度','計画経路は' + route + 'です。各レグの計画高度は下記のNAV LOG資料で確認します。',routeEvidence || '要確認'),
      template('weather','気象状況','METARとTAFの原文、観測・発表時刻、予報の有効期間を確認します。SIGMETと飛行予定時刻の気象は要確認です。',currentWeather || '要確認：気象資料未取得'),
      template('airport','空港情報','滑走路、標高、使用周波数は最新の公式AIPで確認します。','AIS JAPAN https://aisjapan.mlit.go.jp/'),
      template('traffic','航空交通状況','観測できた交通の範囲を確認します。計画時刻の状況は要確認です。',snapshot),
      template('approach','公示進入経路・空域','進入方式、空域、公示経路は最新の公式チャートで確認します。','AIS JAPAN https://aisjapan.mlit.go.jp/'),
      template('notam','NOTAM',noted ? '確認したNOTAMを原文と有効期間に照らして説明します。' : '関連するNOTAMは要確認です。',noted.slice(0,2400) || 'AIS JAPAN https://aisjapan.mlit.go.jp/'),
      template('fuel','機体性能・燃料計画','当日の機体条件に基づく性能と燃料計画は要確認です。'),
      template('contingency','不測事態への対応','想定する不測事態と対応方針を確認します。具体的な対応は要確認です。'),
      template('notes','注意事項','当日の注意事項と班内の確認事項を共有します。具体的な内容は要確認です。'),
      template('final','最終確認事項','未確認の資料と確認担当を整理します。正式なブリーフィング前に公式情報を確認します。')
    ];
  }
  function drawRoute() {
    map ??= makeMap('briefMap');
    map?.layer.clearLayers();
    const legs = legsOf(plan);
    const bounds = [];
    const intervals = [];
    let distance = 0;
    legs.forEach(leg => {
      if (!valid(leg.from) || !valid(leg.to)) return;
      const a = [leg.from.lat,leg.from.lon], b = [leg.to.lat,leg.to.lon];
      const length = map ? map.map.distance(a,b)/1852 : null;
      if (length === null) return;
      const line = L.polyline([a,b], {color:'#ffd539',weight:4}).addTo(map.layer);
      const label = required(leg.from.name) + ' → ' + required(leg.to.name);
      line.bindTooltip(node('span',label));
      bounds.push(a,b);
      intervals.push({line,label,start:distance,end:distance + length,alt:altitude(leg.altitudeRaw)});
      distance += length;
    });
    if (bounds.length) {
      map.map.invalidateSize();
      map.map.fitBounds(bounds,{padding:[24,24],maxZoom:11});
    }
    $('briefDistance').textContent = distance
      ? (intervals.length === legs.length ? '' : '部分 ') + distance.toFixed(1) + ' NM'
      : '要確認';
    const root = $('briefProfile');
    root.replaceChildren();
    const known = intervals.filter(item => item.alt !== null);
    if (!known.length || !distance) {
      root.textContent = '計画座標・高度が不足しています（要確認）';
      return;
    }
    const lo = Math.min(0,...known.map(item => item.alt));
    const hi = Math.max(1000,...known.map(item => item.alt));
    const svg = (name, attrs) => {
      const el = document.createElementNS('http://www.w3.org/2000/svg',name);
      Object.entries(attrs).forEach(([key,value]) => el.setAttribute(key,value));
      return el;
    };
    const plot = svg('svg',{viewBox:'0 0 420 150',class:'brief-profile',role:'group','aria-label':'レグ別計画高度'});
    const x = d => 48 + 356*d/distance;
    const y = ft => 118 - 92*(ft-lo)/(hi-lo);
    for (const ft of new Set([lo,Math.round((lo+hi)/2),hi])) {
      plot.append(svg('line',{x1:48,x2:404,y1:y(ft),y2:y(ft),stroke:'#7290b5'}));
      const t=svg('text',{x:3,y:y(ft)+4,fill:'#fff','font-size':11}); t.textContent=ft+' ft'; plot.append(t);
    }
    for (const item of known) {
      const line=svg('line',{x1:x(item.start),x2:x(item.end),y1:y(item.alt),y2:y(item.alt),stroke:'#ffd539','stroke-width':7,tabindex:0,'aria-label':item.label+' '+item.alt+' ft'});
      const select = () => { item.line.openTooltip(); map.map.panInsideBounds(item.line.getBounds()); };
      line.addEventListener('focus',select);
      line.addEventListener('click',select);
      item.line.on('click',()=>line.focus());
      plot.append(line);
    }
    const total=svg('text',{x:48,y:142,fill:'#fff','font-size':12});
    total.textContent=(intervals.length === legs.length ? '計画経路 ' : '座標取得済み区間のみ ') + distance.toFixed(1) + ' NM';
    plot.append(total); root.append(plot);
  }
  async function loadWeather() {
    if (!plan) return;
    const my = ++weatherGeneration;
    const targets = stations(legsOf(plan));
    weather = [];
    $('briefWeatherData').textContent = '気象資料を取得中…';
    if (!targets.length) {
      $('briefWeatherData').textContent = '経路上のICAO空港コードを確認できません';
      message('経路上のICAO空港コードを確認できませんでした。公式資料で確認してくださいね。');
      return;
    }
    message('飛行計画に関連する気象資料を確認しています。');
    const queue = targets.flatMap(station => ['metar','taf'].map(kind => ({station,kind})));
    const results = [];
    for (let i=0;i<queue.length;i+=2) {
      results.push(...await Promise.all(queue.slice(i,i+2).map(async request => {
        try { return await api('weather',request); } catch { return {...request,ok:false}; }
      })));
      if (my !== weatherGeneration) return;
    }
    weather = results;
    const weatherPanel = $('briefWeatherData');
    weatherPanel.replaceChildren();
    for (const station of targets) {
      const group = node('article');
      group.className = 'brief-weather-station';
      group.append(node('strong', station));
      for (const report of results.filter(item => item.station === station)) {
        const raw = report.data?.[0];
        const text = raw?.rawOb || raw?.rawTAF;
        const line = node('p', text || report.kind.toUpperCase() + ' · 未取得');
        if (text) line.title = text;
        group.append(line);
      }
      weatherPanel.append(group);
    }
    const details = node('details');
    details.append(node('summary','原文・発表時刻・出典'),node('pre',reportText()));
    weatherPanel.append(details);
    const missing = results.some(item => !item.ok || !item.data?.length);
    message(missing ? '取得できていない気象資料があります。公式資料で確認してくださいね。'
      : 'METARとTAFを取得しました。飛行予定時刻への適用と未確認の資料を一緒に確認しましょう。');
  }
  let plansLoaded = false;
  async function loadPlans() {
    const button = $('briefReload');
    if(button.disabled)return;
    button.disabled = true;
    status('確定済みNAV LOGを取得中…');
    try {
      let response;
      try {
        response=await api('plans');
      } catch (error) {
        if (![404,500,502,503,504].includes(error.status)) throw error;
        try {
          const flight=await Obifre.request('flight.php');
          if(!Array.isArray(flight.navlog))throw error;
          response={plans:flight.navlog.filter(item=>item.status==='確定')};
        } catch {
          throw error;
        }
      }
      plans = response.plans ?? [];
      const selected = $('briefPlan').value;
      $('briefPlan').replaceChildren(new Option('選択してください',''), ...plans.map(p =>
        new Option([p.training_date,p.aircraft,p.team,names(p).join(' → ')].filter(Boolean).join(' / '),p.source_id)));
      $('briefPlan').value = selected || (plans.length === 1 && !plansLoaded ? plans[0].source_id : '');
      if (!selected && $('briefPlan').value) $('briefPlan').onchange();
      plansLoaded = true;
      if (!$('briefPlan').value && plan) $('briefPlan').onchange();
      status(plans.length ? plans.length + '件の確定NAV LOG' : '確定済みNAV LOGがありません');
    } catch (error) { status(error.message); } finally { button.disabled = false; }
  }
  $('briefReload').onclick = loadPlans;
  $('briefPlan').onchange = () => {
    generation++; weatherGeneration++;
    plan = plans?.find(p => p.source_id === $('briefPlan').value);
    $('briefDetails').hidden = !plan;
    $('briefSummary').textContent = '確定済みNAV LOGを選択';
    $('briefPlanMeta').textContent = '';
    $('briefMapHome').hidden = !plan;
    $('briefMapEmpty').hidden = !!plan;
    for (const id of ['briefDistance','briefDuration','briefAltitude','briefRouteNames']) $(id).textContent = '—';
    $('briefProfile').textContent = 'NAV LOGを選択すると表示されます';
    $('briefWeatherData').textContent = 'NAV LOGを選択すると表示されます';
    sections = []; weather = [];
    $('briefNotam').value = '';
    $('briefHistory').replaceChildren();
    drawScript();
    if (!plan) return;
    const points = names(plan);
    $('briefSummary').textContent = points.length > 1 ? points[0]+' → '+points.at(-1) : '確定済み NAV LOG';
    $('briefPlanMeta').textContent = [plan.training_date,plan.aircraft,plan.team,
      plan.start_time && plan.end_time ? plan.start_time.slice(0,5)+'–'+plan.end_time.slice(0,5)+' JST' : '時刻要確認']
      .filter(Boolean).join('  /  ');
    const minutes = plannedMinutes(plan);
    $('briefDuration').textContent = minutes === null ? '要確認' : minutes+' 分';
    const levels = [...new Set(legsOf(plan).map(leg=>altitude(leg.altitudeRaw)))];
    const knownLevels = levels.filter(value=>value!==null).sort((a,b)=>a-b);
    const formatLevel = value => value.toLocaleString('ja-JP');
    $('briefAltitude').textContent = !knownLevels.length ? '要確認'
      : (knownLevels.length > 1 ? formatLevel(knownLevels[0])+'–'+formatLevel(knownLevels.at(-1)) : formatLevel(knownLevels[0]))
        +' ft'+(levels.includes(null)?' / 一部未確認':'');
    const route = points.join(' → ');
    $('briefRouteNames').textContent = route || '要確認';
    $('briefRouteNames').title = route;
    drawRoute();
    loadWeather();
  };
  $('briefWeather').onclick = loadWeather;
  function drawScript() {
    const outline = $('briefOutline');
    if (sections.length) outline.replaceChildren(...sections.map((item,index) => {
      const entry=node('li',item.title);
      entry.tabIndex=0;
      entry.addEventListener('click',()=>document.getElementById('brief-script-'+index)?.scrollIntoView({block:'center'}));
      entry.addEventListener('keydown',event=>{if(event.key==='Enter')entry.click();});
      return entry;
    }));
    else outline.replaceChildren(...['飛行計画','経路および計画高度','気象状況','航空交通状況','NOTAM'].map(title=>node('li',title)));
    const root = $('briefScript');
    root.replaceChildren();
    sections.forEach((item,index) => {
      const card=node('article'); card.className='brief-card';card.id='brief-script-'+index;
      card.append(node('h3',(index+1)+'. '+item.title),node('small',(item.manual?'手動編集':'テンプレート生成')+' · '+(item.reviewed?'確認済み':'要確認')));
      if (mode === 'edit') {
        const title=node('input'); title.value=item.title; title.maxLength=70; title.setAttribute('aria-label','項目名');
        title.onchange=()=>{item.title=title.value;item.manual=true;item.reviewed=false;drawScript();};
        const input=node('textarea'); input.value=item.text; input.rows=3; input.maxLength=2800; input.setAttribute('aria-label',item.title+'の台本');
        input.onchange=()=>{item.text=input.value;item.manual=true;item.reviewed=false;};
        const controls=node('div'); controls.className='brief-actions';
        for (const [label,action,disabled] of [
          ['↑',()=>{[sections[index-1],sections[index]]=[item,sections[index-1]];},index===0],
          ['↓',()=>{[sections[index+1],sections[index]]=[item,sections[index+1]];},index===sections.length-1],
          ['再生成',()=>{if(!item.manual||confirm('この項目の手動編集を置き換えますか？'))sections[index]=generate().find(entry=>entry.key===item.key)||item;},item.key==='custom'],
          [item.reviewed?'未確認に戻す':'根拠を確認済みにする',()=>{item.reviewed=!item.reviewed;},false],
          ['削除',()=>sections.splice(index,1),false]
        ]) {
          const button=node('button',label); button.disabled=disabled;
          button.onclick=()=>{action();drawScript();}; controls.append(button);
        }
        const evidence=node('textarea'); evidence.value=item.evidence; evidence.rows=3; evidence.maxLength=2500;
        evidence.setAttribute('aria-label',item.title+'の根拠資料');
        evidence.onchange=()=>{item.evidence=evidence.value;item.manual=true;item.reviewed=false;};
        const sourceLabel=node('label','根拠資料（出典・取得時刻を含む）');
        sourceLabel.append(evidence);
        card.append(title,input,sourceLabel,controls);
      } else if (mode === 'point') {
        const list=node('ul');
        (item.text.match(/[^。！？\n]+[。！？]?/g) || []).forEach(line=>list.append(node('li',line)));
        card.append(list);
      } else card.append(node('pre',item.text));
      const sources=node('details');
      sources.append(node('summary','根拠資料'),node('pre',item.evidence||'要確認'));
      if (['route','traffic','weather'].includes(item.key)) {
        const link=node('button',item.key==='route'?'計画経路を表示':item.key==='weather'?'気象資料を表示':'TRAFFICを表示');
        link.onclick=()=>{
          if(item.key==='traffic') document.querySelector('[data-tab="traffic"]').click();
          else $(item.key==='route'?'briefMap':'briefWeatherData').scrollIntoView({block:'center'});
        };
        sources.append(link);
      }
      card.append(sources); root.append(card);
    });
  }
  $('scriptGenerate').onclick = () => {
    if (!plan || sections.length && !confirm('現在の台本を入れ替えますか？')) return;
    sections=generate(); mode='edit';drawScript();
  };
  $('scriptAdd').onclick=()=>{
    if(sections.length>=30){status('台本は30項目まで追加できます');return;}
    sections.push({...template('custom','追加項目',''),manual:true}); mode='edit'; drawScript();
  };
  $('scriptPoint').onclick=()=>{mode='point';drawScript();};
  $('scriptRead').onclick=()=>{mode='read';drawScript();};
  const edit=node('button','編集');
  edit.onclick=()=>{mode='edit';drawScript();};
  $('scriptRead').after(edit);
  $('scriptPrint').onclick=()=>{
    mode='read';drawScript();
    $('briefScript').querySelectorAll('details').forEach(detail=>detail.open=true);
    window.print();
  };
  $('briefBoardLogin').onsubmit = async event => {
    event.preventDefault();
    const form = event.currentTarget;
    const button = form.querySelector('button');
    button.disabled = true;
    try {
      await Obifre.login('board',$('briefBoardCode').value);
      form.reset();
      $('briefShareGate').open = false;
      status('チームアクセスを確認しました');
    } catch (error) { status(error.message); }
    finally { button.disabled = false; }
  };
  $('scriptSave').onclick=async ()=>{
    if(!plan||!sections.length){status('先に台本を作成してください');return;}
    const g=generation, button=$('scriptSave');
    button.disabled=true;
    try {
      await api('scripts',{plan:plan.source_id},{sections});
      if(g===generation) status('共有履歴に保存しました');
    } catch(error) { if(g===generation)status('保存できません：'+error.message); }
    finally {button.disabled=false;}
  };
  $('scriptHistory').onclick=async ()=>{
    if(!plan)return;
    const g=generation;
    try{
      const response=await api('scripts',{plan:plan.source_id});
      if(g!==generation)return;
      $('briefHistory').replaceChildren(node('h3','共有履歴'));
      for(const saved of response.scripts){
        const button=node('button',jst(saved.saved_at)+' · '+required(saved.team_snapshot));
        button.onclick=()=>{
          if(sections.length&&!confirm('編集中の台本を履歴の内容で入れ替えますか？'))return;
          sections=structuredClone(saved.payload.sections);mode='edit';drawScript();
        };
        $('briefHistory').append(button);
      }
      if(!response.scripts.length)$('briefHistory').append(node('p','保存履歴はありません'));
    }catch(error){if(g===generation)status('履歴を取得できません：'+error.message);}
  };
  const presentation=$('briefPresentation');
  function present(){
    const item=sections[presentIndex];
    if(!item)return;
    const showMap=['plan','route'].includes(item.key);
    $('presentMap').hidden=!showMap;
    $(showMap?'presentMap':'briefMapHome').append($('briefMap'));
    requestAnimationFrame(()=>map?.map.invalidateSize());
    $('presentEvidence').textContent=item.evidence||'根拠は要確認です。';
    const label=node('p',item.reviewed?'確認済み':'要確認');
    label.className='present-review';
    $('presentScript').replaceChildren(label,node('h3',item.title),node('div',item.text));
    $('presentProgress').textContent=(presentIndex+1)+' / '+sections.length;
    $('presentMeter').max=sections.length;
    $('presentMeter').value=presentIndex+1;
    $('presentSelect').value=String(presentIndex);
    $('presentPrev').disabled=presentIndex===0;
    $('presentNext').disabled=presentIndex===sections.length-1;
    $('presentScript').scrollTop=0;
    presentation.querySelector('.present-reference').scrollTop=0;
  }
  function movePresentation(index){
    if(index<0||index>=sections.length)return;
    presentIndex=index;
    present();
  }
  presentation.addEventListener('close',()=>{
    $('briefMapHome').append($('briefMap'));
    map?.map.invalidateSize();
    if(document.fullscreenElement===presentation)document.exitFullscreen().catch(()=>{});
  });
  $('scriptPresent').onclick=()=>{
    if(!sections.length)return;
    $('presentNotice').textContent='';
    $('presentSelect').replaceChildren(...sections.map((item,index)=>new Option((index+1)+'. '+item.title,String(index))));
    presentation.showModal();
    movePresentation(0);
  };
  $('presentPrev').onclick=()=>movePresentation(presentIndex-1);
  $('presentNext').onclick=()=>movePresentation(presentIndex+1);
  $('presentSelect').onchange=()=>movePresentation(Number($('presentSelect').value));
  presentation.addEventListener('keydown',event=>{
    if(event.target.closest('select')||event.altKey||event.ctrlKey||event.metaKey||event.shiftKey)return;
    if(!['ArrowLeft','ArrowRight'].includes(event.key))return;
    event.preventDefault();
    movePresentation(presentIndex+(event.key==='ArrowLeft'?-1:1));
  });
  $('presentClose').onclick=()=>presentation.close();
  $('presentFull').onclick=async()=>{
    try{
      if(document.fullscreenElement)await document.exitFullscreen();
      else await presentation.requestFullscreen();
      $('presentNotice').textContent='';
    }catch{
      $('presentNotice').textContent='ブラウザの全画面機能はこの端末で使えません。';
    }
  };
  let size=0;
  const fontSizes=['clamp(1.15rem,2.2vw,1.8rem)','clamp(1.35rem,2.65vw,2.2rem)','clamp(1.6rem,3vw,2.6rem)'];
  $('presentSize').onclick=()=>{
    size=(size+1)%fontSizes.length;
    presentation.style.setProperty('--presentation-size',fontSizes[size]);
    $('presentNotice').textContent='文字サイズ '+(size+1)+' / '+fontSizes.length;
  };
  function drawTraffic(){
    trafficMap ??= makeMap('trafficMap');
    trafficMap?.map.invalidateSize();
    trafficMap?.layer.clearLayers();
    $('trafficRows').replaceChildren();
    if(!trafficData?.ok||!trafficData.enabled)return;
    const type=$('trafficFilter').value, minimum=altitude($('trafficAltitude').value);
    const regs=new Set(trafficData.training);
    for(const a of trafficData.data){
      const registered=regs.has(String(a.r??'').toUpperCase().replace(/[-\s]/g,''));
      if(type==='training'&&!registered||type==='airline'&&(registered||!['A3','A4','A5','A6'].includes(a.category)))continue;
      const alt=altitude(a.alt_baro);
      if(minimum!==null&&(alt===null||alt<minimum))continue;
      if (Number.isFinite(a.seen_pos) && a.seen_pos > 120) continue;
      const label=required(String(a.flight ?? '').trim()||a.r||a.hex);
      const row=node('tr');
      for(const value of [label,a.t,a.alt_baro,a.gs,a.track])row.append(node('td',required(value)));
      $('trafficRows').append(row);
      const p={lat:Number(a.lat),lon:Number(a.lon)};
      if(!trafficMap||!valid(p))continue;
      const color=registered?'#ffd539':'#46b9ff';
      const trail=trails.get(a.hex);
      if(trail?.points.length>1)L.polyline(trail.points,{color,weight:2,opacity:.55}).addTo(trafficMap.layer);
      L.circleMarker([p.lat,p.lon],{radius:6,color,fillOpacity:.8}).addTo(trafficMap.layer)
        .bindTooltip(node('span',label+' · '+required(a.alt_baro)+' ft'));
    }
  }
  async function refreshTraffic(){
    if(trafficBusy)return;
    trafficBusy=true; $('trafficRefresh').disabled=true;
    try{
      trafficData=await api('traffic');
      if(trafficData.ok){
        for(const [id,trail] of trails)if(trafficData.checked-trail.at>600)trails.delete(id);
        trafficData.data.forEach(row=>{
          if(!row.hex||!valid({lat:Number(row.lat),lon:Number(row.lon)}))return;
          const trail=trails.get(row.hex)||{at:0,points:[]};
          if(trail.at===trafficData.checked)return;
          trail.at=trafficData.checked;
          trail.points.push([Number(row.lat),Number(row.lon)]);
          trail.points=trail.points.slice(-10);
          trails.set(row.hex,trail);
        });
      }
      $('trafficStatus').textContent= !trafficData.enabled ? '契約範囲を確認後、テスト環境で有効化できます。'
        : (trafficData.ok ? '取得 '+jst(trafficData.checked)+' · 半径 '+trafficData.radiusKm+' km' : '取得に失敗しました（要確認）');
    }catch(error){
      trafficData=null; $('trafficStatus').textContent=error.message;
    }finally{trafficBusy=false;$('trafficRefresh').disabled=false;drawTraffic();}
  }
  $('trafficRefresh').onclick=refreshTraffic;
  $('trafficFilter').onchange=drawTraffic;
  $('trafficAltitude').oninput=drawTraffic;
  document.querySelector('[data-tab="traffic"]').addEventListener('click',refreshTraffic);
  document.querySelector('[data-tab="briefing"]').addEventListener('click',()=>{
    if(trackerReady&&!plans)loadPlans();
    map?.map.invalidateSize();
  });
  document.addEventListener('shiori-draft',event=>{
    if(!plan){status('先に確定済みNAV LOGを選択してください');$('briefPlan').focus();return;}
    if(sections.length>=30){status('台本は30項目まで追加できます');return;}
    if(!sections.length)sections=generate();
    const entry=event.detail;
    const title=entry.action==='answer'?'公開資料のAI要約（下書き）':'関連資料（確認用）';
    const evidence=entry.sources.map(source=>[source.title,source.date,source.page?'p.'+source.page:'',source.text,source.link].filter(Boolean).join(' · ')).join('\n');
    sections.push(template('custom',title,[...entry.text].slice(0,2700).join(''),[...evidence].slice(0,2400).join('')));
    mode='edit';
    drawScript();
    status('関連資料を確認前の台本項目として追加しました');
    $('briefScript').lastElementChild?.scrollIntoView({block:'center'});
  });
  const art = document.querySelector('.shiori-art');
  const revealArt = () => { if (art.naturalWidth) art.hidden = false; };
  art.addEventListener('load',revealArt);
  if (art.complete) revealArt();
  for (const button of document.querySelectorAll('[data-jump], [data-script], [data-traffic]')) {
    button.addEventListener('click',()=>{
      if (button.hasAttribute('data-traffic')) {
        document.querySelector('[data-tab="traffic"]').click();
      } else if (!plan) {
        $('briefPlan').focus();
        status('先に確定済みNAV LOGを選択してください');
      } else if (button.dataset.jump) {
        $(button.dataset.jump).scrollIntoView({block:'center'});
      } else if (!sections.length) {
        status('先に台本を生成してください');
        $('scriptGenerate').focus();
      } else $(button.dataset.script).click();
    });
  }
  if(location.hash==='#live')document.querySelector('[data-tab="live"]').click();
  document.addEventListener('assist-ready',()=>{
    if(!$('briefing').hidden&&!plans)loadPlans();
  });
  if(trackerReady&&!$('briefing').hidden&&!plans)loadPlans();
  setInterval(()=>{if(!document.hidden&&!$('traffic').hidden)refreshTraffic();},60000);
})();
