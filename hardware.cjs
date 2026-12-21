// Opt-in data minimization. Never substitute a made-up hardware value.
const properties = {
  cpu: "hardwareConcurrency",
  ram: "deviceMemory",
  gpu: "gpu",
};
function restrictHardware(keys) {
  const proto = Object.getPrototypeOf(navigator);
  for (const key of keys) Reflect.deleteProperty(proto, key);
  // These contexts outlive a tab and cannot be guarded by its debugger.
  Reflect.deleteProperty(proto, "serviceWorker");
  Reflect.deleteProperty(globalThis, "SharedWorker");
}
function hardwarePolicy(options) {
  const keys = Object.entries(properties)
    .filter(([key]) => options?.[key] === true)
    .map(([, value]) => value);
  if (!keys.length) return null;
  const source =
    "(" + restrictHardware.toString() + ")(" + JSON.stringify(keys) + ")";
  const attach = {
    autoAttach: true,
    waitForDebuggerOnStart: true,
    flatten: true,
    filter: ["iframe", "worker"].map((type) => ({ type })),
  };
  return async (debuggerApi) => {
    const applyToFrames = async (id) => {
      await debuggerApi.sendCommand("Page.enable", {}, id);
      await debuggerApi.sendCommand(
        "Network.setBypassServiceWorker",
        { bypass: true },
        id,
      );
      await debuggerApi.sendCommand(
        "Page.addScriptToEvaluateOnNewDocument",
        { source, runImmediately: true },
        id,
      );
    };
    const monitor = (id) =>
      debuggerApi.sendCommand("Target.setAutoAttach", attach, id);
    // Auto-attach is scoped to a target. Cover nested workers and out-of-process frames.
    debuggerApi.on("message", async (_event, method, params) => {
      if (method !== "Target.attachedToTarget") return;
      const { sessionId: id, targetInfo, waitingForDebugger } = params;
      try {
        if (targetInfo.type === "iframe") await applyToFrames(id);
        else
          await debuggerApi.sendCommand(
            "Runtime.evaluate",
            { expression: source },
            id,
          );
        await monitor(id);
      } catch {
        // Worker targets can disappear during navigation or lack the Target domain.
      } finally {
        if (waitingForDebugger)
          await debuggerApi
            .sendCommand("Runtime.runIfWaitingForDebugger", {}, id)
            .catch(() => {});
      }
    });
    await applyToFrames();
    await monitor();
  };
}
function removeMemoryHints(headers) {
  for (const key of Object.keys(headers)) {
    if (/^(?:sec-ch-)?device-memory$/i.test(key)) delete headers[key];
  }
}
module.exports = { hardwarePolicy, removeMemoryHints };
