import React, { useEffect, useState, useRef } from "react";
import {
  Braces,
  FolderPlus,
  Download,
  MemoryStick,
  HardDrive,
  Eye,
  EyeOff,
  Star,
  History,
  EllipsisVertical,
  Bookmark,
  Pin,
  VolumeX,
  Pause,
  PanelTop,
  ChevronUp,
  Upload,
  Plus,
  Search,
  Play,
  Pencil,
  Trash2,
  X,
  ArrowRight,
  ArrowLeft,
  RotateCw,
  Globe2,
  House,
  Folder,
  ChevronDown,
  ShieldCheck,
  RefreshCw,
  MapPin,
  ArrowUpRight,
  Puzzle,
  Cookie,
  Code2,
  Eraser,
} from "lucide-react";
import { safeHost } from "./fingerprintPresets";

export function BrowserShell({
  api,
  isWin,
  keyHint,
  colors,
  locationOf,
  formatUsage,
  Btn,
  WindowUsage,
}: any) {
  const [s, S] = useState<any>({ tabs: [] }),
    [value, V] = useState(""),
    [lib, L] = useState<any>({
      bar: true,
      bookmarks: [],
      history: [],
      downloads: [],
    }),
    [cookies, setCookies] = useState<any[]>([]),
    [edit, E] = useState<any>(),
    [filter, Q] = useState(""),
    [group, G] = useState(""),
    [batchMarks, setBatch] = useState(false),
    [picked, pick] = useState<string[]>([]),
    [destination, dest] = useState(""),
    [term, T] = useState(""),
    [found, F] = useState<any>({}),
    [message, M] = useState(""),
    [limit, more] = useState(80),
    [privacyMask, setPrivacyMask] = useState(
      localStorage.getItem("chromier-privacy-mask") === "1",
    );

  const box = useRef<HTMLInputElement>(null),
    find = useRef<HTMLInputElement>(null),
    search = useRef<HTMLInputElement>(null),
    timer = useRef<any>(null);

  const current = s.tabs.find((t) => t.id === s.current);
  const act = api.act;

  useEffect(() => {
    localStorage.setItem("chromier-privacy-mask", privacyMask ? "1" : "0");
  }, [privacyMask]);

  useEffect(() => {
    const offs = [
      api.on("tabs", (v) => {
        S(v);
        document.title = v.name + " · Chromier";
      }),
      api.on("location", () => {
        window.focus();
        box.current?.focus();
        box.current?.select();
      }),
      api.on("library", L),
      api.on("downloads", (downloads) =>
        L((prev) => ({ ...prev, downloads })),
      ),
      api.on("cookies", (list) => setCookies(Array.isArray(list) ? list : [])),
      api.on("notice", (text) => {
        M(text);
        clearTimeout(timer.current);
        timer.current = setTimeout(() => M(""), 3200);
      }),
      api.on("panel", (v) => {
        E(v.edit);
        setBatch(false);
        pick([]);
        dest("");
        Q("");
        G("");
        more(80);
        if (v.key !== "edit")
          requestAnimationFrame(() => search.current?.focus());
      }),
      api.on("findFocus", () => {
        requestAnimationFrame(() => {
          find.current?.focus();
          find.current?.select();
        });
      }),
      api.on("found", F),
    ];
    return () => {
      clearTimeout(timer.current);
      for (const off of offs) if (typeof off === "function") off();
    };
  }, []);

  useEffect(() => {
    V(current?.url === "about:blank" ? "" : current?.url || "");
  }, [current?.url, current?.id]);

  useEffect(() => {
    document
      .querySelector(".chosen")
      ?.scrollIntoView({ block: "nearest", inline: "nearest" });
  }, [s.current]);

  useEffect(() => {
    if (!s.finding) {
      T("");
      F({});
    }
  }, [s.finding]);

  const cmd = (op, I, title) => (
    <Btn icon={I} title={title} onClick={() => act(op)} />
  );
  const saved = lib.bookmarks.some((b) => b.url === current?.url);
  const folders = Array.from(
    new Set<string>([
      ...(lib.folders || []),
      ...lib.bookmarks.map((b) => b.folder).filter(Boolean),
    ]),
  );
  const scripted = (b) => /^javascript:/i.test(b.url);
  const visit = (e, b) =>
    act("openMark", {
      id: b.id,
      newTab: (isWin ? e.ctrlKey : e.metaKey) || e.button === 1,
    });
  const open = (e, url) =>
    act(
      (isWin ? e.ctrlKey : e.metaKey) || e.button === 1 ? "newUrl" : "go",
      url,
    );
  const query = (text, forward = true, next = false) => {
    T(text);
    F({});
    act("query", { text, forward, next });
  };

  const name = {
    extensions: "扩展与脚本",
    cookies: "Cookie 与存储管理",
    folderEdit: edit?.from ? "管理文件夹" : "新建文件夹",
    edit: edit?.id ? "编辑书签" : "添加书签",
    history: "历史记录",
    bookmarks: "书签管理",
    downloads: "下载内容",
  }[s.panel];

  const match = (b) =>
    [b.title, b.url, b.folder, b.name, b.domain]
      .join(" ")
      .toLowerCase()
      .includes(filter.trim().toLowerCase()) &&
    (!group || b.folder === group);

  const entries =
    s.panel === "cookies"
      ? cookies.filter(match)
      : (lib[s.panel] || []).filter(match);
  const selection = entries
    .filter((x) => picked.includes(x.id))
    .map((x) => x.id);

  const date = (t) =>
    new Date(t).toLocaleString("zh-CN", {
      month: "short",
      day: "numeric",
      hour: "2-digit",
      minute: "2-digit",
      hour12: false,
    });

  const drag = (b) => ({
    draggable: true,
    onDragStart: (e) => e.dataTransfer.setData("application/x-chromier", b.id),
    onDragOver: (e) => e.preventDefault(),
    onDrop: (e) => {
      e.preventDefault();
      act("moveMark", {
        from: e.dataTransfer.getData("application/x-chromier"),
        to: b.id,
      });
    },
  });

  const a = s.audit;
  const rating = s.checking
    ? "检测中"
    : !a
      ? "未评分"
      : a.error
        ? "失败"
        : a.mismatch
          ? "多出口"
          : a.score == null
            ? "数据不足"
            : a.score + " 分";
  const measured = a && Number.isFinite(a.latency);
  const routeTitle = [
    s.proxy,
    locationOf(a),
    privacyMask ? "IP 已脱敏" : a?.ip,
    a?.network,
    rating,
    measured && "HTTPS 中位数 " + a.latency + " ms",
    a?.time && new Date(a.time).toLocaleString("zh-CN"),
    "点击查看出口详情",
  ]
    .filter(Boolean)
    .join(" · ");
  const totalDownloads = lib.downloads.filter((d) => d.active).length;
  const chromeTop = 119 + (lib.bar ? 34 : 0) + (s.finding ? 40 : 0);
  const themeClass = s.theme ? "theme-" + s.theme : "theme-system";

  return (
    <div className={"browser " + themeClass}>
      <div className="bar row">
        <b className="profileTag" style={{ color: colors[s.color] }}>
          {s.name}
        </b>
        <div className="tabstrip row" role="tablist" aria-label="标签页">
          {s.tabs.map((t) => (
            <div
              role="tab"
              tabIndex={0}
              aria-selected={t === current}
              className={
                "row tab " +
                (t === current ? "chosen" : "") +
                (t.pinned ? " pinned" : "")
              }
              key={t.id}
              title={t.title}
              onClick={() => act("select", t.id)}
              onKeyDown={(e) => {
                if (e.key === "Enter" || e.key === " ") {
                  e.preventDefault();
                  act("select", t.id);
                }
              }}
              onAuxClick={(e) => {
                if (e.button === 1) act("close", t.id);
              }}
              onContextMenu={() => act("tabMenu", t.id)}
            >
              {t.muted ? (
                <VolumeX />
              ) : t.pinned ? (
                <Pin />
              ) : t.favicon ? (
                <img className="tabFavicon" src={t.favicon} alt="" />
              ) : (
                <Globe2 />
              )}
              <span>{t.title}</span>
              <button
                type="button"
                title="关闭标签页"
                aria-label={"关闭 " + t.title}
                onClick={(e) => {
                  e.stopPropagation();
                  act("close", t.id);
                }}
              >
                <X />
              </button>
            </div>
          ))}
        </div>
        {cmd("add", Plus, keyHint("新标签页 ⌘T"))}
      </div>
      <div className="tools row">
        {cmd("back", ArrowLeft, "后退")}
        {cmd("forward", ArrowRight, "前进")}
        {current?.loading
          ? cmd("stop", X, "停止加载")
          : cmd("reload", RotateCw, "刷新")}
        {cmd("home", House, "主页")}
        <div className="address row">
          <input
            ref={box}
            aria-label="地址栏"
            value={value}
            placeholder="搜索 Google 或输入网址"
            onFocus={(e) => e.target.select()}
            onChange={(e) => V(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.nativeEvent.isComposing) {
                act("go", value);
                e.currentTarget.blur();
              }
              if (e.key === "Escape") {
                V(current?.url || "");
                box.current?.select();
              }
            }}
          />
          <button
            type="button"
            title={keyHint(saved ? "编辑书签 ⌘D" : "添加书签 ⌘D")}
            aria-label={saved ? "编辑书签" : "添加书签"}
            className={saved ? "star saved" : "star"}
            onClick={() => act("star")}
          >
            <Star />
          </button>
        </div>
        {cmd("cookies", Cookie, "Cookie 与存储管理")}
        {cmd("history", History, keyHint("历史记录 ⌘Y"))}
        <button
          type="button"
          className="icon downloadIcon"
          title={keyHint("下载内容 ⇧⌘J")}
          aria-label="下载内容"
          onClick={() => act("downloads")}
        >
          <Download />
          {totalDownloads > 0 && <small>{totalDownloads}</small>}
        </button>
        {cmd("extensions", Puzzle, "扩展与脚本")}
        {cmd("devtools", Code2, keyHint("开发者工具 ⌥⌘I"))}
        {cmd("inspect", ShieldCheck, "查看环境与出口报告")}
        <div className="browserRoute">
          <button
            type="button"
            className="currentRoute"
            title={routeTitle}
            onClick={() => act("ip")}
          >
            <MapPin />
            <span className="routeName">{s.proxy || "直连"}</span>
            {a && !a.error && !a.mismatch && (
              <span className="exitCity">{locationOf(a)}</span>
            )}
            <strong
              className={
                s.checking || a?.score == null
                  ? ""
                  : a.score >= 80
                    ? "green"
                    : a.score >= 50
                      ? "amber"
                      : "red"
              }
            >
              {rating}
            </strong>
          </button>
          <button
            type="button"
            className="measure"
            title="通过当前窗口的网络重新测量 HTTPS 延迟及评分"
            disabled={s.checking}
            onClick={() => act("measure")}
          >
            <RefreshCw className={s.checking ? "spin" : ""} />
            {s.checking ? "测速中" : measured ? a.latency + " ms" : "测速"}
          </button>
        </div>
        {cmd("menu", EllipsisVertical, "更多操作")}
      </div>
      <div className={"telemetry" + (s.follow ? " matching" : "")}>
        <button
          type="button"
          title="查看出口网络信息"
          onClick={() => act("ip")}
        >
          <Globe2 />
          <span>
            {a?.ip && !a?.mismatch && !a?.error
              ? privacyMask
                ? "•••.•••.•••.•••"
                : a.ip
              : "IP 待检测"}
          </span>
        </button>
        <span title="此环境的网页定位设置">
          <MapPin />
          {s.follow?.gps && s.follow.resolving
            ? "GPS 匹配中"
            : s.gps
              ? privacyMask
                ? "GPS 已隐藏"
                : (s.follow?.gps ? "GPS ≈ " : "GPS ") +
                  s.gps.lat.toFixed(s.follow?.gps ? 2 : 4) +
                  ", " +
                  s.gps.lon.toFixed(s.follow?.gps ? 2 : 4)
              : "GPS 已关闭"}
        </span>
        <button
          type="button"
          className={privacyMask ? "maskOn" : ""}
          title={privacyMask ? "取消防窥脱敏，显示 IP 与坐标" : "防窥脱敏：隐藏栏内 IP 与精确坐标"}
          aria-pressed={privacyMask}
          onClick={() => setPrivacyMask((v) => !v)}
        >
          {privacyMask ? <EyeOff /> : <Eye />}
          <span>{privacyMask ? "防窥中" : "隐藏敏感"}</span>
        </button>
        {s.follow && (
          <button
            type="button"
            className={"matchStatus" + (s.follow.note ? " partial" : "")}
            title={s.follow.note || "按出口 IP 匹配 · 点击重新检测"}
            onClick={() => act("measure")}
            disabled={s.checking}
          >
            <Globe2 />
            <span>
              {s.follow.resolving
                ? "正在匹配出口…"
                : s.follow.note ||
                  [
                    s.follow.zone || "系统时区",
                    s.follow.lang || "系统语言",
                  ].join(" · ")}
            </span>
          </button>
        )}
        <span className="modelLabel">
          {s.device || "桌面"} · {s.tabs.length} 个标签
        </span>
        <WindowUsage stats={s.stats} />
      </div>
      {lib.bar && (
        <div
          className="bmbar row"
          onContextMenu={(e) => {
            e.preventDefault();
            act("barMenu");
          }}
        >
          <div className="bmstrip row">
            {!lib.bookmarks.length && (
              <span className="hint">
                按 {keyHint("⌘D")} 收藏当前网页，或
                <button type="button" onClick={() => act("importMarks")}>
                  导入书签
                </button>
              </span>
            )}
            {folders.map((f) => (
              <button
                type="button"
                key={f}
                title={f}
                onContextMenu={(e) => {
                  e.preventDefault();
                  e.stopPropagation();
                  act("barMenu", f);
                }}
                onClick={() => act("folder", f)}
              >
                <Folder />
                <span>{f}</span>
              </button>
            ))}
            {lib.bookmarks
              .filter((b) => !b.folder)
              .map((b) => (
                <button
                  type="button"
                  {...drag(b)}
                  key={b.id}
                  title={b.title + "\n" + b.url}
                  onClick={(e) => visit(e, b)}
                  onAuxClick={(e) => {
                    if (e.button === 1) visit(e, b);
                  }}
                  onContextMenu={(e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    act("markMenu", b.id);
                  }}
                >
                  {scripted(b) ? <Braces /> : <Globe2 />}
                  <span>{b.title}</span>
                </button>
              ))}
          </div>
          <button
            type="button"
            title={keyHint("书签管理 ⌥⌘B")}
            onClick={() => act("bookmarks")}
          >
            <Bookmark />
            全部书签
          </button>
        </div>
      )}
      {s.finding && (
        <div className="findbar row">
          <Search />
          <input
            aria-label="页内查找"
            placeholder="在当前网页中查找"
            ref={find}
            value={term}
            onChange={(e) => query(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.nativeEvent.isComposing)
                query(term, !e.shiftKey, true);
            }}
          />
          <span>
            {term ? (found.index || 0) + " / " + (found.count || 0) : ""}
          </span>
          <Btn
            icon={ChevronUp}
            title="上一项"
            onClick={() => query(term, false, true)}
          />
          <Btn
            icon={ChevronDown}
            title="下一项"
            onClick={() => query(term, true, true)}
          />
          {cmd("closeFind", X, "关闭查找")}
        </div>
      )}
      {current?.loading && (
        <div className="progress" style={{ top: chromeTop - 2 }} />
      )}
      {(message || current?.error) && (
        <button
          type="button"
          className="browserNotice"
          style={{ top: chromeTop + 10 }}
          onClick={() => M("")}
        >
          <span>{message || current.error}</span>
          <X size={13} />
        </button>
      )}
      {s.panel && (
        <div className="shelf" style={{ top: chromeTop }}>
          <div className="row top">
            <h2>{name}</h2>
            {cmd("dismiss", X, "关闭侧栏")}
          </div>
          {s.panel === "extensions" ? (
            <div className="extShelf">
              <div className="row">
                <Braces />
                <b className="grow">脚本书签</b>
                <span>{s.scripts ? "每次确认" : "已关闭"}</span>
              </div>
              <small>仅在当前网页手动运行，导入时不会执行。</small>
              <hr />
              <b>本环境的扩展 · {s.extensions?.length || 0}</b>
              {s.extensions?.map((x, i) => (
                <div className="extLine" key={i}>
                  <div className="row">
                    <Puzzle />
                    <b className="grow">{x.name}</b>
                    <span>{x.loaded ? "已加载" : "失败"}</span>
                  </div>
                  <small>
                    {x.version}　{x.error || "加载成功不代表所有 API 都可用"}
                  </small>
                </div>
              ))}
              <p>请在管理器中分配或卸载扩展，调整前先关闭本环境。</p>
              <button
                type="button"
                className="primary"
                onClick={() => act("manager")}
              >
                <ArrowUpRight />
                打开扩展管理
              </button>
            </div>
          ) : s.panel === "folderEdit" ? (
            edit && (
              <form
                className="markEditor"
                onSubmit={(e) => {
                  e.preventDefault();
                  act("folderEdit", edit);
                }}
              >
                <label>
                  文件夹名称
                  <input
                    required
                    autoFocus
                    maxLength={120}
                    value={edit.to}
                    onChange={(e) => E({ ...edit, to: e.target.value })}
                  />
                </label>
                {edit.from && (
                  <small>移除文件夹时保留书签并移至书签栏。</small>
                )}
                <div className="row end">
                  {edit.from && (
                    <button
                      type="button"
                      onClick={() =>
                        act("folderEdit", { from: edit.from, to: "" })
                      }
                    >
                      移除文件夹
                    </button>
                  )}
                  <button type="button" onClick={() => act("bookmarks")}>
                    取消
                  </button>
                  <button
                    className="primary"
                    disabled={!edit.to.trim() || edit.to === edit.from}
                  >
                    保存
                  </button>
                </div>
              </form>
            )
          ) : s.panel === "edit" ? (
            edit && (
              <form
                className="markEditor"
                onSubmit={(e) => {
                  e.preventDefault();
                  act("bookmark", edit);
                }}
              >
                <label>
                  名称
                  <input
                    autoFocus
                    value={edit.title}
                    maxLength={400}
                    onChange={(e) => E({ ...edit, title: e.target.value })}
                  />
                </label>
                <label>
                  网址或 JavaScript 脚本
                  <textarea
                    rows={scripted(edit) ? 6 : 3}
                    required
                    maxLength={131083}
                    spellCheck={false}
                    placeholder="https:// 或 javascript:"
                    value={edit.url}
                    onChange={(e) => E({ ...edit, url: e.target.value })}
                  />
                  {scripted(edit) && (
                    <small className="scriptTip">
                      {s.scripts
                        ? "运行前会扫描高敏调用并弹窗确认，请只使用可信脚本。"
                        : "当前环境未启用脚本。可先保存，再到扩展管理启用。"}
                    </small>
                  )}
                </label>
                <label>
                  文件夹
                  <input
                    list="folders"
                    placeholder="留空保存在书签栏"
                    value={edit.folder}
                    onChange={(e) => E({ ...edit, folder: e.target.value })}
                  />
                  <datalist id="folders">
                    {folders.map((f) => (
                      <option key={f} value={f} />
                    ))}
                  </datalist>
                </label>
                <div className="row end">
                  {edit.id && (
                    <button
                      type="button"
                      className="dangerGhost"
                      onClick={() => {
                        act("deleteMark", edit.id);
                        act("dismiss");
                      }}
                    >
                      移除书签
                    </button>
                  )}
                  <button type="button" onClick={() => act("dismiss")}>
                    取消
                  </button>
                  <button type="submit" className="primary">
                    保存
                  </button>
                </div>
              </form>
            )
          ) : (
            <>
              <div className="row shelfSearch">
                <Search />
                <input
                  ref={search}
                  placeholder={"搜索" + name}
                  value={filter}
                  onChange={(e) => {
                    Q(e.target.value);
                    more(80);
                  }}
                />
              </div>
              <div className="actions row">
                {s.panel === "bookmarks" ? (
                  <>
                    <select
                      aria-label="书签文件夹"
                      value={group}
                      onChange={(e) => G(e.target.value)}
                    >
                      <option value="">所有文件夹</option>
                      {folders.map((f) => (
                        <option key={f}>{f}</option>
                      ))}
                    </select>
                    {cmd("importMarks", Upload, "导入 HTML 书签")}
                    {cmd("exportMarks", Download, "导出 HTML 书签")}
                    {cmd(
                      "bar",
                      PanelTop,
                      lib.bar ? "隐藏书签栏" : "显示书签栏",
                    )}
                  </>
                ) : s.panel === "cookies" ? (
                  <>
                    <small>{entries.length} 条 Cookie</small>
                    {cmd("listCookies", RefreshCw, "刷新 Cookie 列表")}
                    {cmd("importCookies", Upload, "导入 JSON / cookies.txt")}
                    {cmd("exportCookies", Download, "导出为 JSON")}
                    <button
                      type="button"
                      className="dangerGhost"
                      title="清空本环境所有 Cookie、LocalStorage、IndexedDB 与缓存"
                      onClick={() => act("clearStorage")}
                    >
                      <Eraser size={14} />
                      清空数据
                    </button>
                  </>
                ) : (
                  <>
                    <small>{entries.length} 条记录</small>
                    {s.panel === "history" ? (
                      <button
                        type="button"
                        onClick={() => act("clearHistory")}
                      >
                        清除历史记录
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={() => act("clearDownloads")}
                      >
                        清除已结束的记录
                      </button>
                    )}
                  </>
                )}
              </div>
              {s.panel === "bookmarks" && (
                <>
                  <div className="row markActions">
                    <button
                      type="button"
                      onClick={() => act("newMark", group)}
                    >
                      <Plus />
                      新建书签
                    </button>
                    <button type="button" onClick={() => act("newFolder")}>
                      <FolderPlus />
                      新建文件夹
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setBatch(!batchMarks);
                        pick([]);
                      }}
                    >
                      {batchMarks ? "完成" : "批量"}
                    </button>
                  </div>
                  {batchMarks && (
                    <div className="row markActions">
                      <button
                        type="button"
                        onClick={() =>
                          pick(
                            selection.length === entries.length
                              ? []
                              : entries.map((b) => b.id),
                          )
                        }
                      >
                        {selection.length
                          ? "已选 " + selection.length
                          : "全选"}
                      </button>
                      <select
                        value={destination}
                        aria-label="移至文件夹"
                        onChange={(e) => dest(e.target.value)}
                      >
                        <option value="">书签栏</option>
                        {folders.map((f) => (
                          <option key={f}>{f}</option>
                        ))}
                      </select>
                      <button
                        type="button"
                        disabled={!selection.length}
                        onClick={() => {
                          act("batchMarks", {
                            ids: selection,
                            folder: destination,
                          });
                          pick([]);
                        }}
                      >
                        移动
                      </button>
                      <button
                        type="button"
                        className="dangerGhost"
                        disabled={!selection.length}
                        onClick={() => {
                          act("batchMarks", { ids: selection, remove: true });
                          pick([]);
                        }}
                      >
                        删除
                      </button>
                    </div>
                  )}
                </>
              )}
              <div className="shelfList">
                {!entries.length && (
                  <p>
                    {filter
                      ? "没有匹配的记录"
                      : "暂无" + (name || "").replace("管理", "")}
                  </p>
                )}
                {entries.slice(0, limit).map((b, idx) =>
                  s.panel === "cookies" ? (
                    <div
                      className="libraryRow row cookieRow"
                      key={b.domain + "|" + b.path + "|" + b.name + "|" + idx}
                    >
                      <div className="clip">
                        <b title={b.name}>{b.name}</b>
                        <small title={b.domain + b.path}>
                          {b.domain}
                          {b.path}
                          {b.httpOnly ? " · HttpOnly" : ""}
                          {b.secure ? " · Secure" : ""}
                        </small>
                        <small className="cookieVal" title={privacyMask ? "防窥已隐藏" : b.value}>
                          {privacyMask ? "••••••••" : (b.value || "").slice(0, 48)}
                        </small>
                      </div>
                      <Btn
                        icon={Trash2}
                        title="删除此 Cookie"
                        onClick={() => act("deleteCookie", b)}
                      />
                    </div>
                  ) : s.panel === "downloads" ? (
                    <div className="libraryRow row" key={b.id}>
                      <div className="clip">
                        <b title={b.name}>{b.name}</b>
                        <small>
                          {b.state}
                          {b.total > 0
                            ? " · " +
                              formatUsage(b.bytes) +
                              " / " +
                              formatUsage(b.total)
                            : b.bytes > 0
                              ? " · " + formatUsage(b.bytes)
                              : ""}{" "}
                          · {date(b.time)}
                        </small>
                        {b.active && (
                          <progress
                            value={b.total > 0 ? b.bytes : undefined}
                            max={b.total > 0 ? b.total : 1}
                          />
                        )}
                      </div>
                      {b.active ? (
                        <>
                          <Btn
                            icon={b.state === "已暂停" ? Play : Pause}
                            title="暂停或继续"
                            onClick={() => act("pause", b.id)}
                          />
                          <Btn
                            icon={X}
                            title="取消下载"
                            onClick={() => act("cancelDownload", b.id)}
                          />
                        </>
                      ) : (
                        <>
                          {b.path && (
                            <Btn
                              icon={Folder}
                              title={isWin ? "在资源管理器中显示" : "在访达中显示"}
                              onClick={() => act("reveal", b.id)}
                            />
                          )}
                          <Btn
                            icon={X}
                            title="移除记录"
                            onClick={() => act("deleteDownload", b.id)}
                          />
                        </>
                      )}
                    </div>
                  ) : (
                    <div
                      className="libraryRow row"
                      onContextMenu={(e) => {
                        if (s.panel === "bookmarks") {
                          e.preventDefault();
                          act("markMenu", b.id);
                        }
                      }}
                      {...(s.panel === "bookmarks" ? drag(b) : {})}
                      key={b.id}
                    >
                      {batchMarks && (
                        <input
                          type="checkbox"
                          aria-label={"选择 " + b.title}
                          checked={picked.includes(b.id)}
                          onChange={(e) =>
                            pick(
                              e.target.checked
                                ? [...picked, b.id]
                                : picked.filter((id) => id !== b.id),
                            )
                          }
                        />
                      )}
                      <button
                        type="button"
                        className="clip"
                        title={b.url}
                        onClick={(e) =>
                          s.panel === "bookmarks"
                            ? visit(e, b)
                            : open(e, b.url)
                        }
                      >
                        <b>{b.title}</b>
                        <small>
                          {s.panel === "history"
                            ? date(b.time)
                            : b.folder || "书签栏"}{" "}
                          ·{" "}
                          {scripted(b)
                            ? "JavaScript · 脚本"
                            : safeHost(b.url)}
                        </small>
                      </button>
                      <Btn
                        icon={scripted(b) ? Braces : ArrowUpRight}
                        title={scripted(b) ? "运行脚本" : "在新标签打开"}
                        onClick={() =>
                          s.panel === "bookmarks"
                            ? act("openMark", { id: b.id, newTab: true })
                            : act("newUrl", b.url)
                        }
                      />
                      {s.panel === "bookmarks" && (
                        <Btn
                          icon={Pencil}
                          title="编辑书签"
                          onClick={() => act("editMark", b.id)}
                        />
                      )}
                      <Btn
                        icon={X}
                        title={
                          s.panel === "history" ? "删除历史记录" : "删除书签"
                        }
                        onClick={() =>
                          act(
                            s.panel === "history"
                              ? "deleteVisit"
                              : "deleteMark",
                            b.id,
                          )
                        }
                      />
                    </div>
                  ),
                )}
                {entries.length > limit && (
                  <button type="button" onClick={() => more(limit + 80)}>
                    加载更多
                  </button>
                )}
              </div>
              {s.panel === "history" && (
                <small>仅保留本环境最近 5,000 条访问记录</small>
              )}
              {s.panel === "cookies" && (
                <small>支持标准 JSON 及 Netscape cookies.txt 互导，仅作用于当前隔离环境。</small>
              )}
            </>
          )}
        </div>
      )}
    </div>
  );
}
