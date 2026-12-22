// 全球常用时区、语言、分辨率与自洽指纹随机生成器

export const ZONES: { id: string; label: string }[] = [
  { id: "Asia/Shanghai", label: "中国标准时间 · Asia/Shanghai (UTC+8)" },
  { id: "Asia/Hong_Kong", label: "香港 · Asia/Hong_Kong (UTC+8)" },
  { id: "Asia/Taipei", label: "台北 · Asia/Taipei (UTC+8)" },
  { id: "Asia/Singapore", label: "新加坡 · Asia/Singapore (UTC+8)" },
  { id: "Asia/Tokyo", label: "东京 · Asia/Tokyo (UTC+9)" },
  { id: "Asia/Seoul", label: "首尔 · Asia/Seoul (UTC+9)" },
  { id: "Asia/Bangkok", label: "曼谷 · Asia/Bangkok (UTC+7)" },
  { id: "Asia/Ho_Chi_Minh", label: "胡志明市 · Asia/Ho_Chi_Minh (UTC+7)" },
  { id: "Asia/Jakarta", label: "雅加达 · Asia/Jakarta (UTC+7)" },
  { id: "Asia/Manila", label: "马尼拉 · Asia/Manila (UTC+8)" },
  { id: "Asia/Kolkata", label: "新德里 · Asia/Kolkata (UTC+5:30)" },
  { id: "Asia/Dubai", label: "迪拜 · Asia/Dubai (UTC+4)" },
  { id: "Europe/London", label: "伦敦 · Europe/London (UTC+0)" },
  { id: "Europe/Paris", label: "巴黎 · Europe/Paris (UTC+1)" },
  { id: "Europe/Berlin", label: "柏林 · Europe/Berlin (UTC+1)" },
  { id: "Europe/Amsterdam", label: "阿姆斯特丹 · Europe/Amsterdam (UTC+1)" },
  { id: "Europe/Madrid", label: "马德里 · Europe/Madrid (UTC+1)" },
  { id: "Europe/Rome", label: "罗马 · Europe/Rome (UTC+1)" },
  { id: "Europe/Zurich", label: "苏黎世 · Europe/Zurich (UTC+1)" },
  { id: "Europe/Moscow", label: "莫斯科 · Europe/Moscow (UTC+3)" },
  { id: "Europe/Istanbul", label: "伊斯坦布尔 · Europe/Istanbul (UTC+3)" },
  { id: "America/New_York", label: "纽约 · America/New_York (UTC-5)" },
  { id: "America/Chicago", label: "芝加哥 · America/Chicago (UTC-6)" },
  { id: "America/Denver", label: "丹佛 · America/Denver (UTC-7)" },
  { id: "America/Los_Angeles", label: "洛杉矶 · America/Los_Angeles (UTC-8)" },
  { id: "America/Toronto", label: "多伦多 · America/Toronto (UTC-5)" },
  { id: "America/Sao_Paulo", label: "圣保罗 · America/Sao_Paulo (UTC-3)" },
  { id: "America/Mexico_City", label: "墨西哥城 · America/Mexico_City (UTC-6)" },
  { id: "Australia/Sydney", label: "悉尼 · Australia/Sydney (UTC+10)" },
  { id: "Pacific/Auckland", label: "奥克兰 · Pacific/Auckland (UTC+12)" },
  { id: "UTC", label: "协调世界时 · UTC" },
];

export const LANGUAGES = [
  "zh-CN",
  "zh-TW",
  "zh-HK",
  "en-US",
  "en-GB",
  "en-AU",
  "en-CA",
  "ja-JP",
  "ko-KR",
  "de-DE",
  "fr-FR",
  "es-ES",
  "es-MX",
  "pt-BR",
  "it-IT",
  "nl-NL",
  "ru-RU",
  "vi-VN",
  "th-TH",
  "id-ID",
  "tr-TR",
  "ar-SA",
];

export const SCREENS = [
  "",
  "1920x1080",
  "1440x900",
  "1536x864",
  "1680x1050",
  "2560x1440",
  "1366x768",
  "1280x800",
];

