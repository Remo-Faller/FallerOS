/* ===== Faller'OS — gra „Jazda Po Kablach” ===== */
(function () {
  window.Apps = window.Apps || {};
  window.Apps.snake = {
    title: 'Jazda Po Kablach', icon: '🐍',
    open() {
      return WM.open({
        appId: 'snake', title: 'Jazda Po Kablach', icon: '🐍', width: 860, height: 600,
        render(body) {
          const f = document.createElement('iframe');
          f.src = 'apps/snake/index.html';
          f.title = 'Jazda Po Kablach';
          f.style.cssText = 'width:100%;height:100%;border:0;display:block;background:#0b0620';
          body.style.padding = '0';
          body.appendChild(f);
          // Give the game keyboard focus as soon as the window opens.
          f.addEventListener('load', () => f.contentWindow.focus());
        },
      });
    },
  };
})();
