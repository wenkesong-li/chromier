// 确定性反检测指纹伪装引擎：基于 Profile 种子生成稳定、拟真且跨上下文一致的指纹参数
// 同时保留对旧版 hardware.cpu / ram / gpu 隐藏开关的完全向后兼容

function buildFingerprintScript(cfg) {
  return `(() => {
    const CFG = ${JSON.stringify(cfg)};
    const GUARD_KEY = "__chromier_fp_applied__";
    if (globalThis[GUARD_KEY]) return;
    Object.defineProperty(globalThis, GUARD_KEY, { value: true, enumerable: false, configurable: false });

    // 确定性伪随机数生成器（Mulberry32）
    function makeRng(seed) {
      let a = (seed >>> 0) || 0x5a3c91e7;
      return function () {
        a |= 0;
        a = (a + 0x6d2b79f5) | 0;
        let t = Math.imul(a ^ (a >>> 15), 1 | a);
        t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
      };
    }

    // 保护 Function.prototype.toString，使所有覆写方法均表现为 [native code]
    const nativeMap = new WeakMap();
    const origToString = Function.prototype.toString;
    const patchedToString = function toString() {
      if (nativeMap.has(this)) return nativeMap.get(this);
      return origToString.call(this);
    };
    nativeMap.set(patchedToString, "function toString() { [native code] }");
    try {
      Object.defineProperty(Function.prototype, "toString", {
        value: patchedToString,
        writable: true,
        configurable: true,
      });
    } catch {}

    function markNative(fn, name) {
      nativeMap.set(fn, "function " + name + "() { [native code] }");
      try {
        Object.defineProperty(fn, "name", { value: name, configurable: true });
      } catch {}
      return fn;
    }

    function defineGetter(obj, prop, getter, name) {
      if (!obj) return;
      const fn = markNative(getter, "get " + (name || prop));
      try {
        Object.defineProperty(obj, prop, {
          get: fn,
          set: undefined,
          enumerable: true,
          configurable: true,
        });
      } catch {}
    }

    function wrapMethod(proto, prop, factory) {
      if (!proto || typeof proto[prop] !== "function") return;
      const orig = proto[prop];
      const wrapped = markNative(factory(orig), prop);
      try {
        Object.defineProperty(proto, prop, {
          value: wrapped,
          writable: true,
          configurable: true,
        });
      } catch {}
    }

    // 1. 消除自动化特征 navigator.webdriver & 补齐真实 Chrome 的 window.chrome 对象
    try {
      const navProto = typeof Navigator !== "undefined" ? Navigator.prototype : Object.getPrototypeOf(navigator);
      defineGetter(navProto, "webdriver", () => false, "webdriver");
      if (typeof WorkerNavigator !== "undefined") {
        defineGetter(WorkerNavigator.prototype, "webdriver", () => false, "webdriver");
      }
    } catch {}

    if (typeof window !== "undefined") {
      try {
        if (!window.chrome) {
          const chromeObj = {
            app: {
              isInstalled: false,
              InstallState: { DISABLED: "disabled", INSTALLED: "installed", NOT_INSTALLED: "not_installed" },
              RunningState: { CANNOT_RUN: "cannot_run", READY_TO_RUN: "ready_to_run", RUNNING: "running" },
              getDetails: markNative(() => null, "getDetails"),
              getIsInstalled: markNative(() => false, "getIsInstalled"),
            },
            runtime: {
              OnInstalledReason: {
                CHROME_UPDATE: "chrome_update",
                INSTALL: "install",
                SHARED_MODULE_UPDATE: "shared_module_update",
                UPDATE: "update",
              },
              PlatformArch: { ARM: "arm", ARM64: "arm64", X86_32: "x86-32", X86_64: "x86-64" },
              PlatformOs: { ANDROID: "android", CROS: "cros", LINUX: "linux", MAC: "mac", WIN: "win" },
              connect: markNative(() => { throw new TypeError("Error in invocation of runtime.connect()"); }, "connect"),
              sendMessage: markNative(() => { throw new TypeError("Error in invocation of runtime.sendMessage()"); }, "sendMessage"),
            },
            csi: markNative(() => ({
              onloadT: Date.now(),
              pageT: performance.now(),
              startE: Math.floor(performance.timeOrigin || Date.now()),
              tran: 15,
            }), "csi"),
            loadTimes: markNative(() => ({
              commitLoadTime: (performance.timeOrigin || Date.now()) / 1000,
              connectionInfo: "h2",
              finishDocumentLoadTime: Date.now() / 1000,
              finishLoadTime: Date.now() / 1000,
              firstPaintAfterLoadTime: 0,
              firstPaintTime: Date.now() / 1000,
              navigationType: "Other",
              npnNegotiatedProtocol: "h2",
              requestTime: (performance.timeOrigin || Date.now()) / 1000,
              startLoadTime: (performance.timeOrigin || Date.now()) / 1000,
              wasAlternateProtocolAvailable: false,
              wasFetchedViaSpdy: true,
              wasNpnNegotiated: true,
            }), "loadTimes"),
          };
          Object.defineProperty(window, "chrome", {
            value: chromeObj,
            writable: true,
            enumerable: true,
            configurable: true,
          });
        }
      } catch {}
    }

    // 2. 硬件参数（CPU / RAM / WebGPU / Worker 语言一致性）
    try {
      const proto = Object.getPrototypeOf(navigator);
      if (CFG.cpu === -1) {
        Reflect.deleteProperty(proto, "hardwareConcurrency");
      } else if (typeof CFG.cpu === "number" && CFG.cpu > 0) {
        defineGetter(proto, "hardwareConcurrency", () => CFG.cpu, "hardwareConcurrency");
      }
      if (CFG.ram === -1) {
        Reflect.deleteProperty(proto, "deviceMemory");
      } else if (typeof CFG.ram === "number" && CFG.ram > 0) {
        defineGetter(proto, "deviceMemory", () => CFG.ram, "deviceMemory");
      }
      if (CFG.hideGpu) {
        Reflect.deleteProperty(proto, "gpu");
      }
      if (CFG.hideWorkers) {
        Reflect.deleteProperty(proto, "serviceWorker");
        Reflect.deleteProperty(globalThis, "SharedWorker");
      }
      // 同步 Worker / 主线程语言，消除动态跟随出口时 Worker 语言穿帮
      if (CFG.lang) {
        const primary = CFG.lang.split("-")[0];
        const langs = primary && primary !== CFG.lang
          ? Object.freeze([CFG.lang, primary])
          : Object.freeze([CFG.lang]);
        defineGetter(proto, "language", () => CFG.lang, "language");
        defineGetter(proto, "languages", () => langs, "languages");
      }
      if (CFG.platform) {
        defineGetter(proto, "platform", () => CFG.platform, "platform");
      }
    } catch {}

    // 3. 桌面自定义屏幕分辨率伪装（仅非移动模拟时）
    if (typeof window !== "undefined" && CFG.screenW && CFG.screenH && !CFG.mobile) {
      try {
        const scrProto = Screen.prototype;
        const w = CFG.screenW, h = CFG.screenH;
        const availH = Math.max(300, h - 40);
        defineGetter(scrProto, "width", () => w, "width");
        defineGetter(scrProto, "height", () => h, "height");
        defineGetter(scrProto, "availWidth", () => w, "availWidth");
        defineGetter(scrProto, "availHeight", () => availH, "availHeight");
        defineGetter(scrProto, "colorDepth", () => 24, "colorDepth");
        defineGetter(scrProto, "pixelDepth", () => 24, "pixelDepth");
      } catch {}
    }

    // 4. Canvas 2D / OffscreenCanvas 确定性微噪音（视觉无感，同环境稳定、跨环境唯一）
    if (CFG.canvas === "noise") {
      const perturbImageData = (imgData) => {
        if (!imgData || !imgData.data || imgData.data.length < 16) return imgData;
        const rng = makeRng(CFG.seed ^ 0x13579bdf);
        const data = imgData.data;
        const len = data.length;
        const count = Math.min(12, Math.max(3, Math.floor(len / 512)));
        for (let i = 0; i < count; i++) {
          const idx = (Math.floor(rng() * (len / 4)) * 4) + (i % 3);
          const delta = rng() > 0.5 ? 1 : -1;
          const v = data[idx];
          data[idx] = v === 255 ? 254 : v === 0 ? 1 : v + delta;
        }
        return imgData;
      };
      const withNoisedClone = (canvas, invoke) => {
        try {
          if (!canvas.width || !canvas.height || canvas.width * canvas.height > 4096 * 4096) {
            return invoke(canvas);
          }
          const copy = document.createElement("canvas");
          copy.width = canvas.width;
          copy.height = canvas.height;
          const ctx = copy.getContext("2d");
          if (!ctx) return invoke(canvas);
          ctx.drawImage(canvas, 0, 0);
          const origGet = CanvasRenderingContext2D.prototype.getImageData;
          const data = origGet.call(ctx, 0, 0, copy.width, copy.height);
          perturbImageData(data);
          ctx.putImageData(data, 0, 0);
          return invoke(copy);
        } catch {
          return invoke(canvas);
        }
      };
      if (typeof CanvasRenderingContext2D !== "undefined") {
        wrapMethod(CanvasRenderingContext2D.prototype, "getImageData", (orig) => function getImageData() {
          const res = orig.apply(this, arguments);
          return perturbImageData(res);
        });
      }
      if (typeof HTMLCanvasElement !== "undefined") {
        wrapMethod(HTMLCanvasElement.prototype, "toDataURL", (orig) => function toDataURL() {
          const args = arguments;
          return withNoisedClone(this, (c) => orig.apply(c, args));
        });
        wrapMethod(HTMLCanvasElement.prototype, "toBlob", (orig) => function toBlob() {
          const args = arguments;
          return withNoisedClone(this, (c) => orig.apply(c, args));
        });
      }
      if (typeof OffscreenCanvasRenderingContext2D !== "undefined") {
        wrapMethod(OffscreenCanvasRenderingContext2D.prototype, "getImageData", (orig) => function getImageData() {
          const res = orig.apply(this, arguments);
          return perturbImageData(res);
        });
      }
    }

    // 5. WebGL 显卡参数伪装 & readPixels 微扰
    if (CFG.webgl === "noise" || CFG.webgl === "mask") {
      const patchWebGL = (Ctor) => {
        if (typeof Ctor === "undefined" || !Ctor.prototype) return;
        wrapMethod(Ctor.prototype, "getParameter", (orig) => function getParameter(param) {
          if (param === 37445 && CFG.webglVendor) return CFG.webglVendor; // UNMASKED_VENDOR_WEBGL
          if (param === 37446 && CFG.webglRenderer) return CFG.webglRenderer; // UNMASKED_RENDERER_WEBGL
          if (param === 7936 && CFG.webglVendor) return CFG.webglVendor; // VENDOR
          if (param === 7937 && CFG.webglRenderer) return CFG.webglRenderer; // RENDERER
          return orig.apply(this, arguments);
        });
        if (CFG.webgl === "noise") {
          wrapMethod(Ctor.prototype, "readPixels", (orig) => function readPixels() {
            const res = orig.apply(this, arguments);
            const pixels = arguments[6];
            if (pixels && pixels.length >= 16) {
              const rng = makeRng(CFG.seed ^ 0x2468ace1);
              for (let i = 0; i < 4; i++) {
                const idx = Math.floor(rng() * pixels.length);
                const v = pixels[idx];
                if (typeof v === "number") pixels[idx] = v > 128 ? v - 1 : v + 1;
              }
            }
            return res;
          });
        }
      };
      if (typeof WebGLRenderingContext !== "undefined") patchWebGL(WebGLRenderingContext);
      if (typeof WebGL2RenderingContext !== "undefined") patchWebGL(WebGL2RenderingContext);
    }

    // 6. AudioContext / OfflineAudioContext 确定性浮点微噪音
    if (CFG.audio === "noise") {
      const noisedBuffers = new WeakSet();
      if (typeof AudioBuffer !== "undefined") {
        wrapMethod(AudioBuffer.prototype, "getChannelData", (orig) => function getChannelData(ch) {
          const data = orig.apply(this, arguments);
          if (data && data.length && !noisedBuffers.has(data)) {
            noisedBuffers.add(data);
            const rng = makeRng((CFG.seed ^ 0x9e3779b9) + (ch | 0));
            const step = Math.max(1, Math.floor(data.length / 64));
            for (let i = 0; i < data.length; i += step) {
              data[i] = data[i] + (rng() - 0.5) * 1e-7;
            }
          }
          return data;
        });
      }
      if (typeof AnalyserNode !== "undefined") {
        wrapMethod(AnalyserNode.prototype, "getFloatFrequencyData", (orig) => function getFloatFrequencyData(arr) {
          const res = orig.apply(this, arguments);
          if (arr && arr.length) {
            const rng = makeRng(CFG.seed ^ 0x51f2c3d4);
            for (let i = 0; i < arr.length; i += 8) {
              if (Number.isFinite(arr[i])) arr[i] += (rng() - 0.5) * 1e-4;
            }
          }
          return res;
        });
      }
    }

    // 7. ClientRects 亚像素确定性偏移（防止 DOM 矩形几何指纹追踪）
    if (CFG.clientRects === "noise" && typeof Element !== "undefined") {
      const rng = makeRng(CFG.seed ^ 0x7f4a7c15);
      const dx = (rng() - 0.5) * 0.0004;
      const dy = (rng() - 0.5) * 0.0004;
      const shiftRect = (r) => {
        if (!r || typeof DOMRect === "undefined") return r;
        return new DOMRect(r.x + dx, r.y + dy, r.width + dx, r.height + dy);
      };
      wrapMethod(Element.prototype, "getBoundingClientRect", (orig) => function getBoundingClientRect() {
        return shiftRect(orig.apply(this, arguments));
      });
      wrapMethod(Element.prototype, "getClientRects", (orig) => function getClientRects() {
        const list = orig.apply(this, arguments);
        if (!list || !list.length) return list;
        const arr = [];
        for (let i = 0; i < list.length; i++) arr.push(shiftRect(list[i]));
        arr.item = (i) => arr[i] || null;
        return arr;
      });
    }

    // 8. 字体度量微扰（防本地字体枚举）
    if (CFG.fonts === "noise" && typeof CanvasRenderingContext2D !== "undefined") {
      const rng = makeRng(CFG.seed ^ 0x3c6ef372);
      const factor = 1 + (rng() - 0.5) * 0.0002;
      wrapMethod(CanvasRenderingContext2D.prototype, "measureText", (orig) => function measureText() {
        const m = orig.apply(this, arguments);
        if (m && typeof m.width === "number") {
          try {
            const w = m.width * factor;
            Object.defineProperty(m, "width", { get: () => w, configurable: true });
          } catch {}
        }
        return m;
      });
    }

    // 9. 媒体设备与电池信息脱敏
    if (CFG.mediaDevices === "mask" && typeof navigator !== "undefined") {
      if (navigator.mediaDevices && typeof navigator.mediaDevices.enumerateDevices === "function") {
        const rng = makeRng(CFG.seed ^ 0x6a09e667);
        const fakeId = () => Math.floor(rng() * 1e16).toString(16).padStart(16, "0");
        const fakeDevices = [
          { deviceId: "default", kind: "audioinput", label: "", groupId: fakeId() },
          { deviceId: "default", kind: "audiooutput", label: "", groupId: fakeId() },
          { deviceId: fakeId(), kind: "videoinput", label: "", groupId: fakeId() },
        ];
        wrapMethod(Object.getPrototypeOf(navigator.mediaDevices), "enumerateDevices", () => async function enumerateDevices() {
          return fakeDevices.map((d) => ({ ...d, toJSON: () => ({ ...d }) }));
        });
      }
      if (typeof navigator.getBattery === "function") {
        wrapMethod(Object.getPrototypeOf(navigator), "getBattery", () => async function getBattery() {
          return {
            charging: true,
            chargingTime: 0,
            dischargingTime: Infinity,
            level: 1,
            onchargingchange: null,
            onchargingtimechange: null,
            ondischargingtimechange: null,
            onlevelchange: null,
            addEventListener: () => {},
            removeEventListener: () => {},
            dispatchEvent: () => false,
          };
        });
      }
    }

    // 10. WebRTC 禁用模式（若用户显式选择 disabled）
    if (CFG.webrtc === "disabled" && typeof window !== "undefined") {
      for (const k of ["RTCPeerConnection", "webkitRTCPeerConnection", "mozRTCPeerConnection", "RTCDataChannel"]) {
        try {
          Object.defineProperty(window, k, { value: undefined, configurable: true, writable: false });
        } catch {}
      }
    }
  })();`;
}

