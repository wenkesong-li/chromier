import { Update, useUpdater } from "./Update";
import { Fingerprints } from "./Fingerprints";
import { Addons } from "./Addons";
import { Tasks } from "./Tasks";
import React, { useEffect, useState, useRef } from "react";
import { ProxyPicker, proxyCatalog } from "./ProxyPicker";
import { createRoot } from "react-dom/client";
import {
  Info,
  Puzzle,
  Braces,
  FolderPlus,
  Fingerprint,
  ListChecks,
  Download,
  MemoryStick,
  HardDrive,
  Signal,
  LayoutGrid,
  List,
  PanelLeft,
  Eye,
  EyeOff,
  SlidersHorizontal,
  Sun,
  Moon,
  Monitor,
  CircleCheck,
  Circle,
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
  Compass,
  Network,
  Plus,
  Search,
  Play,
  Copy,
  Pencil,
  Trash2,
  X,
  ArrowRight,
  ArrowLeft,
  RotateCw,
  Globe2,
  Activity,
  House,
  Folder,
  ChevronDown,
  Square,
  FileUp,
  ShieldCheck,
  RefreshCw,
  Check,
  Layers,
  MapPin,
  Clock,
  ArrowUpRight,
  Server,
} from "lucide-react";
const api = (window as any).api;
const isWin = navigator.platform.startsWith("Win");
if (isWin) document.documentElement.classList.add("win");
const keyHint = (s: string) =>
  isWin
    ? s
        .replaceAll("⇧", "Shift+")
        .replaceAll("⌥", "Alt+")
        .replaceAll("⌘", "Ctrl+")
    : s;
const colors = [
  "#5852d9",
  "#008577",
  "#cb6b37",
  "#bf497e",
  "#326fb4",
  "#695a52",
];
const zones = [
  "Asia/Shanghai",
  "Asia/Hong_Kong",
  "Asia/Tokyo",
  "Asia/Singapore",
  "Europe/London",
  "Europe/Paris",
  "America/New_York",
  "America/Los_Angeles",
  "UTC",
];
function Btn({ icon: I, title, onClick, disabled = false }: any) {
  return (
    <button
      type="button"
      className="icon"
      title={title}
      aria-label={title}
      disabled={disabled}
      onClick={onClick}
    >
      <I />
    </button>
  );
}
const directId = "@direct";
function formatUsage(bytes: number | null | undefined) {
  if (bytes === undefined) return "统计中";
  if (bytes === null) return "不可用";
  const mb = bytes / 1048576;
  return mb >= 1024
    ? (mb / 1024).toFixed(2) + " GB"
    : mb >= 1
      ? Math.round(mb) + " MB"
      : Math.round(bytes / 1024) + " KB";
}
function WindowUsage({ stats }: any) {
  const ram = stats?.ram,
    share =
      ram && stats.total ? ((ram * 100) / stats.total).toFixed(2) + "%" : "";
  return (
    <span className="windowUsage">
      <span title="此环境进程树常驻内存及其占物理内存的比例，每 4 秒刷新">
        <MemoryStick />
        {formatUsage(ram)} {share}
      </span>
      <span title="当前浏览器环境的数据目录占用，约每 16 秒刷新">
        <HardDrive />
        {formatUsage(stats?.disk)}
      </span>
    </span>
  );
}
function Usage() {
  const [memory, setMemory] = useState<number | null>();
  const [disk, setDisk] = useState<number | null>();
  useEffect(() => {
    let disposed = false;
    const loading = new Set<string>();
    const read = async (type: string, update: any) => {
      if (document.hidden || loading.has(type)) return;
      loading.add(type);
      try {
        const r = await api.call("usage", type);
        if (!disposed) update(r.data ?? null);
      } catch {
        if (!disposed) update(null);
      } finally {
        loading.delete(type);
      }
    };
    const ram = () => read("memory", setMemory),
      storage = () => read("disk", setDisk);
    ram();
    storage();
    const timer = setInterval(ram, 5000),
      space = setInterval(storage, 60000);
    document.addEventListener("visibilitychange", ram);
    return () => {
      disposed = true;
      clearInterval(timer);
      clearInterval(space);
      document.removeEventListener("visibilitychange", ram);
    };
  }, []);
  return (
    <div className="usage">
      <span title="Chromier 主进程及子进程的常驻内存合计，每 5 秒更新。共享内存可能重复计入，独立 WebKit 服务未计入。">
        <MemoryStick />
        <em>内存</em>
        {formatUsage(memory)}
      </span>
      <span title="当前工作区的磁盘占用，含浏览器数据与缓存，每分钟更新。">
        <HardDrive />
        <em>磁盘</em>
        {formatUsage(disk)}
      </span>
    </div>
  );
}
const regions =
  typeof Intl.DisplayNames === "function"
    ? new Intl.DisplayNames(["zh-CN"], { type: "region" })
    : null;
function locationOf(a: any) {
  if (!a) return "";
  if (a.mismatch) return "多出口";
  if (a.error) return "检测失败";
  return (
    [
      (/^[A-Z]{2}$/.test(a.code) ? regions?.of(a.code) : "") || a.country,
      a.city || a.region,
    ]
      .filter(Boolean)
      .join(" · ") || "位置未知"
  );
}
function RouteInfo({ node, profile, status, disabled, test, details }: any) {
  const a = node?.audit;
  const label = !node ? "节点失效" : node.id === directId ? "直连" : node.name;
  const where = locationOf(a);
  const title = [
    label,
    where,
    a?.network,
    a?.error,
    a?.time && new Date(a.time).toLocaleString("zh-CN"),
  ]
    .filter(Boolean)
    .join(" · ");
  return (
    <div className="routeInfo">
      <button
        className="routeDetail"
        disabled={!a}
        onClick={details}
        title={title}
      >
        <span className="routePlace">
          <MapPin />
          <span>
            {status ||
              (!profile.proxy && where ? "直连 · " : "") + (where || label)}
          </span>
        </span>
        <span
          className={
            "routeScore " +
            (a?.score == null
              ? ""
              : a.score >= 80
                ? "high"
                : a.score >= 50
                  ? "mid"
                  : "low")
          }
        >
          <ShieldCheck />
          {a?.score != null
            ? a.score + " 分"
            : a && !a.error
              ? "待核实"
              : "— 分"}
        </span>
        <span title="出口查询成功请求的 HTTPS 耗时中位数">
          <Signal />
          {a?.latency ?? "—"} ms
        </span>
      </button>
      <button
        className="routeTest"
        aria-label={"测试 " + profile.name}
        disabled={!node || disabled}
        title={
          node
            ? "测试 " + label + " 的出口位置、纯净度和延迟"
            : "请先重新绑定代理"
        }
        onClick={test}
      >
        <RefreshCw className={status ? "spin" : ""} />
      </button>
    </div>
  );
}
const followFields = [
  ["gps", "GPS 定位"],
  ["zone", "时区"],
  ["lang", "网页语言"],
];
const followAll = { gps: true, zone: true, lang: true };
const followHint =
  "启动时和前台使用期间约每 5 分钟通过当前网络查询出口 IP，直连时使用本机出口。GPS 为城市级估算，语言按地区推断。";
const hardwareFields = [
  ["cpu", "CPU 逻辑核数"],
  ["ram", "设备内存估值"],
  ["gpu", "WebGL / WebGPU"],
];
const hardwareHint =
  "限制页面和专用 Worker 读取所选信息。内存保护会过滤内存请求头。开启任一项还会限制共享和服务 Worker，可能影响离线、跨标签或 3D 功能。网站仍可能通过性能推测硬件。";
const hardwareAll = { cpu: true, ram: true, gpu: true };

