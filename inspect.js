// 同步环境深浅色主题 & 跨平台快捷键提示 & 多搜索引擎切换
const params = new URLSearchParams(location.search);
const themeParam = params.get("theme");
if (themeParam === "dark" || themeParam === "light") {
  document.documentElement.setAttribute("data-theme", themeParam);
}
const isMac = /Mac|iPhone|iPad/i.test(navigator.platform || navigator.userAgent);
const kbdLoc = document.getElementById("kbdLocation");
const kbdTab = document.getElementById("kbdTab");
if (kbdLoc) kbdLoc.textContent = isMac ? "⌘ L" : "Ctrl + L";
if (kbdTab) kbdTab.textContent = isMac ? "⌘ T" : "Ctrl + T";

const ENGINES = {
  google: { action: "https://www.google.com/search", param: "q", placeholder: "搜索 Google 或输入关键词" },
  bing: { action: "https://www.bing.com/search", param: "q", placeholder: "搜索 Bing 或输入关键词" },
  duckduckgo: { action: "https://duckduckgo.com/", param: "q", placeholder: "搜索 DuckDuckGo（隐私搜索）" },
  baidu: { action: "https://www.baidu.com/s", param: "wd", placeholder: "搜索百度或输入关键词" },
};
const searchForm = document.getElementById("searchForm");
const searchInput = document.getElementById("searchInput");
for (const btn of document.querySelectorAll(".engines button")) {
  btn.addEventListener("click", () => {
    const key = btn.dataset.engine;
    const cfg = ENGINES[key];
    if (!cfg || !searchForm || !searchInput) return;
    searchForm.action = cfg.action;
    searchInput.name = cfg.param;
    searchInput.placeholder = cfg.placeholder;
    for (const b of document.querySelectorAll(".engines button")) {
      const on = b === btn;
      b.classList.toggle("active", on);
      b.setAttribute("aria-selected", on ? "true" : "false");
    }
    searchInput.focus();
  });
}

async function show() {
  const dl = document.querySelector("#local");
  const info = await navigator.userAgentData
    ?.getHighEntropyValues(["model", "platformVersion"])
    .catch(() => null);
  const c = document.createElement("canvas");
  const gl = c.getContext("webgl2") || c.getContext("webgl");
  const ext = gl?.getExtension("WEBGL_debug_renderer_info");
  const renderer = ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : "未暴露/已禁用";
  dl.replaceChildren();
  for (const [name, value] of Object.entries({
    浏览器标识: navigator.userAgent,
    自动化检测: navigator.webdriver ? "已暴露 (webdriver=true)" : "正常 (false)",
    "window.chrome": typeof window.chrome === "object" && window.chrome ? "存在（标准 Chrome）" : "缺失",
    网站语言: navigator.languages.join(", "),
    区域格式: Intl.NumberFormat().resolvedOptions().locale,
    当前时区: Intl.DateTimeFormat().resolvedOptions().timeZone,
    网页外观: matchMedia("(prefers-color-scheme: dark)").matches ? "深色" : "浅色",
    页面可用尺寸: innerWidth + " × " + innerHeight,
    屏幕尺寸: screen.width + " × " + screen.height,
    像素比: devicePixelRatio,
    系统平台: navigator.platform,
    设备型号: info?.model || "桌面设备",
    触控点数: navigator.maxTouchPoints,
    逻辑处理器: navigator.hardwareConcurrency ?? "已隐藏",
    设备内存: navigator.deviceMemory ? navigator.deviceMemory + " GiB（约）" : "已隐藏",
    "WebGL 渲染器": renderer,
    WebGPU: navigator.gpu ? "可用" : "已隐藏/不可用",
    "网卡 MAC 地址": "普通网页无法读取",
  })) {
    const k = document.createElement("dt"),
      v = document.createElement("dd");
    k.textContent = name;
    v.textContent = String(value);
    dl.append(k, v);
  }
}

const byId = (id) => document.getElementById(id);
const details = byId("check");
const refresh = byId("refresh");
const marks = [0, 30, 50, 70, 80, 90, 100];
const levels = [...document.querySelectorAll(".levels b")];
const tones = [
  "#ff656a",
  "#ff9141",
  "#efc23c",
  "#a1d54a",
  "#46d587",
  "#34d399",
];
marks.forEach((v, i) => {
  const tick = document.createElement("span");
  tick.textContent = v;
  tick.style.left = (i * 100) / 6 + "%";
  document.querySelector(".ticks").append(tick);
});

function renderScore(score) {
  const known = Number.isFinite(score);
  const index = known
    ? Math.min(
        5,
        marks.findLastIndex((v) => score >= v),
      )
    : -1;
  const scale = byId("scale");
  scale.classList.toggle("off", !known);
  if (known) {
    const ratio = (score - marks[index]) / (marks[index + 1] - marks[index]);
    scale.style.setProperty("--pos", ((index + ratio) * 100) / 6 + "%");
    scale.setAttribute("aria-valuenow", String(score));
  } else scale.removeAttribute("aria-valuenow");
  details.style.setProperty("--tone", tones[index] || "#98a0b8");
  levels.forEach((el, i) => el.classList.toggle("active", i === index));
  byId("score").textContent = known ? score : "—";
  byId("grade").textContent = known ? levels[index].textContent : "暂不可评";
  byId("source").textContent = "Chromier · 本地评估";
}

