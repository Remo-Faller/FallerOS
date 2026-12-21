/* ===== Faller'OS — aplikacja „Pliki” ===== */
(function () {
  const H = FS.HOME;
  const TRASH = H + '/.Trash';
  const PLACES = [
    { id: 'fav', label: 'Ulubione', icon: '☆' },
    { id: 'recent', label: 'Ostatnie', icon: '🕘' },
    { sep: true },
    { path: H, label: 'Katalog domowy', icon: '🏠' },
    { path: H + '/Desktop', label: 'Pulpit', icon: '🖥' },
    { path: H + '/Pobrane', label: 'Pobrane', icon: '⬇' },
    { path: H + '/Dokumenty', label: 'Dokumenty', icon: '📄' },
    { path: H + '/Obrazy', label: 'Obrazy', icon: '🖼' },
    { path: H + '/Muzyka', label: 'Muzyka', icon: '🎵' },
    { path: H + '/Wideo', label: 'Wideo', icon: '🎬' },
    { sep: true },
    { path: TRASH, label: 'Kosz', icon: '🗑' },
  ];
  const FAV_KEY = 'falleros.files.fav';
  const getFavs = () => { try { return JSON.parse(localStorage.getItem(FAV_KEY)) || null; } catch { return null; } };
  const favs = () => getFavs() || [H + '/Dokumenty', H + '/Pobrane', H + '/Obrazy'];
  const setFavs = list => localStorage.setItem(FAV_KEY, JSON.stringify(list));

  const ICONS = { txt: '📝', md: '📝', py: '🐍', js: '📜', html: '🌐', css: '🎨', png: '🖼', jpg: '🖼', jpeg: '🖼', gif: '🖼', svg: '🖼', mp3: '🎵', wav: '🎵', ogg: '🎵', mp4: '🎬', webm: '🎬', pdf: '📕', zip: '🗜' };
  const FOLDER_ICONS = { Desktop: '🖥', Dokumenty: '📄', Pobrane: '⬇', Muzyka: '🎵', Obrazy: '🖼', Wideo: '🎬', Szablony: '📐', Publiczny: '👥' };
  const iconFor = (e, parent) => e.type === 'dir'
    ? '📁'
    : ICONS[e.name.split('.').pop().toLowerCase()] || '📄';
  const isText = name => /\.(txt|md|py|js|html|css|json|sh|cfg|conf|log)$/i.test(name) || !name.includes('.');
  const fmtSize = n => n < 1024 ? `${n} B` : `${(n / 1024).toFixed(1)} KB`;
  const esc = s => s.replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

  function uniqueName(dir, base, ext = '') {
    let name = base + ext, i = 2;
    while (FS.exists(dir + '/' + name)) name = `${base} ${i++}${ext}`;
    return name;
  }

  function closeCtx() { document.querySelectorAll('.ctx-menu').forEach(m => m.remove()); }
  document.addEventListener('pointerdown', e => { if (!e.target.closest('.ctx-menu')) closeCtx(); });

  function contextMenu(x, y, items) {
    closeCtx();
    const m = document.createElement('div');
    m.className = 'ctx-menu';
    items.forEach(it => {
      if (it === '-') { m.appendChild(document.createElement('hr')); return; }
      const b = document.createElement('button');
      b.textContent = it.label;
      b.onclick = () => { closeCtx(); it.action(); };
      m.appendChild(b);
    });
    document.body.appendChild(m);
    m.style.left = Math.min(x, innerWidth - m.offsetWidth - 6) + 'px';
    m.style.top = Math.min(y, innerHeight - m.offsetHeight - 6) + 'px';
  }

  /** Najnowsze pliki w katalogu domowym (bez Kosza). */
  function recentFiles(limit = 20) {
    const out = [];
    (function walk(p) {
      for (const e of FS.list(p)) {
        const full = p + '/' + e.name;
        if (e.type === 'dir') walk(full); else out.push({ ...e, path: full });
      }
    })(H);
    return out.sort((a, b) => b.mtime - a.mtime).slice(0, limit);
  }

  function render(body, api, startPath = H) {
    body.innerHTML = `
      <div class="files">
        <aside class="files-side"></aside>
        <div class="files-main">
          <div class="files-toolbar">
            <button data-act="back" title="Wstecz">◀</button>
            <button data-act="fwd" title="Dalej">▶</button>
            <button data-act="up" title="Katalog nadrzędny">▲</button>
            <div class="files-path"></div>
            <button data-act="newdir" title="Nowy folder">＋📁</button>
            <button data-act="newfile" title="Nowy plik tekstowy">＋📝</button>
          </div>
          <div class="files-grid" tabindex="0"></div>
          <div class="files-status"></div>
        </div>
      </div>`;
    const side = body.querySelector('.files-side');
    const grid = body.querySelector('.files-grid');
    const pathEl = body.querySelector('.files-path');
    const status = body.querySelector('.files-status');
    const btn = a => body.querySelector(`[data-act="${a}"]`);

    let view = startPath; // ścieżka albo 'fav' / 'recent'
    let hist = [view], hi = 0, selected = null, renaming = null;

    const isVirtual = () => view === 'fav' || view === 'recent';
    const placeLabel = v => PLACES.find(p => p.id === v || p.path === v)?.label;

    function go(v, push = true) {
      if (!isVirtualId(v) && !FS.isDir(v)) return;
      view = v; selected = null;
      if (push) { hist = hist.slice(0, hi + 1); hist.push(v); hi = hist.length - 1; }
      draw();
    }
    const isVirtualId = v => v === 'fav' || v === 'recent';

    function entries() {
      if (view === 'fav') return favs().filter(FS.isDir).map(p => ({ name: p.split('/').pop(), type: 'dir', path: p, size: 0 }));
      if (view === 'recent') return recentFiles();
      return FS.list(view).map(e => ({ ...e, path: view + '/' + e.name }));
    }

    function drawSide() {
      side.innerHTML = '';
      PLACES.forEach(p => {
        if (p.sep) { side.appendChild(document.createElement('hr')); return; }
        const b = document.createElement('button');
        b.innerHTML = `<span>${p.icon}</span><span>${p.label}</span>`;
        b.classList.toggle('active', (p.id || p.path) === view);
        b.onclick = () => go(p.id || p.path);
        side.appendChild(b);
      });
    }

    function draw() {
      if (!isVirtual() && !FS.isDir(view)) view = H; // katalog mógł zniknąć
      drawSide();
      const list = entries();
      const inTrash = view === TRASH;
      pathEl.textContent = isVirtual() ? placeLabel(view) : view.replace(H, '~');
      api.setTitle('Pliki — ' + (placeLabel(view) || view.split('/').pop() || '/'));
      btn('back').disabled = hi === 0;
      btn('fwd').disabled = hi >= hist.length - 1;
      btn('up').disabled = isVirtual() || view === '/';
      btn('newdir').disabled = btn('newfile').disabled = isVirtual() || inTrash;

      grid.innerHTML = '';
      if (!list.length) grid.innerHTML = `<div class="files-empty">${inTrash ? 'Kosz jest pusty' : 'Ten folder jest pusty'}</div>`;
      list.forEach(e => {
        const it = document.createElement('div'); // div, bo w trybie zmiany nazwy zawiera <input>
        it.setAttribute('role', 'button');
        it.className = 'files-item' + (e.type === 'dir' ? ' folder' : '') + (selected === e.path ? ' selected' : '');
        it.title = e.path.replace(H, '~');
        it.innerHTML = `<span class="ico">${iconFor(e, view)}</span><span class="nm">${esc(e.name)}</span>`;
        it.onclick = ev => { ev.stopPropagation(); selected = e.path; draw(); grid.focus(); };
        it.ondblclick = () => openEntry(e);
        it.oncontextmenu = ev => { ev.preventDefault(); ev.stopPropagation(); selected = e.path; draw(); itemMenu(e, ev); };
        grid.appendChild(it);
        if (renaming === e.path) startRename(it, e);
      });
      const files = list.filter(e => e.type === 'file').length;
      status.textContent = `${list.length} elementów (${list.length - files} folderów, ${files} plików)` +
        (selected ? ` — zaznaczono: ${selected.split('/').pop()}` : '');
    }

    function openEntry(e) {
      if (e.type === 'dir') return go(e.path);
      if (isText(e.name)) return openText(e.path);
      const ext = e.name.split('.').pop().toLowerCase();
      if (window.Apps.viewer && /^(png|jpe?g|gif|svg|webp)$/.test(ext)) return window.Apps.viewer.open(e.path);
      if (window.Apps.player && /^(mp3|wav|ogg|mp4|webm)$/.test(ext)) return window.Apps.player.open(e.path);
      status.textContent = `Brak aplikacji do otwierania „${e.name}”.`;
    }

    /** Prosty podgląd/edytor tekstu w oknie Plików. */
    function openText(path) {
      const pv = document.createElement('div');
      pv.className = 'files-preview';
      pv.innerHTML = `<header><span>📝 ${esc(path.replace(H, '~'))}</span><button class="save">Zapisz</button><button class="cls">Zamknij</button></header><textarea spellcheck="false"></textarea>`;
      const ta = pv.querySelector('textarea');
      ta.value = FS.readFile(path);
      pv.querySelector('.save').onclick = () => { FS.writeFile(path, ta.value); pv.querySelector('.save').textContent = 'Zapisano ✓'; };
      ta.oninput = () => { pv.querySelector('.save').textContent = 'Zapisz'; };
      ta.onkeydown = ev => { if ((ev.ctrlKey || ev.metaKey) && ev.key === 's') { ev.preventDefault(); pv.querySelector('.save').click(); } };
      pv.querySelector('.cls').onclick = () => pv.remove();
      body.appendChild(pv);
      ta.focus();
    }

    function startRename(it, e) {
      const nm = it.querySelector('.nm');
      const inp = document.createElement('input');
      inp.value = e.name;
      inp.style.cssText = 'width:86px;font-size:12px;text-align:center;border:1px solid var(--cyan);border-radius:4px;background:var(--panel-2);color:var(--text)';
      nm.replaceWith(inp);
      let done = false;
      const finish = ok => {
        if (done) return; done = true; renaming = null;
        const v = inp.value.trim();
        if (ok && v && v !== e.name && !v.includes('/')) {
          try { FS.rename(e.path, view + '/' + v); selected = view + '/' + v; }
          catch (err) { status.textContent = err.message; }
        }
        draw();
      };
      inp.onkeydown = ev => { ev.stopPropagation(); if (ev.key === 'Enter') finish(true); if (ev.key === 'Escape') finish(false); };
      inp.onblur = () => finish(true);
      inp.onclick = ev => ev.stopPropagation();
      inp.ondblclick = ev => ev.stopPropagation();
      inp.focus(); inp.select();
    }

    function create(kind) {
      if (isVirtual() || view === TRASH) return;
      const name = kind === 'dir' ? uniqueName(view, 'Nowy folder') : uniqueName(view, 'Nowy plik', '.txt');
      kind === 'dir' ? FS.mkdir(view + '/' + name) : FS.writeFile(view + '/' + name, '');
      selected = renaming = view + '/' + name;
      draw();
    }

    function del(path) {
      try { path.startsWith(TRASH + '/') ? FS.remove(path) : FS.trash(path); selected = null; }
      catch (err) { status.textContent = err.message; }
    }

    function itemMenu(e, ev) {
      const inTrash = e.path.startsWith(TRASH + '/');
      const isFav = favs().includes(e.path);
      const items = [{ label: 'Otwórz', action: () => openEntry(e) }];
      if (!inTrash && view !== 'recent') items.push({ label: 'Zmień nazwę', action: () => { renaming = e.path; draw(); } });
      if (e.type === 'dir' && !inTrash) items.push({ label: isFav ? 'Usuń z Ulubionych' : 'Dodaj do Ulubionych', action: () => { setFavs(isFav ? favs().filter(p => p !== e.path) : [...favs(), e.path]); draw(); } });
      items.push('-', { label: inTrash ? 'Usuń trwale' : 'Przenieś do Kosza', action: () => del(e.path) });
      contextMenu(ev.clientX, ev.clientY, items);
    }

    grid.addEventListener('click', () => { selected = null; draw(); });
    grid.addEventListener('contextmenu', ev => {
      ev.preventDefault();
      if (view === TRASH) return contextMenu(ev.clientX, ev.clientY, [{ label: 'Opróżnij Kosz', action: () => FS.emptyTrash() }]);
      if (isVirtual()) return;
      contextMenu(ev.clientX, ev.clientY, [
        { label: 'Nowy folder', action: () => create('dir') },
        { label: 'Nowy plik tekstowy', action: () => create('file') },
        ...(window.Apps.terminal ? ['-', { label: 'Otwórz terminal tutaj', action: () => window.Apps.terminal.open({ cwd: view }) }] : []),
      ]);
    });
    grid.addEventListener('keydown', ev => {
      if (ev.target !== grid) return;
      const list = entries();
      const sel = list.find(e => e.path === selected);
      if (ev.key === 'Delete' && sel) del(sel.path);
      else if (ev.key === 'F2' && sel && !isVirtual()) { renaming = sel.path; draw(); }
      else if (ev.key === 'Enter' && sel) openEntry(sel);
      else if (ev.key === 'Backspace' && !isVirtual()) go(FS.resolve('..', view));
      else if (['ArrowRight', 'ArrowLeft', 'ArrowDown', 'ArrowUp'].includes(ev.key) && list.length) {
        ev.preventDefault();
        const cols = Math.max(1, Math.floor((grid.clientWidth - 24) / 98));
        const step = { ArrowRight: 1, ArrowLeft: -1, ArrowDown: cols, ArrowUp: -cols }[ev.key];
        const i = list.indexOf(sel);
        selected = list[Math.min(list.length - 1, Math.max(0, i < 0 ? 0 : i + step))].path;
        draw();
      }
    });

    btn('back').onclick = () => { if (hi > 0) go(hist[--hi], false); };
    btn('fwd').onclick = () => { if (hi < hist.length - 1) go(hist[++hi], false); };
    btn('up').onclick = () => go(FS.resolve('..', view));
    btn('newdir').onclick = () => create('dir');
    btn('newfile').onclick = () => create('file');

    const off = FS.onChange(() => { if (!renaming) draw(); });
    api.onClose(off);
    draw();
  }

  window.Apps = window.Apps || {};
  window.Apps.files = {
    title: 'Pliki', icon: '📁',
    open(path) {
      return WM.open({ appId: 'files', title: 'Pliki', icon: '📁', width: 760, height: 460, render: (b, api) => render(b, api, path || FS.HOME) });
    },
  };
})();