function HardwareCard({ value = {}, change }: any) {
  const all = hardwareFields.every(([k]) => value[k]);
  return (
    <div className="followCard hardwareCard">
      <div className="row">
        <ShieldCheck />
        <b>硬件隐私</b>
        <button
          type="button"
          onClick={() => change("hardware", all ? {} : hardwareAll)}
        >
          {all ? "恢复默认" : "全部保护"}
        </button>
      </div>
      <div className="hardwareOptions">
        {hardwareFields.map(([key, label]) => (
          <label key={key}>
            <input
              type="checkbox"
              checked={!!value[key]}
              onChange={(e) =>
                change("hardware", { ...value, [key]: e.target.checked })
              }
            />
            {label}
          </label>
        ))}
      </div>
      <small>{hardwareHint}</small>
    </div>
  );
}
function PreferencesDialog({
  items,
  skipped,
  close,
  save,
  busy,
  hardware,
}: any) {
  const fields = hardware ? hardwareFields : followFields;
  const Icon = hardware ? ShieldCheck : Globe2;
  const [patch, update] = useState<Record<string, boolean>>(
    hardware ? {} : followAll,
  );
  const [convert, allow] = useState(false);
  const native = items.filter((p) => p.engine === "chrome").length;
  const canConvert = Object.values(patch).some(Boolean);
  const include = convert && canConvert;
  const targets = items.filter((p) => p.engine === "embedded" || include);
  return (
    <div className="shade">
      <form
        className="followDialog"
        onSubmit={(e) => {
          e.preventDefault();
          if (!targets.length || busy || !Object.keys(patch).length) return;
          save({ ids: targets.map((p) => p.id), patch, convert: include });
        }}
      >
        <div className="row top">
          <h2>{hardware ? "批量设置硬件隐私" : "批量跟随出口 IP"}</h2>
          <Btn title="关闭" icon={X} onClick={close} />
        </div>
        <p>{hardware ? hardwareHint : followHint}</p>
        <div className="row followActions">
          <button
            type="button"
            onClick={() => update(hardware ? hardwareAll : followAll)}
          >
            <Icon />
            {hardware ? "全部保护" : "全部跟随"}
          </button>
          <button
            type="button"
            onClick={() =>
              update(Object.fromEntries(fields.map(([k]) => [k, false])))
            }
          >
            全部恢复
          </button>
        </div>
        {fields.map(([key, name]) => (
          <label className="followField" key={key}>
            {name}
            <select
              value={patch[key] === undefined ? "" : String(patch[key])}
              onChange={(e) => {
                const next = { ...patch };
                if (e.target.value === "") delete next[key];
                else next[key] = e.target.value === "true";
                update(next);
              }}
            >
              <option value="">保持不变</option>
              <option value="true">
                {hardware ? "限制读取" : "跟随出口 IP"}
              </option>
              <option value="false">
                {hardware ? "浏览器默认" : "恢复原设置"}
              </option>
            </select>
          </label>
        ))}
        {native > 0 && (
          <div className="engineNotice">
            <label>
              <input
                type="checkbox"
                disabled={!canConvert}
                checked={include}
                onChange={(e) => allow(e.target.checked)}
              />
              将 {native} 个本机 Chrome 环境切换到内嵌 Chromium
            </label>
            <small>
              不勾选会跳过这些环境。切换后使用内嵌浏览数据，原 Chrome
              数据保留，不会迁移登录状态。
            </small>
          </div>
        )}
        <small>
          将修改 {targets.length} 个环境，跳过{" "}
          {skipped + items.length - targets.length}{" "}
          个。已运行或正在启动的环境不会修改。
        </small>
        {targets.length > 0 && (
          <div className="followTargets">
            {targets.map((p) => (
              <span key={p.id}>
                {p.name}
                {!p.proxy ? " · 直连" : ""}
              </span>
            ))}
          </div>
        )}
        <div className="row end">
          <button type="button" onClick={close}>
            取消
          </button>
          <button
            className="primary"
            disabled={busy || !targets.length || !Object.keys(patch).length}
          >
            应用到 {targets.length} 个环境
          </button>
        </div>
      </form>
    </div>
  );
}
function ProxyDialog({
  items,
  feeds,
  catalog,
  profiles,
  close,
  save,
  busy,
}: any) {
  const [changes, setChanges] = useState<Record<string, string>>({});
  const [patch, setPatch] = useState<Record<string, string>>({});
  const [all, applyAll] = useState("@keep");
  const [confirm, review] = useState(false);
  const assignments = items
    .filter((p) => changes[p.id] !== undefined && changes[p.id] !== p.proxy)
    .map((p) => ({ id: p.id, previous: p.proxy, proxy: changes[p.id] }));
  const count = profiles
    ? assignments.length
    : Object.values(patch).some((v) => v.length)
      ? items.length
      : 0;
  const credentials = items.every((n) => ["http", "socks"].includes(n.type));
  const remote =
    !profiles &&
    feeds.some(
      (f) => f.remote && f.nodes.some((n) => items.some((i) => i.id === n.id)),
    );
  function field(key: string, label: string, type = "text") {
    return (
      <label>
        {label}
        <input
          autoComplete={type === "password" ? "new-password" : "off"}
          type={type}
          value={patch[key] || ""}
          onChange={(e) => {
            review(false);
            setPatch({ ...patch, [key]: e.target.value });
          }}
          placeholder="留空保持原值"
        />
      </label>
    );
  }
  return (
    <div className="shade">
      <form
        className="proxyDialog"
        role="dialog"
        aria-label="批量编辑代理"
        onSubmit={(e) => {
          e.preventDefault();
          if (!count || busy) return;
          if (!profiles && !confirm) {
            review(true);
            return;
          }
          save(
            profiles ? "assign" : "editNodes",
            profiles ? assignments : { ids: items.map((n) => n.id), patch },
          );
        }}
      >
        <div className="row top">
          <h2>
            {profiles ? "批量设置空间代理" : "批量编辑节点"} · {items.length}
          </h2>
          <Btn title="关闭" icon={X} onClick={close} />
        </div>
        {profiles ? (
          <>
            <p>仅列出未启动的空间。统一选择后，也可以逐个调整。</p>
            <label>
              统一设置
              <ProxyPicker
                label="统一设置"
                unified
                value={all}
                catalog={catalog}
                onChange={(v) => {
                  applyAll(v);
                  setChanges(
                    v === "@keep"
                      ? {}
                      : Object.fromEntries(items.map((p) => [p.id, v])),
                  );
                }}
              />
            </label>
            {!feeds.length && <p>请先到「代理与订阅」添加节点。</p>}
            <div className="assignmentRows">
              {items.map((p) => (
                <label key={p.id}>
                  <span title={p.name}>{p.name}</span>
                  <ProxyPicker
                    label={p.name + " 代理"}
                    value={changes[p.id] ?? p.proxy}
                    catalog={catalog}
                    onChange={(v) => {
                      applyAll("@custom");
                      setChanges({ ...changes, [p.id]: v });
                    }}
                  />
                </label>
              ))}
            </div>
            {assignments.some((a) => a.proxy === "") && (
              <p>改为直连后，这些空间将使用本机网络出口。</p>
            )}
          </>
        ) : (
          <>
            <p className="editNames">{items.map((n) => n.name).join("、")}</p>
            <div className="pair">
              {field("server", "服务器域名或 IP")}
              {field("port", "端口")}
            </div>
            {credentials && field("username", "用户名")}
            {items.every((n) => n.type === "vless") ? (
              field("uuid", "VLESS UUID", "password")
            ) : items.every((n) => n.type !== "vless") ? (
              field("password", "密码", "password")
            ) : (
              <p>混合协议仅支持统一修改服务器和端口。</p>
            )}
            <p>
              只更新填写的字段，连接参数变更后将清除对应的旧检测结果。
              {remote ? "订阅节点的修改会在下次更新订阅时被覆盖。" : ""}
            </p>
            {confirm && (
              <p className="editWarning">
                将修改所选 {count} 个节点。
                {patch.server || patch.port
                  ? "后续连接将向新地址或端口使用这些节点的认证信息，请确认目标可信。"
                  : "请确认所选节点及新凭据正确。"}
              </p>
            )}
          </>
        )}
        <div className="row end">
          <button type="button" onClick={close}>
            取消
          </button>
          <button className="primary" disabled={!count || busy}>
            {busy
              ? "保存中…"
              : profiles
                ? "应用到 " + count + " 个空间"
                : confirm
                  ? "确认修改"
                  : "核对修改"}
          </button>
        </div>
      </form>
    </div>
  );
}
function App() {
  const [preferences, editPreferences] = useState<any>(null);
  const [editor, editProxies] = useState<any>(null);
  const [multi, setMulti] = useState(false);
  const [hideBatch, dismiss] = useState(false);

  const [layout, layoutSet] = useState(
    localStorage.getItem("layout") || "tiles",
  );
  const [theme, themeSet] = useState(localStorage.getItem("theme") || "system");
  const [narrow, narrowSet] = useState(
    localStorage.getItem("space-nav") === "closed",
  );
  const [fpSelection, chooseFp] = useState<string[]>([]);
  const [jobCount, setJobCount] = useState(0);
  const [windowStats, statsSet] = useState<any>({});
  useEffect(() => {
    api.on("windowStats", statsSet);
  }, []);
  const [mode, modeSet] = useState("all");
  const [marked, mark] = useState<string[]>([]);
  const [action, setAction] = useState<any>(null);
  const searchBox = useRef<HTMLInputElement>(null);
  function ask(message: string, fn: () => any) {
    setAction({ message, fn });
  }
  useEffect(() => {
    localStorage.setItem("theme", theme);
    localStorage.setItem("space-nav", narrow ? "closed" : "open");
    localStorage.setItem("layout", layout);
  }, [theme, layout, narrow]);

  const [data, set] = useState<any>(),
    [detail, selectNode] = useState(""),
    [picks, pick] = useState<string[]>([]),
    [rank, sortNodes] = useState(false),
    [page, go] = useState("profiles"),
    [q, query] = useState(""),
    [edit, E] = useState<any>(),
    [feed, F] = useState<any>(),
    [err, error] = useState(""),
    [busy, B] = useState(false),
    [filter, G] = useState(""),
    [lat, L] = useState<any>({}),
    [open, O] = useState<any>({});
  useEffect(() => {
    mark([]);
  }, [page, filter, mode, q]);
  async function call(op, a?) {
    const r = await api.call(op, a);
    if (r.error) throw Error(r.error);
    return r.data;
  }
  async function run(fn) {
    error("");
    B(true);
    try {
      await fn();
    } catch (e) {
      error(e.message);
    } finally {
      B(false);
    }
  }
  const updater = useUpdater(api, call);
  const about = useRef<HTMLDialogElement>(null);
  const [linkError, setLinkError] = useState("");
  function showAbout() {
    setLinkError("");
    about.current?.showModal();
  }
  const [tools, setTools] = useState(false);
  const [nativePreview, enableNative] = useState(
    localStorage.getItem("chrome-preview") === "1",
  );
  const [previews, setPreviews] = useState<
    Record<string, { image: string; native: boolean }>
  >({});
  const allowed = useRef(new Map<string, boolean>());
  const previewKey = JSON.stringify(
    page === "profiles" && layout === "tiles"
      ? (data?.profiles || [])
          .filter(
            (p) =>
              data.active.includes(p.id) &&
              (p.engine === "embedded" || nativePreview),
          )
          .map((p) => [p.id, p.engine === "chrome"])
      : [],
  );
  useEffect(() => {
    api.on("preview", (item) => {
      if (allowed.current.get(item.id) === item.native)
        setPreviews((prev) => ({ ...prev, [item.id]: item }));
    });
  }, []);
  useEffect(() => {
    const ids = new Map<string, boolean>(JSON.parse(previewKey));
    allowed.current = ids;
    setPreviews((prev) =>
      Object.fromEntries(
        Object.entries(prev).filter(
          ([id, item]) => ids.get(id) === item.native,
        ),
      ),
    );
    if (!ids.size) return;
    let refreshing = false;
    const refresh = async () => {
      if (refreshing || document.hidden) return;
      refreshing = true;
      try {
        await call("preview", Array.from(ids.keys()));
      } catch {
      } finally {
        refreshing = false;
      }
    };
    const start = setTimeout(refresh, 850),
      ready = setTimeout(refresh, 2800);
    window.addEventListener("focus", refresh);
    document.addEventListener("visibilitychange", refresh);
    return () => {
      clearTimeout(start);
      clearTimeout(ready);
      window.removeEventListener("focus", refresh);
      document.removeEventListener("visibilitychange", refresh);
      allowed.current.clear();
    };
  }, [previewKey]);
  function toggleNative() {
    if (nativePreview) {
      localStorage.removeItem("chrome-preview");
      enableNative(false);
      return;
    }
    ask(
      "开启本机 Chrome 的窗口预览？需要 macOS 的屏幕录制权限。仅预览由 Chromier 启动的 Chrome 窗口，可能包含敏感信息。缩略图仅保存在内存中。",
      () =>
        run(async () => {
          const result = await call("previewPermission", true);
          if (result < 0) throw Error("本机窗口预览需要 macOS 14 或更新版本");
          if (result !== 1)
            throw Error(
              "暂未获得屏幕录制权限，请在系统设置中允许后重新打开 Chromier，再开启预览。",
            );
          localStorage.setItem("chrome-preview", "1");
          enableNative(true);
        }),
    );
  }
  function searchSpaces() {
    setTools(true);
    requestAnimationFrame(() => {
      searchBox.current?.focus();
      searchBox.current?.select();
    });
  }
  const request = useRef(0);
  const load = async () => {
    const n = ++request.current;
    try {
      const data = await call("state");
      if (request.current === n) set(data);
    } catch (e) {
      error(e.message);
    }
  };
  useEffect(() => {
    load();
    api.on("changed", load);
    api.on("warning", error);
    api.on("about", showAbout);
    api.on("extensions", () => navigate("addons"));
    window.onkeydown = (e) => {
      if (about.current?.open) return;
      if ((isWin ? e.ctrlKey : e.metaKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        searchSpaces();
      }
      if ((isWin ? e.ctrlKey : e.metaKey) && e.key.toLowerCase() === "b") {
        e.preventDefault();
        narrowSet((v) => !v);
      }
      if (e.key === "Escape") {
        if (!document.querySelector(".shade")) {
          setTools(false);
          query("");
          modeSet("all");
          G("");
        }
        setMulti(false);
        editProxies(null);
        editPreferences(null);
        setAction(null);
        mark([]);
        selectNode("");
        E(null);
        F(null);
        error("");
      }
    };
  }, []);
  const choosing = !!(edit || editor?.profiles);
  const catalog = React.useMemo(
    () =>
      choosing && data
        ? proxyCatalog(
            data.feeds,
            data.directAudit,
            lat,
            data.batch?.states || {},
            locationOf,
          )
        : null,
    [choosing, data, lat],
  );
  if (!data) return <div className="empty">{err || "正在打开工作区…"}</div>;
  const { profiles, active, feeds } = data,
    nodes = feeds.flatMap((f) => f.nodes);
  const groups = [
    ...new Set<string>(profiles.map((p) => p.group).filter(Boolean)),
  ];
  const match = (...s) => s.join(" ").toLowerCase().includes(q.toLowerCase());
  const task = data.batch,
    scanning = task?.running;
  const matches = (f, n) =>
    match(
      n.name,
      n.type,
      f.name,
      n.audit?.network || "",
      n.audit?.ip || "",
      n.audit?.country || "",
    );
  const visible = feeds.flatMap((f) => f.nodes.filter((n) => matches(f, n)));
  const chosen = visible.filter((n) => picks.includes(n.id));
  const targets = picks.length ? chosen : visible;
  const retry = targets.filter((n) => n.audit && n.audit.score == null);
  const scan = (rows) => {
    dismiss(false);
    return run(() =>
      call(
        "scan",
        rows.map((n) => n.id),
      ),
    );
  };
  const direct = { id: directId, name: "直连出口", audit: data.directAudit };
  const byId = new Map<string, any>(nodes.map((n) => [n.id, n]));
  const route = (p) => (p.proxy ? byId.get(p.proxy) : direct);
  const selected = detail === directId ? direct : byId.get(detail);
  const result = selected?.audit;
  const filtered = profiles.filter(
    (p) =>
      (!filter || filter === p.group) &&
      match(
        p.name,
        p.group,
        p.note,
        p.home,
        route(p)?.name,
        locationOf(route(p)?.audit),
      ),
  );
  const isVisible = (p) =>
    mode === "all" ||
    (mode === "live" ? active.includes(p.id) : !active.includes(p.id));
  const list = filtered.filter(isVisible);
  const checked = list.filter((p) => marked.includes(p.id));
  const launchable = checked.filter(
    (p) => !active.includes(p.id) && !data.opening.includes(p.id),
  );
  const stoppable = checked.filter((p) => active.includes(p.id));
  const routes = Array.from(
    new Set<any>((checked.length ? checked : list).map(route).filter(Boolean)),
  );
  const testTitle =
    (checked.length ? "检测已选" : "一键检测当前列表") +
    " · " +
    routes.length +
    " 个出口" +
    (routes.includes(direct) ? "（含本机直连）" : "") +
    "，共用节点只测一次，跳过失效节点";
  const toggle = (id) =>
    mark((ids) =>
      ids.includes(id) ? ids.filter((i) => i !== id) : [...ids, id],
    );
  const openMany = (rows, op) =>
    run(async () => {
      const failures = [];
      for (const p of rows)
        try {
          await call(op, p.id);
        } catch (e) {
          failures.push(p.name + " · " + e.message);
        }
      mark([]);
      if (failures.length) error(failures.join("，"));
    });
  const create = () =>
    E({
      name: "",
      note: "",
      group: filter,
      engine:
        data.nativeAvailable || !data.engineAvailable ? "chrome" : "embedded",
      home: "",
      color: profiles.length % 6,
      lang: "zh-CN",
      zone: "",
      proxy: "",
    });
  function navigate(next) {
    go(next);
    modeSet("all");
    query("");
    G("");
    error("");
    setTools(false);
    setMulti(false);
  }
  const showTools = page === "feeds" || tools;
  const shut = (p) =>
    ask("关闭「" + p.name + "」的所有浏览窗口？请先保存工作。", () =>
      run(() => call("close", p.id)),
    );

  const change = (k, v) => E({ ...edit, [k]: v });
  const setRegional = (key, value) => {
    const follow = { ...edit.follow, [key]: value === "auto" };
    const next = { ...edit, follow };
    if (value !== "auto")
      next[key] =
        key === "gps"
          ? value === "custom"
            ? edit.gps || { lat: "", lon: "" }
            : null
          : value;
    E(next);
  };
  const allFollow = followFields.every(([k]) => edit?.follow?.[k]);

  const menu = (k, name, Icon, count) => (
    <button
      title={name}
      className={page === k && !filter ? "selected" : ""}
      onClick={() => {
        navigate(k);
      }}
    >
      <Icon />
      <span>{name}</span>
      <small>{count}</small>
    </button>
  );
  const ping = async (n) => {
    L((v) => ({ ...v, [n.id]: "…" }));
    let ms = await call("ping", n.id).catch(() => -1);
    L((v) => ({ ...v, [n.id]: ms < 0 ? "超时" : ms + " ms" }));
  };
  const modal = edit || feed;
  const quit = () => {
    E(null);
    F(null);
    error("");
  };
  const submit = async (local) => {
    if (edit?.zone) new Intl.DateTimeFormat("zh-CN", { timeZone: edit.zone });
    let payload = edit;
    if (
      edit?.follow?.gps &&
      edit.gps &&
      (edit.gps.lat === "" || edit.gps.lon === "")
    )
      payload = { ...edit, gps: null };
    if (edit?.engine === "embedded" && payload.gps) {
      if (
        ["lat", "lon"].some(
          (k) =>
            String(edit.gps[k] ?? "").trim() === "" ||
            !Number.isFinite(Number(edit.gps[k])),
        )
      )
        throw Error("请填写经纬度");
      payload = {
        ...edit,
        gps: { lat: Number(edit.gps.lat), lon: Number(edit.gps.lon) },
      };
    }
    if (await call(edit ? "profile" : "feed", payload || { ...feed, local }))
      quit();
  };
  return (
    <div className={"shell " + (narrow ? "compact" : "") + " theme-" + theme}>
      <aside>
        <div className="brand" data-tauri-drag-region="">
          <img src="mark.png" />
          <span>Chromier</span>
        </div>
        {menu("profiles", "浏览器环境", Layers, profiles.length)}
        {menu("feeds", "代理与订阅", Network, nodes.length)}
        {menu("tasks", "任务", ListChecks, jobCount)}
        {menu("addons", "扩展管理", Puzzle, null)}
        {menu("privacy", "指纹检测中心", Fingerprint, null)}
        <div className="groups">
          {groups.length > 0 && <label>分组</label>}
          {groups.map((g) => (
            <button
              key={g}
              className={filter === g ? "selected" : ""}
              onClick={() => {
                go("profiles");
                G(g);
                modeSet("all");
                query("");
              }}
            >
              <Folder />
              <span>{g}</span>
              <small>{profiles.filter((p) => p.group === g).length}</small>
            </button>
          ))}
        </div>
        {!!active.length && (
          <div className="running">
            <label>正在运行</label>
            {profiles
              .filter((p) => active.includes(p.id))
              .map((p) => (
                <button
                  key={p.id}
                  title={"切换到 " + p.name}
                  onClick={() => run(() => call("focus", p.id))}
                >
                  <i style={{ background: colors[p.color] }} />
                  <span>{p.name}</span>
                  <ArrowUpRight />
                </button>
              ))}
          </div>
        )}
        <footer>
          <button className="aboutLink" onClick={showAbout}>
            <Info />
            {updater.latest ? "有新版本 · " + updater.latest : "关于我们"}
          </button>
          <div className="themeRow">
            {[
              [Monitor, "system", "跟随系统"],
              [Sun, "light", "浅色"],
              [Moon, "dark", "深色"],
            ].map(([Icon, key, label]: any) => (
              <button
                key={key}
                title={label}
                className={theme === key ? "picked" : ""}
                onClick={() => themeSet(key)}
              >
                <Icon />
              </button>
            ))}
          </div>
          <div>
            <span className="light" />
            本地工作区
          </div>
          <small>
            {data.engineAvailable ? "正式版" : "引擎缺失"}　·　v{data.version}
          </small>
        </footer>
      </aside>
      <main>
        <header data-tauri-drag-region="">
          <div className="row chromeTools">
            <Btn
              icon={PanelLeft}
              title={keyHint("切换侧栏 ⌘B")}
              onClick={() => narrowSet(!narrow)}
            />
            {page === "profiles" ? (
              <>
                <Btn
                  icon={Search}
                  title={keyHint("搜索空间 ⌘K")}
                  onClick={searchSpaces}
                />
                <Btn
                  icon={Fingerprint}
                  title="指纹检测中心"
                  onClick={() => navigate("privacy")}
                />
                {narrow && (
                  <Btn
                    title="任务"
                    icon={ListChecks}
                    onClick={() => navigate("tasks")}
                  />
                )}
                {narrow && (
                  <Btn
                    icon={Puzzle}
                    title="扩展管理"
                    onClick={() => navigate("addons")}
                  />
                )}
                {narrow && (
                  <Btn
                    icon={Network}
                    title="代理与订阅"
                    onClick={() => navigate("feeds")}
                  />
                )}
              </>
            ) : (
              <Btn
                icon={ArrowLeft}
                title="返回空间"
                onClick={() => navigate("profiles")}
              />
            )}
          </div>
          <div className="overviewTitle" data-tauri-drag-region="">
            <span data-tauri-drag-region="">
              {page === "profiles"
                ? (filter ? filter + " · " : "") +
                  list.length +
                  " 个空间" +
                  (mode === "live"
                    ? " · 运行中"
                    : mode === "off"
                      ? " · 未运行"
                      : "")
                : page === "addons"
                  ? "扩展管理"
                  : page === "tasks"
                    ? "任务"
                    : page === "privacy"
                      ? "隐私与隔离"
                      : "代理与订阅"}
            </span>
            <Usage />
          </div>
          <div className="row chromeTools">
            {page === "profiles" && (
              <>
                <button
                  className="scanAll"
                  title={testTitle}
                  onClick={() => scan(routes)}
                  disabled={!routes.length || busy || scanning}
                >
                  <ShieldCheck />
                  {scanning
                    ? task.done + " / " + task.total
                    : checked.length
                      ? "测试所选"
                      : "一键测试"}
                </button>
                <button
                  className={
                    "batchToggle " + (multi || checked.length ? "on" : "")
                  }
                  title="批量选择、测试与设置代理"
                  aria-label="批量管理"
                  aria-pressed={!!(multi || checked.length)}
                  onClick={() => {
                    setMulti(!multi && !checked.length);
                    mark([]);
                  }}
                >
                  <ListChecks />
                  <span>批量</span>
                </button>
                {(filter || mode !== "all" || q) && (
                  <Btn
                    icon={X}
                    title="重置筛选"
                    onClick={() => navigate("profiles")}
                  />
                )}
                {layout === "rows" && (
                  <Btn icon={Plus} title="新建环境" onClick={create} />
                )}
                <Btn
                  icon={SlidersHorizontal}
                  title={tools ? "收起工具栏" : "筛选、布局与设置"}
                  onClick={() => {
                    if (tools) query("");
                    setTools(!tools);
                  }}
                />
              </>
            )}
            <button
              className={"liveCount " + (mode === "live" ? "on" : "")}
              aria-pressed={mode === "live"}
              title={mode === "live" ? "显示全部空间" : "查看运行中的空间"}
              onClick={() => {
                navigate("profiles");
                modeSet(mode === "live" ? "all" : "live");
              }}
            >
              <Activity />
              {active.length}
            </button>
          </div>
        </header>
        <section>
          <Fingerprints
            visible={page === "privacy"}
            profiles={profiles}
            active={[...active, ...data.opening]}
            call={call}
            selection={fpSelection}
            edit={(p) => E({ ...p })}
          />
          {page === "addons" && <Addons data={data} call={call} ask={ask} />}
          <Tasks
            visible={page === "tasks"}
            profiles={profiles}
            active={active}
            call={call}
            count={setJobCount}
          />
          {page === "feeds" && (
            <div className="row top">
              <div>
                <h1>代理与订阅</h1>
                <p>
                  {feeds.length} 个来源，{nodes.length} 个节点
                </p>
              </div>
              <button
                className="primary"
                onClick={() => F({ name: "", input: "" })}
              >
                <Plus />
                添加订阅
              </button>
            </div>
          )}
          {page !== "addons" &&
            page !== "privacy" &&
            page !== "tasks" &&
            showTools && (
              <div className="filters">
                {page === "profiles" && (
                  <div className="seg">
                    {[
                      ["all", "全部"],
                      ["live", "运行中"],
                      ["off", "未运行"],
                    ].map(([key, title]) => (
                      <button
                        className={mode === key ? "picked" : ""}
                        key={key}
                        onClick={() => modeSet(key)}
                      >
                        {title}
                      </button>
                    ))}
                  </div>
                )}
                <div className="search">
                  <Search />
                  <input
                    ref={searchBox}
                    placeholder={
                      page === "profiles"
                        ? "搜索环境、分组或备注"
                        : "搜索节点、协议、出口 IP 或网络类型"
                    }
                    value={q}
                    onChange={(e) => query(e.target.value)}
                  />
                  {q ? (
                    <Btn icon={X} title="清空" onClick={() => query("")} />
                  ) : (
                    <kbd>{keyHint("⌘K")}</kbd>
                  )}
                </div>
                {page === "profiles" && (
                  <div className="seg viewSwitch">
                    {[
                      [LayoutGrid, "tiles", "卡片视图"],
                      [List, "rows", "列表视图"],
                    ].map(([Icon, key, title]: any) => (
                      <button
                        key={key}
                        title={title}
                        className={layout === key ? "picked" : ""}
                        onClick={() => layoutSet(key)}
                      >
                        <Icon />
                      </button>
                    ))}
                  </div>
                )}
                {page === "profiles" && (
                  <div className="row chromeTools">
                    {!isWin && (
                      <button
                        className={
                          "previewSwitch " + (nativePreview ? "on" : "")
                        }
                        title={
                          nativePreview
                            ? "关闭 Chrome 窗口预览"
                            : "开启 Chrome 窗口预览"
                        }
                        onClick={toggleNative}
                      >
                        {nativePreview ? <Eye /> : <EyeOff />}窗口预览
                      </button>
                    )}
                    <Btn
                      icon={Upload}
                      title="导入环境设置（新环境默认直连）"
                      onClick={() => run(() => call("import"))}
                    />
                    <Btn
                      icon={Download}
                      title="导出环境设置"
                      onClick={() =>
                        ask(
                          "仅导出环境设置和备注。导入后需重新绑定代理和启动网址。",
                          () => run(() => call("export")),
                        )
                      }
                    />
                  </div>
                )}
              </div>
            )}
          {page === "addons" ||
          page === "tasks" ||
          page === "privacy" ? null : page === "profiles" ? (
            <>
              {task && (scanning || !hideBatch) && (
                <div className="scanStrip" role="status">
                  <b>
                    {scanning
                      ? task.cancelled
                        ? "正在取消"
                        : "检测出口"
                      : task.cancelled
                        ? "已取消"
                        : "检测完成"}
                    　{task.done} / {task.total}
                  </b>
                  <progress max={task.total} value={task.done} />
                  <span>
                    已评分 {task.scored}　数据不足 {task.partial}　失败{" "}
                    {task.failed}
                  </span>
                  {task.warning}
                  {scanning ? (
                    <button
                      disabled={task.cancelled}
                      onClick={() => run(() => call("cancelScan"))}
                    >
                      取消检测
                    </button>
                  ) : (
                    <Btn
                      icon={X}
                      title="收起检测结果"
                      onClick={() => dismiss(true)}
                    />
                  )}
                </div>
              )}
              {(tools || multi || !!checked.length) && !!list.length && (
                <div className="bulk row">
                  <button
                    onClick={() =>
                      mark(
                        checked.length === list.length
                          ? []
                          : list.map((p) => p.id),
                      )
                    }
                  >
                    {checked.length === list.length ? (
                      <CircleCheck />
                    ) : (
                      <Circle />
                    )}
                    {checked.length ? "已选 " + checked.length : "全选"}
                  </button>
                  {multi && !checked.length && (
                    <small>
                      勾选后可批量测试、配置代理、出口跟随或硬件隐私
                    </small>
                  )}
                  {!!checked.length && (
                    <>
                      <button
                        disabled={!launchable.length || busy}
                        onClick={() => openMany(launchable, "open")}
                      >
                        <Play />
                        启动所选
                      </button>
                      <button
                        disabled={!stoppable.length || busy}
                        onClick={() =>
                          ask(
                            "关闭选中的 " +
                              stoppable.length +
                              " 个运行环境？请先保存工作。",
                            () => openMany(stoppable, "close"),
                          )
                        }
                      >
                        <Square />
                        关闭所选
                      </button>
                      <button
                        disabled={!launchable.length || busy || scanning}
                        title="仅修改未启动的空间"
                        onClick={() =>
                          editProxies({ profiles: true, items: launchable })
                        }
                      >
                        <Network />
                        批量设置代理 · {launchable.length}
                      </button>
                      <button
                        onClick={() => {
                          chooseFp(checked.map((p) => p.id));
                          navigate("privacy");
                        }}
                      >
                        <Fingerprint />
                        指纹检测
                      </button>
                      <button
                        title={
                          data.engineAvailable
                            ? "批量跟随出口 IP · GPS、时区和网页语言"
                            : "需要内嵌 Chromium，请重新解压正式版"
                        }
                        disabled={
                          !data.engineAvailable || busy || !launchable.length
                        }
                        onClick={() =>
                          editPreferences({
                            items: launchable,
                            skipped: checked.length - launchable.length,
                          })
                        }
                      >
                        <Globe2 />
                        跟随出口 IP
                      </button>
                      <button
                        disabled={
                          !data.engineAvailable || busy || !launchable.length
                        }
                        onClick={() =>
                          editPreferences({
                            hardware: true,
                            items: launchable,
                            skipped: checked.length - launchable.length,
                          })
                        }
                      >
                        <ShieldCheck />
                        硬件隐私
                      </button>
                      <button
                        onClick={() => {
                          setMulti(false);
                          mark([]);
                        }}
                      >
                        取消选择
                      </button>
                    </>
                  )}
                </div>
              )}
              <div
                className={
                  "spaces " +
                  layout +
                  (tools || multi || checked.length ? " selecting" : "")
                }
              >
                {list.map((p) => {
                  const live = active.includes(p.id),
                    pending = data.opening.includes(p.id),
                    asleep =
                      data.sleeping.includes(p.id) && p.engine === "chrome",
                    endpoint = route(p),
                    n = p.proxy ? endpoint : null,
                    chosen = marked.includes(p.id);
                  const status = live
                    ? "运行中"
                    : pending
                      ? "启动中"
                      : asleep
                        ? "已休眠"
                        : "未启动";
                  const label = live ? "切换" : asleep ? "恢复" : "启动";
                  const target = () =>
                    run(() => call(live ? "focus" : "open", p.id));
                  let host = "";
                  try {
                    if (p.home)
                      host = new URL(
                        p.home.includes("://") ? p.home : "https://" + p.home,
                      ).hostname;
                  } catch {}
                  const shot = live ? previews[p.id] : null;
                  const engine = p.engine === "chrome" ? "Chrome" : "Chromium";
                  const autoFields = followFields
                    .filter(([k]) => p.follow?.[k])
                    .map(([, label]) => label);
                  const desc = [
                    autoFields.length > 0 &&
                      "跟随出口 IP（" + autoFields.join("、") + "）",
                    p.group,
                    p.note,
                    n?.name || (p.proxy ? "节点失效" : "直连"),
                    engine,
                  ]
                    .filter(Boolean)
                    .join(" · ");
                  return (
                    <div
                      key={p.id}
                      className={
                        "space " +
                        (chosen ? "checked " : "") +
                        (live ? "online" : "")
                      }
                      style={{ "--ink": colors[p.color] } as any}
                    >
                      <RouteInfo
                        profile={p}
                        node={endpoint}
                        disabled={busy || scanning}
                        status={task?.states[endpoint?.id]}
                        details={() => selectNode(endpoint.id)}
                        test={() => scan([endpoint])}
                      />
                      <div className="cover">
                        <button
                          className="spaceHit"
                          onClick={target}
                          disabled={pending || busy}
                          title={label + " " + p.name}
                        >
                          {layout === "rows" ? (
                            <span className="initial">
                              {Array.from(p.name)[0] as string}
                            </span>
                          ) : (
                            <>
                              {!shot?.native && (
                                <span className="miniBar" aria-hidden="true">
                                  <span className="miniTabs">
                                    <i />
                                    <i />
                                    <i />
                                    <span>
                                      <Globe2 />
                                      {host || p.name}
                                      <X />
                                    </span>
                                    <Plus />
                                  </span>
                                  <span className="miniUrl">
                                    <ArrowLeft />
                                    <ArrowRight />
                                    <RotateCw />
                                    <span>{host || "新标签页"}</span>
                                    <Star />
                                    <EllipsisVertical />
                                  </span>
                                </span>
                              )}
                              {shot ? (
                                <img
                                  className="snapshot"
                                  src={"data:image/jpeg;base64," + shot.image}
                                  alt="窗口预览"
                                />
                              ) : (
                                <span className="miniHome">
                                  <span>
                                    <img src="mark.png" alt="" />
                                    {host || "Chromier"}
                                  </span>
                                  <span className="miniSearch">
                                    <Search />
                                    {pending
                                      ? "正在启动…"
                                      : asleep
                                        ? "恢复空间"
                                        : live
                                          ? "切换到 " + engine
                                          : "在 " + engine + " 中打开"}
                                    <ArrowRight />
                                  </span>
                                </span>
                              )}
                            </>
                          )}
                        </button>
                        <button
                          className="markSpace"
                          title={(chosen ? "取消选择 " : "选择 ") + p.name}
                          onClick={() => toggle(p.id)}
                        >
                          {chosen ? <CircleCheck /> : <Circle />}
                        </button>
                        <span className="status">
                          <i />
                          {status}
                        </span>
                      </div>
                      <div className="info clip">
                        <b title={p.name + " · " + status}>
                          <i
                            className={"stateDot " + (pending ? "pending" : "")}
                          />
                          {p.name}
                        </b>
                        <small title={desc}>
                          {layout === "rows"
                            ? desc
                            : [
                                autoFields.length ? "IP 跟随" : "",
                                pending ? "启动中" : asleep ? "休眠" : p.group,
                                n?.name || (p.proxy ? "节点失效" : ""),
                              ]
                                .filter(Boolean)
                                .join(" · ") || engine}
                        </small>
                      </div>
                      {live && (
                        <div className="spaceStats">
                          <WindowUsage stats={windowStats[p.id]} />
                        </div>
                      )}
                      <div className="row ops">
                        <button
                          className="start"
                          disabled={busy || pending}
                          onClick={target}
                        >
                          {live ? <ArrowUpRight /> : <Play />}
                          {pending ? "启动中" : label}
                        </button>
                        {live && p.engine === "chrome" && (
                          <Btn
                            title="新标签页"
                            icon={Plus}
                            onClick={() => run(() => call("open", p.id))}
                          />
                        )}
                        {live ? (
                          <Btn
                            title="关闭环境"
                            icon={Square}
                            onClick={() => shut(p)}
                          />
                        ) : (
                          <Btn
                            title="编辑"
                            icon={Pencil}
                            disabled={pending}
                            onClick={() => E(p)}
                          />
                        )}
                        <Btn
                          title="复制设置（不含登录数据）"
                          icon={Copy}
                          onClick={() =>
                            E({
                              ...p,
                              startup: false,
                              id: undefined,
                              name: p.name + " 副本",
                            })
                          }
                        />
                        {!live && (
                          <Btn
                            title="删除"
                            icon={Trash2}
                            disabled={pending}
                            onClick={() =>
                              ask(
                                "删除「" +
                                  p.name +
                                  "」及其内嵌版和本机 Chrome 环境数据？此操作无法撤销。",
                                () => run(() => call("remove", p.id)),
                              )
                            }
                          />
                        )}
                      </div>
                    </div>
                  );
                })}
                {layout === "tiles" && !q && mode === "all" && (
                  <button
                    className="newTile"
                    title="新建环境"
                    aria-label="新建环境"
                    onClick={create}
                  >
                    <Plus />
                  </button>
                )}
              </div>
              {!list.length && (layout === "rows" || !!q || mode !== "all") && (
                <div className="empty">暂无匹配的环境</div>
              )}
            </>
          ) : (
            <>
              {!feeds.length && (
                <div className="empty">
                  <Network size={42} />
                  <h3>还没有代理节点</h3>添加订阅链接、粘贴节点或导入 Clash YAML
                  文件
                </div>
              )}
              {!!feeds.length && (
                <div className="auditControls">
                  <div className="row">
                    <button
                      className="primary"
                      disabled={
                        !visible.length ||
                        (picks.length > 0 && !chosen.length) ||
                        busy ||
                        scanning
                      }
                      onClick={() => scan(targets)}
                    >
                      <ShieldCheck />
                      {chosen.length
                        ? "检测已选"
                        : q
                          ? "检测筛选结果"
                          : "批量测纯净度"}{" "}
                      · {targets.length}
                    </button>
                    <button
                      disabled={!retry.length || busy || scanning}
                      onClick={() => scan(retry)}
                    >
                      重试未评分 · {retry.length}
                    </button>
                    <button
                      className={rank ? "selected" : ""}
                      onClick={() => sortNodes(!rank)}
                    >
                      {rank ? "恢复原顺序" : "按评分排序"}
                    </button>
                    <button
                      disabled={busy || scanning || !visible.length}
                      onClick={() =>
                        pick(
                          chosen.length === visible.length
                            ? []
                            : visible.map((n) => n.id),
                        )
                      }
                    >
                      {chosen.length === visible.length
                        ? "取消全选"
                        : "全选当前"}
                    </button>
                    <button
                      disabled={busy || scanning || !chosen.length}
                      onClick={() =>
                        editProxies({ profiles: false, items: chosen })
                      }
                    >
                      <Pencil />
                      批量编辑 · {chosen.length}
                    </button>
                    {!!picks.length && (
                      <button onClick={() => pick([])}>清空勾选</button>
                    )}
                    {scanning && (
                      <button
                        className="stop"
                        onClick={() => run(() => call("cancelScan"))}
                      >
                        取消检测
                      </button>
                    )}
                  </div>
                  {task && (
                    <div role="status" className="progressBox">
                      <b>
                        {scanning
                          ? "正在检测"
                          : task.cancelled
                            ? "已取消"
                            : "已完成"}
                        　{task.done} / {task.total}
                      </b>
                      <progress value={task.done} max={task.total} />
                      <span>
                        已评分 {task.scored}　数据不足 {task.partial}　失败{" "}
                        {task.failed}
                      </span>
                      {task.warning}
                    </div>
                  )}
                  <small>
                    {picks.length > chosen.length
                      ? "筛选隐藏了部分勾选项，仅检测当前可见项。"
                      : ""}
                    每次并发 3 个节点，点击分数查看依据。出口查询使用
                    IPQuery、ipwho.is、IP2Location 和备用 IP.SB，登记地由
                    RIPEstat 查询。
                  </small>
                </div>
              )}
              {!visible.length && !!feeds.length && (
                <div className="empty">没有匹配的节点</div>
              )}
              {feeds.map((f) => {
                const ns = f.nodes.filter((n) => matches(f, n));
                if (rank)
                  ns.sort(
                    (a, b) => (b.audit?.score ?? -1) - (a.audit?.score ?? -1),
                  );
                if (!ns.length) return null;
                return (
                  <article key={f.id}>
                    <div className="row">
                      <button
                        className="grow"
                        onClick={() => O({ ...open, [f.id]: !open[f.id] })}
                      >
                        <ChevronDown
                          style={{
                            transform: open[f.id] ? "rotate(-90deg)" : "none",
                          }}
                        />
                        <b>{f.name}</b> {ns.length}
                      </button>
                      <button
                        disabled={busy || scanning}
                        title="检测此订阅内匹配的节点"
                        onClick={() => scan(ns)}
                      >
                        <ShieldCheck />
                        测本组
                      </button>
                      <button
                        onClick={() =>
                          run(async () => {
                            for (let i = 0; i < ns.length; i += 6)
                              await Promise.all(ns.slice(i, i + 6).map(ping));
                          })
                        }
                        disabled={busy}
                      >
                        <Activity />
                        测延迟
                      </button>
                      {f.remote && (
                        <>
                          <button
                            title="每小时自动刷新"
                            className={f.auto ? "live" : ""}
                            onClick={() => run(() => call("auto", f.id))}
                          >
                            <Clock />
                            {f.auto ? "每小时" : "手动"}
                          </button>
                          <Btn
                            title="更新"
                            icon={RefreshCw}
                            disabled={busy}
                            onClick={() => run(() => call("refresh", f.id))}
                          />
                        </>
                      )}
                      <Btn
                        icon={Trash2}
                        title="删除来源"
                        disabled={scanning}
                        onClick={() =>
                          ask("删除该来源及全部节点？", () =>
                            run(() => call("drop", f.id)),
                          )
                        }
                      />
                    </div>
                    <small>
                      更新于 {new Date(f.time).toLocaleString()}　
                      {f.skipped
                        ? "已跳过 " + f.skipped + " 个不支持的节点"
                        : ""}
                    </small>
                    {!open[f.id] &&
                      ns.map((n) => (
                        <div className="row node" key={n.id}>
                          <input
                            className="choose"
                            type="checkbox"
                            aria-label={"选择 " + n.name}
                            checked={picks.includes(n.id)}
                            onChange={(e) =>
                              pick(
                                e.target.checked
                                  ? [...picks, n.id]
                                  : picks.filter((i) => i !== n.id),
                              )
                            }
                          />
                          <Server />
                          <div className="grow">
                            <b>{n.name}</b>
                            {n.audit && (
                              <small>
                                {locationOf(n.audit)} {n.audit.network || ""}{" "}
                                {n.audit.latency != null
                                  ? " · " + n.audit.latency + " ms"
                                  : ""}{" "}
                                ·{" "}
                                {new Date(n.audit.time).toLocaleString(
                                  "zh-CN",
                                  { hour12: false },
                                )}
                              </small>
                            )}
                          </div>
                          <button
                            type="button"
                            className={
                              "verdict " +
                              (n.audit?.score == null
                                ? "neutral"
                                : n.audit.score >= 80
                                  ? "ok"
                                  : n.audit.score >= 50
                                    ? "warn"
                                    : "poor")
                            }
                            title={
                              n.audit ? "查看分项及历史记录" : "检测此节点"
                            }
                            disabled={
                              !!task?.states[n.id] || (!n.audit && scanning)
                            }
                            onClick={() =>
                              n.audit ? selectNode(n.id) : scan([n])
                            }
                          >
                            {task?.states[n.id] ||
                              (!n.audit
                                ? "测纯净度"
                                : n.audit.error
                                  ? "检测失败"
                                  : n.audit.mismatch
                                    ? "多出口"
                                    : n.audit.score == null
                                      ? "数据不足"
                                      : n.audit.score + " 分")}
                          </button>
                          {n.audit && (
                            <Btn
                              icon={RefreshCw}
                              title="重新测纯净度"
                              disabled={scanning}
                              onClick={() => scan([n])}
                            />
                          )}
                          <small>{n.type.toUpperCase()}</small>
                          <button
                            title="测试服务器 TCP 延迟"
                            onClick={() => ping(n)}
                          >
                            {lat[n.id] || "TCP 测速"}
                          </button>
                        </div>
                      ))}
                  </article>
                );
              })}
            </>
          )}
        </section>
      </main>
      <dialog
        className="aboutChromier"
        aria-labelledby="about-name"
        ref={about}
        onClick={(e) => {
          if (e.target === about.current) about.current?.close();
        }}
      >
        <section>
          <div className="row top">
            <strong>关于我们</strong>
            <Btn title="关闭" icon={X} onClick={() => about.current?.close()} />
          </div>
          <img src="mark.png" width="72" height="72" alt="" />
          <h2 id="about-name">Chromier</h2>
          <p>正式版 v{data.version} · 作者 文可颂</p>
          <Update u={updater} kind={data.packageType} />
          <small className="licenseLine">
            © 2026 文可颂 · 仅限个人非商业使用
            <br />
            未经书面授权禁止二次开发、商用及使用 AI 编译
          </small>
          {[
            ["作者主页", "github.com/wenkesong-li"],
            ["软件仓库", "github.com/wenkesong-li/chromier"],
            ["许可全文", "github.com/wenkesong-li/chromier/blob/main/LICENSE"],
          ].map(([label, addr]) => (
            <button
              className="projectLink"
              key={addr}
              title={"https://" + addr}
              onClick={async () => {
                setLinkError("");
                try {
                  await call("projectLink", "https://" + addr);
                } catch {
                  setLinkError("无法打开浏览器，请复制上方地址访问。");
                }
              }}
            >
              <b>{label}</b>
              <span>{addr}</span>
              <ArrowUpRight />
            </button>
          ))}
          {linkError && <small role="alert">{linkError}</small>}
        </section>
      </dialog>
      {preferences && (
        <PreferencesDialog
          {...preferences}
          busy={busy}
          close={() => editPreferences(null)}
          save={(payload) =>
            run(async () => {
              await call(
                preferences.hardware ? "hardwarePrivacy" : "followExit",
                payload,
              );
              editPreferences(null);
              setMulti(false);
              mark([]);
              await load();
            })
          }
        />
      )}
      {editor && (
        <ProxyDialog
          {...editor}
          catalog={catalog}
          feeds={feeds}
          busy={busy}
          close={() => editProxies(null)}
          save={(op, payload) =>
            run(async () => {
              await call(op, payload);
              if (op === "assign") {
                setMulti(false);
                mark([]);
              } else {
                pick([]);
                L({});
              }
              editProxies(null);
              await load();
            })
          }
        />
      )}
      {modal && (
        <div className="shade">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              run(() => submit(false));
            }}
          >
            <div className="row top">
              <h2>
                {edit ? (edit.id ? "编辑环境" : "新建环境") : "添加订阅或代理"}
              </h2>
              <Btn icon={X} title="关闭" onClick={quit} />
            </div>
            {edit ? (
              <>
                <label>环境名称</label>
                <div className="row">
                  <input
                    autoFocus
                    required
                    maxLength={80}
                    value={edit.name}
                    placeholder="例如：海外商城"
                    onChange={(e) => change("name", e.target.value)}
                  />
                  {colors.map((c, i) => (
                    <button
                      key={c}
                      type="button"
                      className="swatch"
                      style={{ background: c }}
                      onClick={() => change("color", i)}
                    >
                      {edit.color === i && <Check />}
                    </button>
                  ))}
                </div>
                <div className="pair">
                  <label>
                    分组
                    <input
                      list="groups"
                      value={edit.group}
                      onChange={(e) => change("group", e.target.value)}
                    />
                    <datalist id="groups">
                      {groups.map((g) => (
                        <option key={g}>{g}</option>
                      ))}
                    </datalist>
                  </label>
                  <label>
                    备注
                    <input
                      value={edit.note}
                      onChange={(e) => change("note", e.target.value)}
                    />
                  </label>
                </div>
                <label>
                  浏览器
                  <select
                    value={edit.engine || "chrome"}
                    onChange={(e) => change("engine", e.target.value)}
                  >
                    <option value="embedded" disabled={!data.engineAvailable}>
                      内嵌 Chromium ·{" "}
                      {data.engineAvailable
                        ? "使用 Chromier 工具栏"
                        : "请重新解压正式版"}
                    </option>
                    <option value="chrome" disabled={!data.nativeAvailable}>
                      本机 Google Chrome · 独立窗口
                      {!data.nativeAvailable ? "（未安装）" : ""}
                    </option>
                  </select>
                </label>
                {edit.engine === "embedded" && !data.engineAvailable && (
                  <small>
                    此环境保留了内嵌浏览器数据。请重新解压正式版打开，或切换到独立的
                    Chrome 用户目录。
                  </small>
                )}
                {edit.engine === "chrome" && (
                  <small>
                    书签、历史和扩展由 Chrome 管理，数据与日常 Chrome
                    和内嵌版分开保存。时区跟随系统，内嵌工具栏和环境参数设置仅在内嵌模式可用。退出
                    Chromier 会关闭此实例。
                  </small>
                )}
                <div className="pair">
                  <label>
                    随工作区启动
                    <select
                      value={edit.startup ? "1" : "0"}
                      onChange={(e) =>
                        change("startup", e.target.value === "1")
                      }
                    >
                      <option value="0">手动启动</option>
                      <option value="1">自动启动</option>
                    </select>
                  </label>
                  {edit.engine === "chrome" && (
                    <label>
                      电脑空闲时休眠
                      <select
                        value={edit.idle || 0}
                        onChange={(e) => change("idle", Number(e.target.value))}
                      >
                        <option value={0}>不自动休眠</option>
                        {[30, 60, 120].map((v) => (
                          <option value={v} key={v}>
                            {v} 分钟后
                          </option>
                        ))}
                      </select>
                    </label>
                  )}
                </div>
                {edit.engine === "chrome" && !!edit.idle && (
                  <small>
                    电脑
                    无操作达到设定时间后关闭此环境，重新打开时尝试恢复标签页。下载和未保存的内容可能中断。
                  </small>
                )}
                <label>
                  启动网址
                  <input
                    placeholder="留空打开新标签页"
                    value={edit.home}
                    onChange={(e) => change("home", e.target.value)}
                  />
                </label>
                <label>
                  代理节点
                  <ProxyPicker
                    label="代理节点"
                    catalog={catalog}
                    value={edit.proxy}
                    onChange={(v) => change("proxy", v)}
                  />
                </label>
                {edit.engine !== "chrome" && (
                  <>
                    <div className="followCard">
                      <div className="row">
                        <Globe2 />
                        <b>跟随出口 IP</b>
                        <button
                          type="button"
                          onClick={() =>
                            change("follow", allFollow ? {} : followAll)
                          }
                        >
                          {allFollow ? "恢复原设置" : "全部跟随"}
                        </button>
                      </div>
                      <small>
                        {Object.values(edit.follow || {}).some(Boolean)
                          ? followHint
                          : "可分别匹配定位、时区和网页语言，原设置会保留。"}
                      </small>
                    </div>
                    <div className="pair">
                      <label>
                        语言偏好
                        <select
                          value={
                            edit.follow?.lang ? "auto" : edit.lang || "zh-CN"
                          }
                          onChange={(e) => setRegional("lang", e.target.value)}
                        >
                          <option value="auto">跟随出口 IP</option>
                          <option value="system">跟随系统</option>
                          {[
                            "zh-CN",
                            "zh-TW",
                            "en-US",
                            "en-GB",
                            "ja-JP",
                            "ko-KR",
                            "de-DE",
                            "fr-FR",
                          ].map((s) => (
                            <option key={s} value={s}>
                              {new Intl.DisplayNames(["zh-CN"], {
                                type: "language",
                              }).of(s)}{" "}
                              · {s}
                            </option>
                          ))}
                        </select>
                      </label>
                      <label>
                        时区
                        <select
                          value={edit.follow?.zone ? "auto" : edit.zone}
                          onChange={(e) => setRegional("zone", e.target.value)}
                        >
                          <option value="auto">跟随出口 IP</option>
                          <option value="">跟随系统</option>
                          {zones.map((s) => (
                            <option key={s}>{s}</option>
                          ))}
                        </select>
                      </label>
                    </div>
                    <div className="pair">
                      <label>
                        网页外观
                        <select
                          value={edit.theme || ""}
                          onChange={(e) => change("theme", e.target.value)}
                        >
                          <option value="">跟随系统</option>
                          <option value="light">浅色</option>
                          <option value="dark">深色</option>
                        </select>
                      </label>
                      <label>
                        隐私偏好
                        <select
                          value={
                            edit.strict ? "strict" : edit.privacy ? "yes" : ""
                          }
                          onChange={(e) =>
                            E({
                              ...edit,
                              strict: e.target.value === "strict",
                              privacy: !!e.target.value,
                            })
                          }
                        >
                          <option value="">默认</option>
                          <option value="yes">发送 DNT 并限制 WebRTC</option>
                          <option value="strict">增强隐私</option>
                        </select>
                      </label>
                    </div>
                    {edit.strict && (
                      <small>
                        增强隐私会发送 DNT、限制 WebRTC 和第三方 Cookie、关闭
                        WebGL，并阻止 Canvas
                        像素读取。部分网站登录、地图、图像导出和 3D
                        内容可能受影响。
                      </small>
                    )}
                    <HardwareCard value={edit.hardware} change={change} />
                    <div className="pair">
                      <label>
                        设备模拟
                        <select
                          value={edit.device || ""}
                          onChange={(e) => change("device", e.target.value)}
                        >
                          <option value="">桌面 · 默认设备</option>
                          <option value="Pixel 8">Android · Pixel 8</option>
                          <option value="Galaxy S23">
                            Android · Galaxy S23
                          </option>
                        </select>
                      </label>
                      <label>
                        网页定位
                        <select
                          value={
                            edit.follow?.gps ? "auto" : edit.gps ? "custom" : ""
                          }
                          onChange={(e) => setRegional("gps", e.target.value)}
                        >
                          <option value="auto">跟随出口 IP</option>
                          <option value="">禁止定位</option>
                          <option value="custom">自定义 GPS</option>
                        </select>
                      </label>
                    </div>
                    {edit.follow?.gps && (
                      <small>
                        仅在网站请求且你确认后共享估算位置。定位失败或出口不一致时，自动定位关闭。
                      </small>
                    )}
                    {!edit.follow?.gps && edit.gps && (
                      <>
                        <div className="pair">
                          {["lat", "lon"].map((k, i) => (
                            <label key={k}>
                              {i ? "经度" : "纬度"}
                              <input
                                type="number"
                                step="any"
                                required
                                min={i ? -180 : -90}
                                max={i ? 180 : 90}
                                placeholder={i ? "-180 至 180" : "-90 至 90"}
                                value={edit.gps[k]}
                                onChange={(e) =>
                                  change("gps", {
                                    ...edit.gps,
                                    [k]: e.target.value,
                                  })
                                }
                              />
                            </label>
                          ))}
                        </div>
                        <small>
                          网站请求定位时，确认后仅提供这组模拟坐标。不会改变 IP
                          出口。
                        </small>
                      </>
                    )}
                    <small>
                      设备模拟调整浏览器型号、触摸及移动视口。普通网页无法读取网卡
                      MAC 地址。
                    </small>
                    <small>
                      每个环境独立保存网站数据。使用代理时自动限制 WebRTC 非代理
                      UDP 连接。
                    </small>
                  </>
                )}
              </>
            ) : (
              <>
                <label>
                  名称
                  <input
                    autoFocus
                    value={feed.name}
                    onChange={(e) => F({ ...feed, name: e.target.value })}
                  />
                </label>
                <label>
                  来源类型
                  <select
                    value={feed.manual ? "manual" : "subscription"}
                    onChange={(e) =>
                      F({ ...feed, manual: e.target.value === "manual" })
                    }
                  >
                    <option value="subscription">订阅地址或 Clash YAML</option>
                    <option value="manual">
                      手动节点（HTTP / SOCKS5 / VLESS 等）
                    </option>
                  </select>
                </label>
                <label>
                  {feed.manual ? "节点链接，每行一个" : "订阅地址或 Clash YAML"}
                  <textarea
                    required
                    rows={6}
                    value={feed.input}
                    placeholder={
                      feed.manual ? "http://127.0.0.1:7890" : "https://…"
                    }
                    onChange={(e) => F({ ...feed, input: e.target.value })}
                  />
                </label>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => run(() => submit(true))}
                >
                  <FileUp />
                  选择本地文件
                </button>
                <small>
                  支持 VLESS Reality、Trojan、AnyTLS、HTTP 和
                  SOCKS5。仅导入节点，忽略分流规则。请使用可信来源。
                </small>
              </>
            )}
            <div className="row end">
              <button type="button" onClick={quit}>
                取消
              </button>
              <button className="primary" disabled={busy}>
                {busy ? "处理中…" : edit ? "保存环境" : "导入节点"}
              </button>
            </div>
          </form>
        </div>
      )}
      {result && (
        <div className="shade" onClick={() => selectNode("")}>
          <div
            className="auditDetail"
            role="dialog"
            aria-label="节点纯净度"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="row top">
              <h2>{selected.name}</h2>
              <Btn icon={X} title="关闭详情" onClick={() => selectNode("")} />
            </div>
            <div className="scoreRow">
              <strong>{result.score ?? "—"}</strong>
              <div>
                <b>{result.error || result.network}</b>
                <small>
                  {result.ip}　{locationOf(result)}　{result.asn}
                  {result.latency != null && (
                    <small>
                      HTTPS 延迟 {result.latency} ms · 成功查询耗时中位数
                    </small>
                  )}
                </small>
              </div>
              <button
                disabled={scanning}
                onClick={() => {
                  selectNode("");
                  scan([selected]);
                }}
              >
                重新检测
              </button>
            </div>
            {result.dims?.length > 0 && (
              <>
                <p>
                  数据覆盖 {result.coverage}%　置信度{result.confidence}　
                  {result.summary}
                </p>
                {result.dims.map((d) => (
                  <div className="factor" key={d.name}>
                    <b>{d.name}</b>
                    <span>{d.reason}</span>
                    <b>
                      {d.loss === null
                        ? "缺数据"
                        : d.weight - d.loss + " / " + d.weight}
                    </b>
                  </div>
                ))}
              </>
            )}
            <small>
              {result.source}　{new Date(result.time).toLocaleString("zh-CN")}{" "}
              {result.missing?.length
                ? "未响应：" + result.missing.join("、")
                : ""}
            </small>
            {result.mismatch && <p>本轮出口地址不一致，未合并数据。</p>}
            {result.offline && <small>{result.offline}</small>}
            {result.checks?.length > 0 && (
              <small>
                {result.checks.map((x) => x.name + " " + x.status).join("　")}
              </small>
            )}
            {result.copyright && <small>ASN-DROP　{result.copyright}</small>}
            {selected.trend?.length > 0 && (
              <>
                <h3>近期评分</h3>
                {[...selected.trend].reverse().map((t) => (
                  <div className="trend" key={t.time}>
                    <span>{new Date(t.time).toLocaleString("zh-CN")}</span>
                    <span>{t.ip}</span>
                    <progress value={t.score} max="100" />
                    <b>{t.score}</b>
                  </div>
                ))}
              </>
            )}
          </div>
        </div>
      )}
      {action && (
        <div className="shade">
          <div className="ask" role="dialog">
            <h2>确认操作</h2>
            <p>{action.message}</p>
            <div className="row end">
              <button autoFocus onClick={() => setAction(null)}>
                取消
              </button>
              <button
                className="primary"
                onClick={() => {
                  setAction(null);
                  action.fn();
                }}
              >
                确认
              </button>
            </div>
          </div>
        </div>
      )}
      {err && (
        <button className="toast" onClick={() => error("")}>
          {err}
          <X />
        </button>
      )}
    </div>
  );
}
function Browser() {
  const [s, S] = useState<any>({ tabs: [] }),
    [value, V] = useState(""),
    [lib, L] = useState<any>({
      bar: true,
      bookmarks: [],
      history: [],
      downloads: [],
    }),
    [edit, E] = useState<any>(),
    [filter, Q] = useState(""),
    [group, G] = useState(""),
    [batchMarks, setBatch] = useState(false),
    [picked, pick] = useState<string[]>([]),
    [destination, dest] = useState(""),
    [term, T] = useState(""),
    [found, F] = useState<any>({}),
    [message, M] = useState(""),
    [limit, more] = useState(80);
  const box = useRef<HTMLInputElement>(null),
    find = useRef<HTMLInputElement>(null),
    search = useRef<HTMLInputElement>(null),
    timer = useRef<any>(null);
  const current = s.tabs.find((t) => t.id === s.current);
  const act = api.act;
  useEffect(() => {
    api.on("tabs", (v) => {
      S(v);
      document.title = v.name + " · Chromier";
    });
    api.on("location", () => {
      window.focus();
      box.current?.focus();
      box.current?.select();
    });
    api.on("library", L);
    api.on("downloads", (downloads) => L((prev) => ({ ...prev, downloads })));
    api.on("notice", (text) => {
      M(text);
      clearTimeout(timer.current);
      timer.current = setTimeout(() => M(""), 3000);
    });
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
    });
    api.on("findFocus", () => {
      requestAnimationFrame(() => {
        find.current?.focus();
        find.current?.select();
      });
    });
    api.on("found", F);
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
    folderEdit: edit?.from ? "管理文件夹" : "新建文件夹",
    edit: edit?.id ? "编辑书签" : "添加书签",
    history: "历史记录",
    bookmarks: "书签管理",
    downloads: "下载内容",
  }[s.panel];
  const match = (b) =>
    [b.title, b.url, b.folder, b.name]
      .join(" ")
      .toLowerCase()
      .includes(filter.trim().toLowerCase()) &&
    (!group || b.folder === group);
  const entries = (lib[s.panel] || []).filter(match);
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
    a?.ip,
    a?.network,
    rating,
    measured && "HTTPS 中位数 " + a.latency + " ms",
    a?.time && new Date(a.time).toLocaleString("zh-CN"),
    "点击查看出口详情",
  ]
    .filter(Boolean)
    .join(" · ");
  const totalDownloads = lib.downloads.filter((d) => d.active).length;
  return (
    <div className="browser">
      <div className="bar row">
        <b style={{ color: colors[s.color] }}>{s.name}</b>
        <div className="tabstrip row">
          {s.tabs.map((t) => (
            <div
              className={
                "row tab " +
                (t === current ? "chosen" : "") +
                (t.pinned ? " pinned" : "")
              }
              key={t.id}
              title={t.title}
              onClick={() => act("select", t.id)}
              onAuxClick={(e) => {
                if (e.button === 1) act("close", t.id);
              }}
              onContextMenu={() => act("tabMenu", t.id)}
            >
              {t.muted ? <VolumeX /> : t.pinned ? <Pin /> : <Globe2 />}
              <span>{t.title}</span>
              <button
                title="关闭标签页"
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
            title={keyHint(saved ? "编辑书签 ⌘D" : "添加书签 ⌘D")}
            className={saved ? "star saved" : "star"}
            onClick={() => act("star")}
          >
            <Star />
          </button>
        </div>
        {cmd("history", History, keyHint("历史记录 ⌘Y"))}
        <button
          className="icon downloadIcon"
          title={keyHint("下载内容 ⇧⌘J")}
          onClick={() => act("downloads")}
        >
          <Download />
          {totalDownloads > 0 && <small>{totalDownloads}</small>}
        </button>
        {cmd("extensions", Puzzle, "扩展与脚本")}
        {cmd("inspect", ShieldCheck, "查看环境参数")}
        <div className="browserRoute">
          <button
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
        <button title="查看出口网络信息" onClick={() => act("ip")}>
          <Globe2 />
          <span>{a?.ip && !a?.mismatch && !a?.error ? a.ip : "IP 待检测"}</span>
        </button>
        <span title="此环境的网页定位设置">
          <MapPin />
          {s.follow?.gps && s.follow.resolving
            ? "GPS 匹配中"
            : s.gps
              ? (s.follow?.gps ? "GPS ≈ " : "GPS ") +
                s.gps.lat.toFixed(s.follow?.gps ? 2 : 4) +
                ", " +
                s.gps.lon.toFixed(s.follow?.gps ? 2 : 4)
              : "GPS 已关闭"}
        </span>
        {s.follow && (
          <button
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
                <button onClick={() => act("importMarks")}>导入书签</button>
              </span>
            )}
            {folders.map((f) => (
              <button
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
      {current?.loading && <div className="progress" />}
      {(message || current?.error) && (
        <div className="browserNotice" onClick={() => M("")}>
          {message || current.error}
        </div>
      )}
      {s.panel && (
        <div
          className="shelf"
          style={{ top: 119 + (lib.bar ? 34 : 0) + (s.finding ? 40 : 0) }}
        >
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
              <button className="primary" onClick={() => act("manager")}>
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
                {edit.from && <small>移除文件夹时保留书签并移至书签栏。</small>}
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
                        ? "运行前会显示目标网站，请只使用可信脚本。"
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
                ) : (
                  <>
                    <small>{entries.length} 条记录</small>
                    {s.panel === "history" ? (
                      <button onClick={() => act("clearHistory")}>
                        清除历史记录
                      </button>
                    ) : (
                      <button onClick={() => act("clearDownloads")}>
                        清除已结束的记录
                      </button>
                    )}
                  </>
                )}
              </div>
              {s.panel === "bookmarks" && (
                <>
                  <div className="row markActions">
                    <button onClick={() => act("newMark", group)}>
                      <Plus />
                      新建书签
                    </button>
                    <button onClick={() => act("newFolder")}>
                      <FolderPlus />
                      新建文件夹
                    </button>
                    <button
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
                        onClick={() =>
                          pick(
                            selection.length === entries.length
                              ? []
                              : entries.map((b) => b.id),
                          )
                        }
                      >
                        {selection.length ? "已选 " + selection.length : "全选"}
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
                        disabled={!selection.length}
                        onClick={() =>
                          act("batchMarks", { ids: selection, remove: true })
                        }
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
                      : "暂无" + name.replace("管理", "")}
                  </p>
                )}
                {entries.slice(0, limit).map((b) =>
                  s.panel === "downloads" ? (
                    <div className="libraryRow row" key={b.id}>
                      <div className="clip">
                        <b title={b.name}>{b.name}</b>
                        <small>
                          {b.state} · {date(b.time)}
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
                              title="在访达中显示"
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
                        className="clip"
                        title={b.url}
                        onClick={(e) =>
                          s.panel === "bookmarks" ? visit(e, b) : open(e, b.url)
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
                            : new URL(b.url).hostname}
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
                  <button onClick={() => more(limit + 80)}>加载更多</button>
                )}
              </div>
              {s.panel === "history" && (
                <small>仅保留本环境最近 5,000 条访问记录</small>
              )}
            </>
          )}
        </div>
      )}
    </div>
  );
}
createRoot(document.querySelector("#root")!).render(
  location.pathname.endsWith("browser.html") ? <Browser /> : <App />,
);
