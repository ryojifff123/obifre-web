(() => {
  'use strict';
  const sharedTabStyle = document.createElement('style');
  sharedTabStyle.textContent = `
    html body main > nav:has(> button[data-tab="briefing"]) {display:flex!important;flex-wrap:wrap!important;gap:6px!important;background:#123653!important;padding:6px 8px!important;border-radius:10px!important;box-sizing:border-box!important;}
    html body main > nav:has(> button[data-tab="briefing"]) > button[data-tab] {background:#21486b!important;color:#f4f8ff!important;border:1px solid #58789a!important;border-radius:8px!important;}
    html body main > nav:has(> button[data-tab="briefing"]) > button[data-tab].active {background:#ffda37!important;color:#132f50!important;border-color:#e6b715!important;}
  `;
  document.head.append(sharedTabStyle);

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
  let plan, plans, map, weather = [], sections = [], editorIndex = 0, weatherGeneration = 0, presentIndex = 0;
  let trafficMap, trafficData, trafficBusy = false;
  const trails = new Map();
  const message = text => { $('shioriMessage').textContent = text; };
  const status = text => { ($('briefDetails').open ? $('briefEditorStatus') : $('briefStatus')).textContent = text; };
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
  // Keep the route map stretched to the profile card, without changing presentation mode.
  const routeStyle = document.createElement('style');
  routeStyle.textContent = `
    #briefing .brief-route-card {display:flex!important;flex-direction:column!important;align-self:stretch!important;min-height:0!important;}
    #briefing .brief-route-card > h3 {flex:0 0 auto!important;}
    #briefing #briefMapHome:not([hidden]) {display:flex!important;flex:1 1 auto!important;flex-direction:column!important;min-height:240px!important;}
    html body #briefing #briefMapHome #briefMap.brief-map {flex:1 1 auto!important;height:auto!important;min-height:240px!important;max-height:none!important;width:100%!important;}
    #briefing .brief-profile-caption {display:none!important;}
    #briefProfile .profile-safety {color:#d6e7f9!important;font-size:.72rem!important;margin:0!important;}
  `;
  document.head.append(routeStyle);
  // Independent expanded views; keep the original DOM and Leaflet instance.
  const expandStyle = document.createElement('style');
  expandStyle.textContent = `
    .brief-expand-button{margin-left:auto;display:inline-flex;align-items:center;gap:.35em;width:auto!important;padding:6px 10px!important;font:600 12px system-ui;color:white!important;background:#244c70!important;border:1px solid #7897b5!important;border-radius:6px;cursor:pointer;}
    .brief-expand-heading{display:flex!important;align-items:center;gap:8px;}
    html body .brief-expanded-card{position:fixed!important;inset:0!important;z-index:2147483000!important;margin:0!important;width:100%!important;height:100dvh!important;max-width:none!important;max-height:none!important;box-sizing:border-box!important;border-radius:0!important;padding:12px!important;display:flex!important;flex-direction:column!important;overflow:auto!important;background:#15334c!important;}
    html body .brief-expanded-card #briefMapHome{flex:1 1 0!important;min-height:0!important;}
    html body .brief-expanded-card #briefMap{height:100%!important;min-height:0!important;}
    html body .brief-expanded-card #briefProfile{flex:1 1 0!important;min-height:0!important;display:flex!important;flex-direction:column!important;justify-content:center!important;}
    html body .brief-expanded-card #briefProfile svg{width:100%!important;height:100%!important;min-height:0!important;flex:1 1 0!important;aspect-ratio:auto!important;}
    html body .brief-expanded-card #briefProfile .profile-safety{flex:0 0 auto!important;}
  `;
  document.head.append(expandStyle);
  let expanded = null;
  function resizeExpandedMap(){requestAnimationFrame(()=>{if(!map)return;map.map.invalidateSize({pan:false});const pts=legsOf(plan).flatMap(l=>[l.from,l.to]).filter(valid).map(p=>[p.lat,p.lon]);if(pts.length)map.map.fitBounds(pts,{padding:[24,24],maxZoom:11});});}
  function closeExpanded(){if(!expanded)return;const {card,button,overflow}=expanded;expanded=null;card.classList.remove('brief-expanded-card');button.textContent='⛶ 全画面';button.setAttribute('aria-expanded','false');document.body.style.overflow=overflow;resizeExpandedMap();button.focus();}
  function installExpandedViews(){
    for(const id of ['briefMapHome','briefProfile']){
      const root=$(id);if(!root)continue;
      let card=root.parentElement;while(card && !card.querySelector('h3'))card=card.parentElement;
      if(!card||card.dataset.expandReady)continue;
      const heading=card.querySelector('h3');card.dataset.expandReady='1';heading.classList.add('brief-expand-heading');
      const button=node('button','⛶ 全画面');button.type='button';button.className='brief-expand-button';button.setAttribute('aria-expanded','false');heading.append(button);
      button.addEventListener('click',()=>{if(expanded?.card===card){closeExpanded();return;}closeExpanded();expanded={card,button,overflow:document.body.style.overflow};document.body.style.overflow='hidden';card.classList.add('brief-expanded-card');button.textContent='× 閉じる';button.setAttribute('aria-expanded','true');resizeExpandedMap();});
    }
  }
  document.addEventListener('keydown',e=>{if(e.key==='Escape'&&expanded){e.preventDefault();closeExpanded();}});
  installExpandedViews();
  function drawRoute() {
    installExpandedViews();
    if (!map) {
      map = makeMap('briefMap');
      if (map && window.ResizeObserver) {
        new ResizeObserver(()=>{map.map.invalidateSize({pan:false}); const points=legsOf(plan).flatMap(l=>[l.from,l.to]).filter(valid).map(p=>[p.lat,p.lon]); if(points.length && ! $('briefPresentation').open) map.map.fitBounds(points,{padding:[18,18],maxZoom:11});}).observe($('briefMap'));
      }
    }
    map?.layer.clearLayers();
    const legs = legsOf(plan);
    const bounds = [];
    const intervals = [];
    let distance = 0;
    legs.forEach((leg,index) => {
      if (!valid(leg.from) || !valid(leg.to)) return;
      const a = [leg.from.lat,leg.from.lon], b = [leg.to.lat,leg.to.lon];
      const length = map ? map.map.distance(a,b)/1852 : null;
      if (length === null) return;
      const line = L.polyline([a,b], {color:'#ffd539',weight:4}).addTo(map.layer);
      const label = required(leg.from.name) + ' → ' + required(leg.to.name);
      line.bindTooltip(node('span',label));
      bounds.push(a,b);
      intervals.push({line,label,index,from:leg.from,to:leg.to,start:distance,end:distance + length,alt:altitude(leg.altitudeRaw)});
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
    const last = intervals.at(-1);
    // Same automatic NAVLOG reference model as flight.html; time mapped to distance within each leg.
    const profiles = [], markers = [], warnings = [];
    for (const item of intervals) {
      const leg = legs[item.index], details = Array.isArray(leg.details) ? leg.details : [];
      const end = details.find(d => d.point === leg.to?.name);
      const mark = details.find(d => ['RCA','EOC'].includes(d.marker) || ['RCA','EOC'].includes(d.point));
      const from = item.alt, to = altitude(end?.altitudeRaw), ete = altitude(leg.ete);
      if (from === null || to === null || ete === null || ete <= 0) { warnings.push('区間高度・ETE不足'); continue; }
      const marker = mark?.marker || mark?.point, mt = altitude(mark?.ete);
      const validMarker = mt !== null && mt > 0 && mt < ete;
      const d = t => item.start + (item.end-item.start)*t/ete;
      const add = (a,h0,b,h1) => { if (b>a) profiles.push({a:d(a),b:d(b),h0,h1}); };
      // Mirror flight.html automatic NAVLOG model, including its endpoint PA semantics.
      const duration = Math.abs(to-from)/500;
      let begin=0, finish=Math.min(ete,duration);
      if (marker === 'RCA' && validMarker) {
        const pa = altitude(mark?.altitudeRaw);
        const target = pa ?? to;
        add(0,from,mt,target);
        if (target === to) add(mt,target,ete,target);
        else { const stop=Math.min(ete,mt+Math.abs(to-target)/500); add(mt,target,stop,to); add(stop,to,ete,to); }
        markers.push({d:d(mt),name:marker,alt:target,estimated:pa===null});
        if(pa===null) warnings.push('RCA行のPA未記録：区間終了PAを使用');
        if(Math.abs(target-from)/500>mt) warnings.push('500 ft/minでは時間不足');
        continue;
      }
      else if (marker === 'EOC' && validMarker) { begin=mt; finish=Math.min(ete,begin+duration); }
      else if (leg.phase === 'APPROACH') { begin=Math.max(0,ete-duration); finish=ete; }
      if (marker && !validMarker) warnings.push('マーカーETE不正');
      add(0,from,begin,from); add(begin,from,finish,to); add(finish,to,ete,to);
      if (duration>finish-begin+1e-6) warnings.push('500 ft/minでは時間不足');
      if (validMarker && marker) markers.push({d:d(mt),name:marker,alt:marker === "RCA" ? to : from});
    }
    if (!profiles.length) { root.textContent='NAV LOGの区間終了高度・ETEが不足しています。再同期してください。'; return; }
    const heights = profiles.flatMap(p=>[p.h0,p.h1]);
    const lo = Math.min(0,...heights), hi = Math.max(1000,...heights);
    const svg = (name, attrs) => {
      const el = document.createElementNS('http://www.w3.org/2000/svg',name);
      Object.entries(attrs).forEach(([key,value]) => el.setAttribute(key,value));
      return el;
    };
    const plot = svg('svg',{viewBox:'0 0 460 242',class:'brief-profile',role:'group','aria-label':'レグ別計画高度'});
    const x = d => 43 + 402*d/distance;
    const y = ft => 190 - 160*(ft-lo)/(hi-lo);
    for (const ft of new Set([lo,Math.round((lo+hi)/2),hi])) {
      plot.append(svg('line',{x1:43,x2:445,y1:y(ft),y2:y(ft),stroke:'#7290b5'}));
      const t=svg('text',{x:3,y:y(ft)+4,fill:'#fff','font-size':11}); t.textContent=ft+' ft'; plot.append(t);
    }
    for (const p of profiles) {
      plot.append(svg('line',{x1:x(p.a),x2:x(p.b),y1:y(p.h0),y2:y(p.h1),stroke:'#ffd539','stroke-width':3}));
    }
    for (const m of markers) {
      plot.append(svg('line',{x1:x(m.d),x2:x(m.d),y1:25,y2:190,stroke:'#d6e7f9','stroke-dasharray':'3 4'}));
      const t=svg('text',{x:x(m.d),y:18,fill:'#fff','font-size':10,'text-anchor':'middle'}); t.textContent=m.name+" "+m.alt+" ft"; plot.append(t);
    }
    const points=intervals.map(item=>({d:item.start,name:item.from.name}));points.push({d:last.end,name:last.to.name});
    points.forEach((point,i)=>{
      const px=x(point.d);
      plot.insertBefore(svg('line',{x1:px,x2:px,y1:30,y2:190,stroke:'#7290b5','stroke-dasharray':'2 4',opacity:.45}),plot.firstChild);
      const anchor=i===0?'start':i===points.length-1?'end':i===points.length-2?'end':'middle';
      const t=svg('text',{x:px,y:205,fill:'#fff','font-size':8,'text-anchor':anchor});
      t.textContent=String(point.name||'').replace(/\s*\([^)]*\)/g,'');plot.append(t);
      const tick=svg('text',{x:px,y:220,fill:'#d6e7f9','font-size':7,'text-anchor':anchor});tick.textContent=point.d.toFixed(1);plot.append(tick);
    });
    const unit=svg('text',{x:445,y:235,fill:'#d6e7f9','font-size':8,'text-anchor':'end'});unit.textContent='累積距離 (NM)';plot.append(unit);
    plot.style.setProperty('width','100%','important'); plot.style.setProperty('height','auto','important'); plot.style.setProperty('aspect-ratio','460 / 242','important'); plot.style.setProperty('flex','0 0 auto','important'); plot.style.setProperty('max-height','none','important'); plot.style.setProperty('max-width','none','important'); root.style.setProperty('height','auto','important'); root.style.setProperty('overflow','visible','important'); root.append(plot);
    const note = node('small', '実飛行には使用不可');
    note.className = 'profile-safety';
    note.title = warnings.join(' / ');
    root.append(note);
    requestAnimationFrame(()=>{if(map && bounds.length && !$('briefPresentation').open){map.map.invalidateSize({pan:false});map.map.fitBounds(bounds,{padding:[24,24],maxZoom:11});}});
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
        new Option([p.training_date,p.aircraft,p.team].filter(Boolean).join(' / '),p.source_id)));
      $('briefPlan').value = selected || (plans.length === 1 && !plansLoaded ? plans[0].source_id : '');
      if (!selected && $('briefPlan').value) $('briefPlan').onchange();
      plansLoaded = true;
      if (!$('briefPlan').value && plan) $('briefPlan').onchange();
      status(plans.length ? plans.length + '件の確定NAV LOG' : '確定済みNAV LOGがありません');
    } catch (error) { status(error.message); } finally { button.disabled = false; }
  }
  $('briefReload').onclick = loadPlans;
  $('briefPlan').onchange = () => {
    weatherGeneration++;
    plan = plans?.find(p => p.source_id === $('briefPlan').value);
    if ($('briefDetails').open) $('briefDetails').close();
    editorIndex=0;
    $('briefWeather').disabled=!plan;
    $('briefSummary').textContent = '確定済みNAV LOGを選択';
    $('briefPlanMeta').textContent = '';
    $('briefMapHome').hidden = !plan;
    $('briefMapEmpty').hidden = !!plan;
    for (const id of ['briefDistance','briefDuration','briefAltitude','briefRouteNames']) $(id).textContent = '—';
    $('briefProfile').textContent = 'NAV LOGを選択すると表示されます';
    $('briefWeatherData').textContent = 'NAV LOGを選択すると表示されます';
    sections = []; weather = [];
    $('briefNotam').value = '';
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
  const editor=$('briefDetails');
  function localBriefing(){
    const points=names(plan);
    const when=[plan.start_time?.slice(0,5),plan.end_time?.slice(0,5)].filter(Boolean).join('から');
    const minutes=plannedMinutes(plan);
    const route=legsOf(plan).map(leg=>{
      const level=altitude(leg.altitudeRaw);
      return required(leg.from?.name)+'から'+required(leg.to?.name)+(level===null?'、計画高度は要確認':'、計画高度は'+level+'フィート');
    });
    const source='確定NAV LOG · '+plan.training_date+' · '+required(plan.aircraft);
    const weatherSources=reportText();
    const result=[
      template('plan','飛行計画',[
        plan.training_date+'の飛行計画を確認します。',
        '使用機体は'+required(plan.aircraft)+'です。',
        when?'予定時刻は日本時間の'+when+'です。':'予定時刻は別途確認してください。',
        minutes!==null?'計画所要時間は'+minutes+'分です。':''
      ].join(' '),source),
      template('route','経路と計画高度',route.length?route.join('。')+'。':'経路と計画高度はNAV LOGで確認してください。',points.join(' → ')||source)
    ];
    result.push(template('weather','気象と出発前の確認',
      '飛行予定時刻に対応するMETAR・TAFと、NOTAMを確認してください。取得済みの気象資料は根拠欄に表示します。',
      weatherSources||'気象資料は要確認'));
    return result;
  }
  function ensureScript(){
    if(!plan){$('briefPlan').focus();status('先に確定済み NAV LOGを選択してください');return false;}
    if(!sections.length)sections=localBriefing();
    return true;
  }
  function openEditor(index=0, focusNotam=false){
    if(!ensureScript())return;
    editorIndex=index;
    drawScript();
    $('briefEditorStatus').textContent='';
    if(!editor.open)editor.showModal();
    if(focusNotam){
      const input=$('briefNotam');
      input.closest('details').open=true;
      input.focus();
    }
  }
  function drawScript() {
    const outline = $('briefOutline');
    if (sections.length) outline.replaceChildren(...sections.map((item,index) => {
      const entry=node('li');
      const button=node('button',item.title);
      button.onclick=()=>openEditor(index);
      entry.append(button);
      return entry;
    }));
    else outline.replaceChildren(...['飛行計画','経路および計画高度','気象状況','航空交通状況','NOTAM'].map(title=>node('li',title)));
    const root=$('briefScript');
    $('scriptSelect').replaceChildren(...sections.map((item,index)=>new Option((index+1)+'. '+item.title,String(index))));
    $('scriptSelect').value=String(editorIndex);
    root.replaceChildren();
    const item=sections[editorIndex];
    if(!item)return;
    const text=node('textarea');
    text.value=item.text;
    text.rows=5;
    text.maxLength=2800;
    text.setAttribute('aria-label',item.title+'の台本');
    text.oninput=()=>{item.text=text.value;item.manual=true;item.reviewed=false;};
    const evidence=node('textarea');
    evidence.value=item.evidence;
    evidence.rows=3;
    evidence.maxLength=2500;
    evidence.setAttribute('aria-label',item.title+'の根拠資料');
    evidence.oninput=()=>{item.evidence=evidence.value;item.manual=true;item.reviewed=false;};
    const source=node('details');
    source.append(node('summary','根拠資料'),evidence);
    root.append(text,source);
  }
  $('scriptSelect').onchange=()=>{editorIndex=Number($('scriptSelect').value);drawScript();};
  $('scriptClose').onclick=()=>editor.close();
  $('scriptPrint').onclick=async()=>{
    if(!ensureScript())return;
    try{
      await window.ObifreBriefingPDF.download({filename:'OBIFRE-briefing-'+plan.training_date+'.pdf',subtitle:$('briefSummary').textContent,items:sections});
    }catch(error){status('PDFを出力できませんでした：'+error.message);}
  };
  const presentation=$('briefPresentation');
  const speechButton=$('presentSpeech');
  for (const id of ['presentSelect','presentPrev','presentNext','presentProgress','presentMeter','presentFull','presentSize']) { const el=$(id); if(el) el.remove(); }
  presentation.querySelectorAll('.present-picker,.present-bottom').forEach(el=>el.remove());
  presentation.dataset.layout='continuous-v3';
  let speaking=false, paused=false, utterance=null, presentationRun=0;
  const transcript=$('presentScript');
  const portrait=node('div'); portrait.className='shiori-presenter';
  const originalArt=document.querySelector('.shiori-art');
  if(originalArt){const art=originalArt.cloneNode(true);art.removeAttribute('id');art.hidden=false;portrait.append(art);}
  const identity=node('div');identity.append(node('strong','SHIORI'),node('p','OBIFRE Personal Flight Assistant'));portrait.append(identity);
  transcript.before(portrait);
  function renderTranscript(){
    transcript.replaceChildren(...sections.map((item,index)=>{
      const part=node('section');part.className='shiori-transcript-part';part.dataset.index=index;
      part.append(node('h3',item.title),node('p',item.text));return part;
    }));
  }
  function present(){
    const item=sections[presentIndex];if(!item)return;
    const showMap=['plan','route','ai'].includes(item.key);
    $('presentMap').hidden=!showMap;
    $(showMap?'presentMap':'briefMapHome').append($('briefMap'));
    requestAnimationFrame(()=>{if(map&&showMap){map.map.invalidateSize();const points=legsOf(plan).flatMap(l=>[l.from,l.to]).filter(valid).map(p=>[p.lat,p.lon]);if(points.length)map.map.fitBounds(points,{padding:[25,25],maxZoom:11});}});
    $('presentEvidence').textContent=item.evidence||'根拠は要確認です。';
    for(const part of transcript.children)part.classList.toggle('is-speaking',Number(part.dataset.index)===presentIndex);
    const active=transcript.children[presentIndex];if(active&&speaking)transcript.scrollTop=active.offsetTop-transcript.offsetTop;
  }
  function stopSpeech(){speaking=false;paused=false;utterance=null;window.speechSynthesis?.cancel();speechButton.textContent='発表を聞く';}
  function readCurrent(){
    const synthesis=window.speechSynthesis;
    const voice=synthesis?.getVoices().find(v=>v.localService&&v.lang.toLowerCase().startsWith('ja'));
    if(!voice||!window.SpeechSynthesisUtterance){stopSpeech();$('presentNotice').textContent='端末の日本語音声が利用できません。全文を表示しています。';return;}
    speaking=true;paused=false;speechButton.textContent='一時停止';$('presentNotice').textContent='詩織が発表しています';present();
    const item=sections[presentIndex];const next=new SpeechSynthesisUtterance(item.title+'。'+item.text);utterance=next;next.voice=voice;next.lang='ja-JP';next.rate=.94;
    next.onend=()=>{if(utterance!==next||!speaking||!presentation.open)return;if(++presentIndex>=sections.length){stopSpeech();presentIndex=0;$('presentNotice').textContent='発表が終了しました';return;}readCurrent();};
    next.onerror=()=>{if(utterance!==next)return;stopSpeech();$('presentNotice').textContent='音声を再生できませんでした。全文を確認できます。';};
    synthesis.speak(next);
  }
  speechButton.onclick=()=>{if(!sections.length)return;const synthesis=window.speechSynthesis;if(speaking){if(paused){synthesis.resume();paused=false;speechButton.textContent='一時停止';$('presentNotice').textContent='詩織が発表しています';}else{synthesis.pause();paused=true;speechButton.textContent='再開';$('presentNotice').textContent='一時停止中';}}else readCurrent();};
  presentation.addEventListener('close',()=>{presentationRun++;speechButton.disabled=false;stopSpeech();$('briefMapHome').append($('briefMap'));map?.map.invalidateSize();});
  async function generatePresentation(){
    const run=++presentationRun, selected=plan;
    const isCurrent=()=>run===presentationRun&&selected===plan&&presentation.open;
    speechButton.disabled=true;
    $('presentNotice').textContent='';
    $('presentEvidence').textContent='';
    $('presentMap').hidden=true;

    const waiting=node('div');
    waiting.className='shiori-generation';
    waiting.setAttribute('role','status');
    const spinner=node('span');
    spinner.className='shiori-spinner';
    spinner.setAttribute('aria-hidden','true');
    waiting.append(spinner,node('p','詩織は考えています…'));
    transcript.replaceChildren(waiting);

    try {
      const points=names(selected).filter(name=>name!=='要確認').slice(0,8).join(' ');
      const result=await Obifre.request('shiori.php?action=briefing','POST',{
        question:'帯フレ[X] '+points,planId:selected.source_id
      });
      if(!isCurrent())return;
      if(typeof result.text!=='string'||!result.text.trim())throw new Error('AIから台本が返りませんでした。');
      sections=[template('ai','詩織のブリーフィング',result.text.replace(/\*\*|^#{1,6}\s+/gm,''),
        (result.sources||[]).map(source=>source.title+(source.page?' · p.'+source.page:'')).join('\n')||'確定NAV LOG')];
      presentIndex=0;
      renderTranscript();
      present();
      speechButton.disabled=false;
    }catch(error){
      if(!isCurrent())return;
      const failure=node('div');
      failure.className='shiori-generation';
      const message=node('p',error.message||'AI台本を生成できませんでした。');
      message.setAttribute('role','alert');
      const retry=node('button','もう一度試す');
      retry.type='button';
      retry.onclick=generatePresentation;
      failure.append(message,retry);
      transcript.replaceChildren(failure);
      retry.focus();
    }
  }
  $('scriptPresent').onclick=()=>{
    if(!ensureScript())return;
    if(presentation.open)return;
    presentIndex=0;
    transcript.replaceChildren();
    $('presentNotice').textContent='';
    presentation.showModal();
    if(sections.some(section=>section.manual)){
      speechButton.disabled=false;
      renderTranscript();
      present();
      return;
    }
    generatePresentation();
  };
  $('presentClose').onclick=()=>presentation.close();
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
      $('trafficStatus').textContent= !trafficData.enabled ? trafficData.reason==='provider_unconfigured' ? 'FlyItalyのAPIキーが未設定です。' : '航空交通の取得が無効です。'
        : (trafficData.ok ? '取得 '+jst(trafficData.checked)+' · 半径 '+trafficData.radiusKm+' km · '+trafficData.data.length+'機' : '取得に失敗しました（要確認）');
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

    const entry=event.detail;
    const title=entry.action==='answer'?'公開資料のAI要約（下書き）':'関連資料（確認用）';
    const evidence=entry.sources.map(source=>[source.title,source.date,source.page?'p.'+source.page:'',source.text,source.link].filter(Boolean).join(' · ')).join('\n');
    sections.push(template('custom',title,[...entry.text].slice(0,2700).join(''),[...evidence].slice(0,2400).join('')));
    openEditor(sections.length-1);
    status('関連資料を確認前の台本項目として追加しました');
  });
  const art = document.querySelector('.shiori-art');
  const revealArt = () => { if (art.naturalWidth) art.hidden = false; };
  art.addEventListener('load',revealArt);
  if (art.complete) revealArt();
  for (const button of document.querySelectorAll('[data-jump], [data-script], [data-traffic], [data-editor]')) {
    button.addEventListener('click',()=>{
      if (button.hasAttribute('data-traffic')) {
        document.querySelector('[data-tab="traffic"]').click();
      } else if(button.hasAttribute('data-editor')||button.dataset.jump==='briefNotam'){
        openEditor(0,button.dataset.jump==='briefNotam');
      } else if(button.dataset.jump){
        $(button.dataset.jump).scrollIntoView({block:'nearest'});
      } else if (button.id!==button.dataset.script) $(button.dataset.script).click();
    });
  }
  // Rebuild the dashboard structure rather than relying on legacy layout classes.
  const deck=document.querySelector('#briefing .brief-deck');
  const dashboard=document.querySelector('#briefing .brief-dashboard');
  if(deck && dashboard){
    deck.classList.add('obifre-v5');
    const hero=document.querySelector('#briefing .shiori-note');
    const board=document.querySelector('#briefing .brief-script-board');
    if(hero && board){
      const launch=node('button','SHIORIのブリーフィングを聞く');
      launch.type='button';launch.className='shiori-launch';
      launch.onclick=()=>$('scriptPresent').click();
      hero.querySelector('.shiori-bubble').append(launch);
      board.hidden=true;
      const weatherCard=$('briefWeatherData')?.closest('.brief-weather-card') || $('briefWeatherData')?.closest('.brief-overview-card');
      if(weatherCard){
        weatherCard.classList.add('shiori-weather-top');
        dashboard.replaceChildren(hero,weatherCard,board);
      }else{dashboard.replaceChildren(hero,board);}
    }
    for(const el of document.querySelectorAll('#briefing [data-script="scriptPrint"],#scriptPrint'))el.hidden=true;
    for(const el of document.querySelectorAll('#briefing button'))if(/^(PDF出力|台本を開く)$/.test(el.textContent.trim()))el.hidden=true;
  }
  if(location.hash==='#live')document.querySelector('[data-tab="live"]').click();
  document.addEventListener('assist-ready',()=>{
    if(!$('briefing').hidden&&!plans)loadPlans();
  });
  if(trackerReady&&!$('briefing').hidden&&!plans)loadPlans();
  setInterval(()=>{if(!document.hidden&&!$('traffic').hidden)refreshTraffic();},60000);
})();
