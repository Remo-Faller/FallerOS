/*
 * Faller'OS terminal (faller-terminal)
 * Usage:  const term = new FallerTerminal(document.querySelector("#host"));
 * Depends on js/vfs.js (FallerVFS) and js/python.js (FallerPython).
 */
(function (global) {
  "use strict";

  const VFS = global.FallerVFS;
  const USER = "root";
  const HOST = "faller";
  const HISTORY_KEY = "fallerOS.terminal.history";
  const BOOT_TIME = Date.now();

  function el(tag, cls, text) {
    const e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text !== undefined) e.textContent = text;
    return e;
  }

  function fsMessage(e) { return e instanceof VFS.FsError ? e.message : String(e && e.message || e); }

  // ---------------------------------------------------------------------------
  // Shell parsing: quotes, escapes, $VARS, globs, ; && || > >>
  // ---------------------------------------------------------------------------

  const STATUS_MARK = "\u0000?";

  function tokenize(line, env) {
    const tokens = [];
    let word = null; // { v, glob }
    let i = 0;
    const push = () => { if (word) { tokens.push({ t: "word", v: word.v, glob: word.glob }); word = null; } };
    const add = (s, glob) => { if (!word) word = { v: "", glob: false }; word.v += s; if (glob) word.glob = true; };
    const expandVar = (quoted) => {
      const m = line.slice(i + 1).match(/^(\{[A-Za-z_][A-Za-z0-9_]*\}|[A-Za-z_][A-Za-z0-9_]*|\?)/);
      if (!m) { add("$"); i++; return; }
      const name = m[1].replace(/[{}]/g, "");
      // $? is filled in when the command runs, so `false || echo $?` sees the right code.
      if (name === "?") add(STATUS_MARK);
      else add(env[name] !== undefined ? String(env[name]) : "");
      i += 1 + m[1].length;
    };
    while (i < line.length) {
      const c = line[i];
      if (c === " " || c === "\t") { push(); i++; continue; }
      if (c === "#" && !word) break; // comment
      if (c === "'") {
        const end = line.indexOf("'", i + 1);
        if (end < 0) throw new Error("unexpected EOF while looking for matching `''");
        add(line.slice(i + 1, end)); i = end + 1; continue;
      }
      if (c === '"') {
        i++;
        if (!word) word = { v: "", glob: false };
        while (i < line.length && line[i] !== '"') {
          if (line[i] === "\\" && i + 1 < line.length && '"\\$'.includes(line[i + 1])) { add(line[i + 1]); i += 2; }
          else if (line[i] === "$") expandVar(true);
          else { add(line[i]); i++; }
        }
        if (i >= line.length) throw new Error("unexpected EOF while looking for matching `\"'");
        i++; continue;
      }
      if (c === "\\") { add(line[i + 1] || ""); i += 2; continue; }
      if (c === "$") { expandVar(false); continue; }
      const two = line.slice(i, i + 2);
      if (two === "&&" || two === "||" || two === ">>") { push(); tokens.push({ t: "op", v: two }); i += 2; continue; }
      if (c === ";" || c === ">" || c === "|" || c === "<") { push(); tokens.push({ t: "op", v: c }); i++; continue; }
      if (c === "~" && !word && (line[i + 1] === undefined || line[i + 1] === "/" || line[i + 1] === " ")) { add(VFS.HOME); i++; continue; }
      add(c, c === "*" || c === "?");
      i++;
    }
    push();
    return tokens;
  }

  function globToRegex(pattern) {
    return new RegExp("^" + pattern.replace(/[.+^${}()|[\]\\]/g, "\\$&").replace(/\*/g, ".*").replace(/\?/g, ".") + "$");
  }

  function expandGlob(word, cwd) {
    const slash = word.lastIndexOf("/");
    const dirPart = slash >= 0 ? word.slice(0, slash + 1) : "";
    const pattern = word.slice(slash + 1);
    if (/[*?]/.test(dirPart)) return [word];
    let names;
    try { names = VFS.list(dirPart || ".", cwd); } catch (e) { return [word]; }
    const re = globToRegex(pattern);
    const matches = names.filter((n) => re.test(n) && (pattern.startsWith(".") || !n.startsWith(".")));
    return matches.length ? matches.map((n) => dirPart + n) : [word];
  }

  /** Split tokens into commands joined by ; && || with optional > / >> redirect. */
  function parse(tokens, cwd) {
    const list = [];
    let cur = { argv: [], redirect: null, joiner: ";" };
    let nextJoiner = ";";
    for (let i = 0; i < tokens.length; i++) {
      const tk = tokens[i];
      if (tk.t === "word") {
        if (tk.glob) cur.argv.push(...expandGlob(tk.v, cwd));
        else cur.argv.push(tk.v);
      } else if (tk.v === ">" || tk.v === ">>") {
        const target = tokens[++i];
        if (!target || target.t !== "word") throw new Error("syntax error near unexpected token `newline'");
        cur.redirect = { path: target.v, append: tk.v === ">>" };
      } else if (tk.v === "|" || tk.v === "<") {
        throw new Error(`'${tk.v}' is not supported yet in faller-terminal`);
      } else {
        if (!cur.argv.length) throw new Error(`syntax error near unexpected token \`${tk.v}'`);
        cur.joiner = nextJoiner;
        list.push(cur);
        nextJoiner = tk.v;
        cur = { argv: [], redirect: null, joiner: ";" };
      }
    }
    if (cur.argv.length) { cur.joiner = nextJoiner; list.push(cur); }
    return list;
  }

  function parseFlags(args, known) {
    const flags = new Set();
    const rest = [];
    let done = false;
    for (const a of args) {
      if (!done && a === "--") { done = true; continue; }
      if (!done && a.startsWith("-") && a.length > 1) {
        for (const ch of a.slice(1)) {
          if (!known.includes(ch)) return { error: `invalid option -- '${ch}'` };
          flags.add(ch);
        }
      } else rest.push(a);
    }
    return { flags, rest };
  }

  function formatDate(ms) {
    const d = new Date(ms);
    const mon = d.toLocaleString("en-US", { month: "short" });
    return `${mon} ${String(d.getDate()).padStart(2, " ")} ${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
  }

  // ---------------------------------------------------------------------------
  // Commands
  // ---------------------------------------------------------------------------

  const COMMANDS = {
    help: {
      desc: "show this list",
      run(args, io) {
        io.out("faller-terminal, built-in commands:\n\n");
        const names = Object.keys(COMMANDS).filter((n) => !COMMANDS[n].hidden).sort();
        for (const n of names) io.out(`  ${n.padEnd(10)} ${COMMANDS[n].desc}\n`);
        io.out("\nKeys: ↑/↓ history, Tab completion, Ctrl+C cancel, Ctrl+L clear.\n");
        return 0;
      },
    },

    ls: {
      desc: "list directory contents (-a all, -l long)",
      run(args, io) {
        const p = parseFlags(args, "alh1");
        if (p.error) { io.err(`ls: ${p.error}\n`); return 2; }
        const all = p.flags.has("a");
        const long = p.flags.has("l");
        const targets = p.rest.length ? p.rest : ["."];
        let code = 0;
        // Like bash: missing paths first, then plain files together, then each directory.
        const files = [], dirs = [];
        for (const t of targets) {
          if (!VFS.exists(t, io.cwd)) { io.err(`ls: cannot access '${t}': No such file or directory\n`); code = 2; }
          else if (VFS.isFile(t, io.cwd)) files.push({ name: t, path: VFS.normalize(t, io.cwd) });
          else dirs.push(t);
        }
        const groups = [];
        if (files.length) groups.push({ entries: files });
        for (const d of dirs) {
          let entries = VFS.list(d, io.cwd).map((n) => ({ name: n, path: VFS.normalize(d + "/" + n, io.cwd) }));
          if (all) entries.unshift({ name: ".", path: VFS.normalize(d, io.cwd) }, { name: "..", path: VFS.normalize(d + "/..", io.cwd) });
          else entries = entries.filter((e) => !e.name.startsWith("."));
          groups.push({ title: d, entries });
        }
        groups.forEach(({ title, entries }, idx) => {
          if (idx) io.out("\n");
          if (title && targets.length > 1) io.out(`${title}:\n`);
          if (long) {
            if (title) io.out(`total ${entries.length * 4}\n`);
            for (const e of entries) {
              const st = VFS.stat(e.path);
              const isDir = st.type === "dir";
              io.out(`${isDir ? "drwxr-xr-x" : "-rw-r--r--"} 1 root root ${String(st.size).padStart(6)} ${formatDate(st.mtime)} `);
              io.out(e.name + "\n", classFor(e.name, isDir));
            }
          } else {
            entries.forEach((e, i) => {
              io.out(e.name, classFor(e.name, VFS.isDir(e.path)));
              io.out(i < entries.length - 1 ? "  " : "\n");
            });
          }
        });
        return code;
      },
    },

    cd: {
      desc: "change directory",
      run(args, io, term) {
        let target = args[0] === undefined ? VFS.HOME : args[0];
        if (target === "-") target = term.env.OLDPWD || io.cwd;
        const abs = VFS.normalize(target, io.cwd);
        if (!VFS.exists(abs)) { io.err(`cd: ${args[0]}: No such file or directory\n`); return 1; }
        if (!VFS.isDir(abs)) { io.err(`cd: ${args[0]}: Not a directory\n`); return 1; }
        term.env.OLDPWD = term.cwd;
        term.cwd = abs;
        return 0;
      },
    },

    pwd: { desc: "print working directory", run(args, io) { io.out(io.cwd + "\n"); return 0; } },

    mkdir: {
      desc: "make directories (-p parents)",
      run(args, io) {
        const p = parseFlags(args, "pv");
        if (p.error) { io.err(`mkdir: ${p.error}\n`); return 1; }
        if (!p.rest.length) { io.err("mkdir: missing operand\n"); return 1; }
        let code = 0;
        for (const d of p.rest) {
          try {
            VFS.mkdir(d, io.cwd, { parents: p.flags.has("p") });
            if (p.flags.has("v")) io.out(`mkdir: created directory '${d}'\n`);
          } catch (e) {
            io.err(`mkdir: cannot create directory '${d}': ${fsMessage(e)}\n`);
            code = 1;
          }
        }
        return code;
      },
    },

    touch: {
      desc: "create an empty file",
      run(args, io) {
        if (!args.length) { io.err("touch: missing file operand\n"); return 1; }
        let code = 0;
        for (const f of args) {
          try { VFS.touch(f, io.cwd); } catch (e) { io.err(`touch: cannot touch '${f}': ${fsMessage(e)}\n`); code = 1; }
        }
        return code;
      },
    },

    cat: {
      desc: "print file contents",
      run(args, io) {
        if (!args.length) { io.err("cat: missing file operand\n"); return 1; }
        let code = 0;
        for (const f of args) {
          try { io.out(VFS.readFile(f, io.cwd)); } catch (e) { io.err(`cat: ${f}: ${fsMessage(e)}\n`); code = 1; }
        }
        return code;
      },
    },

    echo: {
      desc: "print text (-n no newline)",
      run(args, io) {
        const noNl = args[0] === "-n";
        io.out((noNl ? args.slice(1) : args).join(" ") + (noNl ? "" : "\n"));
        return 0;
      },
    },

    rm: {
      desc: "remove files (-r directories, -f force)",
      run(args, io) {
        const p = parseFlags(args, "rRfv");
        if (p.error) { io.err(`rm: ${p.error}\n`); return 1; }
        const recursive = p.flags.has("r") || p.flags.has("R");
        if (!p.rest.length) { io.err("rm: missing operand\n"); return 1; }
        let code = 0;
        for (const f of p.rest) {
          try {
            if (VFS.isDir(f, io.cwd) && !recursive) { io.err(`rm: cannot remove '${f}': Is a directory\n`); code = 1; continue; }
            VFS.remove(f, io.cwd, { recursive });
          } catch (e) {
            if (!p.flags.has("f")) { io.err(`rm: cannot remove '${f}': ${fsMessage(e)}\n`); code = 1; }
          }
        }
        return code;
      },
    },

    rmdir: {
      desc: "remove empty directories",
      run(args, io) {
        let code = 0;
        for (const d of args) {
          try {
            if (!VFS.isDir(d, io.cwd)) throw new VFS.FsError(VFS.exists(d, io.cwd) ? "ENOTDIR" : "ENOENT");
            VFS.remove(d, io.cwd, { dirOk: true });
          } catch (e) { io.err(`rmdir: failed to remove '${d}': ${fsMessage(e)}\n`); code = 1; }
        }
        return code;
      },
    },

    mv: {
      desc: "move or rename",
      run(args, io) {
        if (args.length < 2) { io.err("mv: missing file operand\n"); return 1; }
        const dst = args[args.length - 1];
        let code = 0;
        for (const src of args.slice(0, -1)) {
          try { VFS.move(src, dst, io.cwd); } catch (e) { io.err(`mv: cannot move '${src}': ${fsMessage(e)}\n`); code = 1; }
        }
        return code;
      },
    },

    cp: {
      desc: "copy (-r directories)",
      run(args, io) {
        const p = parseFlags(args, "rR");
        if (p.error) { io.err(`cp: ${p.error}\n`); return 1; }
        if (p.rest.length < 2) { io.err("cp: missing file operand\n"); return 1; }
        const dst = p.rest[p.rest.length - 1];
        let code = 0;
        for (const src of p.rest.slice(0, -1)) {
          try {
            if (VFS.isDir(src, io.cwd) && !p.flags.size) { io.err(`cp: -r not specified; omitting directory '${src}'\n`); code = 1; continue; }
            VFS.copy(src, dst, io.cwd);
          } catch (e) { io.err(`cp: cannot copy '${src}': ${fsMessage(e)}\n`); code = 1; }
        }
        return code;
      },
    },

    tree: {
      desc: "show a directory tree",
      run(args, io) {
        const start = args[0] || ".";
        if (!VFS.isDir(start, io.cwd)) { io.err(`${start} [error opening dir]\n`); return 2; }
        let dirs = 0, files = 0;
        io.out(start + "\n", "ft-dir");
        (function walk(path, prefix) {
          const names = VFS.list(path, io.cwd).filter((n) => !n.startsWith("."));
          names.forEach((n, i) => {
            const last = i === names.length - 1;
            const child = path + "/" + n;
            const isDir = VFS.isDir(child, io.cwd);
            io.out(prefix + (last ? "└── " : "├── "));
            io.out(n + "\n", classFor(n, isDir));
            if (isDir) { dirs++; walk(child, prefix + (last ? "    " : "│   ")); } else files++;
          });
        })(start, "");
        io.out(`\n${dirs} directories, ${files} files\n`);
        return 0;
      },
    },

    clear: { desc: "clear the screen", run(args, io, term) { term.clear(); return 0; } },

    neofetch: {
      desc: "show system information",
      run(args, io) {
        const up = Math.floor((Date.now() - BOOT_TIME) / 60000);
        const [w, h] = [global.screen ? screen.width : 1920, global.screen ? screen.height : 1080];
        // Values follow the mockup readout; CPU/Memory/Packages are the mockup's sample numbers.
        const info = [
          ["OS", "Faller'OS 1.0 (Preview)"],
          ["Kernel", "Linux 6.x"],
          ["Uptime", up < 60 ? `${up} mins` : `${Math.floor(up / 60)} hours, ${up % 60} mins`],
          ["Shell", "bash"],
          ["Resolution", `${w}x${h}`],
          ["DE", "Faller Desktop"],
          ["WM", "Faller WM"],
          ["CPU", "AMD Ryzen 5 5600X"],
          ["Memory", "1420MiB / 8032MiB"],
          ["Packages", "1532 (apt)"],
          ["Theme", "FallerDark"],
          ["Icons", "FallerNeon"],
          ["Terminal", "faller-terminal"],
        ];
        // Logo: the three slanted bars of the Faller'OS "F" (pink -> purple -> cyan).
        const logo = [
          ["        ▄▄▄▄▄▄▄▄▄▄▄▄▄▄", "ft-logo1"],
          ["       ██████████████▀", "ft-logo1"],
          ["      ▀▀▀▀▀▀▀▀▀▀▀▀▀▀ ", "ft-logo1"],
          ["     ▄▄▄▄▄▄▄▄▄▄▄     ", "ft-logo2"],
          ["    ██████████▀      ", "ft-logo2"],
          ["   ▀▀▀▀▀▀▀▀▀▀        ", "ft-logo2"],
          ["  ▄▄▄▄▄▄▄            ", "ft-logo3"],
          [" ██████▀             ", "ft-logo3"],
          ["▀▀▀▀▀▀               ", "ft-logo3"],
        ];
        const rows = Math.max(logo.length, info.length + 2);
        for (let i = 0; i < rows; i++) {
          const l = logo[i] || ["".padEnd(21), null];
          io.out(l[0].padEnd(21) + "   ", l[1]);
          const k = i - 0;
          if (k === 0) { io.out("root", "ft-key"); io.out("@"); io.out("faller", "ft-key"); }
          else if (k === 1) io.out("-----------");
          else if (info[k - 2]) { io.out(info[k - 2][0] + ": ", "ft-key"); io.out(info[k - 2][1]); }
          io.out("\n");
        }
        io.out("".padEnd(24));
        ["#ff2a6d", "#d300c5", "#7b2ff7", "#05d9e8", "#00ff9c", "#f9f871", "#ff8c42", "#ffffff"].forEach((c) => io.out("███", null, c));
        io.out("\n");
        return 0;
      },
    },

    nano: {
      desc: "edit a text file",
      run(args, io, term) {
        const file = args.find((a) => !a.startsWith("-"));
        if (file && VFS.isDir(file, io.cwd)) { io.err(`nano: ${file}: Is a directory\n`); return 1; }
        return term.openNano(file ? VFS.normalize(file, io.cwd) : null);
      },
    },

    python: {
      desc: "run Python 3 (REPL, file.py, -c code)",
      async run(args, io, term) {
        if (args[0] === "--version" || args[0] === "-V") {
          io.out(`Python 3 (Pyodide ${FallerPython.version})\n`);
          return 0;
        }
        const status = (m) => io.out(m + "\n", "ft-dim");
        try {
          if (!args.length || args[0] === "-i") return await term.startPythonRepl(status);
          if (args[0] === "-c") {
            if (args.length < 2) { io.err("Argument expected for the -c option\n"); return 2; }
            return await FallerPython.run(args[1], { ...io, argv: ["-c", ...args.slice(2)], filename: "<string>", onStatus: status });
          }
          if (args[0] === "-m" && args[1] === "pip") return await COMMANDS.pip.run(args.slice(2), io, term);
          const file = args[0];
          let code;
          try { code = VFS.readFile(file, io.cwd); } catch (e) {
            io.err(`python: can't open file '${VFS.normalize(file, io.cwd)}': [Errno 2] ${fsMessage(e)}\n`);
            return 2;
          }
          return await FallerPython.run(code, { ...io, argv: args, filename: VFS.normalize(file, io.cwd), onStatus: status });
        } catch (e) {
          io.err(`python: failed to start Python: ${e.message || e}\n(Python needs an internet connection the first time, to download Pyodide.)\n`);
          return 1;
        }
      },
    },

    python3: { hidden: true, desc: "", run(...a) { return COMMANDS.python.run(...a); } },

    pip: {
      desc: "install pure-Python packages (pip install name)",
      async run(args, io) {
        if (args[0] !== "install" || args.length < 2) { io.err("usage: pip install <package> [...]\n"); return 1; }
        try {
          return await FallerPython.pip(args.slice(1).filter((a) => !a.startsWith("-")), { ...io, onStatus: (m) => io.out(m + "\n", "ft-dim") });
        } catch (e) { io.err(`pip: ${e.message || e}\n`); return 1; }
      },
    },

    exit: {
      desc: "close the terminal",
      run(args, io, term) {
        if (term.options.onExit) setTimeout(() => term.options.onExit(), 0);
        else io.out("logout\n");
        return 0;
      },
    },

    whoami: { desc: "print user name", run(args, io) { io.out(USER + "\n"); return 0; } },
    hostname: { desc: "print host name", run(args, io) { io.out(HOST + "\n"); return 0; } },
    date: { desc: "print date and time", run(args, io) { io.out(new Date().toString() + "\n"); return 0; } },
    uname: {
      desc: "print system information (-a all)",
      run(args, io) {
        io.out(args.includes("-a") ? `Linux ${HOST} 6.x-faller #1 SMP PREEMPT_DYNAMIC Faller'OS x86_64 GNU/Linux\n` : "Linux\n");
        return 0;
      },
    },
    history: {
      desc: "show command history",
      run(args, io, term) {
        if (args[0] === "-c") { term.history = []; term.saveHistory(); return 0; }
        term.history.forEach((h, i) => io.out(`${String(i + 1).padStart(5)}  ${h}\n`));
        return 0;
      },
    },
    "reset-fs": {
      desc: "restore the default files (deletes your changes)",
      run(args, io, term) {
        VFS.reset();
        term.cwd = VFS.HOME;
        io.out("Filesystem restored to defaults.\n");
        return 0;
      },
    },
  };

  function classFor(name, isDir) {
    if (isDir) return "ft-dir";
    if (/\.py$/.test(name)) return "ft-py";
    if (/\.(png|jpe?g|gif|webp|svg)$/i.test(name)) return "ft-img";
    if (/\.(mp3|wav|ogg|mp4|webm)$/i.test(name)) return "ft-media";
    return null;
  }

  // ---------------------------------------------------------------------------
  // Terminal widget
  // ---------------------------------------------------------------------------

  class FallerTerminal {
    constructor(container, options) {
      this.options = options || {};
      this.cwd = this.options.cwd && VFS.isDir(this.options.cwd) ? VFS.normalize(this.options.cwd) : VFS.HOME;
      this.env = { HOME: VFS.HOME, USER, HOSTNAME: HOST, SHELL: "/bin/bash", "?": 0 };
      this.mode = "shell"; // shell | python | busy | nano
      this.history = this.loadHistory();
      this.histIndex = this.history.length;
      this.draft = "";
      this.queue = Promise.resolve();
      this.py = null;
      this.pyMore = false;
      this.pyHistory = [];

      this.root = el("div", "ft-terminal");
      this.screen = el("div", "ft-screen");
      this.output = el("div", "ft-output");
      this.inputLine = el("div", "ft-line ft-inputline");
      this.promptEl = el("span", "ft-prompt");
      this.beforeEl = el("span");
      this.cursorEl = el("span", "ft-cursor");
      this.afterEl = el("span");
      this.inputLine.append(this.promptEl, this.beforeEl, this.cursorEl, this.afterEl);
      this.input = el("textarea", "ft-hidden-input");
      this.input.setAttribute("autocapitalize", "off");
      this.input.setAttribute("autocomplete", "off");
      this.input.setAttribute("autocorrect", "off");
      this.input.setAttribute("spellcheck", "false");
      this.input.setAttribute("aria-label", "Wiersz poleceń terminala");
      this.screen.append(this.output, this.inputLine, this.input);
      this.root.append(this.screen);
      container.append(this.root);
      this.newLine();

      this.bindEvents();
      if (this.options.motd !== false) {
        this.write("Witaj w Faller'OS 1.0 (Preview)\n", "ft-accent");
        this.write("Wpisz 'help', aby zobaczyć listę poleceń.\n\n", "ft-dim");
      }
      this.renderPrompt();
      if (this.options.autofocus !== false) this.focus();
    }

    // ---- output ----

    newLine() {
      this.cur = el("div", "ft-line");
      this.output.append(this.cur);
    }

    /** Append text; "\n" starts a new line. cls = CSS class, color = inline color. */
    write(text, cls, color) {
      const parts = String(text).split("\n");
      parts.forEach((part, i) => {
        if (i > 0) this.newLine();
        if (part) {
          const span = el("span", cls || null, part);
          if (color) span.style.color = color;
          this.cur.append(span);
        }
      });
      this.trimScrollback();
      this.scrollToBottom();
    }

    trimScrollback() {
      const max = 2000;
      while (this.output.childElementCount > max) this.output.firstChild.remove();
    }

    scrollToBottom() { this.screen.scrollTop = this.screen.scrollHeight; }

    clear() {
      this.output.textContent = "";
      this.newLine();
    }

    ensureFreshLine() { if (this.cur.childNodes.length) this.newLine(); }

    // ---- prompt & input ----

    promptParts() {
      if (this.mode === "python") return [[this.pyMore ? "... " : ">>> ", "ft-prompt"]];
      const p = this.displayCwd();
      return [[`${USER}@${HOST}`, "ft-prompt"], [":", "ft-prompt"], [p, "ft-prompt-path"], ["$ ", "ft-prompt"]];
    }

    displayCwd() {
      return this.cwd === VFS.HOME ? "~" : this.cwd.startsWith(VFS.HOME + "/") ? "~" + this.cwd.slice(VFS.HOME.length) : this.cwd;
    }

    destroy() {
      this.destroyed = true;
      if (this.py) { this.py.destroy(); this.py = null; }
      this.root.remove();
    }

    renderPrompt() {
      if (this.options.onPrompt && this.mode !== "python") this.options.onPrompt(this.displayCwd());
      this.promptEl.textContent = "";
      for (const [t, c] of this.promptParts()) this.promptEl.append(el("span", c, t));
      this.inputLine.style.display = this.mode === "busy" || this.mode === "nano" ? "none" : "";
      this.renderInput();
      this.scrollToBottom();
    }

    renderInput() {
      const v = this.input.value;
      const pos = this.input.selectionStart ?? v.length;
      this.beforeEl.textContent = v.slice(0, pos);
      this.cursorEl.textContent = v[pos] || " ";
      this.afterEl.textContent = v.slice(pos + 1);
    }

    focus() { this.input.focus({ preventScroll: true }); }

    bindEvents() {
      this.screen.addEventListener("mouseup", () => {
        if (this.mode === "nano") return;
        // Keep text selection (for copying) working; only focus on a plain click.
        if (!String(global.getSelection && global.getSelection())) this.focus();
      });
      this.input.addEventListener("focus", () => this.root.classList.add("ft-focused"));
      this.input.addEventListener("blur", () => this.root.classList.remove("ft-focused"));
      this.input.addEventListener("keydown", (e) => this.onKey(e));
      this.input.addEventListener("input", () => this.onInput());
      for (const ev of ["keyup", "select", "click"]) this.input.addEventListener(ev, () => this.renderInput());
    }

    onInput() {
      const v = this.input.value;
      if (v.includes("\n")) {
        // Pasted text with newlines: run every full line, keep the last part as input.
        const lines = v.replace(/\r/g, "").split("\n");
        this.input.value = lines.pop();
        for (const line of lines) this.enqueue(line);
      }
      this.renderInput();
    }

    onKey(e) {
      if (this.mode === "nano") return;
      if (this.mode === "busy") { e.preventDefault(); return; }
      const key = e.key;
      if (key === "Enter") {
        e.preventDefault();
        const line = this.input.value;
        this.input.value = "";
        this.renderInput();
        this.enqueue(line);
      } else if (key === "ArrowUp" || key === "ArrowDown") {
        e.preventDefault();
        this.navigateHistory(key === "ArrowUp" ? -1 : 1);
      } else if (key === "Tab") {
        e.preventDefault();
        this.complete();
      } else if (e.ctrlKey && !e.altKey && (key === "c" || key === "C") && !this.hasSelection()) {
        e.preventDefault();
        this.ensureFreshLine();
        this.echoInput(this.input.value + "^C");
        this.input.value = "";
        if (this.mode === "python") {
          this.py && this.py.cancel();
          this.pyMore = false;
          this.write("KeyboardInterrupt\n", "ft-err");
        }
        this.histIndex = this.activeHistory().length;
        this.renderPrompt();
      } else if (e.ctrlKey && (key === "l" || key === "L")) {
        e.preventDefault();
        this.clear();
        this.renderPrompt();
      } else if (e.ctrlKey && (key === "d" || key === "D") && !this.input.value) {
        e.preventDefault();
        if (this.mode === "python") this.enqueue(null, true);
      } else if (e.ctrlKey && (key === "u" || key === "U")) {
        e.preventDefault();
        this.input.value = this.input.value.slice(this.input.selectionStart);
        this.input.setSelectionRange(0, 0);
        this.renderInput();
      } else if (e.ctrlKey && (key === "a" || key === "A")) {
        e.preventDefault();
        this.input.setSelectionRange(0, 0);
        this.renderInput();
      } else if (e.ctrlKey && (key === "e" || key === "E")) {
        e.preventDefault();
        const n = this.input.value.length;
        this.input.setSelectionRange(n, n);
        this.renderInput();
      } else {
        requestAnimationFrame(() => this.renderInput());
      }
    }

    hasSelection() { return !!String(global.getSelection && global.getSelection()); }

    echoInput(text) {
      for (const [t, c] of this.promptParts()) this.write(t, c);
      this.write(text + "\n");
    }

    enqueue(line, eof) {
      this.queue = this.queue.then(() => this.submit(line, eof)).catch((err) => {
        console.error(err);
        this.write(`faller-terminal: ${err.message || err}\n`, "ft-err");
        if (this.mode === "busy") this.mode = this.py ? "python" : "shell";
        this.renderPrompt();
      });
    }

    async submit(line, eof) {
      this.ensureFreshLine();
      if (this.mode === "python") {
        if (eof) { this.echoInput(""); this.exitPythonRepl(); return; }
        this.echoInput(line);
        if (line.trim()) this.pyHistory.push(line);
        this.histIndex = this.pyHistory.length;
        await this.pythonPush(line);
        return;
      }
      this.echoInput(line);
      if (line.trim()) {
        if (this.history[this.history.length - 1] !== line) this.history.push(line);
        if (this.history.length > 500) this.history.shift();
        this.saveHistory();
      }
      this.histIndex = this.history.length;
      this.draft = "";
      await this.runLine(line);
      if (this.mode === "busy") this.mode = "shell";
      this.renderPrompt();
    }

    async runLine(line) {
      if (!line.trim()) return;
      let list;
      try {
        list = parse(tokenize(line, { ...this.env, PWD: this.cwd }), this.cwd);
      } catch (e) {
        this.write(`bash: ${e.message}\n`, "ft-err");
        this.env["?"] = 2;
        return;
      }
      let last = 0;
      for (const cmd of list) {
        if (cmd.joiner === "&&" && last !== 0) continue;
        if (cmd.joiner === "||" && last === 0) continue;
        last = await this.runCommand(cmd);
        this.env["?"] = last;
      }
    }

    async runCommand(cmd) {
      cmd = { ...cmd, argv: cmd.argv.map((a) => a.split(STATUS_MARK).join(String(this.env["?"]))) };
      const [name, ...args] = cmd.argv;
      const def = Object.prototype.hasOwnProperty.call(COMMANDS, name) ? COMMANDS[name] : null;
      if (!def) {
        if (/\.py$/.test(name) && VFS.isFile(name, this.cwd)) return this.runCommand({ ...cmd, argv: ["python", ...cmd.argv] });
        this.write(`${name}: command not found\n`, "ft-err");
        return 127;
      }
      let buffer = "";
      const io = {
        cwd: this.cwd,
        out: cmd.redirect ? (t) => { buffer += t; } : (t, cls, color) => this.write(t, cls, color),
        err: (t) => this.write(t, "ft-err"),
      };
      if (cmd.redirect && (name === "nano" || (name.startsWith("python") && !args.length))) {
        cmd.redirect = null; // interactive programs ignore the redirect
        io.out = (t, cls, color) => this.write(t, cls, color);
      }
      this.mode = "busy";
      this.renderPrompt();
      let code;
      try {
        code = await def.run(args, io, this);
      } catch (e) {
        this.write(`${name}: ${e.message || e}\n`, "ft-err");
        code = 1;
      }
      if (this.mode === "busy") this.mode = "shell";
      if (cmd.redirect) {
        try {
          VFS.writeFile(cmd.redirect.path, buffer, this.cwd, { append: cmd.redirect.append });
        } catch (e) {
          this.write(`bash: ${cmd.redirect.path}: ${fsMessage(e)}\n`, "ft-err");
          return 1;
        }
      }
      return typeof code === "number" ? code : 0;
    }

    // ---- history ----

    loadHistory() {
      try { return JSON.parse(localStorage.getItem(HISTORY_KEY)) || []; } catch (e) { return []; }
    }

    saveHistory() {
      try { localStorage.setItem(HISTORY_KEY, JSON.stringify(this.history)); } catch (e) { /* ignore */ }
    }

    activeHistory() { return this.mode === "python" ? this.pyHistory : this.history; }

    navigateHistory(dir) {
      const hist = this.activeHistory();
      if (!hist.length) return;
      if (this.histIndex === hist.length) this.draft = this.input.value;
      this.histIndex = Math.max(0, Math.min(hist.length, this.histIndex + dir));
      this.input.value = this.histIndex === hist.length ? this.draft : hist[this.histIndex];
      const n = this.input.value.length;
      this.input.setSelectionRange(n, n);
      this.renderInput();
    }

    // ---- tab completion ----

    complete() {
      const value = this.input.value;
      const pos = this.input.selectionStart;
      const before = value.slice(0, pos);
      const after = value.slice(pos);

      if (this.mode === "python") {
        if (!before.trim()) { this.insertAtCursor("    "); return; }
        const { matches, start } = this.py.complete(before);
        this.applyCompletion(before, after, start, matches);
        return;
      }

      const m = before.match(/(\S*)$/);
      const word = m[1];
      const start = before.length - word.length;
      const isCommand = !before.slice(0, start).trim() || /(;|&&|\|\|)\s*$/.test(before.slice(0, start));
      let candidates;
      if (isCommand && !word.includes("/")) {
        candidates = Object.keys(COMMANDS).filter((c) => c.startsWith(word)).map((c) => c + " ");
      } else {
        const slash = word.lastIndexOf("/");
        const dirPart = slash >= 0 ? word.slice(0, slash + 1) : "";
        const prefix = word.slice(slash + 1);
        let names = [];
        try { names = VFS.list(dirPart || ".", this.cwd); } catch (e) { names = []; }
        candidates = names
          .filter((n) => n.startsWith(prefix) && (prefix.startsWith(".") || !n.startsWith(".")))
          .map((n) => dirPart + n + (VFS.isDir(dirPart + n, this.cwd) ? "/" : " "));
      }
      this.applyCompletion(before, after, start, candidates);
    }

    applyCompletion(before, after, start, candidates) {
      if (!candidates.length) return;
      const word = before.slice(start);
      let common = candidates[0];
      for (const c of candidates) { while (!c.startsWith(common)) common = common.slice(0, -1); }
      if (candidates.length === 1 || common.length > word.length) {
        this.input.value = before.slice(0, start) + common + after;
        const p = start + common.length;
        this.input.setSelectionRange(p, p);
        this.renderInput();
      } else {
        // Show options like bash does on a double Tab.
        this.ensureFreshLine();
        this.echoInput(this.input.value);
        this.write(candidates.map((c) => c.trim().split("/").filter(Boolean).pop() || c.trim()).join("  ") + "\n", "ft-dim");
        this.renderPrompt();
      }
    }

    insertAtCursor(text) {
      const v = this.input.value, p = this.input.selectionStart;
      this.input.value = v.slice(0, p) + text + v.slice(p);
      this.input.setSelectionRange(p + text.length, p + text.length);
      this.renderInput();
    }

    // ---- python REPL ----

    async startPythonRepl(status) {
      if (!this.py) {
        this.py = await FallerPython.createConsole({
          cwd: this.cwd,
          onStatus: status,
          out: (t) => this.write(t),
          err: (t) => this.write(t, "ft-err"),
        });
      }
      this.py.chdir(this.cwd);
      this.write(this.py.banner + "\n");
      this.mode = "python";
      this.pyMore = false;
      this.histIndex = this.pyHistory.length;
      this.renderPrompt();
      return 0;
    }

    async pythonPush(line) {
      this.mode = "busy";
      this.renderPrompt();
      let res;
      try { res = await this.py.push(line); } finally { this.mode = "python"; }
      this.pyMore = res.more;
      if (res.exit) { this.exitPythonRepl(); return; }
      this.renderPrompt();
    }

    exitPythonRepl() {
      this.mode = "shell";
      this.pyMore = false;
      this.histIndex = this.history.length;
      this.renderPrompt();
    }

    // ---- nano ----

    openNano(path) {
      return new Promise((resolve) => {
        const prev = this.mode;
        this.mode = "nano";
        this.renderPrompt();
        const editor = new NanoEditor(this, path, () => {
          this.mode = prev === "busy" ? "shell" : prev;
          resolve(0);
          this.focus();
        });
        editor.open();
      });
    }
  }

  // ---------------------------------------------------------------------------
  // nano
  // ---------------------------------------------------------------------------

  class NanoEditor {
    constructor(term, path, onClose) {
      this.term = term;
      this.path = path;
      this.onClose = onClose;
      this.cutBuffer = "";
      let content = "";
      this.isNew = true;
      if (path && VFS.isFile(path)) { content = VFS.readFile(path); this.isNew = false; }
      this.saved = content;

      this.root = el("div", "ft-nano");
      this.header = el("div", "ft-nano-header");
      this.text = el("textarea", "ft-nano-text");
      this.text.value = content;
      this.text.setAttribute("spellcheck", "false");
      this.text.setAttribute("aria-label", "Edytor nano");
      this.status = el("div", "ft-nano-status");
      this.promptRow = el("div", "ft-nano-prompt");
      this.promptLabel = el("span");
      this.promptInput = el("input", "ft-nano-prompt-input");
      this.promptInput.setAttribute("spellcheck", "false");
      this.promptRow.append(this.promptLabel, this.promptInput);
      this.promptRow.style.display = "none";
      this.footer = el("div", "ft-nano-footer");
      const shortcuts = [
        ["^G", "Pomoc", () => this.showHelp()], ["^O", "Zapisz", () => this.writeOut()], ["^K", "Wytnij", () => this.cutLine()],
        ["^C", "Pozycja", () => this.location()], ["^X", "Wyjdź", () => this.exit()], ["^R", "Wczytaj", () => this.setStatus("[ Wczytywanie pliku jest niedostępne ]")],
        ["^U", "Wklej", () => this.paste()], ["^_", "Idź do wiersza", () => this.goToLine()],
      ];
      for (const [k, label, fn] of shortcuts) {
        const b = el("button", "ft-nano-key");
        b.type = "button";
        b.append(el("span", "ft-nano-k", k), document.createTextNode(" " + label));
        b.addEventListener("mousedown", (e) => e.preventDefault());
        b.addEventListener("click", fn);
        this.footer.append(b);
      }
      this.root.append(this.header, this.text, this.status, this.promptRow, this.footer);
      this.text.addEventListener("keydown", (e) => this.onKey(e));
      this.text.addEventListener("input", () => this.renderHeader());
    }

    get modified() { return this.text.value !== this.saved; }

    renderHeader() {
      this.header.textContent = "";
      this.header.append(el("span", null, "  GNU nano 7.2"), el("span", "ft-nano-title", this.path ? this.path.split("/").pop() : "Nowy bufor"), el("span", null, this.modified ? "Zmieniony  " : ""));
    }

    setStatus(msg) {
      this.status.textContent = "";
      if (msg) this.status.append(el("span", "ft-nano-msg", msg));
    }

    open() {
      this.renderHeader();
      const lines = this.text.value.split("\n").length;
      this.setStatus(this.isNew ? "[ Nowy plik ]" : `[ Wczytano wierszy: ${lines} ]`);
      this.term.screen.append(this.root);
      this.text.setSelectionRange(0, 0);
      this.text.focus();
    }

    close() {
      this.root.remove();
      this.onClose();
    }

    onKey(e) {
      if (this.promptActive) return;
      if (e.key === "Tab") { e.preventDefault(); this.insert("\t"); return; }
      if (!e.ctrlKey || e.altKey) { this.setStatusSoon(); return; }
      const k = e.key.toLowerCase();
      const actions = { o: () => this.writeOut(), s: () => this.save(this.path), x: () => this.exit(), k: () => this.cutLine(), u: () => this.paste(), g: () => this.showHelp(), c: () => this.location(), "_": () => this.goToLine(), "-": () => this.goToLine() };
      if (actions[k]) {
        if (k === "c" && this.text.selectionStart !== this.text.selectionEnd) return; // let copy work
        e.preventDefault();
        actions[k]();
      }
    }

    setStatusSoon() { if (this.status.textContent) this.setStatus(""); }

    insert(text) {
      const t = this.text, s = t.selectionStart, end = t.selectionEnd;
      t.setRangeText(text, s, end, "end");
      this.renderHeader();
    }

    lineBounds() {
      const v = this.text.value, p = this.text.selectionStart;
      const start = v.lastIndexOf("\n", p - 1) + 1;
      let end = v.indexOf("\n", p);
      end = end < 0 ? v.length : end + 1;
      return [start, end];
    }

    cutLine() {
      const [s, e] = this.lineBounds();
      if (s === e) return;
      this.cutBuffer = (this.justCut ? this.cutBuffer : "") + this.text.value.slice(s, e);
      this.text.setRangeText("", s, e, "start");
      this.justCut = true;
      clearTimeout(this.cutTimer);
      this.cutTimer = setTimeout(() => { this.justCut = false; }, 800);
      this.renderHeader();
    }

    paste() { if (this.cutBuffer) this.insert(this.cutBuffer); }

    location() {
      const v = this.text.value.slice(0, this.text.selectionStart);
      const line = v.split("\n").length;
      const col = v.length - v.lastIndexOf("\n");
      const total = this.text.value.split("\n").length;
      this.setStatus(`[ wiersz ${line}/${total} (${Math.round((line / total) * 100)}%), kolumna ${col} ]`);
    }

    showHelp() {
      this.setStatus("^O zapisz  ^X wyjdź  ^K wytnij wiersz  ^U wklej  ^C pozycja  ^_ idź do wiersza  (przyciski poniżej też działają)");
    }

    ask(label, initial) {
      return new Promise((resolve) => {
        this.promptActive = true;
        this.promptLabel.textContent = label + " ";
        this.promptInput.value = initial || "";
        this.promptRow.style.display = "";
        this.status.style.display = "none";
        this.promptInput.focus();
        const done = (val) => {
          this.promptInput.removeEventListener("keydown", onKey);
          this.promptRow.style.display = "none";
          this.status.style.display = "";
          this.promptActive = false;
          this.text.focus();
          resolve(val);
        };
        const onKey = (e) => {
          if (e.key === "Enter") { e.preventDefault(); done(this.promptInput.value); }
          else if (e.key === "Escape" || (e.ctrlKey && e.key.toLowerCase() === "c")) { e.preventDefault(); done(null); this.setStatus("[ Anulowano ]"); }
        };
        this.promptInput.addEventListener("keydown", onKey);
      });
    }

    askYesNo(label) {
      return new Promise((resolve) => {
        this.promptActive = true;
        this.promptLabel.textContent = label + "  (T)ak / (N)ie / ^C Anuluj";
        this.promptInput.value = "";
        this.promptRow.style.display = "";
        this.status.style.display = "none";
        this.promptInput.focus();
        const done = (val) => {
          this.promptInput.removeEventListener("keydown", onKey);
          this.promptRow.style.display = "none";
          this.status.style.display = "";
          this.promptActive = false;
          this.text.focus();
          resolve(val);
        };
        const onKey = (e) => {
          e.preventDefault();
          const k = e.key.toLowerCase();
          if (k === "t" || k === "y") done("y");
          else if (k === "n") done("n");
          else if (k === "escape" || (e.ctrlKey && k === "c")) { done(null); this.setStatus("[ Anulowano ]"); }
        };
        this.promptInput.addEventListener("keydown", onKey);
      });
    }

    async writeOut() {
      const name = await this.ask("Nazwa pliku do zapisania:", this.path ? this.relative(this.path) : "");
      if (!name) return false;
      return this.save(VFS.normalize(name, this.term.cwd));
    }

    relative(abs) {
      const cwd = this.term.cwd;
      return abs.startsWith(cwd + "/") ? abs.slice(cwd.length + 1) : abs;
    }

    save(path) {
      if (!path) return this.writeOut();
      try {
        VFS.writeFile(path, this.text.value);
      } catch (e) {
        this.setStatus(`[ Błąd zapisu ${path}: ${fsMessage(e)} ]`);
        return false;
      }
      this.path = path;
      this.saved = this.text.value;
      const lines = this.text.value.split("\n").length;
      this.renderHeader();
      this.setStatus(`[ Zapisano wierszy: ${lines} ]`);
      return true;
    }

    async exit() {
      if (!this.modified) { this.close(); return; }
      const ans = await this.askYesNo("Zapisać zmieniony bufor?");
      if (ans === "n") { this.close(); return; }
      if (ans === "y") {
        const ok = this.path ? await (async () => {
          const name = await this.ask("Nazwa pliku do zapisania:", this.relative(this.path));
          return name ? this.save(VFS.normalize(name, this.term.cwd)) : false;
        })() : await this.writeOut();
        if (ok) this.close();
      }
    }

    async goToLine() {
      const ans = await this.ask("Numer wiersza:", "");
      const n = parseInt(ans, 10);
      if (!n) return;
      const lines = this.text.value.split("\n");
      const target = Math.min(Math.max(n, 1), lines.length);
      const pos = lines.slice(0, target - 1).reduce((a, l) => a + l.length + 1, 0);
      this.text.setSelectionRange(pos, pos);
      this.text.blur(); this.text.focus();
    }
  }

  FallerTerminal.commands = COMMANDS; // other apps can register commands here
  global.FallerTerminal = FallerTerminal;
})(window);
