import { Update, useUpdater } from "./Update";
import { Fingerprints } from "./Fingerprints";
import { Addons } from "./Addons";
import { Tasks } from "./Tasks";
import { BrowserShell } from "./BrowserShell";
import {
  ZONES,
  LANGUAGES,
  SCREENS,
  defaultFingerprint,
  generateCoherentFingerprint,
  safeHost,
} from "./fingerprintPresets";
import React, { useEffect, useState, useRef, useMemo } from "react";
import { ProxyPicker, proxyCatalog } from "./ProxyPicker";
import { createRoot } from "react-dom/client";
import {
  Info,
  Puzzle,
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
  EllipsisVertical,
  Upload,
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
  Shuffle,
  Eraser,
  Tags,
  AlertTriangle,
  LayoutDashboard,
  Sparkles,
  CheckCircle2,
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
  "#5d55e0",
  "#0d9488",
  "#d97706",
  "#db2777",
  "#2563eb",
  "#8b5cf6",
];
const colorNames = ["靛蓝", "青绿", "琥珀", "玫红", "钴蓝", "紫罗兰"];

function Btn({ icon: I, title, onClick, disabled = false, className = "" }: any) {
  return (
    <button
      type="button"
      className={"icon " + className}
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
      <span title="Chromier 主进程及子进程的常驻内存合计，每 5 秒更新。">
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
const langNames =
  typeof Intl.DisplayNames === "function"
    ? new Intl.DisplayNames(["zh-CN"], { type: "language" })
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

function RouteInfo({
  node,
  profile,
  status,
  disabled,
  test,
  details,
  sharedCount,
  privacyMask,
}: any) {
  const a = node?.audit;
  const label = !node ? "节点失效" : node.id === directId ? "直连" : node.name;
  const where = locationOf(a);
  const title = [
    label,
    where,
    a?.network,
    a?.error,
    sharedCount > 1 ? `注意：共 ${sharedCount} 个环境共用此代理节点` : "",
    a?.time && new Date(a.time).toLocaleString("zh-CN"),
  ]
    .filter(Boolean)
    .join(" · ");
  return (
    <div className="routeInfo">
      <button
        type="button"
        className="routeDetail"
        disabled={!a}
        onClick={details}
        title={title}
      >
        <span className="routePlace">
          <MapPin />
          <span>
            {status ||
              (privacyMask && a?.ip
                ? label
                : (!profile.proxy && where ? "直连 · " : "") +
                  (where || label))}
          </span>
        </span>
        {sharedCount > 1 && (
          <span
            className="sharedWarn"
            title={`风险提示：当前有 ${sharedCount} 个环境共用该代理节点，同 IP 可能触发平台关联`}
          >
            <AlertTriangle />
            {sharedCount}
          </span>
        )}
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
        type="button"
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
  ["cpu", "隐藏 CPU 逻辑核数"],
  ["ram", "隐藏设备内存估值"],
  ["gpu", "完全禁用 WebGL / WebGPU"],
];
const hardwareHint =
  "严格隐藏模式会移除对应属性并限制后台 Worker。日常账号多开更推荐使用下方「拟真确定性指纹伪装」，既防关联又不破坏现代站点兼容。";
const hardwareAll = { cpu: true, ram: true, gpu: true };

function HardwareCard({ value = {}, change }: any) {
  const all = hardwareFields.every(([k]) => value[k]);
  return (
    <div className="followCard hardwareCard">
      <div className="row">
        <ShieldCheck />
        <b>严格硬件隐藏（可选）</b>
        <button
          type="button"
          onClick={() => change("hardware", all ? {} : hardwareAll)}
        >
          {all ? "恢复默认" : "全部隐藏"}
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
    <div
      className="shade"
      role="dialog"
      aria-modal="true"
      onClick={(e) => {
        if (e.target === e.currentTarget) close();
      }}
    >
      <form
        className="followDialog"
        onSubmit={(e) => {
          e.preventDefault();
          if (!targets.length || busy || !Object.keys(patch).length) return;
          save({ ids: targets.map((p) => p.id), patch, convert: include });
        }}
      >
        <div className="row top">
          <h2>{hardware ? "批量设置硬件隐藏" : "批量跟随出口 IP"}</h2>
          <Btn title="关闭" icon={X} onClick={close} />
        </div>
        <p>{hardware ? hardwareHint : followHint}</p>
        <div className="row followActions">
          <button
            type="button"
            onClick={() => update(hardware ? hardwareAll : followAll)}
          >
            <Icon />
            {hardware ? "全部隐藏" : "全部跟随"}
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
  usageMap,
  close,
  save,
  busy,
}: any) {
  const [changes, setChanges] = useState<Record<string, string>>({});
  const [patch, setPatch] = useState<Record<string, string>>({});
  const [all, applyAll] = useState("@keep");
  const [sourceFeed, setSourceFeed] = useState("");
  const [unusedOnly, setUnusedOnly] = useState(true);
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

  // 一对一独立轮询分配不同代理（防多账号同 IP 关联）
  const distributeOneToOne = () => {
    const pool = feeds
      .filter((f) => !sourceFeed || f.id === sourceFeed)
      .flatMap((f) => f.nodes)
      .filter((n) => !unusedOnly || !(usageMap?.get(n.id)?.length));
    if (!pool.length) return;
    // 优先按纯净度评分高到低排列
    const sorted = [...pool].sort(
      (a, b) => (b.audit?.score ?? -1) - (a.audit?.score ?? -1),
    );
    const next: Record<string, string> = {};
    items.forEach((p, idx) => {
      next[p.id] = sorted[idx % sorted.length].id;
    });
    applyAll("@custom");
    setChanges(next);
  };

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
    <div
      className="shade"
      role="dialog"
      aria-modal="true"
      onClick={(e) => {
        if (e.target === e.currentTarget) close();
      }}
    >
      <form
        className="proxyDialog"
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
            <p>仅列出未启动的空间。支持一对一分配独立节点（防关联）或统一指定。</p>
            {!!feeds.length && (
              <div className="followCard oneToOneCard">
                <div className="row">
                  <Shuffle />
                  <b>一对一自动分配不同代理</b>
                  <button type="button" onClick={distributeOneToOne}>
                    立即分配
                  </button>
                </div>
                <div className="row oneToOneControls">
                  <select
                    aria-label="选择代理来源"
                    value={sourceFeed}
                    onChange={(e) => setSourceFeed(e.target.value)}
                  >
                    <option value="">所有代理来源</option>
                    {feeds.map((f) => (
                      <option key={f.id} value={f.id}>
                        {f.name} ({f.nodes.length})
                      </option>
                    ))}
                  </select>
                  <label className="row inlineCheck">
                    <input
                      type="checkbox"
                      checked={unusedOnly}
                      onChange={(e) => setUnusedOnly(e.target.checked)}
                    />
                    仅选未绑定节点
                  </label>
                </div>
              </div>
            )}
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

function BatchGroupDialog({ items, groups, close, save, busy }: any) {
  const [group, setGroup] = useState("");
  const [applyGroup, setApplyGroup] = useState(true);
  const [tagsText, setTagsText] = useState("");
  return (
    <div
      className="shade"
      role="dialog"
      aria-modal="true"
      onClick={(e) => {
        if (e.target === e.currentTarget) close();
      }}
    >
      <form
        className="followDialog"
        onSubmit={(e) => {
          e.preventDefault();
          const payload: any = { ids: items.map((p) => p.id) };
          if (applyGroup) payload.group = group.trim();
          const addTags = tagsText
            .split(/[,，\s]+/)
            .map((s) => s.trim())
            .filter(Boolean);
          if (addTags.length) payload.addTags = addTags;
          if (!applyGroup && !addTags.length) return;
          save(payload);
        }}
      >
        <div className="row top">
          <h2>批量分组与打标签 · {items.length}</h2>
          <Btn title="关闭" icon={X} onClick={close} />
        </div>
        <label className="row inlineCheck">
          <input
            type="checkbox"
            checked={applyGroup}
            onChange={(e) => setApplyGroup(e.target.checked)}
          />
          修改所属分组（留空表示移出分组）
        </label>
        {applyGroup && (
          <label>
            目标分组
            <input
              list="batch-groups-list"
              placeholder="输入新分组名或选择已有分组"
              value={group}
              onChange={(e) => setGroup(e.target.value)}
            />
            <datalist id="batch-groups-list">
              {groups.map((g) => (
                <option key={g} value={g} />
              ))}
            </datalist>
          </label>
        )}
        <label>
          追加标签（空格或逗号分隔）
          <input
            placeholder="例如：主号 跨境 美区"
            value={tagsText}
            onChange={(e) => setTagsText(e.target.value)}
          />
        </label>
        <div className="row end">
          <button type="button" onClick={close}>
            取消
          </button>
          <button
            className="primary"
            disabled={busy || (!applyGroup && !tagsText.trim())}
          >
            应用到 {items.length} 个环境
          </button>
        </div>
      </form>
    </div>
  );
}

function App() {
  const [preferences, editPreferences] = useState<any>(null);
  const [editor, editProxies] = useState<any>(null);
  const [groupDialog, setGroupDialog] = useState<any>(null);
  const [metaEdit, setMetaEdit] = useState<any>(null);
  const [cloneTarget, setCloneTarget] = useState<any>(null);
  const [multi, setMulti] = useState(false);
  const [hideBatch, dismiss] = useState(false);

  const [layout, layoutSet] = useState(
    localStorage.getItem("layout") || "tiles",
  );
  const [theme, themeSet] = useState(localStorage.getItem("theme") || "system");
  const [narrow, narrowSet] = useState(
    localStorage.getItem("space-nav") === "closed",
  );
  const [privacyMask, setPrivacyMask] = useState(
    localStorage.getItem("chromier-privacy-mask") === "1",
  );
  const [embedPreview, setEmbedPreview] = useState(
    localStorage.getItem("embed-preview") !== "0",
  );
  const [sortBy, setSortBy] = useState(
    localStorage.getItem("profile-sort") || "default",
  );
  const [engineFilter, setEngineFilter] = useState("all");
  const [proxyFilter, setProxyFilter] = useState("all");
  const [feedSort, setFeedSort] = useState<"default" | "score" | "delay">(
    "default",
  );
  const [maskFeedInput, setMaskFeedInput] = useState(false);
  const [formErr, setFormErr] = useState("");
  const [toast, setToast] = useState<{
    text: string;
    type: "error" | "success" | "info";
  } | null>(null);
  const toastTimer = useRef<any>(null);

  const [fpSelection, chooseFp] = useState<string[]>([]);
  const [jobCount, setJobCount] = useState(0);
  const [windowStats, statsSet] = useState<any>({});
  const [mode, modeSet] = useState("all");
  const [marked, mark] = useState<string[]>([]);
  const [action, setAction] = useState<any>(null);
  const searchBox = useRef<HTMLInputElement>(null);

  const notify = (
    text: string,
    type: "error" | "success" | "info" = "error",
  ) => {
    clearTimeout(toastTimer.current);
    if (!text) {
      setToast(null);
      return;
    }
    setToast({ text, type });
    toastTimer.current = setTimeout(
      () => setToast(null),
      type === "error" ? 6000 : 3200,
    );
  };
  const error = (msg: string) => notify(msg, "error");

  function ask(
    message: string,
    fn: () => any,
    opts?: { danger?: boolean; confirmText?: string; title?: string },
  ) {
    setAction({
      message,
      fn,
      danger: !!opts?.danger,
      confirmText: opts?.confirmText || "确认",
      title: opts?.title || "确认操作",
    });
  }

  useEffect(() => {
    localStorage.setItem("theme", theme);
    localStorage.setItem("space-nav", narrow ? "closed" : "open");
    localStorage.setItem("layout", layout);
    localStorage.setItem("chromier-privacy-mask", privacyMask ? "1" : "0");
    localStorage.setItem("embed-preview", embedPreview ? "1" : "0");
    localStorage.setItem("profile-sort", sortBy);
  }, [theme, layout, narrow, privacyMask, embedPreview, sortBy]);

  const [data, set] = useState<any>(),
    [detail, selectNode] = useState(""),
    [picks, pick] = useState<string[]>([]),
    [page, go] = useState("profiles"),
    [q, query] = useState(""),
    [edit, E] = useState<any>(),
    [feed, F] = useState<any>(),
    [busy, B] = useState(false),
    [pendingIds, setPendingIds] = useState<Record<string, boolean>>({}),
    [filter, G] = useState(""),
    [lat, L] = useState<any>({}),
    [open, O] = useState<any>({});

  async function call(op, a?) {
    const r = await api.call(op, a);
    if (r.error) throw Error(r.error);
    return r.data;
  }

  async function run(fn, successMsg?: string) {
    B(true);
    try {
      const res = await fn();
      if (successMsg) notify(successMsg, "success");
      return res;
    } catch (e) {
      error(e.message);
    } finally {
      B(false);
    }
  }

  async function runForProfile(id: string, fn: () => Promise<any>, successMsg?: string) {
    setPendingIds((prev) => ({ ...prev, [id]: true }));
    try {
      await fn();
      if (successMsg) notify(successMsg, "success");
    } catch (e) {
      error(e.message);
    } finally {
      setPendingIds((prev) => {
        const next = { ...prev };
        delete next[id];
        return next;
      });
    }
  }

  const updater = useUpdater(api, call);
  const about = useRef<HTMLDialogElement>(null);
  const [linkError, setLinkError] = useState("");
  function showAbout() {
    setLinkError("");
    about.current?.showModal();
  }

  const [tools, setTools] = useState(true);
  const [nativePreview, enableNative] = useState(
    localStorage.getItem("chrome-preview") === "1",
  );
  const [previews, setPreviews] = useState<
    Record<string, { image: string; native: boolean }>
  >({});
  const allowed = useRef(new Map<string, boolean>());
  const previewKey = JSON.stringify(
    page === "profiles" && layout === "tiles" && !privacyMask
      ? (data?.profiles || [])
          .filter(
            (p) =>
              data.active.includes(p.id) &&
              ((p.engine === "embedded" && embedPreview) ||
                (p.engine === "chrome" && nativePreview)),
          )
          .map((p) => [p.id, p.engine === "chrome"])
      : [],
  );

  useEffect(() => {
    const offStats = api.on("windowStats", statsSet);
    const offPreview = api.on("preview", (item) => {
      if (allowed.current.get(item.id) === item.native)
        setPreviews((prev) => ({ ...prev, [item.id]: item }));
    });
    return () => {
      offStats?.();
      offPreview?.();
    };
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
        }, "已开启本机 Chrome 窗口预览"),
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
      const state = await call("state");
      if (request.current === n) set(state);
    } catch (e) {
      error(e.message);
    }
  };

  const createRef = useRef<() => void>(() => {});

  useEffect(() => {
    load();
    const offs = [
      api.on("changed", load),
      api.on("warning", (msg) => notify(msg, "error")),
      api.on("about", showAbout),
      api.on("extensions", () => navigate("addons")),
    ];
    const onKeyDown = (e: KeyboardEvent) => {
      if (about.current?.open) return;
      const mod = isWin ? e.ctrlKey : e.metaKey;
      const k = e.key.toLowerCase();
      if (mod && k === "k") {
        e.preventDefault();
        searchSpaces();
      } else if (mod && k === "b") {
        e.preventDefault();
        narrowSet((v) => !v);
      } else if (mod && k === "n") {
        e.preventDefault();
        createRef.current();
      } else if (e.key === "Escape") {
        if (document.querySelector(".shade")) {
          editProxies(null);
          editPreferences(null);
          setGroupDialog(null);
          setMetaEdit(null);
          setCloneTarget(null);
          setAction(null);
          selectNode("");
          E(null);
          F(null);
          setFormErr("");
        } else if (document.activeElement === searchBox.current && q) {
          query("");
        } else {
          setMulti(false);
          mark([]);
        }
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      for (const off of offs) if (typeof off === "function") off();
    };
  }, [q]);

  const usageMap = useMemo(() => {
    const map = new Map<string, string[]>();
    for (const p of data?.profiles || []) {
      if (p.proxy) {
        const arr = map.get(p.proxy) || [];
        arr.push(p.name);
        map.set(p.proxy, arr);
      }
    }
    return map;
  }, [data?.profiles]);

  const choosing = !!(edit || editor?.profiles);
  const catalog = useMemo(
    () =>
      choosing && data
        ? proxyCatalog(
            data.feeds,
            data.directAudit,
            lat,
            data.batch?.states || {},
            locationOf,
            usageMap,
          )
        : null,
    [choosing, data, lat, usageMap],
  );

  if (!data)
    return (
      <div className={"shell theme-" + theme}>
        <div className="empty" style={{ width: "100%" }}>
          {toast?.text || "正在打开工作区…"}
        </div>
      </div>
    );

  const { profiles, active, feeds } = data,
    nodes = feeds.flatMap((f) => f.nodes);
  const groups = [
    ...new Set<string>(profiles.map((p) => p.group).filter(Boolean)),
  ];
  const ungroupedCount = profiles.filter((p) => !p.group).length;
  const match = (...s) => s.join(" ").toLowerCase().includes(q.toLowerCase());
  const task = data.batch,
    scanning = task?.running;

  const matches = (f, n) =>
    match(
      n.name,
      n.type,
      n.host || "",
      f.name,
      n.audit?.network || "",
      n.audit?.ip || "",
      n.audit?.country || "",
      (usageMap.get(n.id) || []).join(" "),
    );
  const visible = feeds.flatMap((f) => f.nodes.filter((n) => matches(f, n)));
  const chosen = visible.filter((n) => picks.includes(n.id));
  const targets = picks.length ? chosen : visible;
  const retry = targets.filter((n) => n.audit && n.audit.score == null);
  const isNodeFailed = (n: any) =>
    Boolean(n.audit?.error) ||
    n.audit?.tcpMs === -1 ||
    lat[n.id] === "超时";
  const failedNodes = visible.filter(isNodeFailed);
  const removableFailed = failedNodes.filter(
    (n) => !(usageMap.get(n.id)?.length),
  );
  const nodeDelayValue = (n: any) => {
    if (Number.isFinite(n.audit?.latency)) return n.audit.latency;
    const raw = lat[n.id];
    if (raw && /^\d+ ms$/.test(raw)) return Number.parseInt(raw, 10);
    if (Number.isFinite(n.audit?.tcpMs) && n.audit.tcpMs >= 0)
      return n.audit.tcpMs;
    return 999999;
  };
  const nodeTcpLabel = (n: any) => {
    if (lat[n.id]) return lat[n.id];
    if (typeof n.audit?.tcpMs === "number")
      return n.audit.tcpMs < 0 ? "超时" : n.audit.tcpMs + " ms";
    return "TCP 测速";
  };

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

  const filtered = profiles.filter((p) => {
    if (filter === "__ungrouped__" && p.group) return false;
    if (filter && filter !== "__ungrouped__" && filter !== p.group) return false;
    if (engineFilter !== "all" && p.engine !== engineFilter) return false;
    if (proxyFilter === "proxy" && !p.proxy) return false;
    if (proxyFilter === "direct" && p.proxy) return false;
    if (proxyFilter === "broken" && (!p.proxy || byId.has(p.proxy))) return false;
    return match(
      p.name,
      p.group,
      (p.tags || []).join(" "),
      p.note,
      p.home,
      route(p)?.name,
      locationOf(route(p)?.audit),
    );
  });

  const isVisible = (p) =>
    mode === "all" ||
    (mode === "live" ? active.includes(p.id) : !active.includes(p.id));

  const list = [...filtered.filter(isVisible)].sort((a, b) => {
    if (sortBy === "running") {
      const diff =
        Number(active.includes(b.id)) - Number(active.includes(a.id));
      if (diff !== 0) return diff;
    }
    if (sortBy === "name") return a.name.localeCompare(b.name, "zh-CN");
    if (sortBy === "score")
      return (
        (route(b)?.audit?.score ?? -1) - (route(a)?.audit?.score ?? -1)
      );
    if (sortBy === "latency")
      return (
        (route(a)?.audit?.latency ?? 999999) -
        (route(b)?.audit?.latency ?? 999999)
      );
    return 0;
  });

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
      else
        notify(
          op === "open"
            ? `已启动 ${rows.length} 个环境`
            : `已关闭 ${rows.length} 个环境`,
          "success",
        );
    });

  // 默认优先创建内嵌 Chromium（具备完整指纹防护、代理隔离与工具栏）
  const create = () => {
    setFormErr("");
    E({
      name: "",
      note: "",
      group: filter && filter !== "__ungrouped__" ? filter : "",
      tags: [],
      tagsText: "",
      engine: data.engineAvailable ? "embedded" : "chrome",
      home: "",
      color: profiles.length % 6,
      lang: "zh-CN",
      zone: "",
      proxy: "",
      fingerprint: generateCoherentFingerprint(),
    });
  };
  createRef.current = create;

  const openEditProfile = (p) => {
    setFormErr("");
    E({
      ...p,
      tagsText: (p.tags || []).join(" "),
      fingerprint: { ...defaultFingerprint(), ...(p.fingerprint || {}) },
    });
  };

  function navigate(next) {
    go(next);
    modeSet("all");
    setEngineFilter("all");
    setProxyFilter("all");
    query("");
    G("");
    setMulti(false);
    mark([]);
  }

  const showTools = page === "feeds" || tools;
  const shut = (p) =>
    ask("关闭「" + p.name + "」的所有浏览窗口？请先保存工作。", () =>
      runForProfile(p.id, () => call("close", p.id), "已关闭 " + p.name),
    );

  const change = (k, v) => E({ ...edit, [k]: v });
  const changeFp = (k, v) =>
    E({ ...edit, fingerprint: { ...(edit.fingerprint || defaultFingerprint()), [k]: v } });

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
      type="button"
      title={name}
      className={page === k && !filter ? "selected" : ""}
      onClick={() => navigate(k)}
    >
      <Icon />
      <span>{name}</span>
      {count != null && <small>{count}</small>}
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
    setFormErr("");
    setMaskFeedInput(false);
  };

  const submit = async (local) => {
    setFormErr("");
    try {
      if (edit) {
        if (!edit.name.trim()) throw Error("请填写环境名称");
        if (edit.zone) {
          try {
            new Intl.DateTimeFormat("zh-CN", { timeZone: edit.zone });
          } catch {
            throw Error("时区标识无效");
          }
        }
        const homeTrim = (edit.home || "").trim();
        if (homeTrim && homeTrim.includes("://")) {
          const u = new URL(homeTrim);
          if (!["http:", "https:"].includes(u.protocol))
            throw Error("启动网址仅支持 HTTP 或 HTTPS 协议");
          if (u.username || u.password)
            throw Error("启动网址不允许包含账号或密码凭据");
        }
        const parsedTags = String(edit.tagsText ?? (edit.tags || []).join(" "))
          .split(/[,，\s]+/)
          .map((s) => s.trim())
          .filter(Boolean);
        let payload: any = { ...edit, tags: parsedTags };
        delete payload.tagsText;
        if (
          edit.follow?.gps &&
          edit.gps &&
          (edit.gps.lat === "" || edit.gps.lon === "")
        )
          payload.gps = null;
        if (edit.engine === "embedded" && payload.gps) {
          if (
            ["lat", "lon"].some(
              (k) =>
                String(edit.gps[k] ?? "").trim() === "" ||
                !Number.isFinite(Number(edit.gps[k])),
            )
          )
            throw Error("请填写合法的经纬度数值");
          payload.gps = {
            lat: Number(edit.gps.lat),
            lon: Number(edit.gps.lon),
          };
        }
        if (await call("profile", payload)) {
          const isNew = !edit.id;
          quit();
          notify(isNew ? "已新建环境" : "环境设置已保存", "success");
        }
      } else if (feed) {
        if (await call("feed", { ...feed, local })) {
          quit();
          notify("代理节点导入成功", "success");
        }
      }
    } catch (e) {
      setFormErr(e.message);
    }
  };

  const activeEmbeddedCount = profiles.filter(
    (p) => active.includes(p.id) && p.engine === "embedded",
  ).length;

  return (
    <div className={"shell " + (narrow ? "compact" : "") + " theme-" + theme}>
      <aside>
        <div className="brand" data-tauri-drag-region="">
          <img src="mark.png" alt="Chromier" />
          <span>Chromier</span>
        </div>
        {menu("profiles", "浏览器环境", Layers, profiles.length)}
        {menu("feeds", "代理与订阅", Network, nodes.length)}
        {menu("tasks", "批量任务", ListChecks, jobCount)}
        {menu("addons", "扩展管理", Puzzle, null)}
        {menu("privacy", "指纹检测中心", Fingerprint, null)}
                <div className="groups">
                  {groups.length > 0 && <label>分组</label>}
                  {groups.map((g) => (
                    <button
                      type="button"
                      key={g}
                      className={filter === g ? "selected" : ""}
                      onClick={() => {
                        go("profiles");
                        G(filter === g ? "" : g);
                        modeSet("all");
                      }}
                    >
                      <Folder />
                      <span>{g}</span>
                      <small>{profiles.filter((p) => p.group === g).length}</small>
                    </button>
                  ))}
                  {groups.length > 0 && ungroupedCount > 0 && (
                    <button
                      type="button"
                      className={filter === "__ungrouped__" ? "selected" : ""}
                      onClick={() => {
                        go("profiles");
                        G(filter === "__ungrouped__" ? "" : "__ungrouped__");
                        modeSet("all");
                      }}
                    >
                      <Folder />
                      <span>未分组</span>
                      <small>{ungroupedCount}</small>
                    </button>
                  )}
                </div>
        {!!active.length && (
          <div className="running">
            <label>正在运行 ({active.length})</label>
            {profiles
              .filter((p) => active.includes(p.id))
              .map((p) => (
                <button
                  type="button"
                  key={p.id}
                  title={"切换到 " + p.name}
                  onClick={() => runForProfile(p.id, () => call("focus", p.id))}
                >
                  <i style={{ background: colors[p.color] }} />
                  <span>{p.name}</span>
                  <ArrowUpRight />
                </button>
              ))}
          </div>
        )}
        <footer>
          <button type="button" className="aboutLink" onClick={showAbout}>
            <Info />
            {updater.latest ? "有新版本 · " + updater.latest : "关于与备份"}
          </button>
          <div className="themeRow" role="group" aria-label="界面主题">
            {[
              [Monitor, "system", "跟随系统"],
              [Sun, "light", "浅色"],
              [Moon, "dark", "深色"],
            ].map(([Icon, key, label]: any) => (
              <button
                type="button"
                key={key}
                title={label}
                aria-label={label}
                aria-pressed={theme === key}
                className={theme === key ? "picked" : ""}
                onClick={() => themeSet(key)}
              >
                <Icon />
              </button>
            ))}
          </div>
          <div>
            <span className="light" />
            本地加密工作区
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
                  icon={Plus}
                  title={keyHint("新建环境 ⌘N")}
                  onClick={create}
                />
                {narrow && (
                  <>
                    <Btn
                      icon={Network}
                      title="代理与订阅"
                      onClick={() => navigate("feeds")}
                    />
                    <Btn
                      title="批量任务"
                      icon={ListChecks}
                      onClick={() => navigate("tasks")}
                    />
                    <Btn
                      icon={Puzzle}
                      title="扩展管理"
                      onClick={() => navigate("addons")}
                    />
                    <Btn
                      icon={Fingerprint}
                      title="指纹检测中心"
                      onClick={() => navigate("privacy")}
                    />
                  </>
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
                ? (filter === "__ungrouped__"
                    ? "未分组 · "
                    : filter
                      ? filter + " · "
                      : "") +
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
                    ? "批量任务"
                    : page === "privacy"
                      ? "指纹检测中心"
                      : "代理与订阅"}
            </span>
            <Usage />
          </div>
          <div className="row chromeTools">
            {page === "profiles" && (
              <>
                {activeEmbeddedCount >= 2 && (
                  <Btn
                    icon={LayoutDashboard}
                    title="一键平铺排列所有运行中的内嵌窗口"
                    onClick={() =>
                      run(
                        () =>
                          call("tileWindows", {
                            width: window.screen.availWidth,
                            height: window.screen.availHeight,
                            x: (window.screen as any).availLeft || 0,
                            y: (window.screen as any).availTop || 28,
                          }),
                        "已自动平铺排列窗口",
                      )
                    }
                  />
                )}
                <button
                  type="button"
                  className={"batchToggle " + (privacyMask ? "on" : "")}
                  title={
                    privacyMask
                      ? "关闭防窥模式（恢复预览与 IP 展示）"
                      : "开启全局防窥模式（隐藏窗口缩略图与敏感 IP）"
                  }
                  aria-pressed={privacyMask}
                  onClick={() => setPrivacyMask((v) => !v)}
                >
                  {privacyMask ? <EyeOff /> : <Eye />}
                  <span>{privacyMask ? "防窥中" : "防窥"}</span>
                </button>
                <button
                  type="button"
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
                  type="button"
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
                {(filter ||
                  mode !== "all" ||
                  q ||
                  engineFilter !== "all" ||
                  proxyFilter !== "all") && (
                  <Btn
                    icon={X}
                    title="重置所有筛选"
                    onClick={() => navigate("profiles")}
                  />
                )}
                <Btn
                  icon={SlidersHorizontal}
                  title={tools ? "收起筛选栏" : "展开筛选与工具栏"}
                  onClick={() => setTools(!tools)}
                />
              </>
            )}
            <button
              type="button"
              className={"liveCount " + (mode === "live" ? "on" : "")}
              aria-pressed={mode === "live"}
              title={
                active.length
                  ? mode === "live"
                    ? "显示全部空间"
                    : "仅看运行中的空间"
                  : "当前无运行空间"
              }
              onClick={() => {
                go("profiles");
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
            edit={openEditProfile}
          />
          {page === "addons" && <Addons data={data} call={call} ask={ask} />}
          <Tasks
            visible={page === "tasks"}
            profiles={profiles}
            active={active}
            call={call}
            count={setJobCount}
            notify={notify}
          />
          {page === "feeds" && (
            <div className="row top">
              <div>
                <h1>代理与订阅</h1>
                <p>
                  {feeds.length} 个来源，{nodes.length} 个节点（已绑定{" "}
                  {usageMap.size} 个）
                </p>
              </div>
              <button
                type="button"
                className="primary"
                onClick={() => {
                  setFormErr("");
                  F({ name: "", input: "" });
                }}
              >
                <Plus />
                添加订阅或节点
              </button>
            </div>
          )}
          {page !== "addons" &&
            page !== "privacy" &&
            page !== "tasks" &&
            showTools && (
              <div className="filters">
                {page === "profiles" && (
                  <div className="seg" role="group" aria-label="运行状态筛选">
                    {[
                      ["all", "全部"],
                      ["live", "运行中"],
                      ["off", "未运行"],
                    ].map(([key, title]) => (
                      <button
                        type="button"
                        aria-pressed={mode === key}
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
                        ? "搜索名称、分组、标签、备注或代理"
                        : "搜索节点、协议、域名、出口 IP 或绑定环境"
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
                  <>
                    <select
                      className="filterSelect"
                      aria-label="按内核筛选"
                      value={engineFilter}
                      onChange={(e) => setEngineFilter(e.target.value)}
                    >
                      <option value="all">全部内核</option>
                      <option value="embedded">内嵌 Chromium</option>
                      <option value="chrome">本机 Chrome</option>
                    </select>
                    <select
                      className="filterSelect"
                      aria-label="按代理状态筛选"
                      value={proxyFilter}
                      onChange={(e) => setProxyFilter(e.target.value)}
                    >
                      <option value="all">全部网络</option>
                      <option value="proxy">已绑代理</option>
                      <option value="direct">直连</option>
                      <option value="broken">节点失效</option>
                    </select>
                    <select
                      className="filterSelect"
                      aria-label="排序方式"
                      value={sortBy}
                      onChange={(e) => setSortBy(e.target.value)}
                    >
                      <option value="default">默认排序</option>
                      <option value="running">运行中优先</option>
                      <option value="name">按名称 A-Z</option>
                      <option value="score">按纯净度降序</option>
                      <option value="latency">按延迟升序</option>
                    </select>
                    <div className="seg viewSwitch" role="group" aria-label="视图切换">
                      {[
                        [LayoutGrid, "tiles", "卡片视图"],
                        [List, "rows", "列表视图"],
                      ].map(([Icon, key, title]: any) => (
                        <button
                          type="button"
                          key={key}
                          title={title}
                          aria-label={title}
                          aria-pressed={layout === key}
                          className={layout === key ? "picked" : ""}
                          onClick={() => layoutSet(key)}
                        >
                          <Icon />
                        </button>
                      ))}
                    </div>
                    <div className="row chromeTools">
                      <button
                        type="button"
                        className={"previewSwitch " + (embedPreview ? "on" : "")}
                        title={
                          embedPreview
                            ? "关闭内嵌窗口实时缩略图"
                            : "开启内嵌窗口实时缩略图"
                        }
                        aria-pressed={embedPreview}
                        onClick={() => setEmbedPreview((v) => !v)}
                      >
                        {embedPreview ? <Eye /> : <EyeOff />}内嵌预览
                      </button>
                      {!isWin && (
                        <button
                          type="button"
                          className={
                            "previewSwitch " + (nativePreview ? "on" : "")
                          }
                          title={
                            nativePreview
                              ? "关闭 Chrome 窗口预览"
                              : "开启 Chrome 窗口预览"
                          }
                          aria-pressed={nativePreview}
                          onClick={toggleNative}
                        >
                          {nativePreview ? <Eye /> : <EyeOff />}Chrome 预览
                        </button>
                      )}
                      {active.length > 0 && (
                        <button
                          type="button"
                          className="dangerGhost"
                          title="关闭所有正在运行的浏览器窗口"
                          onClick={() =>
                            ask(
                              `确认关闭全部 ${active.length} 个正在运行的浏览器环境？请先保存未提交工作。`,
                              () => run(() => call("closeAll"), "已发出全部关闭指令"),
                              { danger: true, confirmText: "全部关闭" },
                            )
                          }
                        >
                          <Square size={13} />
                          全部关闭
                        </button>
                      )}
                      <Btn
                        icon={Upload}
                        title="导入环境配置 JSON"
                        onClick={() =>
                          run(async () => {
                            const res = await call("import");
                            if (res?.count)
                              notify(`已导入 ${res.count} 个环境配置`, "success");
                          })
                        }
                      />
                      <Btn
                        icon={Download}
                        title="导出全部环境配置（含指纹与分组，不含代理凭据）"
                        onClick={() =>
                          ask(
                            "将导出全部环境的基础设置、分组、标签与指纹参数（不包含代理节点与登录数据）。导入后需重新绑定代理。",
                            () =>
                              run(
                                () => call("export", {}),
                                "环境配置已导出",
                              ),
                          )
                        }
                      />
                    </div>
                  </>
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
                      type="button"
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
              {(multi || !!checked.length) && !!list.length && (
                <div className="bulk row">
                  <button
                    type="button"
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
                      勾选卡片左上角后可批量启动、一对一分配代理、改分组、导出或删除
                    </small>
                  )}
                  {!!checked.length && (
                    <>
                      <button
                        type="button"
                        disabled={!launchable.length || busy}
                        onClick={() => openMany(launchable, "open")}
                      >
                        <Play />
                        启动所选
                      </button>
                      <button
                        type="button"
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
                        type="button"
                        disabled={!launchable.length || busy || scanning}
                        title="仅修改未启动的空间"
                        onClick={() =>
                          editProxies({ profiles: true, items: launchable })
                        }
                      >
                        <Network />
                        批量配代理 · {launchable.length}
                      </button>
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => setGroupDialog(checked)}
                      >
                        <Tags />
                        分组与标签
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          chooseFp(checked.map((p) => p.id));
                          navigate("privacy");
                        }}
                      >
                        <Fingerprint />
                        指纹检测
                      </button>
                      <button
                        type="button"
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
                        跟随出口
                      </button>
                      <button
                        type="button"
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
                        硬件隐藏
                      </button>
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() =>
                          run(
                            () =>
                              call("export", {
                                ids: checked.map((p) => p.id),
                              }),
                            `已导出 ${checked.length} 个环境配置`,
                          )
                        }
                      >
                        <Download />
                        导出所选
                      </button>
                      <button
                        type="button"
                        className="dangerGhost"
                        disabled={!launchable.length || busy}
                        title="仅删除已关闭的环境"
                        onClick={() =>
                          ask(
                            `永久删除所选 ${launchable.length} 个已关闭环境及其全部浏览器数据（含登录状态、Cookie 与书签）？此操作不可撤销。`,
                            () =>
                              run(async () => {
                                await call(
                                  "batchRemove",
                                  launchable.map((p) => p.id),
                                );
                                mark([]);
                                setMulti(false);
                              }, `已删除 ${launchable.length} 个环境`),
                            {
                              danger: true,
                              confirmText: "永久删除",
                              title: "批量删除环境",
                            },
                          )
                        }
                      >
                        <Trash2 />
                        删除 ({launchable.length})
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setMulti(false);
                          mark([]);
                        }}
                      >
                        取消
                      </button>
                    </>
                  )}
                </div>
              )}
              <div
                className={
                  "spaces " +
                  layout +
                  (multi || checked.length ? " selecting" : "")
                }
              >
                {list.map((p) => {
                  const live = active.includes(p.id),
                    pending = data.opening.includes(p.id) || !!pendingIds[p.id],
                    asleep =
                      data.sleeping.includes(p.id) && p.engine === "chrome",
                    endpoint = route(p),
                    n = p.proxy ? endpoint : null,
                    chosen = marked.includes(p.id),
                    sharedCount = p.proxy ? usageMap.get(p.proxy)?.length || 0 : 0;
                  const status = live
                    ? "运行中"
                    : pending
                      ? "处理中"
                      : asleep
                        ? "已休眠"
                        : "未启动";
                  const label = live ? "切换" : asleep ? "恢复" : "启动";
                  const target = () =>
                    runForProfile(p.id, () =>
                      call(live ? "focus" : "open", p.id),
                    );
                  const host = p.home
                    ? safeHost(
                        p.home.includes("://") ? p.home : "https://" + p.home,
                      )
                    : "";
                  const shot = live && !privacyMask ? previews[p.id] : null;
                  const engine = p.engine === "chrome" ? "Chrome" : "Chromium";
                  const autoFields = followFields
                    .filter(([k]) => p.follow?.[k])
                    .map(([, label]) => label);
                  const desc = [
                    autoFields.length > 0 &&
                      "跟随出口（" + autoFields.join("、") + "）",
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
                      style={{ "--ink": colors[p.color] || colors[0] } as any}
                    >
                      <RouteInfo
                        profile={p}
                        node={endpoint}
                        disabled={busy || scanning}
                        status={task?.states[endpoint?.id]}
                        sharedCount={sharedCount}
                        privacyMask={privacyMask}
                        details={() => selectNode(endpoint.id)}
                        test={() => scan([endpoint])}
                      />
                      <div className="cover">
                        <button
                          type="button"
                          className="spaceHit"
                          onClick={target}
                          disabled={pending}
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
                                    {privacyMask && live
                                      ? "防窥已隐藏预览"
                                      : host || "Chromier"}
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
                          type="button"
                          className="markSpace"
                          aria-label={(chosen ? "取消选择 " : "选择 ") + p.name}
                          title={(chosen ? "取消选择 " : "选择 ") + p.name}
                          onClick={() => toggle(p.id)}
                        >
                          {chosen ? <CircleCheck /> : <Circle />}
                        </button>
                        <span className="status">
                          <i />
                          {status}
                        </span>
                        {layout === "tiles" && (
                          <div className="row ops">
                            <button
                              type="button"
                              className="start"
                              disabled={pending}
                              onClick={target}
                            >
                              {live ? <ArrowUpRight /> : <Play />}
                              {pending ? "处理中" : label}
                            </button>
                            {live && p.engine === "chrome" && (
                              <Btn
                                title="新标签页"
                                icon={Plus}
                                onClick={() =>
                                  runForProfile(p.id, () => call("open", p.id))
                                }
                              />
                            )}
                            {live ? (
                              <>
                                <Btn
                                  title="在线修改名称/备注/分组"
                                  icon={Pencil}
                                  onClick={() =>
                                    setMetaEdit({
                                      id: p.id,
                                      name: p.name,
                                      group: p.group || "",
                                      note: p.note || "",
                                      color: p.color || 0,
                                      tagsText: (p.tags || []).join(" "),
                                    })
                                  }
                                />
                                <Btn
                                  title="关闭环境"
                                  icon={Square}
                                  onClick={() => shut(p)}
                                />
                              </>
                            ) : (
                              <Btn
                                title="编辑设置与指纹"
                                icon={Pencil}
                                disabled={pending}
                                onClick={() => openEditProfile(p)}
                              />
                            )}
                            <Btn
                              title="克隆环境（可选是否克隆登录数据）"
                              icon={Copy}
                              onClick={() =>
                                setCloneTarget({
                                  profile: p,
                                  name: p.name + " (副本)",
                                  withData: false,
                                  live,
                                })
                              }
                            />
                            {!live && (
                              <>
                                <Btn
                                  title="清空 Cookie 与浏览缓存"
                                  icon={Eraser}
                                  disabled={pending}
                                  onClick={() =>
                                    ask(
                                      `清空「${p.name}」的 Cookie、本地存储与浏览缓存？环境配置、代理和书签会保留。`,
                                      () =>
                                        runForProfile(
                                          p.id,
                                          () => call("clearProfileData", p.id),
                                          `已清空 ${p.name} 的浏览数据`,
                                        ),
                                      { danger: true, confirmText: "确认清空" },
                                    )
                                  }
                                />
                                <Btn
                                  title="删除环境"
                                  icon={Trash2}
                                  className="dangerIcon"
                                  disabled={pending}
                                  onClick={() =>
                                    ask(
                                      "删除「" +
                                        p.name +
                                        "」及其内嵌版和本机 Chrome 全部数据？此操作无法撤销。",
                                      () =>
                                        runForProfile(
                                          p.id,
                                          () => call("remove", p.id),
                                          "已删除 " + p.name,
                                        ),
                                      {
                                        danger: true,
                                        confirmText: "永久删除",
                                        title: "删除环境",
                                      },
                                    )
                                  }
                                />
                              </>
                            )}
                          </div>
                        )}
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
                        {!!p.tags?.length && (
                          <div className="tagRow">
                            {p.tags.slice(0, 4).map((t) => (
                              <span key={t} className="tagChip">
                                {t}
                              </span>
                            ))}
                          </div>
                        )}
                      </div>
                      {live && (
                        <div className="spaceStats">
                          <WindowUsage stats={windowStats[p.id]} />
                        </div>
                      )}
                      {layout === "rows" && (
                        <div className="row ops">
                          <button
                            type="button"
                            className="start"
                            disabled={pending}
                            onClick={target}
                          >
                            {live ? <ArrowUpRight /> : <Play />}
                            {pending ? "处理中" : label}
                          </button>
                          {live ? (
                            <>
                              <Btn
                                title="在线修改名称/备注/分组"
                                icon={Pencil}
                                onClick={() =>
                                  setMetaEdit({
                                    id: p.id,
                                    name: p.name,
                                    group: p.group || "",
                                    note: p.note || "",
                                    color: p.color || 0,
                                    tagsText: (p.tags || []).join(" "),
                                  })
                                }
                              />
                              <Btn
                                title="关闭环境"
                                icon={Square}
                                onClick={() => shut(p)}
                              />
                            </>
                          ) : (
                            <Btn
                              title="编辑设置与指纹"
                              icon={Pencil}
                              disabled={pending}
                              onClick={() => openEditProfile(p)}
                            />
                          )}
                          <Btn
                            title="克隆环境"
                            icon={Copy}
                            onClick={() =>
                              setCloneTarget({
                                profile: p,
                                name: p.name + " (副本)",
                                withData: false,
                                live,
                              })
                            }
                          />
                          {!live && (
                            <Btn
                              title="删除环境"
                              icon={Trash2}
                              className="dangerIcon"
                              disabled={pending}
                              onClick={() =>
                                ask(
                                  "删除「" +
                                    p.name +
                                    "」及其全部浏览数据？此操作无法撤销。",
                                  () =>
                                    runForProfile(
                                      p.id,
                                      () => call("remove", p.id),
                                      "已删除 " + p.name,
                                    ),
                                  {
                                    danger: true,
                                    confirmText: "永久删除",
                                    title: "删除环境",
                                  },
                                )
                              }
                            />
                          )}
                        </div>
                      )}
                    </div>
                  );
                })}
                {layout === "tiles" &&
                  !q &&
                  mode === "all" &&
                  engineFilter === "all" &&
                  proxyFilter === "all" && (
                    <button
                      type="button"
                      className="newTile"
                      title={keyHint("新建环境 ⌘N")}
                      aria-label="新建环境"
                      onClick={create}
                    >
                      <Plus />
                      <span>新建独立环境</span>
                    </button>
                  )}
              </div>
              {!list.length && (
                <div className="empty">
                  <Layers size={38} />
                  <h3>{profiles.length ? "没有匹配的浏览器环境" : "创建你的第一个指纹环境"}</h3>
                  <p>
                    {profiles.length
                      ? "尝试清空搜索词或重置上方筛选条件。"
                      : "每个环境拥有完全独立的 Cookie、本地存储、代理隧道与自洽指纹种子。"}
                  </p>
                  {!profiles.length && (
                    <button type="button" className="primary" onClick={create}>
                      <Plus />
                      立即新建环境
                    </button>
                  )}
                </div>
              )}
            </>
          ) : (
            <>
              {!feeds.length && (
                <div className="empty">
                  <Network size={42} />
                  <h3>还没有代理节点</h3>
                  <p>添加订阅链接、粘贴节点链接或导入 Clash YAML 文件</p>
                  <button
                    type="button"
                    className="primary"
                    onClick={() => F({ name: "", input: "" })}
                  >
                    <Plus />
                    立即添加代理
                  </button>
                </div>
              )}
              {!!feeds.length && (
                <div className="auditControls">
                  <div className="row">
                    <button
                      type="button"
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
                        ? "测已选纯净度与延迟"
                        : q
                          ? "测筛选纯净度与延迟"
                          : "批量测试纯净度和延迟"}{" "}
                      · {targets.length}
                    </button>
                    <button
                      type="button"
                      disabled={!retry.length || busy || scanning}
                      onClick={() => scan(retry)}
                    >
                      重试未评分 · {retry.length}
                    </button>
                    <button
                      type="button"
                      className="dangerGhost"
                      disabled={!failedNodes.length || busy || scanning}
                      title={
                        !failedNodes.length
                          ? "当前没有检测失败或超时的节点"
                          : !removableFailed.length
                            ? `当前 ${failedNodes.length} 个失效节点均已被环境绑定，请先解除绑定`
                            : removableFailed.length < failedNodes.length
                              ? `检测到 ${failedNodes.length} 个失效节点（其中 ${failedNodes.length - removableFailed.length} 个已被环境绑定将自动跳过）`
                              : `一键删除 ${removableFailed.length} 个检测失败或 TCP 超时的节点`
                      }
                      onClick={() => {
                        if (!removableFailed.length) {
                          notify(
                            `当前 ${failedNodes.length} 个失效节点均已被环境绑定，请先解除环境绑定后再剔除`,
                            "error",
                          );
                          return;
                        }
                        const skippedCount =
                          failedNodes.length - removableFailed.length;
                        ask(
                          `确认一键剔除当前列表中的 ${removableFailed.length} 个失效节点？` +
                            (skippedCount > 0
                              ? `（另有 ${skippedCount} 个失效节点已被环境绑定，将自动保留）`
                              : ""),
                          () =>
                            run(async () => {
                              const res = await call(
                                "purgeFailedNodes",
                                failedNodes.map((n) => n.id),
                              );
                              pick((prev) =>
                                prev.filter(
                                  (id) => !failedNodes.some((n) => n.id === id),
                                ),
                              );
                              const removed = res?.removed ?? 0;
                              const skipped = res?.skipped ?? 0;
                              notify(
                                `已剔除 ${removed} 个失效节点` +
                                  (skipped > 0
                                    ? `，跳过 ${skipped} 个已绑定节点`
                                    : ""),
                                "success",
                              );
                            }),
                          {
                            danger: true,
                            confirmText: "确认剔除",
                            title: "一键剔除失效节点",
                          },
                        );
                      }}
                    >
                      <Eraser />
                      一键剔除失效节点 · {failedNodes.length}
                    </button>
                    <select
                      className="filterSelect"
                      aria-label="节点排序"
                      value={feedSort}
                      onChange={(e) => setFeedSort(e.target.value as any)}
                    >
                      <option value="default">原始顺序</option>
                      <option value="score">按纯净度降序</option>
                      <option value="delay">按延迟升序</option>
                    </select>
                    <button
                      type="button"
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
                      type="button"
                      disabled={busy || scanning || !chosen.length}
                      onClick={() =>
                        editProxies({ profiles: false, items: chosen })
                      }
                    >
                      <Pencil />
                      批量编辑 · {chosen.length}
                    </button>
                    <button
                      type="button"
                      className="dangerGhost"
                      disabled={busy || scanning || !chosen.length}
                      onClick={() =>
                        ask(
                          `确认删除所选 ${chosen.length} 个未绑定的代理节点？`,
                          () =>
                            run(async () => {
                              await call(
                                "deleteNodes",
                                chosen.map((n) => n.id),
                              );
                              pick([]);
                            }, `已删除 ${chosen.length} 个代理节点`),
                          { danger: true, confirmText: "确认删除" },
                        )
                      }
                    >
                      <Trash2 />
                      删除所选
                    </button>
                    {!!picks.length && (
                      <button type="button" onClick={() => pick([])}>
                        清空勾选
                      </button>
                    )}
                    {scanning && (
                      <button
                        type="button"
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
                    每次并发 3 个节点，同步测量出口纯净度、HTTPS 延迟与服务器 TCP 延迟；点击分数查看依据。已自动展示每个节点绑定的环境数量，帮助排查同 IP 关联风险。
                  </small>
                </div>
              )}
              {!visible.length && !!feeds.length && (
                <div className="empty">没有匹配的节点</div>
              )}
              {feeds.map((f) => {
                const ns = f.nodes.filter((n) => matches(f, n));
                if (feedSort === "score")
                  ns.sort(
                    (a, b) => (b.audit?.score ?? -1) - (a.audit?.score ?? -1),
                  );
                else if (feedSort === "delay")
                  ns.sort((a, b) => nodeDelayValue(a) - nodeDelayValue(b));
                if (!ns.length) return null;
                return (
                  <article key={f.id}>
                    <div className="row">
                      <button
                        type="button"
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
                        type="button"
                        disabled={busy || scanning}
                        title="同步检测此订阅内匹配节点的纯净度与延迟"
                        onClick={() => scan(ns)}
                      >
                        <ShieldCheck />
                        测本组
                      </button>
                      <button
                        type="button"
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
                            type="button"
                            title="每小时自动刷新"
                            className={f.auto ? "live" : ""}
                            onClick={() => run(() => call("auto", f.id))}
                          >
                            <Clock />
                            {f.auto ? "每小时" : "手动"}
                          </button>
                          <Btn
                            title="立即刷新订阅"
                            icon={RefreshCw}
                            disabled={busy}
                            onClick={() =>
                              run(() => call("refresh", f.id), "订阅已刷新")
                            }
                          />
                        </>
                      )}
                      <Btn
                        icon={Trash2}
                        title="删除整个来源"
                        className="dangerIcon"
                        disabled={scanning}
                        onClick={() =>
                          ask(
                            "删除该来源及全部节点？",
                            () => run(() => call("drop", f.id), "已删除来源"),
                            { danger: true, confirmText: "确认删除" },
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
                      ns.map((n) => {
                        const bound = usageMap.get(n.id) || [];
                        return (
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
                              <div className="row" style={{ gap: 6 }}>
                                <b>{n.name}</b>
                                {bound.length > 0 && (
                                  <span
                                    className={
                                      "boundPill " +
                                      (bound.length > 1 ? "multi" : "")
                                    }
                                    title={"绑定环境：" + bound.join("、")}
                                  >
                                    {bound.length} 环境
                                  </span>
                                )}
                              </div>
                              <small>
                                {[
                                  n.host ? `${n.host}:${n.port}` : "",
                                  n.audit ? locationOf(n.audit) : "",
                                  n.audit?.network || "",
                                  n.audit?.latency != null
                                    ? n.audit.latency + " ms"
                                    : "",
                                  n.audit?.time
                                    ? new Date(n.audit.time).toLocaleString(
                                        "zh-CN",
                                        { hour12: false },
                                      )
                                    : "",
                                ]
                                  .filter(Boolean)
                                  .join(" · ")}
                              </small>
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
                            <small>{(n.type || "").toUpperCase()}</small>
                            <button
                              type="button"
                              title="测试服务器 TCP 延迟"
                              className={
                                nodeTcpLabel(n) === "超时" ? "dangerGhost" : ""
                              }
                              onClick={() => ping(n)}
                            >
                              {nodeTcpLabel(n)}
                            </button>
                            <Btn
                              icon={Trash2}
                              title={
                                bound.length
                                  ? `已被 ${bound.join("、")} 绑定，请先解绑`
                                  : "删除此节点"
                              }
                              className="dangerIcon"
                              disabled={busy || scanning || bound.length > 0}
                              onClick={() =>
                                ask(
                                  `确认删除节点「${n.name}」？`,
                                  () =>
                                    run(
                                      () => call("deleteNodes", [n.id]),
                                      "已删除节点",
                                    ),
                                  { danger: true, confirmText: "删除" },
                                )
                              }
                            />
                          </div>
                        );
                      })}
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
            <strong>关于与工作区备份</strong>
            <Btn title="关闭" icon={X} onClick={() => about.current?.close()} />
          </div>
          <img src="mark.png" width="64" height="64" alt="Chromier 图标" />
          <h2 id="about-name">Chromier</h2>
          <p>正式版 v{data.version} · 作者 文可颂</p>
          <Update
            u={updater}
            kind={data.packageType}
            call={call}
            notify={notify}
            onRestored={load}
          />
          <small className="licenseLine">
            © 2026 文可颂 · 仅限个人非商业使用
          </small>
          {[
            ["作者主页", "github.com/wenkesong-li"],
            ["软件仓库", "github.com/wenkesong-li/chromier"],
            ["许可全文", "github.com/wenkesong-li/chromier/blob/main/LICENSE"],
          ].map(([label, addr]) => (
            <button
              type="button"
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
            }, "批量设置已保存")
          }
        />
      )}
      {editor && (
        <ProxyDialog
          {...editor}
          catalog={catalog}
          feeds={feeds}
          usageMap={usageMap}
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
            }, op === "assign" ? "代理分配已生效" : "节点参数已更新")
          }
        />
      )}
      {groupDialog && (
        <BatchGroupDialog
          items={groupDialog}
          groups={groups}
          busy={busy}
          close={() => setGroupDialog(null)}
          save={(payload) =>
            run(async () => {
              await call("batchGroup", payload);
              setGroupDialog(null);
              setMulti(false);
              mark([]);
              await load();
            }, "批量分组与标签已更新")
          }
        />
      )}
      {metaEdit && (
        <div
          className="shade"
          role="dialog"
          aria-modal="true"
          onClick={(e) => {
            if (e.target === e.currentTarget) setMetaEdit(null);
          }}
        >
          <form
            className="followDialog"
            onSubmit={(e) => {
              e.preventDefault();
              run(async () => {
                const tags = metaEdit.tagsText
                  .split(/[,，\s]+/)
                  .map((s) => s.trim())
                  .filter(Boolean);
                await call("updateMeta", {
                  id: metaEdit.id,
                  name: metaEdit.name,
                  group: metaEdit.group,
                  note: metaEdit.note,
                  color: metaEdit.color,
                  tags,
                });
                setMetaEdit(null);
              }, "已在线更新环境信息");
            }}
          >
            <div className="row top">
              <h2>在线编辑环境信息</h2>
              <Btn title="关闭" icon={X} onClick={() => setMetaEdit(null)} />
            </div>
            <small>无需关闭窗口，即可修改名称、色标、分组、标签与备注。</small>
            <label>环境名称</label>
            <div className="row">
              <input
                autoFocus
                required
                maxLength={80}
                value={metaEdit.name}
                onChange={(e) =>
                  setMetaEdit({ ...metaEdit, name: e.target.value })
                }
              />
              {colors.map((c, i) => (
                <button
                  key={c}
                  type="button"
                  aria-label={"颜色 " + colorNames[i]}
                  aria-pressed={metaEdit.color === i}
                  className="swatch"
                  style={{ background: c }}
                  onClick={() => setMetaEdit({ ...metaEdit, color: i })}
                >
                  {metaEdit.color === i && <Check />}
                </button>
              ))}
            </div>
            <div className="pair">
              <label>
                分组
                <input
                  list="groups"
                  value={metaEdit.group}
                  onChange={(e) =>
                    setMetaEdit({ ...metaEdit, group: e.target.value })
                  }
                />
              </label>
              <label>
                标签（空格分隔）
                <input
                  value={metaEdit.tagsText}
                  onChange={(e) =>
                    setMetaEdit({ ...metaEdit, tagsText: e.target.value })
                  }
                />
              </label>
            </div>
            <label>
              备注
              <textarea
                rows={3}
                value={metaEdit.note}
                onChange={(e) =>
                  setMetaEdit({ ...metaEdit, note: e.target.value })
                }
              />
            </label>
            <div className="row end">
              <button type="button" onClick={() => setMetaEdit(null)}>
                取消
              </button>
              <button className="primary" disabled={busy}>
                保存
              </button>
            </div>
          </form>
        </div>
      )}
      {cloneTarget && (
        <div
          className="shade"
          role="dialog"
          aria-modal="true"
          onClick={(e) => {
            if (e.target === e.currentTarget) setCloneTarget(null);
          }}
        >
          <form
            className="followDialog"
            onSubmit={(e) => {
              e.preventDefault();
              run(async () => {
                await call("cloneProfile", {
                  id: cloneTarget.profile.id,
                  name: cloneTarget.name,
                  withData: cloneTarget.withData,
                });
                setCloneTarget(null);
              }, "环境克隆完成（已自动分配独立指纹种子）");
            }}
          >
            <div className="row top">
              <h2>克隆环境</h2>
              <Btn title="关闭" icon={X} onClick={() => setCloneTarget(null)} />
            </div>
            <label>
              新环境名称
              <input
                autoFocus
                required
                maxLength={80}
                value={cloneTarget.name}
                onChange={(e) =>
                  setCloneTarget({ ...cloneTarget, name: e.target.value })
                }
              />
            </label>
            <label className="row inlineCheck">
              <input
                type="checkbox"
                disabled={cloneTarget.live}
                checked={cloneTarget.withData}
                onChange={(e) =>
                  setCloneTarget({ ...cloneTarget, withData: e.target.checked })
                }
              />
              同时克隆浏览数据（包含 Cookie、登录态与书签）
            </label>
            <small>
              {cloneTarget.live
                ? "原环境正在运行，仅支持克隆配置（若需深度克隆登录态请先关闭原环境）。"
                : "无论是否克隆浏览数据，新环境均会自动生成独立的指纹种子，避免设备关联。"}
            </small>
            <div className="row end">
              <button type="button" onClick={() => setCloneTarget(null)}>
                取消
              </button>
              <button className="primary" disabled={busy}>
                确认克隆
              </button>
            </div>
          </form>
        </div>
      )}
      {modal && (
        <div
          className="shade"
          role="dialog"
          aria-modal="true"
          onClick={(e) => {
            if (e.target === e.currentTarget) quit();
          }}
        >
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
            {formErr && (
              <div className="inlineError" role="alert">
                {formErr}
              </div>
            )}
            {edit ? (
              <>
                <label>环境名称</label>
                <div className="row">
                  <input
                    autoFocus
                    required
                    maxLength={80}
                    value={edit.name}
                    placeholder="例如：美区亚马逊主号"
                    onChange={(e) => change("name", e.target.value)}
                  />
                  {colors.map((c, i) => (
                    <button
                      key={c}
                      type="button"
                      aria-label={"颜色 " + colorNames[i]}
                      aria-pressed={edit.color === i}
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
                      placeholder="输入或选择分组"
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
                    标签（空格分隔）
                    <input
                      placeholder="例如：主号 美区 店铺"
                      value={edit.tagsText ?? (edit.tags || []).join(" ")}
                      onChange={(e) => change("tagsText", e.target.value)}
                    />
                  </label>
                </div>
                <label>
                  备注
                  <input
                    placeholder="账号说明、业务用途等"
                    value={edit.note}
                    onChange={(e) => change("note", e.target.value)}
                  />
                </label>
                <label>
                  浏览器引擎
                  <select
                    value={edit.engine || "embedded"}
                    onChange={(e) => change("engine", e.target.value)}
                  >
                    <option value="embedded" disabled={!data.engineAvailable}>
                      内嵌 Chromium（推荐 · 完整反检测指纹与防泄漏）
                      {!data.engineAvailable ? "（引擎缺失）" : ""}
                    </option>
                    <option value="chrome" disabled={!data.nativeAvailable}>
                      本机 Google Chrome · 独立用户目录
                      {!data.nativeAvailable ? "（未安装）" : ""}
                    </option>
                  </select>
                </label>
                {edit.engine === "chrome" && (
                  <small>
                    本机 Chrome 已自动注入反自动化与防 DNS 泄漏参数，且传递所选语言与时区；完整指纹噪音与扩展管理请选用内嵌 Chromium。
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
                  {edit.engine === "chrome" ? (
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
                  ) : (
                    <label>
                      启动网址
                      <input
                        placeholder="留空打开新标签页"
                        value={edit.home}
                        onChange={(e) => change("home", e.target.value)}
                      />
                    </label>
                  )}
                </div>
                {edit.engine === "chrome" && (
                  <label>
                    启动网址
                    <input
                      placeholder="留空打开新标签页"
                      value={edit.home}
                      onChange={(e) => change("home", e.target.value)}
                    />
                  </label>
                )}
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
                    <div className="followCard fpCard">
                      <div className="row">
                        <Sparkles />
                        <b>拟真指纹配置（确定性种子 #{edit.fingerprint?.seed || "—"}）</b>
                        <button
                          type="button"
                          onClick={() =>
                            change(
                              "fingerprint",
                              generateCoherentFingerprint(
                                edit.fingerprint?.os === "auto"
                                  ? undefined
                                  : edit.fingerprint?.os,
                              ),
                            )
                          }
                        >
                          <Shuffle />
                          一键随机指纹
                        </button>
                      </div>
                      <small>
                        每个环境拥有独立持久种子：同一环境每次启动保持指纹一致，跨环境完全不同，避免触发风控异常。
                      </small>
                      <div className="pair">
                        <label>
                          伪装操作系统
                          <select
                            value={edit.fingerprint?.os || "auto"}
                            onChange={(e) => {
                              const nextOs = e.target.value;
                              const nextFp =
                                nextOs === "auto"
                                  ? { ...(edit.fingerprint || defaultFingerprint()), os: "auto", webglVendor: "", webglRenderer: "" }
                                  : generateCoherentFingerprint(nextOs);
                              change("fingerprint", nextFp);
                            }}
                          >
                            <option value="auto">跟随本机系统</option>
                            <option value="win">Windows 10/11 (Win32)</option>
                            <option value="mac">macOS (MacIntel)</option>
                            <option value="linux">Linux (x86_64)</option>
                          </select>
                        </label>
                        <label>
                          自定义屏幕分辨率
                          <select
                            value={edit.fingerprint?.screen || ""}
                            onChange={(e) => changeFp("screen", e.target.value)}
                          >
                            <option value="">跟随显示器默认</option>
                            {SCREENS.filter(Boolean).map((s) => (
                              <option key={s} value={s}>
                                {s}
                              </option>
                            ))}
                          </select>
                        </label>
                      </div>
                      <div className="pair">
                        <label>
                          CPU 核数伪装
                          <select
                            value={edit.fingerprint?.cpu ?? 0}
                            onChange={(e) =>
                              changeFp("cpu", Number(e.target.value))
                            }
                          >
                            <option value={0}>跟随本机</option>
                            {[2, 4, 6, 8, 12, 16].map((n) => (
                              <option key={n} value={n}>
                                {n} 核
                              </option>
                            ))}
                          </select>
                        </label>
                        <label>
                          设备内存伪装
                          <select
                            value={edit.fingerprint?.ram ?? 0}
                            onChange={(e) =>
                              changeFp("ram", Number(e.target.value))
                            }
                          >
                            <option value={0}>跟随本机</option>
                            {[2, 4, 8, 16, 32].map((n) => (
                              <option key={n} value={n}>
                                {n} GB
                              </option>
                            ))}
                          </select>
                        </label>
                      </div>
                      <div className="pair">
                        <label>
                          Canvas 指纹
                          <select
                            value={edit.fingerprint?.canvas || "noise"}
                            onChange={(e) => changeFp("canvas", e.target.value)}
                          >
                            <option value="noise">确定性微噪音（推荐）</option>
                            <option value="block">禁止读取</option>
                            <option value="real">真实（不修改）</option>
                          </select>
                        </label>
                        <label>
                          WebGL 指纹
                          <select
                            value={edit.fingerprint?.webgl || "noise"}
                            onChange={(e) => changeFp("webgl", e.target.value)}
                          >
                            <option value="noise">显卡伪装 + 像素微扰（推荐）</option>
                            <option value="mask">仅伪装显卡型号</option>
                            <option value="block">禁用 WebGL</option>
                            <option value="real">真实（不修改）</option>
                          </select>
                        </label>
                      </div>
                      <div className="pair">
                        <label>
                          Audio / ClientRects / 字体
                          <select
                            value={edit.fingerprint?.audio || "noise"}
                            onChange={(e) => {
                              const v = e.target.value;
                              change("fingerprint", {
                                ...(edit.fingerprint || defaultFingerprint()),
                                audio: v,
                                clientRects: v,
                                fonts: v,
                              });
                            }}
                          >
                            <option value="noise">全部开启确定性噪音（推荐）</option>
                            <option value="real">关闭噪音</option>
                          </select>
                        </label>
                        <label>
                          WebRTC 策略
                          <select
                            value={edit.fingerprint?.webrtc || "proxy_only"}
                            onChange={(e) => changeFp("webrtc", e.target.value)}
                          >
                            <option value="proxy_only">仅代理传输（防内网 IP 泄漏）</option>
                            <option value="disabled">完全禁用 WebRTC</option>
                            <option value="real">浏览器默认</option>
                          </select>
                        </label>
                      </div>
                      <details className="advancedFp">
                        <summary>高级自定义（UA / WebGL Renderer / 媒体设备）</summary>
                        <label>
                          自定义 User-Agent（留空自动匹配纯净 Chrome UA）
                          <input
                            placeholder="自动生成无 Electron 标识的标准 Chrome UA"
                            value={edit.fingerprint?.ua || ""}
                            onChange={(e) => changeFp("ua", e.target.value)}
                          />
                        </label>
                        <div className="pair">
                          <label>
                            WebGL Vendor
                            <input
                              placeholder="自动匹配所选系统显卡"
                              value={edit.fingerprint?.webglVendor || ""}
                              onChange={(e) =>
                                changeFp("webglVendor", e.target.value)
                              }
                            />
                          </label>
                          <label>
                            WebGL Renderer
                            <input
                              placeholder="自动匹配所选系统显卡"
                              value={edit.fingerprint?.webglRenderer || ""}
                              onChange={(e) =>
                                changeFp("webglRenderer", e.target.value)
                              }
                            />
                          </label>
                        </div>
                        <label>
                          媒体设备与电池状态
                          <select
                            value={edit.fingerprint?.mediaDevices || "mask"}
                            onChange={(e) =>
                              changeFp("mediaDevices", e.target.value)
                            }
                          >
                            <option value="mask">脱敏伪装标准设备</option>
                            <option value="real">真实设备列表</option>
                          </select>
                        </label>
                      </details>
                    </div>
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
                          : "可分别自动匹配 GPS 定位、时区和网页语言，原设置会保留。"}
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
                          {LANGUAGES.map((s) => (
                            <option key={s} value={s}>
                              {langNames?.of(s) || s} · {s}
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
                          {ZONES.map((z) => (
                            <option key={z.id} value={z.id}>
                              {z.label}
                            </option>
                          ))}
                        </select>
                      </label>
                    </div>
                    <div className="pair">
                      <label>
                        网页与窗口外观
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
                          <option value="">标准反检测（推荐）</option>
                          <option value="yes">发送 DNT 并限制 WebRTC</option>
                          <option value="strict">严格隐私（拦截 3P Cookie 与画布读取）</option>
                        </select>
                      </label>
                    </div>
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
                    {!edit.follow?.gps && edit.gps && (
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
                    )}
                    <HardwareCard value={edit.hardware} change={change} />
                  </>
                )}
              </>
            ) : (
              <>
                <label>
                  名称
                  <input
                    autoFocus
                    placeholder="例如：美区静态住宅"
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
                      手动节点（HTTP / SOCKS5 / VLESS / Trojan / SS）
                    </option>
                  </select>
                </label>
                <label>
                  <div className="row" style={{ justifyContent: "space-between" }}>
                    <span>
                      {feed.manual ? "节点链接，每行一个" : "订阅地址或 Clash YAML"}
                    </span>
                    <button
                      type="button"
                      className="inlineToggle"
                      onClick={() => setMaskFeedInput((v) => !v)}
                    >
                      {maskFeedInput ? <Eye /> : <EyeOff />}
                      {maskFeedInput ? "明文显示" : "防窥遮罩"}
                    </button>
                  </div>
                  <textarea
                    required
                    rows={6}
                    className={maskFeedInput ? "maskedInput" : ""}
                    value={feed.input}
                    placeholder={
                      feed.manual
                        ? "http://user:pass@host:port 或 socks5://... 或 vless://..."
                        : "https://..."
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
                  选择本地 YAML / 节点文件
                </button>
                <small>
                  订阅链接和账号凭据将使用本机钥匙串 AES-256-GCM 加密保存。安全策略会自动拦截指向内网或回环地址的远程订阅链接。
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
            aria-modal="true"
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
                  {privacyMask ? "•••.•••.•••.•••" : result.ip}　
                  {locationOf(result)}　{result.asn}
                  {result.latency != null && (
                    <small>
                      HTTPS 延迟 {result.latency} ms · 成功查询耗时中位数
                    </small>
                  )}
                </small>
              </div>
              <button
                type="button"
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
                    <span>{privacyMask ? "•••.•••" : t.ip}</span>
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
        <div
          className="shade"
          role="dialog"
          aria-modal="true"
          onClick={(e) => {
            if (e.target === e.currentTarget) setAction(null);
          }}
        >
          <div className="ask">
            <h2>{action.title}</h2>
            <p>{action.message}</p>
            <div className="row end">
              <button type="button" autoFocus onClick={() => setAction(null)}>
                取消
              </button>
              <button
                type="button"
                className={action.danger ? "danger" : "primary"}
                onClick={() => {
                  const fn = action.fn;
                  setAction(null);
                  fn();
                }}
              >
                {action.confirmText}
              </button>
            </div>
          </div>
        </div>
      )}
      {toast && (
        <button
          type="button"
          role={toast.type === "error" ? "alert" : "status"}
          className={"toast toast-" + toast.type}
          onClick={() => setToast(null)}
        >
          {toast.type === "success" ? <CheckCircle2 size={15} /> : null}
          <span>{toast.text}</span>
          <X />
        </button>
      )}
    </div>
  );
}

class ErrorBoundary extends React.Component<
  { children: React.ReactNode },
  { error: string }
> {
  constructor(props: any) {
    super(props);
    this.state = { error: "" };
  }
  static getDerivedStateFromError(err: any) {
    return { error: String(err?.message || err || "界面渲染异常") };
  }
  render() {
    if (this.state.error) {
      return (
        <div className="empty" style={{ padding: 48 }}>
          <h3>界面出现异常</h3>
          <p>{this.state.error}</p>
          <button
            type="button"
            className="primary"
            onClick={() => location.reload()}
          >
            重新加载界面
          </button>
        </div>
      );
    }
    return this.props.children;
  }
}

createRoot(document.querySelector("#root")!).render(
  <ErrorBoundary>
    {location.pathname.endsWith("browser.html") ? (
      <BrowserShell
        api={api}
        isWin={isWin}
        keyHint={keyHint}
        colors={colors}
        locationOf={locationOf}
        formatUsage={formatUsage}
        Btn={Btn}
        WindowUsage={WindowUsage}
      />
    ) : (
      <App />
    )}
  </ErrorBoundary>,
);
