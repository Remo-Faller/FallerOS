/* ===== Faller'OS — menedżer okien (Faller WM) ===== */
(function () {
  const layer = () => document.getElementById('windows');
  const windows = new Map(); // id -> { el, appId }
  let zTop = 100, seq = 0, cascade = 0;
  const listeners = new Set();
  const emit = () => listeners.forEach(fn => fn());

  function focus(id) {
    const w = windows.get(id);
    if (!w) return;
    w.el.classList.remove('minimized');
    w.el.style.zIndex = ++zTop;
    windows.forEach(o => o.el.classList.toggle('focused', o === w));
    emit();
  }

  function close(id) {
    const w = windows.get(id);
    if (!w) return;
    w.onClose?.();
    w.el.remove();
    windows.delete(id);
    emit();
  }

  function minimize(id) {
    const w = windows.get(id);
    if (!w) return;
    w.el.classList.add('minimized');
    w.el.classList.remove('focused');
    emit();
  }

  function toggleMax(id) {
    windows.get(id)?.el.classList.toggle('maximized');
  }

  /** Przeciąganie myszą/dotykiem (Pointer Events). */
  function drag(handle, onMove, onEnd) {
    handle.addEventListener('pointerdown', e => {
      if (e.button !== 0 || e.target.closest('button')) return;
      e.preventDefault();
      const sx = e.clientX, sy = e.clientY;
      document.body.classList.add('dragging');
      const move = ev => onMove(ev.clientX - sx, ev.clientY - sy, ev);
      const up = () => {
        document.body.classList.remove('dragging');
        window.removeEventListener('pointermove', move);
        window.removeEventListener('pointerup', up);
        onEnd?.();
      };
      onMove.start?.();
      window.addEventListener('pointermove', move);
      window.addEventListener('pointerup', up);
    });
  }

  /**
   * Otwiera okno.
   * opts: { appId, title, icon, width, height, x, y, render(body, api) }
   */
  function open(opts) {
    const id = 'w' + (++seq);
    const L = layer();
    const W = Math.min(opts.width || 720, L.clientWidth - 40);
    const H = Math.min(opts.height || 460, L.clientHeight - 110);
    const x = opts.x ?? Math.max(110, (L.clientWidth - W) / 2 - 60 + cascade * 28);
    const y = opts.y ?? Math.max(10, (L.clientHeight - H) / 2 - 50 + cascade * 28);
    cascade = (cascade + 1) % 6;

    const el = document.createElement('section');
    el.className = 'window';
    el.dataset.app = opts.appId;
    el.setAttribute('role', 'dialog');
    el.setAttribute('aria-label', opts.title);
    Object.assign(el.style, { left: x + 'px', top: y + 'px', width: W + 'px', height: H + 'px' });
    el.innerHTML = `
      <div class="titlebar">
        <span class="t-ico"></span><span class="t-title"></span>
        <div class="t-btns">
          <button class="min" title="Minimalizuj">—</button>
          <button class="max" title="Maksymalizuj">▢</button>
          <button class="close" title="Zamknij">✕</button>
        </div>
      </div>
      <div class="win-body"></div>
      <div class="resize-handle"></div>`;
    el.querySelector('.t-ico').textContent = opts.icon || '';
    el.querySelector('.t-title').textContent = opts.title;

    const bar = el.querySelector('.titlebar');
    bar.querySelector('.min').onclick = () => minimize(id);
    bar.querySelector('.max').onclick = () => toggleMax(id);
    bar.querySelector('.close').onclick = () => close(id);
    bar.addEventListener('dblclick', e => { if (!e.target.closest('button')) toggleMax(id); });
    el.addEventListener('pointerdown', () => focus(id), true);

    // Przesuwanie
    let ox, oy;
    const mv = (dx, dy) => {
      if (el.classList.contains('maximized')) return;
      const maxX = L.clientWidth - 60, maxY = L.clientHeight - 36;
      el.style.left = Math.min(maxX, Math.max(-W + 80, ox + dx)) + 'px';
      el.style.top = Math.min(maxY, Math.max(0, oy + dy)) + 'px';
    };
    mv.start = () => { ox = el.offsetLeft; oy = el.offsetTop; };
    drag(bar, mv);

    // Zmiana rozmiaru
    let ow, oh;
    const rs = (dx, dy) => {
      el.style.width = Math.max(320, ow + dx) + 'px';
      el.style.height = Math.max(200, oh + dy) + 'px';
    };
    rs.start = () => { ow = el.offsetWidth; oh = el.offsetHeight; };
    drag(el.querySelector('.resize-handle'), rs);

    L.appendChild(el);
    const w = { el, appId: opts.appId };
    windows.set(id, w);
    const api = {
      id,
      setTitle: t => { el.querySelector('.t-title').textContent = t; el.setAttribute('aria-label', t); },
      close: () => close(id),
      onClose: fn => { w.onClose = fn; },
    };
    opts.render?.(el.querySelector('.win-body'), api);
    focus(id);
    return api;
  }

  /** Okna danej aplikacji (do kropki w doku i przełączania). */
  function byApp(appId) {
    return [...windows.entries()].filter(([, w]) => w.appId === appId).map(([id, w]) => ({ id, ...w }));
  }

  // Kliknięcie w <iframe> (gra, przeglądarka) nie wywołuje pointerdown w dokumencie,
  // ale okno główne traci wtedy fokus — podnieś okno, które zawiera aktywną ramkę.
  window.addEventListener('blur', () => setTimeout(() => {
    const f = document.activeElement;
    if (f && f.tagName === 'IFRAME') {
      for (const [id, w] of windows) if (w.el.contains(f)) { if (!w.el.classList.contains('focused')) focus(id); break; }
    }
  }));

  window.WM = {
    open, close, focus, minimize, byApp,
    isFocused: id => windows.get(id)?.el.classList.contains('focused'),
    isMinimized: id => windows.get(id)?.el.classList.contains('minimized'),
    onChange: fn => listeners.add(fn),
  };
})();
