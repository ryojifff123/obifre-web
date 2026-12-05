'use strict';

window.ObifreContents = (() => {
  const base = new URL('.', document.currentScript.src);
  const request = (query = '', method, body, binary) => Obifre.request('contents.php' + query, method, body, binary);
  const params = query => '?' + new URLSearchParams(query);
  const file = id => request(params({action: 'file', id}), 'GET', undefined, true);
  const labels = {pdf: 'PDF', image: '画像', url: 'URL'};
  const targetLabels = {reflection: '班別ふりかえり', sharing: '発表共有事項', mtg: 'MTG'};
  const favoriteKey = 'obifre.contents.favorites';
  const node = (tag, text, className) => {
    const element = document.createElement(tag);
    if (text != null) element.textContent = text;
    if (className) element.className = className;
    return element;
  };
  const button = (text, click, className) => {
    const element = node('button', text, className);
    element.type = 'button';
    element.onclick = click;
    return element;
  };
  function anchor(text, url) {
    const element = node('a', text, 'contents-link-button');
    element.href = url;
    return element;
  }
  function modal(title) {
    const dialog = node('dialog', null, 'contents-dialog');
    const heading = node('h2', title);
    const body = node('div');
    const status = node('p');
    status.setAttribute('role', 'status');
    dialog.append(button('閉じる', () => dialog.close()), heading, body, status);
    dialog.addEventListener('close', () => dialog.remove(), {once: true});
    document.body.append(dialog);
    dialog.showModal();
    return {dialog, body, status};
  }
  function control(name, title, type = 'text', limit) {
    const label = node('label', title);
    const input = node(type === 'textarea' ? 'textarea' : type === 'select' ? 'select' : 'input');
    if (input.tagName === 'INPUT') input.type = type;
    input.name = name;
    if (limit) input.maxLength = limit;
    label.append(input);
    return {label, input};
  }
  const themesOf = item => [...new Set((item?.genre || '').split(/\r?\n/).map(value => value.trim()).filter(Boolean))];

  function register({target, item, onSaved}) {
    const {dialog, body, status} = modal(item ? '資料を編集' : '資料を登録');
    const form = node('form');
    const kind = control('kind', '資料の形式', 'select');
    for (const [value, label] of Object.entries(labels)) kind.input.add(new Option(label, value));
    const title = control('title', 'タイトル（PDFは任意）', 'text', 180);
    title.input.placeholder = '空欄の場合はPDFのファイル名を使用';
    const author = control('author', '投稿者', 'select');
    const themeGroup = node('fieldset');
    themeGroup.style.cssText = 'min-width:0;margin:0;border:1px solid #d5dfea;border-radius:8px';
    const themeChoices = node('div');
    themeChoices.style.cssText = 'display:flex;flex-wrap:wrap;gap:8px 14px';
    themeGroup.append(node('legend', 'テーマ・課目（複数選択可）'), themeChoices);
    const category = control('category', 'CATEGORY（班）', 'select');
    category.input.add(new Option('回期共通', ''));
    const desc = control('description', '説明', 'textarea', 4000);
    const url = control('external_url', '外部URL', 'url', 2048);
    const upload = control('file', item ? 'ファイルを差し替える（任意、100 MBまで）' : 'ファイル（100 MBまで）', 'file');
    author.input.required = true;
    if (item) {
      kind.input.value = item.kind;
      kind.input.disabled = true;
      for (const field of [title, desc, url]) field.input.value = item[field.input.name] || '';
    }
    function updateKind() {
      const choice = kind.input.value;
      title.input.required = choice !== 'pdf' || !!item;
      title.input.placeholder = choice === 'pdf' && !item ? '空欄の場合はPDFのファイル名を使用' : '';
      url.label.hidden = choice !== 'url';
      url.input.required = choice === 'url';
      upload.label.hidden = choice === 'url';
      upload.input.required = !item && !upload.label.hidden;
      upload.input.accept = choice === 'pdf' ? 'application/pdf' : 'image/png,image/jpeg,image/webp,image/gif';
    }
    kind.input.onchange = updateKind;
    updateKind();
    const save = node('button', item ? '変更を保存' : '登録', 'contents-primary');
    form.append(kind.label, title.label, author.label, category.label, themeGroup, desc.label, url.label, upload.label, save);
    body.append(form);
    save.disabled = true;
    author.input.add(new Option('取得中…', ''));
    themeChoices.textContent = '取得中…';
    Obifre.request('board.php?view=names').then(({members, trainingNames, groups}) => {
      const namesOfGroups = new Set((groups || []).map(g => g.name).filter(Boolean));
      if (item?.category) namesOfGroups.add(item.category);
      for (const name of namesOfGroups) category.input.add(new Option(name, name));
      category.input.value = item?.category || "";
      const courses = new Set(Array.isArray(trainingNames) ? trainingNames.filter(x => typeof x === 'string').map(x => x.trim()).filter(Boolean) : []);
      const selectedThemes = themesOf(item);
      selectedThemes.forEach(theme => courses.add(theme));
      themeChoices.textContent = courses.size ? '' : 'テーマ・課目が登録されていません';
      for (const course of courses) {
        const choice = control('theme', '', 'checkbox');
        choice.label.style.cssText = 'display:flex;align-items:center;gap:5px';
        choice.input.style.width = 'auto';
        choice.input.value = course;
        choice.input.checked = selectedThemes.includes(course);
        choice.label.append(course);
        themeChoices.append(choice.label);
      }
      const names = new Set(Array.isArray(members)
        ? members.filter(name => typeof name === 'string').map(name => name.trim()).filter(Boolean) : []);
      if (item?.author) names.add(item.author);
      author.input.replaceChildren(new Option('投稿者を選択', ''));
      for (const name of names) author.input.add(new Option(name, name));
      author.input.value = item?.author || '';
      save.disabled = names.size === 0;
      if (!names.size) status.textContent = 'TASKSに回期メンバーを登録してください';
    }).catch(error => {
      author.input.replaceChildren(new Option('メンバーを取得できません', ''));
      themeChoices.textContent = 'テーマ・課目を取得できません';
      status.textContent = error.message;
    });
    form.onsubmit = async event => {
      event.preventDefault();
      save.disabled = true;
      status.textContent = '保存中…';
      try {
        if (upload.input.files[0]?.size > 100000000) throw new Error('100 MB以下のファイルを選択してください');
        const fields = new FormData(form);
        const themes = fields.getAll('theme').join('\r\n');
        if (Array.from(themes).length > 100) throw new Error('テーマ・課目の合計が保存上限を超えています。選択を減らしてください。');
        fields.delete('theme');
        fields.set('genre', themes);
        if (!item && kind.input.value === 'pdf' && !title.input.value.trim()) {
          const selected = upload.input.files[0];
          if (selected) fields.set('title', Array.from(selected.name.replace(/\.pdf$/i, '').trim() || 'PDF資料').slice(0, 180).join(''));
        }
        if (item) {
          fields.append('id', item.id);
          await request(params({action: 'edit'}), 'POST', fields);
        } else {
          if (kind.input.value === 'url') fields.delete('file');
          if (target) for (const [key, value] of Object.entries(target)) fields.append(key, value);
          await request('', 'POST', fields);
        }
        dialog.close();
        onSaved?.();
      } catch (error) {
        status.textContent = error.message;
        save.disabled = false;
      }
    };
  }
  function matches(item, term) {
    return [item.title, item.author, item.genre, item.description]
      .some(value => (value || '').normalize('NFKC').toLowerCase().includes(term.normalize('NFKC').toLowerCase()));
  }
  function picker(type, id) {
    const target = {target_type: type, target_id: String(id)};
    const {dialog, body, status} = modal('関連資料');
    const list = node('ul');
    const selected = node('ul');
    const search = control('search', '既存資料を検索', 'search');
    let items = [], linked = [];
    body.append(node('h3', '紐づけ済み'), selected, node('h3', '資料を選ぶ'), search.label, list,
      button('新規資料を登録して紐づける', () => register({target, onSaved: reload}), 'contents-primary'));
    async function mutate(id, remove) {
      try {
        await request(params({action: 'link'}), 'POST', {...target, id, remove});
        await reload();
      } catch (error) { status.textContent = error.message; }
    }
    function draw() {
      selected.replaceChildren();
      for (const item of linked) {
        const row = node('li');
        row.append(anchor(item.title, new URL('contents/?id=' + encodeURIComponent(item.id), base)),
          button('紐づけ解除', () => mutate(item.id, true)));
        selected.append(row);
      }
      if (!linked.length) selected.append(node('li', '紐づけ済みの資料はありません'));
      const ids = new Set(linked.map(item => item.id));
      list.replaceChildren();
      const available = items.filter(item => !ids.has(item.id) && matches(item, search.input.value.trim()));
      for (const item of available) {
        const row = node('li');
        row.append(button(item.title + 'を紐づける', () => mutate(item.id, false)));
        list.append(row);
      }
      if (!available.length) list.append(node('li', '該当する資料がありません'));
    }
    async function reload() {
      try {
        status.textContent = '取得中…';
        const [all, current] = await Promise.all([request(), request(params({action: 'links', ...target}))]);
        if (!dialog.open) return;
        items = all.items;
        linked = current.items;
        draw();
        status.textContent = '';
      } catch (error) { status.textContent = error.message; }
    }
    search.input.oninput = draw;
    reload();
  }
  function attach(card, type, id) {
    if (id === undefined || id === null || id === '') return;
    card.dataset.contentEntry = type + ':' + id;
    card.append(button('関連資料', () => picker(type, id), 'contents-link-button'));
    const selected = new URLSearchParams(location.search).get('entry');
    if (!attach.focused && selected === String(id) && location.hash === '#' + type) {
      attach.focused = true;
      card.classList.add('contents-related-focus');
      requestAnimationFrame(() => card.scrollIntoView({block: 'center'}));
    }
  }
  function related(item) {
    const {body, status} = modal('関連する共有項目');
    request(params({action: 'links', id: item.id})).then(({links}) => {
      if (!links.length) body.append(node('p', '関連する共有項目はありません'));
      const list = node('ul');
      for (const link of links) {
        const url = new URL('tasks.html', base);
        url.search = new URLSearchParams({entry: link.target_id, date: link.date});
        url.hash = link.target_type;
        const row = node('li');
        row.append(anchor([targetLabels[link.target_type], link.date, link.title].filter(Boolean).join(' · '), url));
        list.append(row);
      }
      body.append(list);
    }).catch(error => { status.textContent = error.message; });
  }
  function image(item) {
    const {dialog, body, status} = modal(item.title);
    file(item.id).then(blob => {
      if (!dialog.open) return;
      const url = URL.createObjectURL(blob);
      const img = node('img');
      img.alt = item.title;
      img.src = url;
      body.append(img);
      dialog.addEventListener('close', () => URL.revokeObjectURL(url), {once: true});
    }).catch(error => { status.textContent = error.message; });
  }
  let pdfModule;
  async function pdfCover(blob) {
    pdfModule ||= import('https://cdn.jsdelivr.net/npm/pdfjs-dist@4.10.38/build/pdf.min.mjs');
    const pdf = await pdfModule;
    pdf.GlobalWorkerOptions.workerSrc = 'https://cdn.jsdelivr.net/npm/pdfjs-dist@4.10.38/build/pdf.worker.min.mjs';
    const documentProxy = await pdf.getDocument({data: await blob.arrayBuffer(), isEvalSupported: false}).promise;
    try {
      const page = await documentProxy.getPage(1);
      const size = page.getViewport({scale: 1});
      const viewport = page.getViewport({scale: Math.min(900 / size.width, 1100 / size.height)});
      const canvas = node('canvas');
      canvas.width = Math.ceil(viewport.width);
      canvas.height = Math.ceil(viewport.height);
      await page.render({canvasContext: canvas.getContext('2d'), viewport}).promise;
      return await new Promise(resolve => canvas.toBlob(resolve, 'image/png'));
    } finally { await documentProxy.destroy(); }
  }
  function start() {
    const $ = id => document.getElementById('contents-' + id);
    if (!$('items')) return;
    const status = $('status');
    const main = document.querySelector('main');
    const selectedId = new URLSearchParams(location.search).get('id');
    let items = [], admin = false, generation = 0, groups = [], selectedCategory = null;
    let favorites;
    try { favorites = new Set(JSON.parse(localStorage.getItem(favoriteKey) || '[]')); }
    catch { favorites = new Set(); }
    const objectUrls = new Set();
    const covers = new WeakMap();
    let coverQueue = Promise.resolve();
    const observer = new IntersectionObserver(entries => {
      for (const entry of entries) {
        if (!entry.isIntersecting) continue;
        const placeholder = entry.target;
        observer.unobserve(placeholder);
        const item = covers.get(placeholder);
        const token = generation;
        coverQueue = coverQueue.then(async () => {
          if (token !== generation || !placeholder.isConnected) return;
          const asset = await file(item.id);
          const blob = item.kind === 'pdf' ? await pdfCover(asset) : asset;
          if (!blob || token !== generation || !placeholder.isConnected) return;
          const url = URL.createObjectURL(blob);
          objectUrls.add(url);
          const img = node('img');
          img.src = url;
          img.alt = item.kind === 'pdf' ? item.title + 'の表紙' : item.title;
          placeholder.replaceWith(img);
        }).catch(() => {});
      }
    }, {rootMargin: '150px'});
    const genreSelect = $('genre');
    const genreLabel = genreSelect.closest('label');
    const genrePanel = node('section', null, 'contents-category-panel');
    const genreButtons = node('div');
    genreButtons.className = 'contents-topic-grid';
    genreButtons.setAttribute('role','group');
    genreButtons.setAttribute('aria-label','テーマ・課目');
    genrePanel.append(node('h2','テーマ・課目'), genreButtons);
    $('categories').closest('section').after(genrePanel);
    genreLabel.style.display = 'none';
    function draw() {
      const counts = new Map();
      for (const item of items) {
        if (selectedCategory !== null && (item.category || '') !== selectedCategory) continue;
        counts.set('', (counts.get('') || 0) + 1);
        for (const theme of themesOf(item)) counts.set(theme, (counts.get(theme) || 0) + 1);
      }
      genreButtons.replaceChildren();
      for (const option of genreSelect.options) {
        const b = button(option.text, () => {genreSelect.value = option.value; draw();}, 'contents-category');
        b.append(node('span', String(counts.get(option.value) || 0), 'contents-topic-count'));
        b.setAttribute('aria-pressed', String(genreSelect.value === option.value));
        genreButtons.append(b);
      }
      const categories = $('categories');
      categories.replaceChildren();
      for (const [value, label] of [[null,'すべて'],['','回期共通'], ...[...new Set([...groups,...items.map(i=>i.category).filter(Boolean)])].map(g=>[g,g])]) {
        const count = items.filter(i=>value===null || (i.category||'')===value).length;
        const b = button(label+'  '+count,()=>{selectedCategory=value;draw();},'contents-category');
        b.setAttribute('aria-pressed',String(selectedCategory===value)); categories.append(b);
      }
      generation++;
      observer.disconnect();
      for (const url of objectUrls) URL.revokeObjectURL(url);
      objectUrls.clear();
      $('items').replaceChildren();
      const list = items.filter(item => (!selectedId || selectedId === item.id) &&
        (selectedCategory === null || (item.category || '') === selectedCategory) &&
        (!$('genre').value || themesOf(item).includes($('genre').value)) &&
        (!$('kind').value || $('kind').value === item.kind) &&
        (!$('favorites').checked || favorites.has(item.id)) && matches(item, $('search').value.trim()));
      status.textContent = list.length ? list.length + '件' : '該当する資料がありません';
      for (const item of list) {
        const card = node('article', null, 'contents-card');
        const cover = node('div', labels[item.kind], 'contents-placeholder');
        const coverLink = item.kind === 'pdf' ? anchor('', new URL('library/?content=' + encodeURIComponent(item.id), base)) : item.kind === 'url' ? anchor('', item.external_url) : button('', () => image(item));
        coverLink.className = 'contents-cover-link';
        coverLink.setAttribute('aria-label', item.title + 'を開く');
        if (item.kind === 'url') { coverLink.target = '_blank'; coverLink.rel = 'noopener noreferrer'; }
        coverLink.append(cover);
        card.append(coverLink);
        if (item.kind !== 'url') {
          covers.set(cover, item);
          observer.observe(cover);
        }
        const body = node('div', null, 'contents-card-body');
        body.append(node('h2', item.title), node('small', [item.category || "回期共通", themesOf(item).join(" / "), item.author,
          new Intl.DateTimeFormat('ja-JP',{timeZone:'Asia/Tokyo'}).format(new Date(item.created_at.replace(' ','T')+'Z'))].filter(Boolean).join(' · ')), node('p', item.description));
        const actions = node('div', null, 'contents-actions');
        const favorite = button(favorites.has(item.id) ? '★' : '☆', () => {
          if (favorites.has(item.id)) favorites.delete(item.id); else favorites.add(item.id);
          localStorage.setItem(favoriteKey, JSON.stringify([...favorites]));
          draw();
        });
        favorite.setAttribute('aria-label', 'お気に入り');
        favorite.setAttribute('aria-pressed', String(favorites.has(item.id)));
        actions.append(favorite, button('関連する共有項目', () => related(item)));
        if (admin) {
          actions.append(button('編集', () => register({item, onSaved: load})), button('削除', async () => {
            if (!confirm('「' + item.title + '」を削除しますか？')) return;
            try { await request(params({id: item.id}), 'DELETE'); await load(); }
            catch (error) { status.textContent = error.message; }
          }));
        }
        body.append(actions);
        card.append(body);
        $('items').append(card);
      }
    }
    async function load() {
      try {
        ({items, admin} = await request());
        let training = [];
        try {
          const board = await Obifre.request('board.php?view=names');
          groups = (board.groups || []).map(group => group.name).filter(Boolean);
          training = themesOf({genre: (board.trainingNames || []).filter(name => typeof name === 'string').join('\n')});
        } catch { groups = []; }
        main.inert = false;
        $('admin').hidden = admin || window.Capacitor?.isNativePlatform?.() === true;
        const previous = $('genre').value;
        const used = new Set(items.flatMap(themesOf));
        const themes = training.filter(theme => used.delete(theme));
        themes.push(...[...used].sort((a, b) => a.localeCompare(b, 'ja')));
        $('genre').replaceChildren(new Option('すべて', ''), ...themes.map(theme => new Option(theme, theme)));
        $('genre').value = [...$('genre').options].some(option => option.value === previous) ? previous : '';
        draw();
      } catch (error) {
        status.textContent = error.message;
        if ([401, 403].includes(error.status)) lock();
      }
    }
    if (selectedId) $('search').closest('label').before(anchor('すべての資料', new URL('contents/', base)));
    $('add').onclick = () => register({onSaved: load});
    $('admin').onclick = () => {
      const {dialog, body, status} = modal('管理者ログイン');
      const form = node('form'), password = control('code', '管理者アクセスコード', 'password');
      password.input.required = true;
      const submit = node('button', 'ログイン', 'contents-primary');
      form.append(password.label, submit);
      body.append(form);
      form.onsubmit = async event => {
        event.preventDefault();
        submit.disabled = true;
        // Finish requests using the old session cookie before login rotates it.
        generation++;
        observer.disconnect();
        try {
          await coverQueue;
          await Obifre.login('admin', password.input.value);
          dialog.close();
          await load();
        } catch (error) {
          status.textContent = error.message;
          submit.disabled = false;
          draw();
        }
      };
    };
    for (const id of ['search', 'genre', 'kind', 'favorites']) $(id).oninput = draw;
    const lock = Obifre.boardGate(load, () => {
      main.inert = true;
      items = [];
      draw();
    }, async () => {
      generation++;
      observer.disconnect();
      await coverQueue;
      return true;
    });
  }
  start();
  return {attach, request, file};
})();