export const WEBGL_PRESETS: Record<string, [string, string][]> = {
  mac: [
    ["Apple Inc.", "Apple M1"],
    ["Apple Inc.", "Apple M2"],
    ["Apple Inc.", "Apple M2 Pro"],
    ["Apple Inc.", "Apple M3"],
    ["Apple Inc.", "Apple M3 Pro"],
  ],
  win: [
    [
      "Google Inc. (NVIDIA)",
      "ANGLE (NVIDIA, NVIDIA GeForce RTX 3060 Direct3D11 vs_5_0 ps_5_0, D3D11)",
    ],
    [
      "Google Inc. (NVIDIA)",
      "ANGLE (NVIDIA, NVIDIA GeForce RTX 4060 Direct3D11 vs_5_0 ps_5_0, D3D11)",
    ],
    [
      "Google Inc. (NVIDIA)",
      "ANGLE (NVIDIA, NVIDIA GeForce GTX 1660 SUPER Direct3D11 vs_5_0 ps_5_0, D3D11)",
    ],
    [
      "Google Inc. (Intel)",
      "ANGLE (Intel, Intel(R) UHD Graphics 770 Direct3D11 vs_5_0 ps_5_0, D3D11)",
    ],
    [
      "Google Inc. (AMD)",
      "ANGLE (AMD, AMD Radeon RX 6600 Direct3D11 vs_5_0 ps_5_0, D3D11)",
    ],
  ],
  linux: [
    [
      "Google Inc. (Intel)",
      "ANGLE (Intel, Mesa Intel(R) UHD Graphics 630 (CFL GT2), OpenGL 4.6)",
    ],
    [
      "Google Inc. (AMD)",
      "ANGLE (AMD, AMD Radeon RX 6600 (radeonsi, navi23, LLVM 15.0.7), OpenGL 4.6)",
    ],
  ],
};

export function defaultFingerprint() {
  const arr = new Uint32Array(1);
  crypto.getRandomValues(arr);
  return {
    seed: arr[0] || 0x5a3c91e7,
    os: "auto",
    ua: "",
    webgl: "noise",
    webglVendor: "",
    webglRenderer: "",
    canvas: "noise",
    audio: "noise",
    clientRects: "noise",
    webrtc: "proxy_only",
    cpu: 0,
    ram: 0,
    screen: "",
    mediaDevices: "mask",
    fonts: "noise",
  };
}

function pickOne<T>(list: T[]): T {
  const arr = new Uint32Array(1);
  crypto.getRandomValues(arr);
  return list[arr[0] % list.length];
}

/// 一键生成高度自洽的浏览器指纹配置（OS + 显卡 + CPU + 内存 + 分辨率 + 随机确定性种子）
export function generateCoherentFingerprint(targetOs?: string) {
  const arr = new Uint32Array(1);
  crypto.getRandomValues(arr);
  const seed = arr[0] || 0x5a3c91e7;
  const os =
    targetOs && ["mac", "win", "linux"].includes(targetOs)
      ? targetOs
      : pickOne(["mac", "win", "win"]);
  const [webglVendor, webglRenderer] = pickOne(WEBGL_PRESETS[os] || WEBGL_PRESETS.win);
  const cpu = pickOne([4, 6, 8, 12, 16]);
  const ram = pickOne([8, 16]);
  const screen = pickOne(
    os === "mac"
      ? ["1440x900", "1512x982", "1680x1050", "1920x1080", "2560x1440"]
      : ["1920x1080", "1536x864", "2560x1440", "1366x768"],
  );
  return {
    seed,
    os,
    ua: "",
    webgl: "noise",
    webglVendor,
    webglRenderer,
    canvas: "noise",
    audio: "noise",
    clientRects: "noise",
    webrtc: "proxy_only",
    cpu,
    ram,
    screen,
    mediaDevices: "mask",
    fonts: "noise",
  };
}

export function safeHost(raw: string): string {
  try {
    return new URL(raw).hostname || raw;
  } catch {
    return raw || "";
  }
}
