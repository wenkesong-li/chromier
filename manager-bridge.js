import { report } from "./scoring.cjs";
const { core, event } = window.__TAURI__;
const invoke = (op, a = null) => core.invoke("workspace", { op, a });
const handlers = {};
function emit(name, ...args) {
  for (const fn of handlers[name] || []) fn(...args);
}
let directAudit = null;
let batch = null,
  started = false;
async function scan(ids) {
  if (batch?.running || !ids.length) throw Error("请确认节点选择及运行状态");
  await invoke("beginScan");
  const queue = [...new Set(ids)];
  const current = (batch = {
    running: true,
    total: queue.length,
    scored: 0,
    partial: 0,
    failed: 0,
    done: 0,
    cancelled: false,
    states: Object.fromEntries(queue.map((id) => [id, "排队中"])),
  });
  const work = async () => {
    while (queue.length && !current.cancelled) {
      const id = queue.shift();
      current.states[id] = "检测中";
      emit("changed");
      let result;
      let tcpMs = null;
      try {
        // 同步执行出口纯净度探测与 TCP 节点延迟测量
        const [probeOutcome, pingOutcome] = await Promise.allSettled([
          invoke("probe", id),
          id === "@direct" ? Promise.resolve(null) : invoke("ping", id),
        ]);
        if (pingOutcome.status === "fulfilled" && typeof pingOutcome.value === "number") {
          tcpMs = pingOutcome.value;
        }
        if (probeOutcome.status === "rejected") {
          throw probeOutcome.reason;
        }
        const response = probeOutcome.value;
        result = report(response);
        const times = response.checks
          .map((x) => x.ms)
          .filter(Number.isFinite)
          .sort((a, b) => a - b);
        const m = Math.floor(times.length / 2);
        if (times.length)
          result.latency = Math.round(
            (times[m] + times[Math.floor((times.length - 1) / 2)]) / 2,
          );
        if (tcpMs !== null) result.tcpMs = tcpMs;
      } catch (e) {
        result = {
          error: String(e),
          time: Date.now(),
          score: null,
          ...(tcpMs !== null ? { tcpMs } : {}),
        };
      }
      if (current.cancelled) return;
      delete current.states[id];
      current.done++;
      if (result.error) current.failed++;
      else if (result.score == null) current.partial++;
      else current.scored++;
      try {
        if (id === "@direct") {
          directAudit = result;
          emit("changed");
        } else await invoke("audit", { id, result });
      } catch (e) {
        current.warning = String(e);
      }
    }
  };
  Promise.all([work(), work(), work()]).finally(async () => {
    try {
      await invoke("endScan");
    } catch {
      current.warning = "保存检测结果失败";
    }
    current.running = false;
    current.states = {};
    emit("changed");
  });
  return true;
}
const refresh = async () => {
  const { feeds } = await invoke("state");
  for (const f of feeds)
    if (f.remote && f.auto && Date.now() - f.time >= 3600000 && !batch?.running)
      await invoke("refresh", f.id).catch(() => {});
};
function startup(data) {
  if (started) return;
  started = true;
  setTimeout(async () => {
    for (const p of data.profiles)
      if (p.startup && !data.active.includes(p.id))
        await invoke("open", p.id).catch((e) => emit("warning", String(e)));
    refresh().catch(() => {});
  }, 300);
  setInterval(() => refresh().catch(() => {}), 60000);
}
event.listen("updateProgress", (e) => emit("updateProgress", e.payload));
event.listen("extensions", () => emit("extensions"));
event.listen("about", () => emit("about"));
event.listen("changed", () => emit("changed"));
event.listen("windowStats", (e) => emit("windowStats", e.payload));
event.listen("preview", (e) => emit("preview", e.payload));
event.listen("warning", (e) => emit("warning", e.payload));
window.api = {
  on(key, fn) {
    if (typeof fn !== "function") return () => {};
    (handlers[key] ??= []).push(fn);
    return () => {
      const list = handlers[key];
      if (!list) return;
      const idx = list.indexOf(fn);
      if (idx >= 0) list.splice(idx, 1);
    };
  },
  async call(op, a) {
    try {
      if (op === "scan") return { data: await scan(a) };
      if (op === "cancelScan" && batch) batch.cancelled = true;
      const data = await invoke(op, a);
      if (op === "state") {
        data.directAudit = directAudit;
        data.batch = batch ? { ...batch } : null;
        startup(data);
      }
      return { data };
    } catch (e) {
      return { error: String(e?.message || e) };
    }
  },
};
