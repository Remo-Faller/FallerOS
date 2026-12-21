/*
 * Faller'OS terminal: filesystem adapter (FallerVFS)
 * Thin layer over the desktop's shared filesystem (window.FS, js/fs.js), so the
 * terminal, Python and the Pliki file manager all see the same files.
 * It adds what a shell needs: (path, cwd) resolution, POSIX-style error codes
 * with English bash messages, append, recursive remove/copy and a tree walk.
 */
(function (global) {
  "use strict";

  const FS = global.FS;
  const HOME = FS.HOME; // /home/root

  class FsError extends Error {
    constructor(code, path) {
      const messages = {
        ENOENT: "No such file or directory",
        ENOTDIR: "Not a directory",
        EISDIR: "Is a directory",
        EEXIST: "File exists",
        ENOTEMPTY: "Directory not empty",
        EINVAL: "Invalid argument",
      };
      super(messages[code] || code);
      this.code = code;
      this.path = path;
    }
  }

  function normalize(path, cwd) {
    if (path === undefined || path === null || path === "") path = ".";
    return FS.resolve(path, cwd || HOME);
  }

  function node(abs) { return FS.stat(abs) || null; }

  function parentPath(abs) { return abs.slice(0, abs.lastIndexOf("/")) || "/"; }

  /** Make sure the parent of abs is an existing directory. */
  function checkParent(abs) {
    const parent = parentPath(abs);
    const n = node(parent);
    if (!n) throw new FsError("ENOENT", parent);
    if (n.type !== "dir") throw new FsError("ENOTDIR", parent);
  }

  /** Every path component except the last must be a directory. */
  function checkPathDirs(abs) {
    let cur = "";
    const parts = abs.split("/").filter(Boolean);
    for (const p of parts.slice(0, -1)) {
      cur += "/" + p;
      const n = node(cur);
      if (n && n.type !== "dir") throw new FsError("ENOTDIR", cur);
    }
  }

  function byteSize(text) { return new Blob([text]).size; }

  const VFS = {
    HOME,
    FsError,
    normalize,

    exists(path, cwd) { return !!node(normalize(path, cwd)); },
    isDir(path, cwd) { const n = node(normalize(path, cwd)); return !!n && n.type === "dir"; },
    isFile(path, cwd) { const n = node(normalize(path, cwd)); return !!n && n.type === "file"; },

    stat(path, cwd) {
      const abs = normalize(path, cwd);
      const n = node(abs);
      if (!n) throw new FsError("ENOENT", abs);
      return { path: abs, type: n.type, size: n.type === "file" ? byteSize(n.content) : 4096, mtime: n.mtime || Date.now() };
    },

    /** Entry names of a directory, hidden ones included, sorted by name. */
    list(path, cwd) {
      const abs = normalize(path, cwd);
      const n = node(abs);
      if (!n) throw new FsError("ENOENT", abs);
      if (n.type !== "dir") throw new FsError("ENOTDIR", abs);
      return Object.keys(n.children).sort((a, b) => a.localeCompare(b));
    },

    mkdir(path, cwd, opts) {
      const abs = normalize(path, cwd);
      const parents = !!(opts && opts.parents);
      checkPathDirs(abs);
      const existing = node(abs);
      if (existing) {
        if (parents && existing.type === "dir") return;
        throw new FsError("EEXIST", abs);
      }
      if (!parents) checkParent(abs);
      FS.mkdir(abs, { parents });
    },

    readFile(path, cwd) {
      const abs = normalize(path, cwd);
      const n = node(abs);
      if (!n) throw new FsError("ENOENT", abs);
      if (n.type === "dir") throw new FsError("EISDIR", abs);
      return n.content;
    },

    writeFile(path, content, cwd, opts) {
      const abs = normalize(path, cwd);
      checkParent(abs);
      const n = node(abs);
      if (n && n.type === "dir") throw new FsError("EISDIR", abs);
      const text = String(content);
      FS.writeFile(abs, opts && opts.append && n ? n.content + text : text);
    },

    touch(path, cwd) {
      const abs = normalize(path, cwd);
      const n = node(abs);
      if (n && n.type === "file") FS.writeFile(abs, n.content); // bumps mtime
      else if (!n) VFS.writeFile(abs, "");
    },

    remove(path, cwd, opts) {
      const abs = normalize(path, cwd);
      if (abs === "/" || abs === HOME) throw new FsError("EINVAL", abs);
      const n = node(abs);
      if (!n) throw new FsError("ENOENT", abs);
      if (n.type === "dir" && !(opts && opts.recursive)) {
        if (Object.keys(n.children).length) throw new FsError("ENOTEMPTY", abs);
        if (!(opts && opts.dirOk)) throw new FsError("EISDIR", abs);
      }
      FS.remove(abs);
    },

    move(from, to, cwd) {
      const src = normalize(from, cwd);
      let dst = normalize(to, cwd);
      if (!node(src)) throw new FsError("ENOENT", src);
      const target = node(dst);
      if (target && target.type === "dir") dst = (dst === "/" ? "" : dst) + "/" + src.split("/").pop();
      if (dst === src) return;
      if ((dst + "/").startsWith(src + "/")) throw new FsError("EINVAL", dst);
      checkParent(dst);
      const existing = node(dst);
      if (existing) {
        if (existing.type === "dir") throw new FsError("EISDIR", dst);
        FS.remove(dst); // mv overwrites files, like bash
      }
      FS.rename(src, dst);
    },

    copy(from, to, cwd) {
      const src = normalize(from, cwd);
      let dst = normalize(to, cwd);
      const n = node(src);
      if (!n) throw new FsError("ENOENT", src);
      const target = node(dst);
      if (target && target.type === "dir") dst = (dst === "/" ? "" : dst) + "/" + src.split("/").pop();
      if ((dst + "/").startsWith(src + "/")) throw new FsError("EINVAL", dst);
      checkParent(dst);
      const snapshot = JSON.parse(JSON.stringify(n));
      (function put(path, item) {
        if (item.type === "dir") {
          if (!VFS.isDir(path)) FS.mkdir(path);
          for (const [name, child] of Object.entries(item.children)) put(path + "/" + name, child);
        } else {
          FS.writeFile(path, item.content);
        }
      })(dst, snapshot);
    },

    /** Visit every node under path: callback(absPath, { type, content }). */
    walk(path, callback) {
      const start = normalize(path);
      const n = node(start);
      if (!n) return;
      (function visit(p, item) {
        callback(p, item);
        if (item.type === "dir") {
          for (const name of Object.keys(item.children)) visit((p === "/" ? "" : p) + "/" + name, item.children[name]);
        }
      })(start, n);
    },

    onChange(fn) { return FS.onChange(fn); },
    reset() { FS.reset(); },
  };

  global.FallerVFS = VFS;
})(window);
