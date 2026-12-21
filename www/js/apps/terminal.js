/* ===== Faller'OS — aplikacja „Terminal” =====
 * Registers Apps.terminal for the desktop. The terminal itself lives in
 * js/terminal/ (vfs.js, python.js, terminal.js) and css/terminal.css; they are
 * loaded on first open so the desktop starts fast.
 */
(function () {
  const BASE = (document.currentScript && document.currentScript.src.replace(/js\/apps\/terminal\.js.*$/, "")) || "";
  const SCRIPTS = ["js/terminal/vfs.js", "js/terminal/python.js", "js/terminal/terminal.js"];
  let ready = null;

  function loadScript(src) {
    return new Promise((resolve, reject) => {
      const s = document.createElement("script");
      s.src = BASE + src;
      s.onload = resolve;
      s.onerror = () => reject(new Error("Nie udało się wczytać " + src));
      document.head.appendChild(s);
    });
  }

  function loadAll() {
    if (ready) return ready;
    if (!document.querySelector('link[data-app="terminal"]')) {
      const link = document.createElement("link");
      link.rel = "stylesheet";
      link.href = BASE + "css/terminal.css";
      link.dataset.app = "terminal";
      document.head.appendChild(link);
    }
    ready = SCRIPTS.reduce((p, src) => p.then(() => loadScript(src)), Promise.resolve());
    ready.catch(() => { ready = null; });
    return ready;
  }

  window.Apps = window.Apps || {};
  window.Apps.terminal = {
    title: "Terminal",
    icon: "⌨",
    /** Opens a new terminal window. options.cwd: start directory (e.g. from Pliki). */
    open(options) {
      const opts = options || {};
      return WM.open({
        appId: "terminal", title: "Terminal", icon: "⌨", width: 720, height: 440,
        render(body, api) {
          body.style.background = "#05040c";
          loadAll().then(() => {
            const term = new FallerTerminal(body, {
              cwd: opts.cwd,
              onPrompt: (cwd) => api.setTitle("root@faller: " + cwd),
              onExit: () => api.close(),
            });
            body._fallerTerminal = term;
            api.onClose(() => term.destroy());
          }).catch((e) => {
            body.textContent = e.message;
            body.style.cssText += ";color:#ff5c8a;padding:12px;font-family:var(--mono)";
          });
        },
      });
    },
  };
})();
