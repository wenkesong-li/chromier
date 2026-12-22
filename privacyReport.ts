import { combine } from "./scoring.cjs";
import { resolveRegion } from "./region.cjs";

export type Signal = {
  label: string;
  value: string;
  points: number;
  ok: boolean | null;
};
type Group = {
  title: string;
  items: Signal[];
  earned: number;
  measured: number;
};
const signal = (
  label: string,
  value: string,
  points = 0,
  ok: boolean | null = null,
): Signal => ({ label, value, points, ok });

function group(title: string, items: Signal[]): Group {
  return {
    title,
    items,
    earned: items.reduce((n, r) => n + (r.ok ? r.points : 0), 0),
    measured: items.reduce((n, r) => n + (r.ok == null ? 0 : r.points), 0),
  };
}

const primary = (s: string) => s?.split("-")[0]?.toLowerCase();
const sameZone = (a: string, b: string) => {
  try {
    return (
      new Intl.DateTimeFormat("en", { timeZone: a }).resolvedOptions()
        .timeZone ===
      new Intl.DateTimeFormat("en", { timeZone: b }).resolvedOptions().timeZone
    );
  } catch {
    return false;
  }
};

const locationFields = { lang: true, zone: true, gps: true };
export function resolveProbe(p: any, network: any) {
  const response = network?.checks ? combine(network.checks) : null;
  const base = response?.base || response;
  const region = resolveRegion(p, base, response?.records);
  const geo = resolveRegion(
    { follow: locationFields },
    base,
    response?.records,
  );
  return { region, geo, base };
}

function distance(a: any, b: any) {
  const rad = Math.PI / 180;
  const d =
    Math.sin(((b.lat - a.lat) * rad) / 2) ** 2 +
    Math.cos(a.lat * rad) *
      Math.cos(b.lat * rad) *
      Math.sin(((b.lon - a.lon) * rad) / 2) ** 2;
  return Math.round(12742 * Math.asin(Math.min(1, Math.sqrt(d))));
}

function hardwareSignal(
  d: any,
  p: any,
  key: "cpu" | "ram" | "webgpu",
  label: string,
  points: number,
) {
  const readings = [d[key], d.frame?.[key], d.worker?.[key]];
  const format = (value: any) =>
    value === undefined
      ? "未测"
      : !value
        ? "未提供"
        : key === "webgpu"
          ? "可用"
          : value + (key === "cpu" ? " 核" : " GiB");
  const details = ["页面", "子框架", "Worker"].map(
    (name, i) => name + " " + format(readings[i]),
  );
  if (key === "ram") {
    details.push(
      "内存请求头 " +
        (d.memoryHint === undefined
          ? "未测"
          : d.memoryHint
            ? "已发送"
            : "未发送"),
    );
  }
  const spoofedVal =
    key === "cpu"
      ? Number(p.fingerprint?.cpu || 0)
      : key === "ram"
        ? Number(p.fingerprint?.ram || 0)
        : 0;
  const consistent =
    readings[0] !== undefined &&
    readings.every((v) => v === undefined || v === readings[0]);
  // 若用户配置了拟真伪装值且主线程/iframe/Worker 完全一致，同样视为通过
  const ok =
    spoofedVal > 0 && readings[0] === spoofedVal && consistent
      ? true
      : readings.some(Boolean)
        ? false
        : readings.includes(undefined)
          ? null
          : true;
  return signal(label, details.join(" · "), points, ok);
}

