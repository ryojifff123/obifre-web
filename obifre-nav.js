(() => {
  'use strict';
  const script = document.currentScript;
  const base = new URL('.', script.src);
  const sharedReader = script.dataset.page === 'LIBRARY' && new URLSearchParams(location.search).has('content');
  if (sharedReader) {
    const section = document.querySelector('header.obifre-common .obifre-section');
    if (section) section.textContent = 'SHARE・CONTENTS';
  }
  const host = document.createElement('div');
  host.innerHTML = "<nav class=\"obifre-tabs\" aria-label=\"OBIFRE\"><a href=\"today.html\" data-obitab=\"TODAY\"><span aria-hidden=\"true\"><svg viewBox=\"0 0 24 24\"><path d=\"m3 10 9-7 9 7v10H5V10m4 10v-7h6v7\"/></svg></span>TODAY</a><a href=\"tasks.html\" data-obitab=\"TASKS\"><span aria-hidden=\"true\"><svg viewBox=\"0 0 24 24\"><rect x=\"4\" y=\"3\" width=\"16\" height=\"18\" rx=\"2\"/><path d=\"m8 12 3 3 5-6\"/></svg></span>TASKS</a><a href=\"flight.html\" data-obitab=\"FLIGHT\"><span aria-hidden=\"true\"><svg viewBox=\"0 0 24 24\"><path d=\"m22 12-9-3V3l-2-1-2 1v6l-7 3v2l7-1v5l-3 2v1l5-1 5 1v-1l-3-2v-5l9 1z\"/></svg></span>FLIGHT</a><a href=\"tracker/\" data-obitab=\"TRACKER\"><span aria-hidden=\"true\"><svg viewBox=\"0 0 24 24\"><circle cx=\"12\" cy=\"12\" r=\"9\"/><circle cx=\"12\" cy=\"12\" r=\"5\"/><path d=\"m12 12 7-7\"/><circle cx=\"12\" cy=\"12\" r=\"1\"/></svg></span>ASSISTANT</a><a href=\"tasks.html#reflection\" data-obitab=\"TEAM\"><span aria-hidden=\"true\"><svg viewBox=\"0 0 24 24\"><circle cx=\"9\" cy=\"7\" r=\"3\"/><path d=\"M2 21v-3a7 7 0 0 1 14 0v3M16 4a3 3 0 0 1 0 6m2 3a6 6 0 0 1 4 6v2\"/></svg></span>TEAM</a><a href=\"tasks.html#sharing\" data-obitab=\"SHARE\"><span aria-hidden=\"true\"><svg viewBox=\"0 0 24 24\"><path d=\"M3 4h18v13H9l-6 4zM7 8h10M7 12h7\"/></svg></span>SHARE・MTG</a><a href=\"contents/\" data-obitab=\"CONTENTS\"><span aria-hidden=\"true\"><svg viewBox=\"0 0 24 24\"><rect x=\"3\" y=\"4\" width=\"5\" height=\"16\" rx=\"1\"/><rect x=\"9\" y=\"4\" width=\"5\" height=\"16\" rx=\"1\"/><path d=\"m15 5 4-1 4 15-4 1z\"/></svg></span>SHARE・CONTENTS</a><a href=\"oral.html\" data-obitab=\"ORAL\"><span aria-hidden=\"true\"><svg viewBox=\"0 0 24 24\"><path d=\"M12 6c-3-3-7-3-10-2v15c4-1 7 0 10 2 3-2 6-3 10-2V4c-3-1-7-1-10 2v15\"/></svg></span>ORAL</a><a href=\"library/\" data-obitab=\"LIBRARY\"><span aria-hidden=\"true\"><svg viewBox=\"0 0 24 24\"><rect x=\"3\" y=\"4\" width=\"5\" height=\"16\" rx=\"1\"/><rect x=\"9\" y=\"4\" width=\"5\" height=\"16\" rx=\"1\"/><path d=\"m15 5 4-1 4 15-4 1z\"/></svg></span>LIBRARY</a><a href=\"policy.html\" data-obitab=\"POLICY\"><span aria-hidden=\"true\"><svg viewBox=\"0 0 24 24\"><path d=\"M5 22V3m0 1c5-4 9 4 15 0v11c-6 4-10-4-15 0\"/></svg></span>POLICY</a></nav>";
  const nav = host.firstElementChild;
  const assistantIcon = nav.querySelector('[data-obitab="TRACKER"] span');
  const shiori = document.createElement('img');
  shiori.src = new URL('tracker/shiori-icon.webp', base).href;
  shiori.alt = '';
  shiori.width = 24;
  shiori.height = 24;
  shiori.style.cssText = 'display:block;width:24px;height:24px;border-radius:6px;object-fit:cover';
  assistantIcon.replaceChildren(shiori);

  for (const a of nav.querySelectorAll('a')) a.href = new URL(a.getAttribute('href'), base).href;
  if (window.Capacitor?.isNativePlatform?.() === true) {
    const library = nav.querySelector('[data-obitab="LIBRARY"]');
    library.href = 'https://obifre.and-otterslab.com/library/';
    library.target = '_blank';
    library.rel = 'noopener noreferrer';
  }
  document.querySelectorAll(".obifre-tabs").forEach(old => old.remove());
  nav.id = "obifre-unified-tabs";
  document.body.append(nav);
  const footerStyle = document.createElement("style");
  footerStyle.textContent = '\nhtml body > nav#obifre-unified-tabs.obifre-tabs { all: initial !important; box-sizing:border-box !important; position:fixed !important; inset:auto 0 0 !important; z-index:10000 !important; display:flex !important; justify-content:safe center !important; width:100% !important; height:calc(65px + env(safe-area-inset-bottom, 0px)) !important; padding:0 0 env(safe-area-inset-bottom, 0px) !important; background:#fff !important; border-top:1px solid #d9e1eb !important; overflow-x:auto !important; overflow-y:hidden !important; scrollbar-width:none !important; }\nhtml body > nav#obifre-unified-tabs.obifre-tabs > a { all:unset !important; box-sizing:border-box !important; display:flex !important; flex:0 0 max(105px,min(10%,144px)) !important; height:64px !important; flex-direction:column !important; align-items:center !important; justify-content:center !important; gap:4px !important; border-top:3px solid transparent !important; padding:0 4px 3px !important; color:#12366d !important; font:700 11px/16px system-ui,sans-serif !important; white-space:nowrap !important; cursor:pointer !important; }\nhtml body > nav#obifre-unified-tabs.obifre-tabs > a > span { all:unset !important; display:flex !important; align-items:center !important; justify-content:center !important; width:24px !important; height:24px !important; }\nhtml body > nav#obifre-unified-tabs.obifre-tabs > a svg { width:22px !important; height:22px !important; display:block !important; fill:none !important; stroke:currentColor !important; stroke-width:1.8 !important; stroke-linecap:round !important; stroke-linejoin:round !important; }\nhtml body > nav#obifre-unified-tabs.obifre-tabs > a.active { background:#f3f6fc !important; border-top-color:#d9a400 !important; }\nhtml body > nav#obifre-unified-tabs.obifre-tabs > a:focus-visible { outline:2px solid #12366d !important; outline-offset:-3px !important; }\nhtml body:has(> #obifre-unified-tabs) { padding-bottom:calc(76px + env(safe-area-inset-bottom, 0px)) !important; }\n';
  document.head.append(footerStyle);
  function update() {
    let active = sharedReader ? 'CONTENTS' : script.dataset.page;
    if (active === 'TASKS') {
      const view = document.body.dataset.view || location.hash.slice(1);
      if (view === 'reflection') active = 'TEAM';
      else if (['sharing','mtg'].includes(view)) active = 'SHARE';
    }
    for (const a of nav.querySelectorAll('a')) {
      const yes = a.dataset.obitab === active;
      a.classList.toggle('active', yes);
      if (yes) a.setAttribute('aria-current','page'); else a.removeAttribute('aria-current');
    }
  }
  update();
  window.addEventListener('hashchange', update);
  if (script.dataset.page === 'TASKS') new MutationObserver(update).observe(document.body,{attributes:true,attributeFilter:['data-view']});
  const shell = document.createElement('link');
  shell.rel = 'stylesheet';
  shell.href = new URL('obifre-shell.css?v=footer-2', base).href;
  document.head.append(shell);
  document.querySelectorAll('header.obifre-common img.obifre-logo').forEach(img => {
    img.src = new URL('obifre-airplane.webp', base).href;
  });
  shell.addEventListener('load', () => {
    const selected = nav.querySelector('[aria-current="page"]');
    if (selected && selected.offsetLeft + selected.offsetWidth > nav.clientWidth) {
      nav.scrollLeft = selected.offsetLeft;
    }
  });
})();
