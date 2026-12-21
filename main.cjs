const {
  app,
  BrowserWindow,
  WebContentsView,
  session,
  safeStorage,
  dialog,
  Menu,
  screen,
  clipboard,
} = require("electron");
const path = require("node:path");
const fs = require("node:fs");
const readline = require("node:readline");
const { openLibrary, cleanUrl } = require("./library.cjs");
const { bindInspection, probeExit, scoreExit } = require("./reputation.cjs");
const { resolveRegion } = require("./region.cjs");
const { hardwarePolicy, removeMemoryHints } = require("./hardware.cjs");
const commands = new Map();
const dispatch = (op) => commands.get(BrowserWindow.getFocusedWindow())?.(op);
const preload = path.join(__dirname, "bridge.cjs");
let control;
const reply = (...args) => (control ?? process.stdout).write(...args);
const manager = { show: () => reply("manager\n") };
function controlInput() {
  if (process.platform !== "win32") return process.stdin;
  const port = Number(process.env.CHROMIER_IPC_PORT);
  const token = process.env.CHROMIER_IPC_TOKEN;
  delete process.env.CHROMIER_IPC_PORT;
  delete process.env.CHROMIER_IPC_TOKEN;
  if (!port || !/^[0-9a-f-]{36}$/i.test(token)) throw Error("无效控制通道");
  control = require("node:net").connect(port, "127.0.0.1");
  control.on("error", () => app.exit(1));
  control.write(token);
  return control;
}
let currentWindow,
  quitting = false;
const diagnostic = process.env.CHROMIER_DIAGNOSTIC === "1";
const launchLanguage = process.env.CHROMIER_LOCALE;
delete process.env.CHROMIER_DIAGNOSTIC;
delete process.env.CHROMIER_LOCALE;
if (diagnostic) app.dock?.hide();
if (process.env.CHROMIER_STRICT === "1")
  app.commandLine.appendSwitch("disable-reading-from-canvas");
delete process.env.CHROMIER_STRICT;
if (
  launchLanguage &&
  /^[a-zA-Z]{2,3}(-[a-zA-Z0-9]{2,8})*$/.test(launchLanguage)
)
  app.commandLine.appendSwitch("lang", launchLanguage);