let address = "",
  masked = false;
function mask() {
  byId("ip").textContent =
    masked && address ? "••••••••••" : address || "未获取 IP";
  byId("mask").textContent = masked ? "显示" : "隐藏";
}
byId("mask").onclick = () => {
  masked = !masked;
  mask();
};
byId("copy").onclick = async () => {
  try {
    await navigator.clipboard.writeText(address);
    byId("copy").textContent = "已复制";
  } catch {
    byId("copy").textContent = "请手动复制";
  }
  setTimeout(() => (byId("copy").textContent = "复制 IP"), 1800);
};

function display(data) {
  address = data?.ip || "";
  mask();
  byId("copy").disabled = byId("mask").disabled = !address;
  byId("version").textContent = address
    ? address.includes(":")
      ? "IPv6"
      : "IPv4"
    : "";
  byId("type").textContent = data?.network || "";
  byId("native").textContent = data?.confidence
    ? "置信度" + data.confidence + " · 覆盖 " + data.coverage + "%"
    : "";
  const network = byId("network"),
    flags = byId("flags");
  network.replaceChildren();
  flags.replaceChildren();
  renderScore(data?.score);
  byId("note").textContent =
    !data || data.error
      ? "请检查当前环境网络。"
      : data.mismatch
        ? "检测服务看到的出口不同，未合并评分。"
        : data.score === null
          ? "有效数据不足，暂不计算总分。"
          : "分数越高，已知风险越少。";
  byId("status").textContent =
    data && !data.error
      ? data.source +
        "　·　" +
        new Date(data.time).toLocaleTimeString("zh-CN", { hour12: false })
      : "检测失败，未切换网络";
  const breakdown = byId("breakdown");
  breakdown.replaceChildren();
  byId("calc").textContent = data?.summary || "";
  byId("provenance").textContent = data
    ? [
        data.missing?.length ? "未响应或限流：" + data.missing.join("、") : "",
        data.offline,
        data.copyright,
      ]
        .filter(Boolean)
        .join("　")
    : "";
  byId("reasons").hidden = !data?.dims?.length;
  byId("diagnosis").textContent =
    data?.checks?.map((x) => x.name + " " + x.status).join("　") || "";
  if (!data || data.error) return;
  for (const d of data.dims) {
    const row = document.createElement("div");
    const label = document.createElement("b"),
      value = document.createElement("strong"),
      reason = document.createElement("span");
    label.textContent = d.name;
    reason.textContent = d.reason;
    value.textContent =
      d.loss === null ? "缺数据" : d.weight - d.loss + " / " + d.weight;
    value.className = d.loss === null ? "na" : d.loss ? "deducted" : "complete";
    row.append(label, reason, value);
    breakdown.append(row);
  }
  let country = data.country;
  try {
    if (data.code)
      country = new Intl.DisplayNames(["zh-CN"], { type: "region" }).of(
        data.code,
      );
  } catch {}
  const loc = [
    ...new Set([country, data.region, data.city].filter(Boolean)),
  ].join(" · ");
  for (const [label, value] of [
    ["IP 定位", loc],
    ["网络用途", data.network],
    ["自治系统", data.asn],
    ["网络组织", data.org],
    ["服务商", data.isp],
    ["出口时区", data.zone],
    ["注册地区", data.registered],
    ["邮政编码", data.postal],
    ["估算坐标", data.coords],
  ]) {
    const k = document.createElement("dt"),
      v = document.createElement("dd");
    k.textContent = label;
    v.textContent = value || "未知";
    if (label === "IP 定位") v.id = "location";
    network.append(k, v);
  }
  for (const { label, hit } of data.indicators) {
    const row = document.createElement("div"),
      title = document.createElement("span"),
      v = document.createElement("b");
    title.textContent = label;
    v.className =
      hit === null ? "unknown" : hit && label !== "移动网络" ? "bad" : "";
    v.textContent = hit === null ? "未知" : hit ? "命中" : "未命中";
    row.append(title, v);
    flags.append(row);
  }
}

async function lookup() {
  if (refresh.disabled) return;
  refresh.disabled = true;
  display(null);
  byId("ip").textContent = "检测中…";
  byId("grade").textContent = "正在核对出口";
  byId("note").textContent = "正在获取网络类型与评分";
  byId("status").textContent = "正在核对出口、网络类型与本地风险名单…";
  try {
    display(await window.inspectExit());
  } catch {
    display(null);
  } finally {
    refresh.disabled = false;
  }
}

refresh.onclick = lookup;
details.ontoggle = () => {
  if (details.open) {
    show();
    lookup();
  }
};
function followHash() {
  details.open = location.hash === "#check";
}
window.addEventListener("resize", show);
window.addEventListener("hashchange", followHash);
followHash();
show();
