const { isIP } = require("node:net");
const { pathToFileURL } = require("node:url");
const path = require("node:path");
const { download, evidence, classify } = require("./intelligence.cjs");
const start = pathToFileURL(path.join(__dirname, "start.html")).href;
const endpoints = [
  ["IPQuery", "https://api.ipquery.io/?format=json"],
  ["ipwho.is", "https://ipwho.is/"],
  ["IP2Location", "https://api.ip2location.io/"],
];
const { evaluate, combine } = require("./scoring.cjs");
async function registration(sess, ip, signal) {
  const url =
    "https://stat.ripe.net/data/whois/data.json?resource=" +
    encodeURIComponent(ip);
  const data = JSON.parse(await download(sess, url, signal, 500000));
  const codes = new Set(
    data.data.records
      .flat()
      .filter((x) => x.key === "country" && /^[A-Z]{2}$/.test(x.value))
      .map((x) => x.value),
  );
  return codes.size === 1 ? [...codes][0] : null;
}
async function probeExit(sess, signal) {
  const issues = new Map(),
    durations = [];
  async function get([source, url]) {
    try {
      const startTime = performance.now();
      const raw = JSON.parse(await download(sess, url, signal, 150000));
      if (!isIP(raw.ip) || raw.success === false) throw Error();
      durations.push(performance.now() - startTime);
      return raw;
    } catch (err) {
      const message = String(err?.message);
      const reason = /^HTTP [0-9]{3}$/.test(message)
        ? message
        : /timed? ?out|timeout/i.test(message + " " + err?.name)
          ? "超时"
          : /ERR_(PROXY|TUNNEL)/.test(message)
            ? "隧道连接失败"
            : /ERR_(SSL|CERT)/.test(message)
              ? "TLS 失败"
              : /net::ERR/.test(message)
                ? "网络失败"
                : "响应无效";
      issues.set(source, reason);
      return null;
    }
  }
  const probes = [...endpoints];
  const responses = await Promise.all(probes.map(get));
  if (!signal.aborted && responses.filter(Boolean).length === 1) {
    const extra = ["IP.SB", "https://api.ip.sb/geoip"];
    probes.push(extra);
    responses.push(await get(extra));
  }
  signal.throwIfAborted();
  const result = combine(
    probes.map(([name], i) => ({
      name,
      status: responses[i] ? "已响应" : issues.get(name) || "无响应",
      data: responses[i],
    })),
  );
  durations.sort((a, b) => a - b);
  const mid = Math.floor(durations.length / 2);
  const latency = durations.length
    ? Math.round(
        (durations[mid] + durations[Math.floor((durations.length - 1) / 2)]) /
          2,
      )
    : null;
  return { result, latency };
}
async function scoreExit(sess, signal, { result, latency }) {
  if (!result.base) return { ...result, latency };
  const { base, records } = result;
  const [intel, reg] = await Promise.all([
    evidence(sess, signal, base.ip, base.asn),
    registration(sess, base.ip, signal).catch(() => null),
  ]);
  signal.throwIfAborted();
  return {
    ...base,
    latency,
    ...evaluate(base, records, intel, reg, classify(base.ip)),
  };
}
function bindInspection(wc, check) {
  wc.ipc.handle("environment:lookup", (e) => {
    if (
      !e.senderFrame ||
      e.senderFrame !== wc.mainFrame ||
      e.senderFrame.url.split("#")[0] !== start
    )
      return null;
    return check();
  });
}
async function lookup(sess, signal = new AbortController().signal) {
  return scoreExit(sess, signal, await probeExit(sess, signal));
}
module.exports = { bindInspection, probeExit, scoreExit, lookup };
