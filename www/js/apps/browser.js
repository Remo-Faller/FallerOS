/* ===== Faller'OS — aplikacja „Przeglądarka” =====
 * Prosta przeglądarka z kartami oparta na <iframe>.
 * Uwaga: wiele serwisów (Google, YouTube, GitHub…) blokuje osadzanie w ramkach
 * (X-Frame-Options / CSP), więc takie strony pokażą błąd — wtedy jest link „otwórz w nowej karcie”.
 */
(function () {
  const START = 'faller://start';
  const SEARCH = q => 'https://pl.wikipedia.org/w/index.php?search=' + encodeURIComponent(q); // Wikipedia pozwala na osadzanie
  const SITES = [
    { name: 'Wikipedia', ico: '📚', url: 'https://pl.wikipedia.org/wiki/Synthwave' },
    { name: 'OpenStreetMap', ico: '🗺', url: 'https://www.openstreetmap.org/export/embed.html?bbox=19.85,50.02,20.05,50.10&layer=mapnik' },
    { name: 'Example', ico: '🌐', url: 'https://example.com' },
    { name: 'O systemie', ico: '💜', url: 'faller://about' },
  ];

  /** Zamienia wpis z paska adresu na URL (albo wyszukiwanie). */
  function normalize(input) {
    const s = input.trim();
    if (!s) return START;
    if (/^faller:\/\//i.test(s)) return s.toLowerCase();
    if (/^https?:\/\//i.test(s)) return s;
    if (/^[\w-]+(\.[\w-]+)+(:\d+)?(\/\S*)?$/.test(s) && !s.includes(' ')) return 'https://' + s;
    return SEARCH(s);
  }

  function internalPage(url, navigate) {
    const div = document.createElement('div');
    div.className = 'br-start';
    if (url === 'faller://about') {
      div.innerHTML = `<img src="img/logo.svg" alt=""><h1>Faller<span>'OS</span></h1>
        <p>Wersja 1.0 (Preview) · Faller Desktop · Faller WM</p>
        <p style="max-width:460px;text-align:center;opacity:.8">System stworzony z myślą o przyszłości. Otwartoźródłowy, elastyczny i gotowy na wszystko.</p>
        <div class="sites"><button data-u="${START}"><span class="s-ico">🏠</span>Strona startowa</button></div>`;
    } else if (url === START) {
      div.innerHTML = `<img src="img/logo.svg" alt=""><h1>Faller<span>'OS</span></h1>
        <form><input name="q" placeholder="Szukaj w Wikipedii lub wpisz adres…" autocomplete="off"></form>
        <div class="sites">${SITES.map(s => `<button data-u="${s.url}"><span class="s-ico">${s.ico}</span>${s.name}</button>`).join('')}</div>`;
      div.querySelector('form').onsubmit = e => { e.preventDefault(); navigate(normalize(e.target.q.value)); };
    } else {
      div.innerHTML = `<h1>404</h1><p>Nie ma takiej strony: ${url.replace(/</g, '&lt;')}</p><div class="sites"><button data-u="${START}"><span class="s-ico">🏠</span>Strona startowa</button></div>`;
    }
    div.querySelectorAll('[data-u]').forEach(b => { b.onclick = () => navigate(b.dataset.u); });
    return div;
  }

  const titleOf = url => url === START ? 'Nowa karta' : url.startsWith('faller://') ? url.slice(9) : url.replace(/^https?:\/\//, '').split(/[/?#]/)[0];

  function render(body, api, firstUrl) {
    body.innerHTML = `
      <div class="browser">
        <div class="br-tabs"><button class="br-newtab" title="Nowa karta">＋</button></div>
        <div class="br-bar">
          <button data-act="back" title="Wstecz">←</button>
          <button data-act="fwd" title="Dalej">→</button>
          <button data-act="reload" title="Odśwież">⟳</button>
          <button data-act="home" title="Strona startowa">⌂</button>
          <input class="br-url" spellcheck="false" aria-label="Adres">
        </div>
        <div class="br-view"></div>
        <div class="br-note"></div>
      </div>`;
    const tabsEl = body.querySelector('.br-tabs');
    const newTabBtn = body.querySelector('.br-newtab');
    const urlIn = body.querySelector('.br-url');
    const viewEl = body.querySelector('.br-view');
    const note = body.querySelector('.br-note');
    const btn = a => body.querySelector(`[data-act="${a}"]`);

    const tabs = []; // { hist: [], i, el }
    let cur = null;

    function show() {
      const t = cur, url = t.hist[t.i];
      viewEl.innerHTML = '';
      if (url.startsWith('faller://')) {
        viewEl.appendChild(internalPage(url, u => nav(u)));
        note.textContent = 'Strona wewnętrzna Faller\'OS';
      } else {
        const f = document.createElement('iframe');
        f.src = url;
        f.setAttribute('sandbox', 'allow-scripts allow-same-origin allow-forms allow-popups');
        f.setAttribute('referrerpolicy', 'no-referrer');
        viewEl.appendChild(f);
        note.innerHTML = 'Pusta strona? Ten serwis blokuje wyświetlanie w ramce. ';
        const a = document.createElement('a');
        a.href = url; a.target = '_blank'; a.rel = 'noopener'; a.textContent = 'Otwórz w nowej karcie ↗';
        note.appendChild(a);
      }
      urlIn.value = url === START ? '' : url;
      btn('back').disabled = t.i === 0;
      btn('fwd').disabled = t.i >= t.hist.length - 1;
      drawTabs();
      api.setTitle('Przeglądarka — ' + titleOf(url));
      if (url === START) viewEl.querySelector('input')?.focus();
    }

    function drawTabs() {
      tabsEl.querySelectorAll('.br-tab').forEach(e => e.remove());
      tabs.forEach(t => {
        const b = document.createElement('div');
        b.className = 'br-tab' + (t === cur ? ' active' : '');
        b.setAttribute('role', 'tab');
        b.innerHTML = `<span class="tt"></span><span class="x" title="Zamknij kartę">✕</span>`;
        b.querySelector('.tt').textContent = titleOf(t.hist[t.i]);
        b.onclick = () => { cur = t; show(); };
        b.querySelector('.x').onclick = ev => { ev.stopPropagation(); closeTab(t); };
        tabsEl.insertBefore(b, newTabBtn);
      });
    }

    function nav(url) {
      cur.hist = cur.hist.slice(0, cur.i + 1);
      cur.hist.push(url);
      cur.i++;
      show();
    }

    function newTab(url = START) {
      const t = { hist: [url], i: 0 };
      tabs.push(t); cur = t; show();
    }

    function closeTab(t) {
      const i = tabs.indexOf(t);
      tabs.splice(i, 1);
      if (!tabs.length) return api.close();
      if (cur === t) cur = tabs[Math.max(0, i - 1)];
      show();
    }

    urlIn.addEventListener('keydown', e => { if (e.key === 'Enter') { nav(normalize(urlIn.value)); urlIn.blur(); } });
    urlIn.addEventListener('focus', () => urlIn.select());
    btn('back').onclick = () => { if (cur.i > 0) { cur.i--; show(); } };
    btn('fwd').onclick = () => { if (cur.i < cur.hist.length - 1) { cur.i++; show(); } };
    btn('reload').onclick = () => show();
    btn('home').onclick = () => nav(START);
    newTabBtn.onclick = () => newTab();

    newTab(firstUrl || START);
  }

  window.Apps = window.Apps || {};
  window.Apps.browser = {
    title: 'Przeglądarka', icon: '🌐',
    open(url) {
      return WM.open({ appId: 'browser', title: 'Przeglądarka', icon: '🌐', width: 900, height: 560, render: (b, api) => render(b, api, url) });
    },
  };
})();
