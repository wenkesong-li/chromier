const { app, dialog, shell } = require("electron");
const fs = require("node:fs"),
  path = require("node:path"),
  { randomUUID: id } = require("node:crypto");
const { Parser } = require("htmlparser2");
function libraryFile(profile) {
  if (!/^[\da-f-]{36}$/i.test(profile)) throw Error("无效环境");
  return path.join(
    process.env.CHROMIER_LIBRARY_ROOT || app.getPath("userData"),
    "libraries",
    profile + ".json",
  );
}
function remove(profile) {
  const file = libraryFile(profile);
  for (const f of [file, file + ".tmp"]) fs.rmSync(f, { force: true });
}
function cleanUrl(value) {
  try {
    const u = new URL(value);
    if (!["https:", "http:"].includes(u.protocol)) return "";
    u.password = "";
    u.username = "";
    return u.href;
  } catch {
    return "";
  }
}
// Only the bookmark library accepts scripts. History and navigation remain HTTP(S) only.
function bookmarkUrl(value) {
  const raw = String(value ?? "").trim();
  if (/^javascript:/i.test(raw)) {
    const body = raw.slice(11).trim();
    return body && body.length <= 131072 && !body.includes("\0")
      ? "javascript:" + body
      : "";
  }
  return cleanUrl(raw);
}
function parseBookmarks(text) {
  let skipped = 0;
  const names = new Set();
  const group = () =>
    folders
      .filter(
        (f) => f && !["书签栏", "Bookmarks bar", "书签工具栏"].includes(f),
      )
      .join(" / ");
  const list = [],
    folders = [];
  let key = "",
    label = "",
    href = "",
    next = "";
  const parser = new Parser({
    onopentag(tag, attrs) {
      if (tag === "dl") {
        folders.push(next);
        if (next && group()) names.add(group());
        next = "";
      }
      if (tag === "a" || tag === "h3") {
        key = tag;
        label = "";
        href = attrs.href;
      }
    },
    ontext(s) {
      if (key) label += s;
    },
    onclosetag(tag) {
      if (tag === "dl") folders.pop();
      if (key !== tag) return;
      if (tag === "h3") next = label.trim();
      else {
        const url = bookmarkUrl(href);
        if (!url) skipped++;
        if (url)
          list.push({
            id: id(),
            title:
              label.trim() ||
              (url.startsWith("javascript:") ? "脚本书签" : url),
            url,
            folder: group(),
            time: Date.now(),
          });
      }
      key = "";
    },
  });
  parser.end(text);
  return { list, skipped, names };
}
function exportBookmarks(items, folders) {
  const escape = (s) =>
    s
      .replaceAll("&", "&amp;")
      .replaceAll('"', "&quot;")
      .replaceAll("<", "&lt;")
      .replaceAll(">", "&gt;");
  const lines = [
    "<!DOCTYPE NETSCAPE-Bookmark-file-1>",
    '<META HTTP-EQUIV="Content-Type" CONTENT="text/html; charset=UTF-8">',
    "<TITLE>Bookmarks</TITLE>",
    "<H1>Bookmarks</H1>",
    "<DL><p>",
    '<DT><H3 PERSONAL_TOOLBAR_FOLDER="true">书签栏</H3>',
    "<DL><p>",
  ];
  const groups = new Map();
  for (const b of items) {
    if (!groups.has(b.folder)) groups.set(b.folder, []);
    groups.get(b.folder).push(b);
  }
  for (const f of folders) if (!groups.has(f)) groups.set(f, []);
  for (const [folder, group] of groups) {
    if (folder) lines.push("<DT><H3>" + escape(folder) + "</H3>", "<DL><p>");
    for (const b of group)
      lines.push(
        '<DT><A HREF="' +
          escape(b.url) +
          '" ADD_DATE="' +
          Math.floor(b.time / 1000) +
          '">' +
          escape(b.title) +
          "</A>",
      );
    if (folder) lines.push("</DL><p>");
  }
  return [...lines, "</DL><p>", "</DL><p>"].join("\n");
}
function openLibrary(profile) {
  const file = libraryFile(profile);
  fs.mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 });
  let data;
  try {
    data = fs.existsSync(file)
      ? JSON.parse(fs.readFileSync(file, "utf8"))
      : { bookmarks: [], history: [], downloads: [], bar: true };
    for (const k of ["bookmarks", "history", "downloads"])
      if (!Array.isArray(data[k])) throw Error();
    data.folders ??= [];
    if (
      !Array.isArray(data.folders) ||
      data.folders.some((f) => typeof f !== "string")
    )
      throw Error();
    for (const b of data.bookmarks) {
      if (!bookmarkUrl(b.url) || typeof b.title !== "string") throw Error();
      b.url = bookmarkUrl(b.url);
    }
    for (const b of data.history) {
      if (!cleanUrl(b.url) || typeof b.title !== "string") throw Error();
    }
  } catch {
    throw Error("无法读取此环境的书签与记录，原文件已保留");
  }
  for (const d of data.downloads)
    if (d.active) {
      d.active = false;
      d.state = "已中断";
    }
  const transfers = new Map();
  let timer,
    dirty = false,
    closed = false;
  function attach(win, sess, show) {
    const send = (key, msg) => {
      if (!win.isDestroyed()) win.webContents.send(key, msg);
    };
    const notify = () => send("library", data);
    const toast = (msg) => send("notice", msg);
    function flush() {
      clearTimeout(timer);
      if (!dirty) return;
      const tmp = file + "." + id() + ".tmp";
      try {
        fs.writeFileSync(tmp, JSON.stringify(data), { mode: 0o600, flag: "wx" });
        fs.renameSync(tmp, file);
        dirty = false;
      } catch {
        try { fs.rmSync(tmp, { force: true }); } catch {}
        toast("保存失败，请检查磁盘空间和文件权限");
      }
    }
    function changed(downloadOnly = false) {
      if (closed) return;
      dirty = true;
      clearTimeout(timer);
      timer = setTimeout(flush, 400);
      if (downloadOnly) send("downloads", data.downloads);
      else notify();
    }
    function visit(t, value) {
      const url = cleanUrl(value);
      t.visit = null;
      if (!url) return;
      const time = Date.now(),
        last = data.history[0];
      if (last?.url === url && time - last.time < 5000) {
        last.time = time;
        t.visit = last;
      } else {
        t.visit = { id: id(), url, title: url, time };
        data.history.unshift(t.visit);
      }
      if (data.history.length > 5000) data.history.length = 5000;
      changed();
    }
    function title(t) {
      if (
        t.visit &&
        t.title &&
        t.title !== "新标签页" &&
        t.visit.title !== t.title
      ) {
        t.visit.title = t.title;
        changed();
      }
    }
    function download(_, item) {
      const d = {
        id: id(),
        name: item.getFilename(),
        time: Date.now(),
        total: item.getTotalBytes(),
        bytes: 0,
        state: "下载中",
        active: true,
      };
      transfers.set(d.id, item);
      data.downloads.unshift(d);
      changed();
      let last = 0;
      item.on("updated", (_, state) => {
        d.bytes = item.getReceivedBytes();
        d.total = item.getTotalBytes();
        d.state = item.isPaused()
          ? "已暂停"
          : state === "interrupted"
            ? "已中断"
            : "下载中";
        if (Date.now() - last > 300 || item.isPaused()) {
          last = Date.now();
          changed(true);
        }
      });
      item.once("done", (_, state) => {
        if (closed) return;
        transfers.delete(d.id);
        d.bytes = item.getReceivedBytes();
        d.active = false;
        d.state =
          state === "completed"
            ? "已完成"
            : state === "cancelled"
              ? "已取消"
              : "已中断";
        if (state === "completed") d.path = item.getSavePath();
        changed();
        toast(d.name + " · " + d.state);
      });
    }
    sess.on("will-download", download);
    win.once("closed", () => {
      closed = true;
      sess.off("will-download", download);
      for (const d of data.downloads)
        if (d.active) {
          d.active = false;
          d.state = "已中断";
          transfers.get(d.id)?.cancel();
          dirty = true;
        }
      flush();
    });
    async function action(op, a) {
      if (closed) return;
      const mark = data.bookmarks.find((b) => b.id === a?.id);
      if (op === "bar") {
        data.bar = !data.bar;
        changed();
        show("resize");
      }
      if (op === "bookmark") {
        if (!a || typeof a !== "object") return;
        const url = bookmarkUrl(a.url);
        if (!url)
          return toast(
            "请填写 HTTP(S) 网址或有效的 javascript: 脚本（最多 131072 个字符）",
          );
        if (a.id && !mark) return toast("原书签已删除");
        if (data.bookmarks.some((b) => b.url === url && b !== mark))
          return toast("该地址已收藏，请编辑原书签");
        const existing = mark;
        const value = {
          id: existing?.id || id(),
          title:
            String(a.title || "").trim() ||
            (url.startsWith("javascript:") ? "脚本书签" : url),
          url,
          folder: String(a.folder || "").trim(),
          time: existing?.time || Date.now(),
        };
        if (existing) Object.assign(existing, value);
        else data.bookmarks.push(value);
        changed();
        show("close");
        toast("已保存书签");
      }
      if (op === "folderEdit") {
        const from = String(a.from || ""),
          to = String(a.to || "").trim();
        const names = new Set([
          ...data.folders,
          ...data.bookmarks.map((b) => b.folder).filter(Boolean),
        ]);
        if (from && !names.has(from)) return toast("文件夹不存在");
        if (!to && !from) return toast("请输入文件夹名");
        if (to && names.has(to)) return toast("文件夹已存在");
        if (from)
          for (const b of data.bookmarks) if (b.folder === from) b.folder = to;
        data.folders = data.folders.filter((f) => f !== from);
        if (to) data.folders.push(to);
        changed();
        show("bookmarks");
        toast(to ? "已保存文件夹" : "已移除文件夹，书签已移至书签栏");
      }
      if (op === "batchMarks") {
        const ids = new Set(a.ids);
        const selected = data.bookmarks.filter((b) => ids.has(b.id));
        if (!selected.length) return;
        if (a.remove) {
          const res = await dialog.showMessageBox(win, {
            type: "warning",
            buttons: ["取消", "删除"],
            defaultId: 0,
            cancelId: 0,
            message: "删除所选 " + selected.length + " 条书签？",
            detail: "仅影响当前环境，删除后无法撤销。",
          });
          if (closed || res.response !== 1) return;
          data.bookmarks = data.bookmarks.filter((b) => !ids.has(b.id));
        } else {
          for (const b of selected) b.folder = String(a.folder || "").trim();
        }
        changed();
        toast("已处理 " + selected.length + " 条书签");
      }
      if (op === "deleteMark") {
        data.bookmarks = data.bookmarks.filter((b) => b.id !== a);
        changed();
      }
      if (op === "moveMark") {
        const i = data.bookmarks.findIndex((b) => b.id === a.from),
          j = data.bookmarks.findIndex((b) => b.id === a.to);
        if (i >= 0 && j >= 0 && i !== j) {
          data.bookmarks.splice(j, 0, data.bookmarks.splice(i, 1)[0]);
          changed();
        }
      }
      if (op === "deleteVisit") {
        data.history = data.history.filter((v) => v.id !== a);
        changed();
      }
      if (op === "clearHistory") {
        const res = await dialog.showMessageBox(win, {
          type: "warning",
          buttons: ["取消", "清除历史记录"],
          defaultId: 0,
          cancelId: 0,
          message: "清除此环境的全部浏览记录？",
          detail:
            "仅删除历史列表和最近关闭的标签记录，保留书签、Cookie 和网站登录状态。",
        });
        if (!closed && res.response === 1) {
          data.history = [];
          changed();
          show("forget");
        }
      }
      if (op === "importMarks") {
        const res = await dialog.showOpenDialog(win, {
          title: "导入浏览器书签",
          filters: [{ name: "书签 HTML", extensions: ["html", "htm"] }],
        });
        if (closed || res.canceled) return;
        const src = res.filePaths[0];
        if (fs.statSync(src).size > 12 * 1024 * 1024)
          return toast("请选择小于 12 MB 的书签文件");
        const {
            list: items,
            skipped,
            names,
          } = parseBookmarks(fs.readFileSync(src, "utf8")),
          seen = new Set(data.bookmarks.map((b) => b.url));
        data.folders = [...new Set([...data.folders, ...names])];
        let count = 0,
          scripts = 0;
        for (const b of items)
          if (!seen.has(b.url)) {
            data.bookmarks.push(b);
            seen.add(b.url);
            count++;
            if (b.url.startsWith("javascript:")) scripts++;
          }
        changed();
        await dialog.showMessageBox(win, {
          type: "info",
          buttons: ["完成"],
          message: "已导入 " + count + " 条书签",
          detail:
            "普通网页 " +
            (count - scripts) +
            " 条 · 脚本 " +
            scripts +
            " 条\n跳过重复地址 " +
            (items.length - count) +
            " 条，无效、过长或不支持的地址 " +
            skipped +
            " 条。" +
            (scripts ? "\n导入不会执行脚本。请先核对代码和来源。" : ""),
        });
      }
      if (op === "exportMarks") {
        const res = await dialog.showSaveDialog(win, {
          title: "导出书签",
          defaultPath: "Chromier 书签.html",
          filters: [{ name: "书签 HTML", extensions: ["html"] }],
        });
        if (!closed && !res.canceled) {
          fs.writeFileSync(
            res.filePath,
            exportBookmarks(data.bookmarks, data.folders),
            {
              mode: 0o600,
            },
          );
          toast("书签已导出");
        }
      }
      if (op === "clearDownloads") {
        data.downloads = data.downloads.filter((d) => d.active);
        changed();
      }
      if (op === "deleteDownload") {
        data.downloads = data.downloads.filter((d) => d.active || d.id !== a);
        changed();
      }
      if (op === "reveal") {
        const d = data.downloads.find((d) => d.id === a);
        if (d?.path && path.isAbsolute(d.path) && fs.existsSync(d.path)) {
          try {
            if (!fs.lstatSync(d.path).isSymbolicLink()) shell.showItemInFolder(d.path);
          } catch {
            toast("无法打开文件位置");
          }
        } else toast("文件已移动或删除");
      }
      if (op === "pause" || op === "cancelDownload") {
        const item = transfers.get(a);
        if (!item) return;
        if (op === "cancelDownload") item.cancel();
        else if (item.isPaused()) item.resume();
        else item.pause();
        changed();
      }
    }
    return { notify, toast, visit, title, action };
  }
  return { data, attach };
}
module.exports = { openLibrary, remove, cleanUrl };