// Give Chromium's sandboxed network service access to this profile's
// persistent session before app readiness. Keep the toolbar in memory.
const engineDir = app.getPath("userData");
const engineId = path.basename(engineDir);
if (
  !process.argv.includes("--chromier-migrate") &&
  path.basename(path.dirname(engineDir)) === "embedded" &&
  /^[a-f0-9-]{36}$/i.test(engineId)
) {
  const dir = path.resolve(
    engineDir,
    "..",
    "..",
    "Partitions",
    "profile-" + engineId,
  );
  fs.mkdirSync(dir, { recursive: true });
  app.setPath("sessionData", dir);
}
function address(s) {
  s = s.trim();
  if (!s) return "about:blank";
  if (/^javascript:/i.test(s)) throw Error("请通过书签管理运行脚本");
  if (!/^[a-z]+:\/\//i.test(s))
    s = /^(localhost|127\.0\.0\.1|\[::1\])(:|\/|$)/.test(s)
      ? "http://" + s
      : /^[^\s/]+\.[^\s]+$/.test(s)
        ? "https://" + s
        : "https://www.google.com/search?q=" + encodeURIComponent(s);
  const u = new URL(s);
  if (!["https:", "http:"].includes(u.protocol))
    throw Error("仅支持 HTTP 和 HTTPS");
  return u.href;
}
const web = (url) => /^https?:\/\//i.test(url) || url === "about:blank";
async function browse(p, root, node, proxy) {
  if (!p.lang) p = { ...p, lang: "zh-CN" };
  else if (p.lang === "system") p = { ...p, lang: "" };
  const defaults = { ...p };
  const following = Object.values(p.follow || {}).some(Boolean);
  const profileDir = path.resolve(root, "Partitions", "profile-" + p.id);
  if (
    path.relative(
      fs.realpathSync.native(app.getPath("sessionData")),
      fs.realpathSync.native(profileDir),
    )
  )
    throw Error("环境目录不匹配");
  const sess = session.defaultSession;
  let win;
  try {
    await sess.setProxy(
      proxy
        ? {
            mode: "fixed_servers",
            proxyRules: "http://127.0.0.1:" + proxy.port,
            proxyBypassRules: "<-loopback>",
          }
        : { mode: "direct" },
    );
    await sess.closeAllConnections();
    const geoTabs = new WeakSet(),
      shared = new WeakMap();
    const originOf = (s) => {
      try {
        return new URL(s).origin;
      } catch {
        return "";
      }
    };
    const canLocate = (wc) =>
      !!(
        p.gps &&
        wc &&
        !wc.isDestroyed() &&
        geoTabs.has(wc) &&
        wc.debugger.isAttached()
      );
    sess.setPermissionCheckHandler(
      (wc, perm, origin) =>
        perm === "geolocation" &&
        canLocate(wc) &&
        shared.get(wc) === originOf(origin) &&
        originOf(wc.getURL()) === originOf(origin),
    );
    sess.setPermissionRequestHandler(async (wc, perm, cb, details) => {
      if (
        perm !== "geolocation" ||
        !canLocate(wc) ||
        details.isMainFrame === false
      )
        return cb(false);
      const origin = originOf(wc.getURL());
      if (
        !origin ||
        origin === "null" ||
        origin !== originOf(details.requestingUrl || wc.getURL())
      )
        return cb(false);
      if (shared.get(wc) === origin) return cb(true);
      try {
        const { response } = await dialog.showMessageBox(win, {
          type: "question",
          message: origin + " 请求获取位置",
          detail:
            (p.follow?.gps
              ? "仅在此标签页共享出口 IP 的估算位置，出口变化时将更新。当前坐标 "
              : "仅在此标签页向该网站提供模拟 GPS 坐标 ") +
            p.gps.lat +
            ", " +
            p.gps.lon,
          buttons: ["拒绝", "允许模拟定位"],
          defaultId: 0,
          cancelId: 0,
        });
        if (
          response !== 1 ||
          !canLocate(wc) ||
          origin !== originOf(wc.getURL())
        )
          return cb(false);
        shared.set(wc, origin);
        cb(true);
      } catch {
        cb(false);
      }
    });
    const setLanguage = () =>
      sess.setUserAgent(
        sess.getUserAgent(),
        p.lang || app.getPreferredSystemLanguages().join(","),
      );
    setLanguage();
    const protectHardware = hardwarePolicy(p.hardware);
    sess.webRequest.onBeforeSendHeaders((d, cb) => {
      if (p.hardware?.ram === true) removeMemoryHints(d.requestHeaders);
      if (p.privacy || p.strict) d.requestHeaders.DNT = "1";
      if (p.lang)
        d.requestHeaders["Accept-Language"] =
          p.lang + "," + p.lang.split("-")[0] + ";q=0.9";
      cb({ requestHeaders: d.requestHeaders });
    });
    const extensions = [];
    for (const ext of diagnostic ? [] : p.extensions || []) {
      const item = { name: ext.name, version: ext.version, loaded: false };
      extensions.push(item);
      if (!/^[0-9a-f-]{36}$/i.test(ext.id)) continue;
      try {
        const loaded = await sess.extensions.loadExtension(
          path.join(root, "extensions", ext.id),
          { allowFileAccess: false },
        );
        item.name = loaded.name;
        item.loaded = true;
      } catch {
        item.error = "加载失败，请核对清单、文件和 API 兼容性";
      }
    }
    const library = openLibrary(p.id);
    const display = screen.getDisplayNearestPoint(
      screen.getCursorScreenPoint(),
    ).workArea;
    const gap = Math.min(42, Math.floor(display.width * 0.025));
    win = new BrowserWindow({
      show: !diagnostic,
      title: p.name,
      x: display.x + gap,
      y: display.y + gap,
      width: display.width - 2 * gap,
      height: display.height - 2 * gap,
      minWidth: 670,
      minHeight: 420,
      titleBarStyle: process.platform === "darwin" ? "hiddenInset" : "default",
      webPreferences: { preload, sandbox: true, partition: "toolbar" },
    });
    if (process.platform === "win32") win.setMenu(null);
    currentWindow = win;
    let tabs = [],
      current;
    let capturing = false;
    win.sendPreview = async () => {
      if (capturing || !current || current.wc.isDestroyed()) return;
      capturing = true;
      try {
        const tab = current;
        const img = await tab.wc.capturePage();
        if (!img.isEmpty() && current === tab && !win.isDestroyed()) {
          const thumb = img.resize({ width: 720, quality: "good" }).toJPEG(78);
          reply("preview:" + thumb.toString("base64") + "\n");
        }
      } catch {
      } finally {
        capturing = false;
      }
    };
    let panel = "",
      finding = false;
    const recentlyClosed = [];
    const tools = library.attach(win, sess, (op) => {
      if (op === "forget") {
        recentlyClosed.length = 0;
        sync();
      } else if (op === "bookmarks") setPanel("bookmarks");
      else if (op === "close") setPanel("");
      else fit();
    });
    let audit = following ? null : node?.audit || null,
      pendingAudit = null;
    let lastProbe = 0,
      resolving = null,
      regionNote = "";
    const auditController = new AbortController();
    async function matchExit(exit, records) {
      if (!following || win.isDestroyed()) return;
      const next = resolveRegion(defaults, exit, records);
      regionNote = next.note;
      const prev = p;
      p = { ...p, ...next };
      if (prev.lang !== p.lang) setLanguage();
      if (
        prev.lang === p.lang &&
        prev.zone === p.zone &&
        prev.gps?.lat === p.gps?.lat &&
        prev.gps?.lon === p.gps?.lon
      )
        return;
      const active = tabs.filter((t) => t.config && !t.wc.isDestroyed());
      const applied = await Promise.allSettled(
        active.map((t) => {
          t.config = t.config.catch(() => {}).then(() => configure(t.wc, prev));
          return t.config;
        }),
      );
      if (applied.some((x) => x.status === "rejected")) {
        regionNote = "部分标签更新失败，请重新打开环境";
        applied.forEach((result, i) => {
          if (
            result.status === "rejected" &&
            !win.isDestroyed() &&
            !active[i].wc.isDestroyed()
          ) {
            const { wc } = active[i];
            geoTabs.delete(wc);
            shared.delete(wc);
            if (p.follow?.gps) close(active[i]);
          }
        });
      } else if (active.length)
        tools.toast("已更新出口设置，已打开的网页可刷新后查看");
    }
    function checkExit() {
      if (pendingAudit) return pendingAudit;
      const signal = AbortSignal.any([
        auditController.signal,
        AbortSignal.timeout(25000),
      ]);
      resolving = probeExit(
        sess,
        following
          ? AbortSignal.any([signal, AbortSignal.timeout(8500)])
          : signal,
      )
        .catch(() => ({
          result: { error: "出口检测失败", time: Date.now() },
          latency: null,
        }))
        .then(async (probe) => {
          const { result, latency } = probe;
          const exit = result.base || result;
          await matchExit(exit, result.records);
          audit = { ...exit, latency };
          return probe;
        })
        .finally(() => {
          lastProbe = Date.now();
          resolving = null;
          sync();
        });
      pendingAudit = resolving
        .then((probe) => scoreExit(sess, signal, probe))
        .catch(() => audit || { error: "出口检测失败", time: Date.now() })
        .then((result) => {
          audit = result;
          return result;
        })
        .finally(() => {
          pendingAudit = null;
          sync();
        });
      sync();
      return pendingAudit;
    }
    let stats;
    win.setStats = (value) => {
      stats = value;
      sync();
    };
    const sync = () => {
      if (!win.isDestroyed())
        win.webContents.send("tabs", {
          name: p.name,
          stats,
          extensions,
          scripts: p.scripts === true,
          gps: p.gps,
          follow: following
            ? {
                ...p.follow,
                resolving: !!resolving,
                zone: p.zone,
                lang: p.lang,
                note: regionNote,
              }
            : null,
          device: p.device,
          panel,
          finding,
          color: p.color,
          proxy: node?.name || "直连",
          checking: !!pendingAudit,
          audit: audit && {
            score: audit.score,
            ip: audit.ip,
            city: audit.city,
            country: audit.country,
            code: audit.code,
            network: audit.network,
            latency: audit.latency,
            error: audit.error,
            time: audit.time,
            mismatch: audit.mismatch,
          },
          current: current?.id,
          tabs: tabs.map((t) => ({
            id: t.id,
            title: t.title,
            url: t.url,
            error: t.error,
            loading: t.loading,
            muted: t.wc.isAudioMuted(),
            pinned: t.pinned,
          })),
        });
    };
    const fit = () => {
      if (current && !win.isDestroyed()) {
        const [width, height] = win.getContentSize();
        const y = 119 + (library.data.bar ? 34 : 0) + (finding ? 40 : 0);
        current.view.setBounds({
          x: 0,
          y,
          width: width - (panel ? Math.min(390, Math.floor(width * 0.48)) : 0),
          height: Math.max(1, height - y),
        });
      }
    };
    function setPanel(key, edit) {
      panel = key;
      fit();
      sync();
      if (panel) win.webContents.focus();
      else current?.wc.focus();
      win.webContents.send("panel", { key, edit });
    }
    function findBar(open) {
      finding = open;
      fit();
      sync();
      if (open) {
        win.webContents.focus();
        win.webContents.send("findFocus");
      } else {
        current?.wc.stopFindInPage("clearSelection");
        current?.wc.focus();
      }
    }
    const select = (t) => {
      if (!t) return;
      if (finding) findBar(false);
      if (current) current.view.setVisible(false);
      current = t;
      fit();
      t.view.setVisible(true);
      t.wc.focus();
      sync();
    };
    const close = (t) => {
      if (!t || !tabs.includes(t)) return;
      if (tabs.length === 1) return win.close();
      const i = tabs.indexOf(t);
      if (i < 0) return;
      if (cleanUrl(t.url)) {
        recentlyClosed.unshift(t.url);
        recentlyClosed.splice(30);
      }
      tabs.splice(i, 1);
      if (t === current) select(tabs[Math.min(i, tabs.length - 1)]);
      win.contentView.removeChildView(t.view);
      t.wc.close();
      sync();
    };
    function navigate(t, url) {
      if (
        protectHardware &&
        (!t.hardwareReady || !t.wc.debugger.isAttached())
      ) {
        t.error = "硬件隐私尚未就绪，已阻止打开网页，请重新打开标签页";
        sync();
        return;
      }
      try {
        t.error = "";
        t.url = address(url);
        t.wc.loadURL(t.url).catch(() => {});
      } catch {
        t.error = "无效网址";
        sync();
      }
    }
    async function configure(wc, prev) {
      if (wc.isDestroyed()) return;
      if (
        protectHardware ||
        p.strict ||
        following ||
        p.zone ||
        p.lang ||
        p.theme ||
        p.gps ||
        p.device
      ) {
        if (!wc.debugger.isAttached()) {
          wc.debugger.attach("1.3");
          if (p.strict) {
            await wc.debugger.sendCommand("Network.setCookieControls", {
              enableThirdPartyCookieRestriction: true,
              disableThirdPartyCookieMetadata: true,
              disableThirdPartyCookieHeuristics: true,
            });
          }
          if (protectHardware) await protectHardware(wc.debugger);
          if (protectHardware || p.follow?.gps || p.gps)
            wc.debugger.once("detach", () => {
              geoTabs.delete(wc);
              shared.delete(wc);
              // A normal WebContents shutdown also emits detach. Never re-enter close.
              if (!win.isDestroyed())
                setImmediate(() => {
                  if (
                    win.isDestroyed() ||
                    wc.isDestroyed() ||
                    wc.debugger.isAttached()
                  )
                    return;
                  const tab = tabs.find((t) => t.wc === wc);
                  if (tab) close(tab);
                });
            });
        }
        if (prev && prev.zone !== p.zone && prev.zone)
          await wc.debugger.sendCommand("Emulation.setTimezoneOverride", {
            timezoneId: "",
          });
        if (prev && prev.lang !== p.lang && prev.lang)
          await wc.debugger.sendCommand("Emulation.setLocaleOverride", {
            locale: "",
          });

        if (!prev && p.theme)
          await wc.debugger.sendCommand("Emulation.setEmulatedMedia", {
            features: [{ name: "prefers-color-scheme", value: p.theme }],
          });
        if (p.zone && prev?.zone !== p.zone)
          await wc.debugger.sendCommand("Emulation.setTimezoneOverride", {
            timezoneId: p.zone,
          });
        if (p.gps && (!prev || p.follow?.gps)) {
          await wc.debugger.sendCommand("Emulation.setGeolocationOverride", {
            latitude: p.gps.lat,
            longitude: p.gps.lon,
            accuracy: p.follow?.gps ? 25000 : 30,
          });
          geoTabs.add(wc);
        } else if (p.follow?.gps) {
          geoTabs.delete(wc);
          shared.delete(wc);
          await wc.debugger.sendCommand("Emulation.setGeolocationOverride", {});
        }
        if (prev && prev.lang === p.lang) return;
        const languages = p.lang
          ? p.lang + "," + p.lang.split("-")[0]
          : app.getPreferredSystemLanguages().join(",");
        if (p.device) {
          const model = p.device === "Pixel 8" ? "Pixel 8" : "SM-S911B";
          const version = process.versions.chrome;
          const major = version.split(".")[0];
          const width = model === "Pixel 8" ? 412 : 360,
            height = model === "Pixel 8" ? 915 : 780;
          await wc.debugger.sendCommand("Emulation.setUserAgentOverride", {
            userAgent:
              "Mozilla/5.0 (Linux; Android 14; " +
              model +
              ") AppleWebKit/537.36 (KHTML, like Gecko) Chrome/" +
              major +
              ".0.0.0 Mobile Safari/537.36",
            platform: "Linux armv8l",
            acceptLanguage: languages,
            userAgentMetadata: {
              brands: [{ brand: "Chromium", version: major }],
              fullVersionList: [{ brand: "Chromium", version }],
              platform: "Android",
              platformVersion: "14.0.0",
              architecture: "arm",
              model,
              mobile: true,
              bitness: "64",
            },
          });
          await wc.debugger.sendCommand("Emulation.setDeviceMetricsOverride", {
            width,
            height,
            mobile: true,
            deviceScaleFactor: model === "Pixel 8" ? 2.625 : 3,
            screenWidth: width,
            screenHeight: height,
            scale: Math.min(
              1,
              Math.max(0.3, (win.getContentSize()[1] - 155) / height),
            ),
          });
          await wc.debugger.sendCommand("Emulation.setTouchEmulationEnabled", {
            enabled: true,
            maxTouchPoints: 5,
          });
        } else if (p.lang || prev?.lang)
          await wc.debugger.sendCommand("Emulation.setUserAgentOverride", {
            userAgent: "",
            acceptLanguage: languages,
          });
        if (p.lang)
          await wc.debugger.sendCommand("Emulation.setLocaleOverride", {
            locale: p.lang,
          });
      }
    }
    function refreshRegion() {
      if (following && !win.isDestroyed() && Date.now() - lastProbe >= 300000)
        void checkExit();
    }
    const add = async (url) => {
      refreshRegion();
      if (following && resolving) await resolving;
      if (win.isDestroyed()) return;
      const view = new WebContentsView({
        webPreferences: {
          webgl: !p.strict && p.hardware?.gpu !== true,
          session: sess,
          preload: path.join(__dirname, "inspect-bridge.cjs"),
          sandbox: true,
          contextIsolation: true,
          nodeIntegration: false,
        },
      });
      const wc = view.webContents,
        t = { view, wc, id: wc.id, title: "新标签页", url: "" };
      bindInspection(wc, checkExit);
      if (proxy || p.privacy || p.strict || (diagnostic && p.proxy))
        wc.setWebRTCIPHandlingPolicy("disable_non_proxied_udp");
      win.contentView.addChildView(view);
      tabs.push(t);
      select(t);
      wc.setWindowOpenHandler(({ url }) => {
        if (web(url)) add(url);
        return { action: "deny" };
      });
      for (const event of ["will-navigate", "will-redirect"])
        wc.on(event, (e, u) => {
          if (!web(u)) e.preventDefault();
        });
      wc.on("will-attach-webview", (e) => e.preventDefault());
      wc.on("page-title-updated", (_, title) => {
        t.title = title;
        tools.title(t);
        sync();
      });
      function commit(u) {
        t.url = u.startsWith("file:") ? "" : u;
        tools.visit(t, u);
        sync();
      }
      wc.on("did-navigate", (_, u, status) => {
        if (status >= 0 || u.startsWith("file:")) commit(u);
      });
      wc.on("did-navigate-in-page", (_, u, main) => {
        if (main) {
          commit(u);
          tools.title(t);
        }
      });
      wc.on("found-in-page", (_, res) => {
        if (current === t && finding)
          win.webContents.send("found", {
            count: res.matches,
            index: res.activeMatchOrdinal,
          });
      });
      wc.on("did-finish-load", () => {
        t.title = wc.getTitle() || t.url || "新标签页";
        tools.title(t);
        sync();
      });
      wc.on("did-start-loading", () => {
        t.loading = true;
        t.error = "";
        sync();
      });
      wc.on("did-stop-loading", () => {
        t.loading = false;
        sync();
      });
      wc.on("did-fail-load", (_, code, msg, u, main) => {
        if (main && code !== -3) {
          t.error = msg;
          sync();
        }
      });
      wc.on("context-menu", (_, d) =>
        Menu.buildFromTemplate([
          ...(web(d.linkURL)
            ? [{ label: "在新标签打开", click: () => add(d.linkURL) }]
            : []),
          ...(cleanUrl(d.linkURL)
            ? [
                {
                  label: "复制链接地址",
                  click: () => clipboard.writeText(d.linkURL),
                },
              ]
            : []),
          {
            label: "后退",
            enabled: wc.navigationHistory.canGoBack(),
            click: () => wc.navigationHistory.goBack(),
          },
          {
            label: "前进",
            enabled: wc.navigationHistory.canGoForward(),
            click: () => wc.navigationHistory.goForward(),
          },
          { label: "重新加载", click: () => wc.reload() },
          {
            label: "收藏此页",
            enabled: !!cleanUrl(t.url),
            click: () => act("star"),
          },
          { type: "separator" },
          { label: "复制", role: "copy" },
          { label: "粘贴", role: "paste" },
          { label: "全选", role: "selectAll" },
        ]).popup({ window: win }),
      );
      wc.on("before-input-event", shortcut);
      try {
        await wc.loadFile("start.html");
        if (following && resolving) await resolving;
        if (wc.isDestroyed()) return;
        t.config = configure(wc);
        await t.config;
        t.hardwareReady = true;
        if (url === "about:blank" && !wc.isDestroyed())
          await wc.loadFile("start.html", { hash: "check" });
        else if (!wc.isDestroyed() && url) navigate(t, url);
        else if (!win.isDestroyed() && current === t) {
          win.webContents.focus();
          win.webContents.send("location");
        }
      } catch {
        t.error = "环境参数应用失败，请检查硬件隐私、定位、设备和时区";
        sync();
      }
    };
    win.openTask = async (url) => {
      if (!/^https?:\/\//i.test(url)) return;
      await add(url);
      win.show();
      win.focus();
    };
    function shortcut(e, k) {
      if (k.type !== "keyDown" || !current) return;
      const key = k.key.toLowerCase();
      let op;
      if (key === "escape")
        op = finding ? "closeFind" : panel ? "dismiss" : undefined;
      if (process.platform === "darwin" ? k.meta : k.control) {
        op = k.shift
          ? {
              t: "restore",
              b: "bar",
              j: "downloads",
              "]": "next",
              "[": "prev",
              "}": "next",
              "{": "prev",
              "=": "larger",
              "+": "larger",
              r: "hardReload",
            }[key]
          : {
              l: "location",
              t: "add",
              w: "close",
              r: "reload",
              "[": "back",
              "]": "forward",
              d: "star",
              y: "history",
              f: "find",
              p: "print",
              j: "downloads",
              "=": "larger",
              "-": "smaller",
              0: "reset",
            }[key];
        if (k.alt && key === "b") op = "bookmarks";
        if (/^[1-9]$/.test(key)) {
          e.preventDefault();
          select(key === "9" ? tabs.at(-1) : tabs[+key - 1]);
          return;
        }
      }
      if (k.control && key === "tab") op = k.shift ? "prev" : "next";
      if (op) {
        e.preventDefault();
        act(op);
      }
    }
    win.on("resize", fit);
    win.webContents.on("before-input-event", shortcut);
    win.webContents.on("will-navigate", (e) => e.preventDefault());
    win.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
    win.webContents.ipc.on("action", (e, op, arg) => {
      if (e.senderFrame !== win.webContents.mainFrame || !current) return;
      act(op, arg);
    });
    let confirming = false;
    async function runScript(b) {
      if (confirming) return;
      if (!p.scripts || diagnostic)
        return tools.toast("脚本书签已关闭，请在管理器的「扩展管理」中启用");
      const tab = current,
        wc = tab.wc,
        url = wc.getURL();
      if (!cleanUrl(url) || wc.isLoadingMainFrame())
        return tools.toast("请先打开加载完成的 HTTP 或 HTTPS 网页");
      const frame = wc.mainFrame,
        raw = b.url;
      let source = raw.slice(11);
      try {
        source = decodeURIComponent(source);
      } catch {
        /* A literal % is valid in JavaScript. */
      }
      confirming = true;
      let stale = false;
      const invalidate = () => {
        stale = true;
      };
      wc.on("did-start-navigation", invalidate);
      try {
        const res = await dialog.showMessageBox(win, {
          type: "warning",
          message: "在 " + new URL(url).origin + " 运行脚本？",
          detail:
            "脚本可以读取或修改此页面并向外发送数据。仅运行你已审查的代码。\n\n" +
            b.title.slice(0, 90) +
            "\n" +
            source.slice(0, 360) +
            (source.length > 360 ? "…（请在编辑中查看全文）" : ""),
          buttons: ["取消", "仅本次运行"],
          cancelId: 0,
          defaultId: 0,
          noLink: true,
        });
        if (res.response !== 1 || win.isDestroyed()) return;
        if (
          stale ||
          current !== tab ||
          wc.isDestroyed() ||
          wc.mainFrame !== frame ||
          wc.getURL() !== url ||
          b.url !== raw ||
          !library.data.bookmarks.includes(b)
        )
          return tools.toast("网页或书签已变化，已取消执行");
        await frame.executeJavaScript(
          "void (function(){\n" + source + "\n}).call(window)",
          true,
        );
      } catch {
        if (!win.isDestroyed())
          tools.toast("脚本运行失败，请检查语法和页面权限");
      } finally {
        wc.off("did-start-navigation", invalidate);
        confirming = false;
      }
    }
    function openMark(b, newTab = false) {
      if (!b) return;
      if (b.url.startsWith("javascript:")) return runScript(b);
      if (cleanUrl(b.url)) newTab ? add(b.url) : navigate(current, b.url);
    }
    function act(op, arg) {
      if (win.isDestroyed() || !current) return;
      const t = tabs.find((t) => t.id === arg);
      const wc = current.wc;
      if (op === "select") select(t);
      if (op === "add") add("");
      if (op === "close") close(t || (!arg && current));
      if (op === "go" && typeof arg === "string" && arg.trim())
        navigate(current, arg);
      if (op === "newUrl" && cleanUrl(arg)) add(arg);
      if (op === "back") wc.navigationHistory.goBack();
      if (op === "forward") wc.navigationHistory.goForward();
      if (op === "reload") wc.reload();
      if (op === "stop") wc.stop();
      if (op === "hardReload") wc.reloadIgnoringCache();
      if (op === "home")
        p.home ? navigate(current, p.home) : wc.loadFile("start.html");
      if (op === "measure") void checkExit();
      if (op === "inspect" || op === "ip") add("about:blank");
      if (op === "location") {
        win.webContents.focus();
        win.webContents.send("location");
      }
      if (op === "restore" && recentlyClosed.length)
        add(recentlyClosed.shift());
      if (op === "next" || op === "prev")
        select(
          tabs[
            (tabs.indexOf(current) + (op === "next" ? 1 : -1) + tabs.length) %
              tabs.length
          ],
        );
      if (op === "star") {
        const url = cleanUrl(wc.getURL());
        if (!url) return tools.toast("请先打开一个网页");
        const match = library.data.bookmarks.find((b) => b.url === url);
        setPanel(
          "edit",
          match || { url, title: wc.getTitle() || url, folder: "" },
        );
      }
      if (op === "openMark")
        openMark(
          library.data.bookmarks.find((b) => b.id === arg.id),
          arg.newTab,
        );
      if (op === "manager") reply("extensions\n");
      if (op === "newMark")
        setPanel("edit", {
          title: "",
          url: "",
          folder: typeof arg === "string" ? arg : "",
        });
      if (op === "newFolder") setPanel("folderEdit", { from: "", to: "" });
      if (op === "barMenu")
        Menu.buildFromTemplate([
          { label: "新建书签", click: () => act("newMark", arg) },
          { label: "新建文件夹", click: () => act("newFolder") },
          ...(arg
            ? [
                {
                  label: "管理文件夹",
                  click: () => setPanel("folderEdit", { from: arg, to: arg }),
                },
              ]
            : []),
          { label: "书签管理", click: () => setPanel("bookmarks") },
          { label: "导入书签…", click: () => act("importMarks") },
        ]).popup({ window: win });
      if (op === "editMark")
        setPanel(
          "edit",
          library.data.bookmarks.find((b) => b.id === arg),
        );
      if (["bookmarks", "history", "downloads", "extensions"].includes(op))
        setPanel(panel === op ? "" : op);
      if (op === "dismiss") setPanel("");
      if (op === "print") wc.print();
      if (op === "find") findBar(true);
      if (op === "closeFind") findBar(false);
      if (op === "query") {
        if (arg.text)
          wc.findInPage(arg.text, {
            forward: arg.forward !== false,
            findNext: !arg.next,
          });
        else wc.stopFindInPage("clearSelection");
      }
      if (["larger", "smaller", "reset"].includes(op)) {
        const factor =
          op === "reset"
            ? 1
            : Math.max(
                0.3,
                Math.min(
                  4,
                  wc.getZoomFactor() + (op === "larger" ? 0.1 : -0.1),
                ),
              );
        wc.setZoomFactor(factor);
        tools.toast("缩放 " + Math.round(factor * 100) + "%");
      }
      if (op === "menu") {
        const entry = (label, command, shortcut) => ({
          label,
          click: () => act(command),
          accelerator: shortcut,
        });
        Menu.buildFromTemplate([
          entry("新标签页", "add", "CmdOrCtrl+T"),
          {
            ...entry("重新打开关闭的标签页", "restore", "CmdOrCtrl+Shift+T"),
            enabled: !!recentlyClosed.length,
          },
          { type: "separator" },
          entry("收藏此页", "star", "CmdOrCtrl+D"),
          {
            ...entry("显示书签栏", "bar", "CmdOrCtrl+Shift+B"),
            type: "checkbox",
            checked: library.data.bar,
          },
          entry("新建书签", "newMark"),
          entry("扩展管理", "extensions"),
          entry("书签管理", "bookmarks", "CmdOrCtrl+Alt+B"),
          entry("历史记录", "history", "CmdOrCtrl+Y"),
          entry("下载内容", "downloads", "CmdOrCtrl+Shift+J"),
          { type: "separator" },
          entry("页内查找", "find", "CmdOrCtrl+F"),
          entry("打印", "print", "CmdOrCtrl+P"),
          entry("放大", "larger"),
          entry("缩小", "smaller"),
          entry("实际大小", "reset"),
          { type: "separator" },
          entry("检查当前环境", "inspect"),
          { label: "环境管理", click: () => manager.show() },
        ]).popup({ window: win });
      }
      if (op === "tabMenu" && t) {
        Menu.buildFromTemplate([
          { label: "复制标签页", click: () => add(t.url) },
          {
            label: t.pinned ? "取消固定" : "固定标签页",
            click: () => {
              t.pinned = !t.pinned;
              tabs.sort((a, b) => Number(!!b.pinned) - Number(!!a.pinned));
              sync();
            },
          },
          {
            label: t.wc.isAudioMuted() ? "取消静音" : "静音标签页",
            click: () => {
              t.wc.setAudioMuted(!t.wc.isAudioMuted());
              sync();
            },
          },
          {
            label: "关闭其他标签页",
            click: () => {
              for (const other of [...tabs])
                if (other !== t && !other.pinned) close(other);
            },
          },
          { label: "关闭此标签页", click: () => close(t) },
        ]).popup({ window: win });
      }
      if (op === "markMenu") {
        const b = library.data.bookmarks.find((b) => b.id === arg);
        if (b)
          Menu.buildFromTemplate([
            {
              label: b.url.startsWith("javascript:")
                ? "运行脚本…"
                : "在新标签打开",
              click: () => openMark(b, true),
            },
            { label: "新建书签", click: () => act("newMark", b.folder) },
            { label: "新建文件夹", click: () => act("newFolder") },
            { label: "编辑书签", click: () => setPanel("edit", b) },
            { label: "复制链接", click: () => clipboard.writeText(b.url) },
            { label: "删除书签", click: () => act("deleteMark", arg) },
          ]).popup({ window: win });
      }
      if (op === "folder") {
        const marks = library.data.bookmarks.filter((b) => b.folder === arg);
        Menu.buildFromTemplate([
          { label: "在此新建书签", click: () => act("newMark", arg) },
          {
            label: "管理文件夹",
            click: () => setPanel("folderEdit", { from: arg, to: arg }),
          },
          { type: "separator" },
          ...marks.map((b) => ({
            label:
              (b.url.startsWith("javascript:") ? "[脚本] " : "") +
              b.title.slice(0, 100),
            click: () => openMark(b),
          })),
        ]).popup({ window: win });
      }
      if (
        op === "bar" ||
        [
          "bookmark",
          "moveMark",
          "batchMarks",
          "folderEdit",
          "deleteMark",
          "deleteVisit",
          "clearHistory",
          "importMarks",
          "exportMarks",
          "clearDownloads",
          "deleteDownload",
          "reveal",
          "pause",
          "cancelDownload",
        ].includes(op)
      )
        tools
          .action(op, arg)
          .catch(() => tools.toast("操作失败，请检查文件和权限"));
    }
    commands.set(win, act);
    win.on("close", (e) => {
      if (
        !quitting &&
        library.data.downloads.some((d) => d.active) &&
        dialog.showMessageBoxSync(win, {
          message: "还有文件正在下载，关闭环境会中断下载。",
          buttons: ["继续下载", "关闭环境"],
          cancelId: 0,
        }) === 0
      )
        e.preventDefault();
    });
    win.on("closed", () => {
      auditController.abort();
      commands.delete(win);
      for (const t of tabs) if (!t.wc.isDestroyed()) t.wc.close();
      sess.flushStorageData();
      sess.cookies.flushStore();
    });
    await win.loadFile("browser.html");
    tools.notify();
    await add(p.home);
    if (following && !win.isDestroyed()) {
      const timer = setInterval(() => {
        if (!win.isDestroyed() && win.isFocused()) refreshRegion();
      }, 30000);
      win.on("focus", refreshRegion);
      win.once("closed", () => clearInterval(timer));
    }
  } catch (e) {
    win?.destroy();

    throw e;
  }
}

app.on("window-all-closed", () => app.quit());
app.on("before-quit", () => {
  quitting = true;
});
app
  .whenReady()
  .then(async () => {
    if (process.argv.includes("--chromier-migrate")) {
      const chunks = [];
      for await (const bytes of process.stdin) chunks.push(bytes);
      const payload = safeStorage.decryptString(
        Buffer.from(Buffer.concat(chunks).toString(), "base64"),
      );
      if (!Array.isArray(JSON.parse(payload))) throw Error();
      process.stdout.write(payload, () => app.exit(0));
      return;
    }
    const items = (rows) => rows.map(([label, role]) => ({ label, role }));
    const commandItems = (rows) =>
      rows.map(([label, op]) => ({ label, click: () => dispatch(op) }));
    Menu.setApplicationMenu(
      Menu.buildFromTemplate([
        {
          label: "Chromier",
          submenu: items([
            ["关于 Chromier", "about"],
            ["隐藏 Chromier", "hide"],
            ["隐藏其他应用", "hideOthers"],
            ["显示全部", "unhide"],
            ["退出 Chromier", "quit"],
          ]),
        },
        {
          label: "文件",
          submenu: [
            ...commandItems([
              ["新标签页", "add"],
              ["重新打开关闭的标签页", "restore"],
              ["打印…", "print"],
            ]),
            { label: "显示环境管理", click: () => manager?.show() },
            {
              label: "关闭窗口",
              accelerator: "Shift+CmdOrCtrl+W",
              click: () => BrowserWindow.getFocusedWindow()?.close(),
            },
          ],
        },
        {
          label: "编辑",
          submenu: items([
            ["撤销", "undo"],
            ["重做", "redo"],
            ["剪切", "cut"],
            ["复制", "copy"],
            ["粘贴", "paste"],
            ["全选", "selectAll"],
          ]),
        },
        {
          label: "书签",
          submenu: commandItems([
            ["收藏此页", "star"],
            ["新建书签", "newMark"],
            ["新建文件夹", "newFolder"],
            ["显示或隐藏书签栏", "bar"],
            ["书签管理", "bookmarks"],
            ["导入书签…", "importMarks"],
            ["导出书签…", "exportMarks"],
          ]),
        },
        {
          label: "历史记录",
          submenu: commandItems([
            ["浏览历史", "history"],
            ["恢复关闭的标签页", "restore"],
            ["下载内容", "downloads"],
            ["清除历史记录…", "clearHistory"],
          ]),
        },
        {
          label: "显示",
          submenu: [
            ...commandItems([
              ["页内查找", "find"],
              ["实际大小", "reset"],
              ["放大", "larger"],
              ["缩小", "smaller"],
            ]),
            { label: "切换全屏", role: "togglefullscreen" },
          ],
        },
        {
          label: "窗口",
          submenu: items([
            ["最小化", "minimize"],
            ["缩放", "zoom"],
            ["全部置于顶层", "front"],
          ]),
        },
      ]),
    );

    const lines = readline.createInterface({ input: controlInput() });
    let opened = false,
      ready = false;
    const pending = [];
    const command = async (line) => {
      if (line.startsWith("stats:")) {
        try {
          currentWindow?.setStats?.(JSON.parse(line.slice(6)));
        } catch {}
      } else if (line.startsWith("open:"))
        await currentWindow?.openTask?.(line.slice(5));
      else if (line === "preview") await currentWindow?.sendPreview?.();
      else if (line === "close") currentWindow?.close();
      else if (line === "show") {
        currentWindow?.show();
        currentWindow?.focus();
      }
    };
    let queue = Promise.resolve();
    const enqueue = (line) => {
      queue = queue.then(() => command(line)).catch(() => reply("error\n"));
    };

    lines.on("close", () => app.quit());
    lines.on("line", async (line) => {
      if (opened) {
        if (ready) enqueue(line);
        else pending.push(line);
        return;
      }
      opened = true;
      try {
        const { profile, root, name, port, audit } = JSON.parse(line);
        if (!/^[a-f0-9-]{36}$/i.test(profile.id) || !path.isAbsolute(root))
          throw Error();
        process.env.CHROMIER_LIBRARY_ROOT = root;
        await browse(
          profile,
          root,
          port ? { name, audit } : null,
          port ? { port } : null,
        );
        ready = true;
        reply("ready\n");
        pending.forEach(enqueue);
        pending.length = 0;
      } catch {
        reply("error\n", () => app.exit(1));
      }
    });
  })
  .catch(() => app.exit(1));
