/*
 * Faller'OS Python runtime (FallerPython)
 * Real CPython compiled to WebAssembly via Pyodide, loaded on first use.
 * Files in the Faller'OS home (/home/root) and /tmp are mirrored into Python's
 * filesystem before code runs and copied back afterwards, so open("x.txt", "w")
 * in Python shows up in `ls` and in the other apps.
 */
(function (global) {
  "use strict";

  const PYODIDE_VERSION = "314.0.8";
  // Can be overridden before this script loads, e.g. to self-host Pyodide.
  const INDEX_URL = global.FALLER_PYODIDE_URL || `https://cdn.jsdelivr.net/pyodide/v${PYODIDE_VERSION}/full/`;
  const HOME = global.FallerVFS.HOME; // /home/root on Faller Desktop
  const MIRRORED = [HOME, "/tmp"];

  let loading = null;
  let pyodide = null;
  // Where output goes right now. Set by run()/console callers.
  let sink = { out: (s) => console.log(s), err: (s) => console.error(s) };

  function load(onStatus) {
    if (loading) return loading;
    loading = (async () => {
      onStatus && onStatus(`Wczytywanie Pythona (Pyodide ${PYODIDE_VERSION})...`);
      const { loadPyodide } = await import(INDEX_URL + "pyodide.mjs");
      const py = await loadPyodide({
        indexURL: INDEX_URL,
        // input() has to be synchronous on the main thread, so it uses the browser prompt.
        stdin: () => {
          const answer = global.prompt("Python input() — wpisz odpowiedź:");
          if (answer === null) return null; // EOF
          sink.out(answer + "\n");
          return answer + "\n";
        },
        stdout: (s) => sink.out(s + "\n"),
        stderr: (s) => sink.err(s + "\n"),
      });
      py.runPython(`
import os, sys
os.environ["USER"] = "root"
`);
      py.runPython(`import os; os.environ["HOME"] = ${JSON.stringify(HOME)}`);
      pyodide = py;
      return py;
    })();
    loading.catch(() => { loading = null; });
    return loading;
  }

  // ---- VFS <-> Python filesystem mirroring ----------------------------------

  const decoder = new TextDecoder("utf-8");

  function pushToPython(py) {
    const FS = py.FS;
    for (const base of MIRRORED) {
      FS.mkdirTree(base);
      // 1. Remove what no longer exists in the VFS (or changed type).
      (function prune(path) {
        for (const name of FS.readdir(path)) {
          if (name === "." || name === "..") continue;
          const child = path + "/" + name;
          const isDir = FS.isDir(FS.stat(child).mode);
          if (isDir) {
            prune(child);
            if (!FallerVFS.isDir(child)) FS.rmdir(child);
          } else if (!FallerVFS.isFile(child)) {
            FS.unlink(child);
          }
        }
      })(base);
      // 2. Write only what differs, so files Python still holds open are not truncated.
      FallerVFS.walk(base, (path, node) => {
        if (node.type === "dir") { FS.mkdirTree(path); return; }
        let same = false;
        try { same = decoder.decode(FS.readFile(path)) === node.content; } catch (e) { /* missing */ }
        if (!same) FS.writeFile(path, node.content);
      });
    }
  }

  function pullFromPython(py) {
    const FS = py.FS;
    for (const base of MIRRORED) {
      const seen = new Set();
      (function visit(path) {
        let stat;
        try { stat = FS.stat(path); } catch (e) { return; }
        seen.add(path);
        if (FS.isDir(stat.mode)) {
          if (!FallerVFS.isDir(path)) {
            if (FallerVFS.exists(path)) FallerVFS.remove(path, "/", { recursive: true });
            FallerVFS.mkdir(path, "/", { parents: true });
          }
          for (const name of FS.readdir(path)) {
            if (name === "." || name === "..") continue;
            visit(path + "/" + name);
          }
        } else if (FS.isFile(stat.mode)) {
          const text = decoder.decode(FS.readFile(path));
          let current = null;
          try { current = FallerVFS.readFile(path, "/"); } catch (e) { /* new file */ }
          if (current !== text) {
            if (FallerVFS.isDir(path)) FallerVFS.remove(path, "/", { recursive: true });
            FallerVFS.writeFile(path, text, "/");
          }
        }
      })(base);
      // Remove what Python deleted.
      const stale = [];
      FallerVFS.walk(base, (path) => { if (!seen.has(path)) stale.push(path); });
      for (const path of stale.reverse()) {
        if (FallerVFS.exists(path, "/")) FallerVFS.remove(path, "/", { recursive: true });
      }
    }
  }

  function setCwd(py, cwd) {
    py.runPython(`import os\ntry:\n    os.chdir(${JSON.stringify(cwd)})\nexcept OSError:\n    os.chdir(${JSON.stringify(HOME)})`);
  }

  function getCwd(py) {
    return py.runPython("import os; os.getcwd()");
  }

  // ---- Public API -------------------------------------------------------------

  const FallerPython = {
    version: PYODIDE_VERSION,
    get loaded() { return !!pyodide; },
    load,

    /**
     * Run a whole program (a file or `python -c`).
     * io: { out(text), err(text), cwd, argv: [...], filename, onStatus }
     * Resolves to the exit code.
     */
    async run(code, io) {
      const py = await load(io.onStatus);
      sink = io;
      pushToPython(py);
      setCwd(py, io.cwd || HOME);
      const argv = io.argv || [""];
      py.globals.set("__faller_argv", py.toPy(argv));
      py.runPython("import sys; sys.argv = list(__faller_argv); del __faller_argv");
      const globals = py.toPy({ __name__: "__main__", __file__: io.filename || "<string>" });
      let code_ = 0;
      try {
        await py.runPythonAsync(code, { globals, filename: io.filename || "<string>" });
      } catch (e) {
        code_ = handleError(py, e, io);
      } finally {
        globals.destroy();
        try { pullFromPython(py); } catch (e) { console.error(e); }
        py.runPython("import sys; sys.stdout.flush(); sys.stderr.flush()");
      }
      return code_;
    },

    /** Install a package with micropip (needs internet in the browser). */
    async pip(packages, io) {
      const py = await load(io.onStatus);
      sink = io;
      await py.loadPackage("micropip", { messageCallback: (m) => io.out(m + "\n"), errorCallback: (m) => io.err(m + "\n") });
      let micropip;
      try { micropip = py.pyimport("micropip"); } catch (e) {
        io.err("pip: could not load micropip (Pyodide's package installer). Check the internet connection.\n");
        return 1;
      }
      try {
        for (const p of packages) {
          io.out(`Collecting ${p}\n`);
          await micropip.install(p);
          io.out(`Successfully installed ${p}\n`);
        }
        return 0;
      } catch (e) {
        io.err(String(e.message || e).trim().split("\n").pop() + "\n");
        return 1;
      } finally {
        micropip.destroy();
      }
    },

    /** Interactive interpreter (>>> prompt). */
    async createConsole(io) {
      const py = await load(io.onStatus);
      const mod = py.pyimport("pyodide.console");
      const pyconsole = mod.PyodideConsole(py.globals);
      const reprShorten = mod.repr_shorten;
      const banner = `Python ${py.runPython("import sys; sys.version.split()[0]")} (Pyodide ${py.version}) on Faller'OS\nType "help", "copyright", "credits" or "license" for more information.`;
      // mod stays alive: repr_shorten and PyodideConsole are borrowed from it.
      const helperNs = py.globals.get("dict")();
      const awaitFut = py.runPython(`
import builtins
from pyodide.ffi import to_js
async def await_fut(fut):
    res = await fut
    if res is not None:
        builtins._ = res
    return to_js([res], depth=1)
await_fut
`, { globals: helperNs });
      helperNs.destroy();

      let cwd = io.cwd || HOME;
      pushToPython(py);
      setCwd(py, cwd);

      return {
        banner,
        /**
         * Feed one line. Resolves to { more: bool, exit: bool }.
         * more = waiting for the rest of a block ("... " prompt).
         */
        async push(line) {
          sink = io;
          pyconsole.stdout_callback = (s) => io.out(s);
          pyconsole.stderr_callback = (s) => io.err(s);
          pushToPython(py);
          setCwd(py, cwd);
          const fut = pyconsole.push(line);
          const state = fut.syntax_check;
          if (state === "incomplete") { fut.destroy(); return { more: true, exit: false }; }
          if (state === "syntax-error") {
            io.err(fut.formatted_error.trimEnd() + "\n");
            fut.destroy();
            return { more: false, exit: false };
          }
          const wrapped = awaitFut(fut);
          let exit = false;
          try {
            const [value] = await wrapped;
            if (value !== undefined) {
              io.out(reprShorten.callKwargs(value, { separator: "\n<long output truncated>\n" }) + "\n");
            }
            if (value instanceof py.ffi.PyProxy) value.destroy();
          } catch (e) {
            const msg = fut.formatted_error || e.message || String(e);
            if (/SystemExit/.test(msg)) exit = true;
            else io.err(msg.trimEnd() + "\n");
          } finally {
            fut.destroy();
            wrapped.destroy();
            try { cwd = getCwd(py); } catch (e) { /* keep old cwd */ }
            try { pullFromPython(py); } catch (e) { console.error(e); }
          }
          return { more: false, exit };
        },
        /** Drop a half-typed block (Ctrl+C). */
        cancel() { pyconsole.buffer.clear(); },
        /** Tab completion: returns { matches: [...], start: index }. */
        complete(line) {
          const res = pyconsole.complete(line);
          const [matches, start] = res.toJs();
          res.destroy();
          return { matches: Array.from(matches), start };
        },
        get cwd() { return cwd; },
        /** Start directory for the next session (the shell's cwd). */
        chdir(path) { cwd = path; },
        destroy() {
          try { pyconsole.destroy(); awaitFut.destroy(); mod.destroy(); } catch (e) { /* already gone */ }
        },
      };
    },
  };

  function handleError(py, e, io) {
    const msg = String(e && e.message || e);
    const m = msg.match(/SystemExit: ?(.*)\s*$/);
    if (m) {
      const val = m[1].trim();
      if (!val || val === "None") return 0;
      if (/^-?\d+$/.test(val)) return parseInt(val, 10);
      io.err(val + "\n");
      return 1;
    }
    if (e && e.constructor && e.constructor.name === "PythonError") {
      io.err(cleanTraceback(msg));
      return 1;
    }
    io.err(msg + "\n");
    return 1;
  }

  // Hide Pyodide's own frames from tracebacks so they look like normal CPython.
  function cleanTraceback(msg) {
    const lines = msg.split("\n");
    const out = [];
    let skip = false;
    for (const line of lines) {
      if (/^\s+File "\/lib\/python[^"]*\/(_pyodide|pyodide)\//.test(line)) { skip = true; continue; }
      if (skip && /^\s{4,}/.test(line)) continue;
      skip = false;
      out.push(line);
    }
    return out.join("\n").trimEnd() + "\n";
  }

  global.FallerPython = FallerPython;
})(window);