function defaultWebGL(p) {
  const fp = p.fingerprint || {};
  if (fp.webglVendor && fp.webglRenderer) {
    return { vendor: fp.webglVendor, renderer: fp.webglRenderer };
  }
  if (p.device === "Pixel 8") {
    return { vendor: "ARM", renderer: "Mali-G715" };
  }
  if (p.device === "Galaxy S23") {
    return { vendor: "Qualcomm", renderer: "Adreno (TM) 740" };
  }
  const os = fp.os || "auto";
  const presets =
    os === "win" || (os === "auto" && process.platform === "win32")
      ? [
          ["Google Inc. (NVIDIA)", "ANGLE (NVIDIA, NVIDIA GeForce RTX 3060 Direct3D11 vs_5_0 ps_5_0, D3D11)"],
          ["Google Inc. (NVIDIA)", "ANGLE (NVIDIA, NVIDIA GeForce GTX 1660 SUPER Direct3D11 vs_5_0 ps_5_0, D3D11)"],
          ["Google Inc. (Intel)", "ANGLE (Intel, Intel(R) UHD Graphics 770 Direct3D11 vs_5_0 ps_5_0, D3D11)"],
          ["Google Inc. (AMD)", "ANGLE (AMD, AMD Radeon RX 6600 Direct3D11 vs_5_0 ps_5_0, D3D11)"],
        ]
      : os === "linux"
        ? [
            ["Google Inc. (Intel)", "ANGLE (Intel, Mesa Intel(R) UHD Graphics 630 (CFL GT2), OpenGL 4.6)"],
            ["Google Inc. (AMD)", "ANGLE (AMD, AMD Radeon RX 6600 (radeonsi, navi23, LLVM 15.0.7), OpenGL 4.6)"],
          ]
        : [
            ["Apple Inc.", "Apple M2"],
            ["Apple Inc.", "Apple M3"],
            ["Apple Inc.", "Apple M1 Pro"],
            ["Apple Inc.", "Apple M2 Pro"],
          ];
  const seed = Number(fp.seed) || 1;
  const [vendor, renderer] = presets[Math.abs(seed) % presets.length];
  return { vendor, renderer };
}

