/* ===== Faller'OS — odtwarzacz multimediów ===== */
(function () {
  window.Apps = window.Apps || {};
  window.Apps.player = {
    title: 'Odtwarzacz', icon: '🎵',
    /** path: absolute virtual-FS path to audio/video (optional). Empty files play the built-in demo track. */
    open(path) {
      return WM.open({
        appId: 'player', title: path ? path.split('/').pop() + ' — Odtwarzacz' : 'Odtwarzacz', icon: '🎵', width: 820, height: 520,
        render(body, api) {
          let timer;
          FallerFrame(body, 'apps/player/index.html', path, f => {
            // Follow the top-bar volume (window.FallerVolume, 0..1).
            let last = null;
            const sync = () => {
              const v = window.FallerVolume ?? 0.8;
              if (v !== last) { last = v; f.contentWindow?.postMessage({ type: 'faller:volume', value: v }, '*'); }
            };
            sync(); timer = setInterval(sync, 300);
          });
          api.onClose(() => clearInterval(timer));
        },
      });
    },
  };

  /** Shared by viewer and player: iframe app + file hand-off over postMessage (works on file:// too). */
  window.FallerFrame = window.FallerFrame || function (body, url, path, onReady) {
    const f = document.createElement('iframe');
    f.src = url;
    f.allow = 'autoplay';
    f.style.cssText = 'width:100%;height:100%;border:0;display:block;background:#0b0620';
    body.style.padding = '0';
    body.appendChild(f);
    f.addEventListener('load', () => {
      if (path) {
        let src = '';
        try { src = String(FS.readFile(path) || '').trim(); } catch (e) { /* missing file: open empty */ }
        if (!/^(data:|https?:|blob:)/.test(src)) src = '';
        f.contentWindow.postMessage({ type: 'faller:open', name: path.split('/').pop(), src }, '*');
      }
      onReady?.(f);
      f.contentWindow.focus();
    });
    return f;
  };
})();
