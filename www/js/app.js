/* ===== Faller'OS — pulpit (Faller Desktop) ===== */
(function () {
  const $ = s => document.querySelector(s);
  const Apps = window.Apps;

  /* --- Aplikacje, których jeszcze nie ma: okno „wkrótce” --- */
  function soon(id, title, icon, text) {
    Apps[id] = Apps[id] || {
      title, icon, soon: true,
      open() {
        const existing = WM.byApp(id)[0];
        if (existing) return WM.focus(existing.id);
        WM.open({
          appId: id, title, icon, width: 440, height: 260,
          render: b => { b.innerHTML = `<div class="soon-app"><div><div class="ico">${icon}</div><h3>${title}</h3><p>${text}</p></div></div>`; },
        });
      },
    };
  }
  soon('terminal', 'Terminal', '⌨', 'Terminal (ls, mkdir, pwd, neofetch, nano, python) pojawi się w kolejnej wersji.');
  if (!Apps.player) soon('music', 'Muzyka', '🎵', 'Odtwarzacz multimediów pojawi się w kolejnej wersji.');

  /* --- Ustawienia (minimalne) --- */
  Apps.settings = {
    title: 'Ustawienia', icon: '⚙',
    open() {
      const existing = WM.byApp('settings')[0];
      if (existing) return WM.focus(existing.id);
      WM.open({
        appId: 'settings', title: 'Ustawienia', icon: '⚙', width: 460, height: 300,
        render(b) {
          b.innerHTML = `<div style="padding:18px;display:flex;flex-direction:column;gap:14px">
            <label style="display:flex;justify-content:space-between;align-items:center">Motyw
              <select id="setTheme" style="padding:5px 8px;border-radius:7px;background:var(--panel-2);color:var(--text);border:1px solid var(--border)">
                <option value="dark">FallerDark</option><option value="light">FallerLight</option></select></label>
            <label style="display:flex;justify-content:space-between;align-items:center">Pokaż logo na tapecie
              <input type="checkbox" id="setLogo"></label>
            <hr style="border:0;border-top:1px solid var(--border);width:100%">
            <button id="setReset" style="align-self:flex-start;padding:6px 12px;border-radius:8px;border:1px solid var(--pink);background:none">Przywróć domyślne pliki</button>
            <small style="color:var(--muted)">Faller'OS 1.0 (Preview) · Faller Desktop · Faller WM</small></div>`;
          const sel = b.querySelector('#setTheme');
          sel.value = currentTheme();
          sel.onchange = () => setTheme(sel.value);
          const logo = b.querySelector('#setLogo');
          logo.checked = localStorage.getItem('falleros.logo') !== 'off';
          logo.onchange = () => { localStorage.setItem('falleros.logo', logo.checked ? 'on' : 'off'); applyLogo(); };
          const reset = b.querySelector('#setReset');
          reset.onclick = () => { FS.reset(); reset.textContent = 'Przywrócono ✓'; };
        },
      });
    },
  };

  /* --- Skróty --- */
  const H = FS.HOME;
  const openFiles = path => () => Apps.files.open(path);
  const DESKTOP = [
    { label: 'Home', icon: '🏠', run: openFiles(H) },
    { label: 'Terminal', icon: '⌨', run: () => Apps.terminal.open() },
    { label: 'Przeglądarka', icon: '🌐', run: () => Apps.browser.open() },
    { label: 'Muzyka', icon: '🎵', run: () => (Apps.player || Apps.music).open() },
    { label: 'Ustawienia', icon: '⚙', run: () => Apps.settings.open() },
    { label: 'Kosz', icon: '🗑', run: openFiles(H + '/.Trash') },
  ];
  if (Apps.snake) DESKTOP.splice(5, 0, { label: 'Jazda Po Kablach', icon: Apps.snake.icon, run: () => Apps.snake.open() });
  const DOCK = ['files', 'terminal', 'browser', Apps.player ? 'player' : 'music', 'settings'];

  /* --- Ikony pulpitu: klik zaznacza, dwuklik / Enter otwiera --- */
  const iconsEl = $('#desktop-icons');
  DESKTOP.forEach(d => {
    const b = document.createElement('button');
    b.className = 'desk-icon';
    b.innerHTML = `<span class="ico">${d.icon}</span><span class="lbl">${d.label}</span>`;
    b.onclick = () => { iconsEl.querySelectorAll('.selected').forEach(x => x.classList.remove('selected')); b.classList.add('selected'); };
    b.ondblclick = d.run;
    b.onkeydown = e => { if (e.key === 'Enter') { e.preventDefault(); d.run(); } };
    iconsEl.appendChild(b);
  });
  document.addEventListener('pointerdown', e => {
    if (!e.target.closest('.desk-icon')) iconsEl.querySelectorAll('.selected').forEach(x => x.classList.remove('selected'));
  });

  /* --- Dok: otwórz / przełącz / zminimalizuj --- */
  const dock = $('#dock');
  function dockClick(id) {
    const wins = WM.byApp(id);
    if (!wins.length) return Apps[id].open();
    const focused = wins.find(w => WM.isFocused(w.id));
    if (focused) return WM.minimize(focused.id);
    WM.focus(wins[wins.length - 1].id);
  }
  DOCK.forEach(id => {
    const b = document.createElement('button');
    b.className = 'dock-btn';
    b.dataset.app = id;
    b.innerHTML = `${Apps[id].icon}<span class="tip">${Apps[id].title}</span>`;
    b.setAttribute('aria-label', Apps[id].title);
    b.onclick = () => dockClick(id);
    dock.appendChild(b);
  });
  const gridBtn = document.createElement('button');
  gridBtn.className = 'dock-btn';
  gridBtn.innerHTML = '▦<span class="tip">Aplikacje</span>';
  gridBtn.setAttribute('aria-label', 'Aplikacje');
  gridBtn.onclick = () => toggleLauncher();
  dock.appendChild(gridBtn);
  WM.onChange(() => dock.querySelectorAll('[data-app]').forEach(b => b.classList.toggle('running', WM.byApp(b.dataset.app).length > 0)));

  /* --- Menu aplikacji --- */
  const launcher = $('#launcher'), lGrid = $('#launcherGrid'), lSearch = $('#launcherSearch');
  function drawLauncher() {
    const q = lSearch.value.trim().toLowerCase();
    lGrid.innerHTML = '';
    Object.entries(Apps).filter(([, a]) => a.title.toLowerCase().includes(q)).forEach(([id, a]) => {
      const b = document.createElement('button');
      b.innerHTML = `<span class="ico">${a.icon}</span><span>${a.title}</span>${a.soon ? '<span class="soon">wkrótce</span>' : ''}`;
      b.onclick = () => { toggleLauncher(false); a.open(); };
      lGrid.appendChild(b);
    });
  }
  function toggleLauncher(force) {
    const show = force ?? launcher.hidden;
    launcher.hidden = !show;
    if (show) { lSearch.value = ''; drawLauncher(); lSearch.focus(); }
  }
  lSearch.oninput = drawLauncher;
  lSearch.onkeydown = e => { if (e.key === 'Enter') lGrid.querySelector('button')?.click(); };
  launcher.onclick = e => { if (e.target === launcher) toggleLauncher(false); };
  $('#launcherBtnTop').onclick = () => toggleLauncher();

  /* --- Motyw jasny / ciemny --- */
  const toggle = $('#themeToggle');
  const currentTheme = () => document.body.classList.contains('light') ? 'light' : 'dark';
  function setTheme(t) {
    document.body.classList.toggle('light', t === 'light');
    document.body.classList.toggle('dark', t !== 'light');
    toggle.setAttribute('aria-checked', String(t !== 'light'));
    toggle.querySelector('.toggle-label').textContent = t === 'light' ? 'Light' : 'Dark';
    localStorage.setItem('falleros.theme', t);
    const sel = document.getElementById('setTheme');
    if (sel) sel.value = t;
  }
  toggle.onclick = () => setTheme(currentTheme() === 'dark' ? 'light' : 'dark');
  setTheme(localStorage.getItem('falleros.theme') || 'dark');

  function applyLogo() { $('.wall-logo').style.display = localStorage.getItem('falleros.logo') === 'off' ? 'none' : ''; }
  applyLogo();

  /* --- Popovery: głośność i zasilanie --- */
  function popover(btnSel, popSel) {
    const btn = $(btnSel), pop = $(popSel);
    btn.onclick = e => { e.stopPropagation(); const open = pop.hidden; document.querySelectorAll('.popover').forEach(p => p.hidden = true); pop.hidden = !open; };
    pop.onclick = e => e.stopPropagation();
  }
  popover('#volumeBtn', '#volumePop');
  popover('#powerBtn', '#powerPop');
  document.addEventListener('click', () => document.querySelectorAll('.popover').forEach(p => p.hidden = true));

  const vol = $('#volume');
  vol.value = localStorage.getItem('falleros.volume') ?? 70;
  function applyVolume() {
    const v = +vol.value;
    $('#volVal').textContent = v;
    $('#volumeBtn').textContent = v === 0 ? '🔇' : v < 40 ? '🔈' : v < 75 ? '🔉' : '🔊';
    localStorage.setItem('falleros.volume', v);
    window.FallerVolume = v / 100; // dla przyszłego odtwarzacza
  }
  vol.oninput = applyVolume;
  applyVolume();

  const powerScreen = $('#powerScreen');
  document.querySelectorAll('[data-power]').forEach(b => b.onclick = () => {
    $('#powerPop').hidden = true;
    const act = b.dataset.power;
    if (act === 'restart') return location.reload();
    powerScreen.classList.toggle('lock', act === 'lock');
    $('#powerMsg').textContent = act === 'lock' ? 'Ekran zablokowany' : "Faller'OS został wyłączony.";
    powerScreen.querySelector('small').textContent = act === 'lock' ? 'Kliknij, aby odblokować' : 'Kliknij, aby włączyć';
    powerScreen.dataset.mode = act;
    powerScreen.hidden = false;
  });
  powerScreen.onclick = () => {
    if (powerScreen.dataset.mode === 'off') return location.reload();
    powerScreen.hidden = true;
  };

  /* --- Zegar --- */
  function tick() {
    const d = new Date();
    $('#clock').textContent = d.toLocaleDateString('pl-PL', { weekday: 'short', day: 'numeric', month: 'short' }) + '  ' +
      d.toLocaleTimeString('pl-PL', { hour: '2-digit', minute: '2-digit' });
  }
  tick(); setInterval(tick, 10000);

  /* --- Skróty klawiszowe --- */
  document.addEventListener('keydown', e => {
    if (e.key === 'Escape' && !launcher.hidden) toggleLauncher(false);
  });

  /* Start: otwórz Pliki jak na makiecie */
  if (location.hash !== '#pusty') {
    const L = document.getElementById('windows');
    Apps.files.open();
    const w = L.lastElementChild; // przesuń w prawo, żeby logo na tapecie było widać
    w.style.left = Math.max(110, L.clientWidth - w.offsetWidth - 70) + 'px';
    w.style.top = Math.max(10, L.clientHeight - w.offsetHeight - 110) + 'px';
  }
})();