function parseScreen(raw) {
  if (typeof raw !== "string") return { w: 0, h: 0 };
  const m = raw.trim().match(/^(\d{3,4})\s*[x×]\s*(\d{3,4})$/i);
  if (!m) return { w: 0, h: 0 };
  return { w: Number(m[1]), h: Number(m[2]) };
}

function resolvePlatformString(p) {
  if (p.device) return "Linux armv8l";
  const os = p.fingerprint?.os || "auto";
  if (os === "win") return "Win32";
  if (os === "mac") return "MacIntel";
  if (os === "linux") return "Linux x86_64";
  return "";
}

function fingerprintPolicy(p) {
  const fp = p.fingerprint || {};
  const hw = p.hardware || {};
  const seed = Number(fp.seed) || 0x5a3c91e7;
  const gl = defaultWebGL(p);
  const scr = parseScreen(fp.screen);

  // 旧版 hardware 开关优先映射到 hide 模式以兼容已有测试与习惯
  const cpu = hw.cpu === true ? -1 : Number(fp.cpu) || 0;
  const ram = hw.ram === true ? -1 : Number(fp.ram) || 0;
  const hideGpu = hw.gpu === true || fp.webgl === "block";
  const hideWorkers = hw.cpu === true || hw.ram === true || hw.gpu === true;
  const webgl = hideGpu ? "block" : fp.webgl || "noise";
  const canvas = p.strict || fp.canvas === "block" ? "block" : fp.canvas || "noise";

  const cfg = {
    seed,
    cpu,
    ram,
    hideGpu,
    hideWorkers,
    webgl,
    webglVendor: gl.vendor,
    webglRenderer: gl.renderer,
    canvas,
    audio: fp.audio || "noise",
    clientRects: fp.clientRects || "noise",
    fonts: fp.fonts || "noise",
    mediaDevices: fp.mediaDevices || "mask",
    webrtc: fp.webrtc || "proxy_only",
    lang: p.lang && p.lang !== "system" ? p.lang : "",
    platform: resolvePlatformString(p),
    mobile: !!p.device,
    screenW: scr.w,
    screenH: scr.h,
  };

  const source = buildFingerprintScript(cfg);
  const attach = {
    autoAttach: true,
    waitForDebuggerOnStart: true,
    flatten: true,
    filter: ["iframe", "worker", "shared_worker", "service_worker"].map((type) => ({ type })),
  };

  const strictGuard = !!(hw.cpu || hw.ram || hw.gpu);

  const apply = async (debuggerApi) => {
    const applyToFrames = async (id) => {
      await debuggerApi.sendCommand("Page.enable", {}, id);
      if (hideWorkers) {
        await debuggerApi.sendCommand("Network.setBypassServiceWorker", { bypass: true }, id);
      }
      await debuggerApi.sendCommand(
        "Page.addScriptToEvaluateOnNewDocument",
        { source, runImmediately: true },
        id,
      );
    };
    const monitor = (id) =>
      debuggerApi.sendCommand("Target.setAutoAttach", attach, id);

    debuggerApi.on("message", async (_event, method, params) => {
      if (method !== "Target.attachedToTarget") return;
      const { sessionId: id, targetInfo, waitingForDebugger } = params;
      let injected = false;
      try {
        if (targetInfo.type === "iframe") {
          await applyToFrames(id);
          injected = true;
        } else {
          await debuggerApi.sendCommand("Runtime.evaluate", { expression: source }, id);
          injected = true;
        }
        await monitor(id).catch(() => {});
      } catch {
        // 目标可能在导航过程中提前销毁
      } finally {
        // 严格硬件隐藏模式下若注入失败则不放行（Fail-Closed）
        if (waitingForDebugger && (injected || !strictGuard)) {
          await debuggerApi
            .sendCommand("Runtime.runIfWaitingForDebugger", {}, id)
            .catch(() => {});
        }
      }
    });
    await applyToFrames();
    await monitor();
  };

  apply.strictGuard = strictGuard;
  apply.hideMemoryHint = ram === -1;
  return apply;
}

// 兼容旧导出名
function hardwarePolicy(options) {
  return fingerprintPolicy({ hardware: options || {}, fingerprint: { canvas: "real", webgl: "real", audio: "real", clientRects: "real", fonts: "real", mediaDevices: "real" } });
}

function removeMemoryHints(headers) {
  for (const key of Object.keys(headers)) {
    if (/^(?:sec-ch-)?device-memory$/i.test(key)) delete headers[key];
  }
}

module.exports = { fingerprintPolicy, hardwarePolicy, removeMemoryHints, defaultWebGL };
