const splitWords = new Set((
  'ABNORMAL ACCELERATE ACCELERATION AFTER AILERON AILERONS AIR AIRCRAFT AIRSPEED ALTERNATE ' +
  'ALTERNATOR APPROACH ATTITUDE AUTOMATIC BATTERY BEFORE BOTH BRAKE BRAKES CABIN CHECK CHECKLIST ' +
  'CIRCUIT CLIMB CONTROL CONTROLS COOLING DESCENT DISCHARGE DOOR DOORS DURING ELECTRIC ' +
  'ELECTRICAL ELEVATOR EMERGENCY ENGINE EQUIPMENT EXTERNAL FAILURE FIRE FLAP FLAPS FLIGHT ' +
  'FUEL GENERATOR GROUND HEAT HIGH HYDRAULIC IGNITION INDICATOR INSTRUMENT LANDING LEFT LIGHT ' +
  'LIGHTS LOSS LOW MAGNETO MAGNETOS MASTER MIXTURE NORMAL OIL OPERATION OPERATING PARKING ' +
  'PERFORMANCE POWER PRESSURE PROCEDURE PROCEDURES PROPELLER PUMP REQUIRED RIGHT RUDDER ' +
  'RUNWAY SELECTOR SHUTDOWN SPEED STALL START STARTER STARTING SWITCH SYSTEM SYSTEMS TAKEOFF ' +
  'TAXI TEMPERATURE THROTTLE TRIM WARNING WEATHER WEIGHT WING'
).split(' '));

export function formatTocTitle(title) {
  const japanese = '[\\p{Script=Han}\\p{Script=Hiragana}\\p{Script=Katakana}々ー]';
  const punctuation = '[0-9()、。・:「」]';
  return String(title).normalize('NFKC')
    .replace(/(?:[.．…⋯]\s*){2,}/g, '')
    .replace(/\b([A-Z])\s+([A-Z]{2,})\b/g, (original, first, rest) =>
      splitWords.has(first + rest) ? first + rest : original)
    .replace(new RegExp('(?<='+japanese+')\\s+(?='+japanese+'|'+punctuation+')|(?<='+punctuation+')\\s+(?='+japanese+')','gu'), '')
    .replace(/\s+/g, ' ').trim();
}

export function joinPdfText(items) {
  return items.reduce((text, item, index) => {
    const previous = items[index - 1];
    if (!previous) return item.str;
    const gap = item.transform[4] - (previous.transform[4] + (previous.width || 0));
    const fontSize = Math.hypot(item.transform[2], item.transform[3]);
    const sameLine = Math.abs(previous.transform[5] - item.transform[5]) < 2;
    const sameWord = sameLine && previous.width > 0 && fontSize > 0 && gap >= -fontSize * .2 && gap < fontSize * .1;
    return text + (sameWord ? '' : ' ') + item.str;
  }, '');
}

export async function appendPdfLinks(element, page, viewport, documentProxy, isCurrent, jump) {
  const annotations = await page.getAnnotations({intent: 'display'});
  if (!isCurrent()) return;
  for (const annotation of annotations) {
    if (!Array.isArray(annotation.rect) || annotation.rect.length !== 4) continue;
    let external;
    try {
      const url = new URL(annotation.url);
      if (['http:', 'https:'].includes(url.protocol)) external = url.href;
    } catch {}
    if (!external && !annotation.dest) continue;

    const [x1, y1, x2, y2] = viewport.convertToViewportRectangle(annotation.rect);
    if (![x1, y1, x2, y2].every(Number.isFinite) || x1 === x2 || y1 === y2) continue;
    const link = document.createElement('a');
    link.className = 'link pdf-annotation-link';
    link.style.left = Math.min(x1, x2) / viewport.width * 100 + '%';
    link.style.top = Math.min(y1, y2) / viewport.height * 100 + '%';
    link.style.width = Math.abs(x2 - x1) / viewport.width * 100 + '%';
    link.style.height = Math.abs(y2 - y1) / viewport.height * 100 + '%';
    if (external) {
      link.href = external;
      link.target = '_blank';
      link.rel = 'noopener noreferrer';
      link.title = external;
      link.setAttribute('aria-label', '外部リンク ' + external);
    } else {
      link.href = '#';
      link.setAttribute('aria-label', 'PDF内のページに移動');
      link.onclick = async event => {
        event.preventDefault();
        try {
          const dest = typeof annotation.dest === 'string'
            ? await documentProxy.getDestination(annotation.dest) : annotation.dest;
          if (!Array.isArray(dest) || !dest[0] && dest[0] !== 0) return;
          const pageNumber = typeof dest[0] === 'number' ? dest[0] + 1 : await documentProxy.getPageIndex(dest[0]) + 1;
          if (isCurrent() && pageNumber >= 1 && pageNumber <= documentProxy.numPages) jump(pageNumber);
        } catch {}
      };
    }
    element.append(link);
  }
}
