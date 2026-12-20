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
function parseBookmarks(text) {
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
        const url = cleanUrl(href);
        if (url)
          list.push({
            id: id(),
            title: label.trim() || url,
            url,
            folder: folders
              .filter(Boolean)
              .filter(
                (f) => !["书签栏", "Bookmarks bar", "书签工具栏"].includes(f),
              )
              .join(" / "),
            time: Date.now(),
          });
      }
      key = "";
    },
  });
  parser.end(text);
  return list;
}
function exportBookmarks(items) {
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
    for (const b of [...data.bookmarks, ...data.history]) {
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
      try {
        fs.writeFileSync(file + ".tmp", JSON.stringify(data), { mode: 0o600 });
        fs.renameSync(file + ".tmp", file);
        dirty = false;
      } catch {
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
        const url = cleanUrl(a.url);
        if (!url) return toast("书签仅支持网页地址");
        const existing = mark || data.bookmarks.find((b) => b.url === url);
        const value = {
          id: existing?.id || id(),
          title: a.title.trim() || url,
          url,
          folder: a.folder.trim(),
          time: existing?.time || Date.now(),
        };
        if (existing) Object.assign(existing, value);
        else data.bookmarks.push(value);
        changed();
        show("close");
        toast("已保存书签");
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
        const items = parseBookmarks(fs.readFileSync(src, "utf8")),
          seen = new Set(data.bookmarks.map((b) => b.url));
        let count = 0;
        for (const b of items)
          if (!seen.has(b.url)) {
            data.bookmarks.push(b);
            seen.add(b.url);
            count++;
          }
        changed();
        toast(
          "导入 " +
            count +
            " 个书签，跳过 " +
            (items.length - count) +
            " 个重复地址",
        );
      }
      if (op === "exportMarks") {
        const res = await dialog.showSaveDialog(win, {
          title: "导出书签",
          defaultPath: "Chromier 书签.html",
          filters: [{ name: "书签 HTML", extensions: ["html"] }],
        });
        if (!closed && !res.canceled) {
          fs.writeFileSync(res.filePath, exportBookmarks(data.bookmarks), {
            mode: 0o600,
          });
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
        if (d?.path && fs.existsSync(d.path)) shell.showItemInFolder(d.path);
        else toast("文件已移动或删除");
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