export function evaluatePrivacy(p: any, d: any, network: any) {
  const { region, geo, base } = resolveProbe(p, network);
  const native = p.engine === "chrome",
    worker = d.worker;
  const fp = p.fingerprint || {};
  const expected = native ? {} : region;
  const langOK =
    !expected.lang || expected.lang === "system" || d.lang === expected.lang;
  const languageHeader = (d.accept || "").split(/[,;]/)[0];
  const platformOK = !d.chPlatform || !d.os || d.chPlatform === d.os;
  const hasDevice = !!p.device && !native;
  const model = p.device === "Pixel 8" ? p.device : "SM-S911B";

  const storage = group(
    "存储隔离",
    ["Cookie", "localStorage", "IndexedDB", "Cache Storage"].map((label, i) => {
      const a = d.storage[i],
        b = d.control[i];
      const ok = a === false || b === false ? false : a && b ? true : null;
      return signal(
        label,
        ok === true
          ? "对照空间未读到测试标记"
          : ok === false
            ? "检测到已有标记"
            : "无法完成读写验证",
        7,
        ok,
      );
    }),
  );

  const uaCleanOk = d.uaClean !== undefined ? !!d.uaClean : true;
  const antiDetectOk = d.webdriver === false && d.chromeObj !== false;

  const consistency = group("参数一致性", [
    signal(
      "网页与请求语言",
      d.lang + " / " + (languageHeader || "未提供") + "，区域格式 " + d.locale,
      5,
      languageHeader
        ? langOK &&
            languageHeader === d.lang &&
            primary(d.locale) === primary(d.lang)
        : null,
    ),
    signal(
      "Worker 语言",
      worker ? worker.lang + " / 页面 " + d.lang : "未读到",
      5,
      worker ? primary(worker.lang) === primary(d.lang) : null,
    ),
    signal(
      "时区",
      d.zone + " / Worker " + (worker?.zone || "未知"),
      5,
      worker
        ? sameZone(d.zone, worker.zone) &&
            (!expected.zone || sameZone(d.zone, expected.zone))
        : null,
    ),
    signal(
      "平台",
      d.platform + " / Worker " + (worker?.platform || "未知"),
      5,
      worker ? worker.platform === d.platform && platformOK : null,
    ),
    signal(
      "浏览器标识与纯净度",
      (d.uaMatch ? "请求与页面一致" : "请求与页面不同") +
        " · " +
        (uaCleanOk ? "无 Electron/Headless 残留" : "暴露非标准内核标识"),
      6,
      d.uaMatch && uaCleanOk,
    ),
    signal(
      "反自动化特征",
      [
        d.webdriver ? "webdriver=true（风险）" : "webdriver=false",
        d.chromeObj ? "window.chrome 完整" : "缺少 window.chrome",
      ].join(" · "),
      6,
      d.webdriver === undefined ? null : antiDetectOk,
    ),
    signal(
      "设备与触控",
      [d.os, d.model || "桌面", d.touch + " 点触控"]
        .filter(Boolean)
        .join(" · "),
      4,
      hasDevice ? d.model === model && d.mobile && d.touch > 0 : !d.mobile,
    ),
    signal(
      "屏幕",
      d.screen[0] + " × " + d.screen[1] + "，像素比 " + d.screen[2],
    ),
  ]);

  const webglProtected =
    !d.gpu || (!native && (fp.webgl === "noise" || fp.webgl === "mask"));
  const canvasProtected =
    d.canvas === false || (!native && fp.canvas === "noise");

  const surface = group("指纹防护与暴露", [
    signal(
      "WebGL",
      [
        d.gpuVendor && d.gpu ? `${d.gpuVendor} / ${d.gpu}` : d.gpu || (d.gl ? "未提供显卡型号" : "绘图接口不可用"),
        !native && fp.webgl === "noise" ? "（确定性伪装+微扰）" : !native && fp.webgl === "mask" ? "（参数伪装）" : "",
      ]
        .filter(Boolean)
        .join(" "),
      8,
      webglProtected,
    ),
    signal(
      "Canvas",
      d.canvas === null
        ? "未确认"
        : d.canvas === false
          ? "已阻止读取画布像素"
          : (fp.canvas === "noise" && !native ? "确定性微噪音" : "原始像素可读") +
            (d.canvasHash ? " · #" + d.canvasHash : ""),
      4,
      d.canvas == null ? null : canvasProtected,
    ),
    hardwareSignal(d, p, "cpu", "CPU 逻辑核数", 2),
    hardwareSignal(d, p, "ram", "设备内存估值", 2),
    hardwareSignal(d, p, "webgpu", "WebGPU 接口", 2),
    signal(
      "Audio / ClientRects",
      [
        d.audioHash ? "音频 #" + d.audioHash : d.audio ? "支持离线音频" : "无离线音频",
        d.rectHash ? "矩形 #" + d.rectHash : "",
      ]
        .filter(Boolean)
        .join(" · "),
      2,
      !native && fp.audio === "noise" && fp.clientRects === "noise"
        ? true
        : null,
    ),
    signal(
      "后台接口",
      [
        d.shared ? "共享 Worker 可用" : "未提供共享 Worker",
        d.service ? "服务 Worker 可用" : "未提供服务 Worker",
      ].join(" · "),
    ),
    signal(
      "媒体设备 / 权限 / 字体",
      [
        d.mediaCount != null ? `媒体设备 ${d.mediaCount} 项` : "",
        d.notifPerm ? `通知权限 ${d.notifPerm}` : "",
        d.fonts ? "有字体接口（未授权）" : "无本地字体接口",
      ]
        .filter(Boolean)
        .join(" · "),
    ),
    signal("隐私偏好", d.dnt ? "请求包含 DNT" : "请求未包含 DNT"),
  ]);

  const rtc = {
    disabled: "浏览器未开放",
    masked: "本地地址通过 mDNS 隐藏",
    none: "本次未出现主机候选",
    address: "检测到明文主机地址",
  }[d.rtc];

  const transport = group("网络隐私", [
    signal(
      "WebRTC",
      rtc || "候选收集超时",
      16,
      rtc ? d.rtc !== "address" : null,
    ),
    signal(
      "出口交叉核对",
      !network
        ? "未联网"
        : base?.mismatch
          ? "定位服务返回了不同的出口"
          : !base?.ip
            ? "无可核对的出口"
            : (base.ip.includes(":") ? network.v6 : network.v4) == null
              ? "同协议的独立结果不足"
              : (base.ip.includes(":") ? network.v6 : network.v4) === base.ip
                ? "同协议出口相同"
                : "同协议出口不同，请检查分流或动态代理",
    ),
    signal(
      "DNS",
      !network
        ? "未联网"
        : network.checks?.some((r) => r.data) || network.v4 || network.v6
          ? "域名请求通过受控代理通道完成"
          : "未能确认解析结果",
    ),
    signal(
      "IPv4 / IPv6",
      network
        ? network.error ||
            [
              network.v4 ? "IPv4 可达" : "IPv4 未确认",
              network.v6 ? "IPv6 可达" : "IPv6 未确认",
            ].join("，")
        : "未联网",
    ),
  ]);

  const following = Object.values(p.follow || {}).some(Boolean);
  const location = group("地区核对", [
    signal(
      "出口地区",
      base?.mismatch
        ? "多个出口，暂不判断"
        : base?.ip
          ? [base.country || base.code, base.city]
              .filter(Boolean)
              .join(" · ") || "无地区信息"
          : network
            ? "未取得出口"
            : "未联网",
    ),
    signal(
      "时区参考",
      geo.zone
        ? geo.zone +
            "，" +
            (sameZone(geo.zone, d.zone) ? "与页面相同" : "与页面不同")
        : "未取得时区",
    ),
    signal(
      "语言参考",
      geo.lang ? geo.lang + "（按地区推断）" : "未取得语言参考",
    ),
    signal(
      "定位设置",
      native
        ? "由 Chrome 管理"
        : p.follow?.gps
          ? geo.gps
            ? "跟随出口，按城市估算"
            : "跟随出口，未取得坐标"
          : p.gps
            ? geo.gps
              ? "手动坐标距出口约 " + distance(p.gps, geo.gps) + " 公里"
              : "手动设置"
            : "关闭",
    ),
  ]);

  const groups = [storage, consistency, surface, transport, location];
  const measured = groups.reduce((n, g) => n + g.measured, 0);
  const earned = groups.reduce((n, g) => n + g.earned, 0);
  const issues = groups.flatMap((g) => g.items.filter((i) => i.ok === false));
  const note = following
    ? network
      ? region.note
      : "未联网，跟随项按原设置检测"
    : "";
  return {
    groups,
    measured,
    earned,
    issues,
    note,
    time: d.time,
    network: !!network,
    score: measured >= 70 ? Math.round((earned * 100) / measured) : null,
  };
}
