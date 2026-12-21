/* ===== Faller'OS — wirtualny system plików =====
 * Drzewo katalogów trzymane w localStorage. Wspólne API dla Plików, terminala itd.
 * Węzeł: { type: 'dir', children: {name: node}, mtime } | { type: 'file', content, mtime }
 */
(function () {
  const KEY = 'falleros.fs.v1';
  const HOME = '/home/root';

  function dir(children = {}) { return { type: 'dir', children, mtime: Date.now() }; }
  function file(content = '') { return { type: 'file', content, mtime: Date.now() }; }

  function defaultTree() {
    return dir({
      bin: dir(), etc: dir({ hostname: file('faller\n'), 'os-release': file('NAME="Faller\'OS"\nVERSION="1.0 (Preview)"\n') }),
      tmp: dir(),
      home: dir({
        root: dir({
          Desktop: dir({ 'witaj.txt': file('Witaj w Faller\'OS!\n\nTo jest wersja podglądowa systemu.\nKliknij dwukrotnie plik, aby go otworzyć.\n') }),
          Dokumenty: dir({ 'notatki.txt': file('Lista zadań:\n- terminal\n- python\n- Jazda Po Kablach\n'), 'skrypt.py': file('print("Witaj z Faller\'OS!")\n') }),
          Pobrane: dir(),
          Muzyka: dir({ 'synthwave_mix.mp3': file('') }),
          Obrazy: dir({ 'tapeta.png': file('') }),
          Wideo: dir(),
          Szablony: dir(),
          Publiczny: dir(),
          '.Trash': dir(),
        }),
      }),
    });
  }

  let root;
  try { root = JSON.parse(localStorage.getItem(KEY)) || defaultTree(); }
  catch { root = defaultTree(); }
  const listeners = new Set();

  function save() {
    try { localStorage.setItem(KEY, JSON.stringify(root)); } catch { /* brak miejsca — ignoruj */ }
    listeners.forEach(fn => fn());
  }

  /** Zamienia ścieżkę (względną lub z ~) na absolutną, znormalizowaną. */
  function resolve(path, cwd = HOME) {
    if (!path) return cwd;
    if (path === '~' || path.startsWith('~/')) path = HOME + path.slice(1);
    const parts = (path.startsWith('/') ? path : cwd + '/' + path).split('/');
    const out = [];
    for (const p of parts) {
      if (!p || p === '.') continue;
      if (p === '..') out.pop(); else out.push(p);
    }
    return '/' + out.join('/');
  }

  function getNode(path) {
    let node = root;
    for (const p of resolve(path).split('/').filter(Boolean)) {
      if (node.type !== 'dir' || !node.children[p]) return null;
      node = node.children[p];
    }
    return node;
  }

  function split(path) {
    const abs = resolve(path);
    const i = abs.lastIndexOf('/');
    return { parent: abs.slice(0, i) || '/', name: abs.slice(i + 1) };
  }

  function parentDir(path) {
    const { parent, name } = split(path);
    const p = getNode(parent);
    if (!p || p.type !== 'dir') throw new Error(`Nie ma takiego katalogu: ${parent}`);
    if (!name) throw new Error('Nieprawidłowa nazwa');
    return { dir: p, name };
  }

  const FS = {
    HOME,
    resolve,
    exists: p => !!getNode(p),
    isDir: p => getNode(p)?.type === 'dir',
    stat: p => getNode(p),
    /** Lista wpisów: [{name, type, size, mtime}] — katalogi najpierw. */
    list(path, { hidden = false } = {}) {
      const n = getNode(path);
      if (!n) throw new Error(`Nie ma takiego pliku lub katalogu: ${path}`);
      if (n.type !== 'dir') throw new Error(`To nie jest katalog: ${path}`);
      return Object.entries(n.children)
        .filter(([name]) => hidden || !name.startsWith('.'))
        .map(([name, c]) => ({ name, type: c.type, size: c.type === 'file' ? c.content.length : 0, mtime: c.mtime }))
        .sort((a, b) => (a.type === b.type ? a.name.localeCompare(b.name, 'pl') : a.type === 'dir' ? -1 : 1));
    },
    mkdir(path, { parents = false } = {}) {
      const abs = resolve(path);
      if (parents) {
        let cur = '';
        for (const p of abs.split('/').filter(Boolean)) {
          cur += '/' + p;
          const n = getNode(cur);
          if (!n) parentDir(cur).dir.children[p] = dir();
          else if (n.type !== 'dir') throw new Error(`To nie jest katalog: ${cur}`);
        }
      } else {
        const { dir: d, name } = parentDir(abs);
        if (d.children[name]) throw new Error(`Plik już istnieje: ${name}`);
        d.children[name] = dir();
        d.mtime = Date.now();
      }
      save();
    },
    readFile(path) {
      const n = getNode(path);
      if (!n) throw new Error(`Nie ma takiego pliku: ${path}`);
      if (n.type !== 'file') throw new Error(`To jest katalog: ${path}`);
      return n.content;
    },
    writeFile(path, content = '') {
      const { dir: d, name } = parentDir(path);
      const n = d.children[name];
      if (n && n.type === 'dir') throw new Error(`To jest katalog: ${path}`);
      if (n) { n.content = content; n.mtime = Date.now(); } else d.children[name] = file(content);
      save();
    },
    remove(path) {
      const { dir: d, name } = parentDir(path);
      if (!d.children[name]) throw new Error(`Nie ma takiego pliku: ${path}`);
      delete d.children[name];
      save();
    },
    rename(from, to) {
      const a = parentDir(from), b = parentDir(to);
      const n = a.dir.children[a.name];
      if (!n) throw new Error(`Nie ma takiego pliku: ${from}`);
      if (b.dir.children[b.name]) throw new Error(`Plik już istnieje: ${b.name}`);
      if (resolve(to).startsWith(resolve(from) + '/')) throw new Error('Nie można przenieść katalogu do jego wnętrza');
      delete a.dir.children[a.name];
      b.dir.children[b.name] = n;
      n.mtime = Date.now();
      save();
    },
    /** Przenosi do Kosza (~/.Trash), dodając numer przy konflikcie nazw. */
    trash(path) {
      const { name } = split(path);
      let target = name, i = 1;
      while (getNode(`${HOME}/.Trash/${target}`)) target = `${name} (${i++})`;
      FS.rename(path, `${HOME}/.Trash/${target}`);
    },
    emptyTrash() { getNode(`${HOME}/.Trash`).children = {}; save(); },
    reset() { root = defaultTree(); save(); },
    onChange(fn) { listeners.add(fn); return () => listeners.delete(fn); },
  };

  window.FS = FS;
})();
