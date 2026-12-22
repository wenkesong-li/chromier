// Public lists are downloaded as a whole. The address under review stays local.
const { app } = require("electron");
const fs = require("node:fs"),
  path = require("node:path"),
  zlib = require("node:zlib");
const day = 86400000,
  cache = new Map();
const root = () =>
  path.join(
    process.env.CHROMIER_LIBRARY_ROOT || app.getPath("userData"),
    "intelligence",
  );
const seed = () =>
  path.join(
    app.isPackaged
      ? path.resolve(
          process.resourcesPath,
          process.platform === "win32" ? "../.." : "../../..",
        )
      : __dirname,
    "vendor",
    "ipsum.txt.gz",
  );
async function download(sess, url, signal, limit = 4000000) {
  const res = await sess.fetch(url, {
    credentials: "omit",
    cache: "no-store",
    redirect: "error",
    signal: AbortSignal.any([signal, AbortSignal.timeout(6500)]),
  });
  if (!res.ok || !res.body) throw Error("HTTP " + res.status);
  const chunks = [];
  let size = 0;
  for await (const buf of res.body) {
    if ((size += buf.length) > limit) throw Error();
    chunks.push(buf);
  }
  return Buffer.concat(chunks).toString();
}
function decode(key, text) {
  if (key === "tor") {
    const { date, addresses } = JSON.parse(text);
    if (
      !Array.isArray(addresses) ||
      addresses.length < 200 ||
      !addresses.every((a) => require("node:net").isIP(a) === 4)
    )
      throw Error();
    return { date, set: new Set(addresses) };
  }
  if (key === "asn") {
    const rows = text
      .trim()
      .split("\n")
      .map((line) => JSON.parse(line));
    const meta = rows.pop();
    if (
      meta.type !== "metadata" ||
      rows.length !== meta.records ||
      !rows.length ||
      !rows.every((x) => Number.isInteger(x.asn))
    )
      throw Error();
    return {
      date: meta.timestamp * 1000,
      set: new Set(rows.map((x) => x.asn)),
      copyright: meta.copyright,
    };
  }
  const date = Date.parse(text.match(/^# Last update: (.+)$/m)?.[1]);
  const set = new Map();
  for (const [, ip, count] of text.matchAll(/^([0-9.]+)\s+(\d+)$/gm))
    set.set(ip, Number(count));
  if (set.size < 1000) throw Error();
  return { date, set };
}
function read(key, file) {
  try {
    const data = decode(
      key,
      zlib
        .gunzipSync(fs.readFileSync(file), { maxOutputLength: 16000000 })
        .toString(),
    );
    if (Number.isFinite(data.date) && data.date <= Date.now() + 3600000)
      return data;
  } catch {}
}
function init(key) {
  if (cache.has(key)) return cache.get(key);
  fs.mkdirSync(root(), { recursive: true, mode: 0o700 });
  const files = fs
    .readdirSync(root())
    .filter((x) => x.startsWith(key + "-") && x.endsWith(".gz"))
    .sort()
    .reverse();
  const entries = new Map();
  for (const file of files) {
    const data = read(key, path.join(root(), file));
    if (data && Date.now() - data.date < 8 * day) entries.set(data.date, data);
    else
      try {
        fs.unlinkSync(path.join(root(), file));
      } catch {}
  }
  if (key === "ipsum") {
    const data = read(key, seed());
    if (data && Date.now() - data.date < 8 * day) entries.set(data.date, data);
  }
  const record = { entries, next: 0 };
  cache.set(key, record);
  return record;
}
async function lists(key, sess, signal) {
  const c = init(key),
    now = Date.now();
  const latest = Math.max(0, ...c.entries.keys());
  if (
    now - latest > (key === "tor" ? day / 4 : day) &&
    now >= c.next &&
    !c.pending
  ) {
    c.pending = (async () => {
      const url =
        key === "tor"
          ? "https://check.torproject.org/torbulkexitlist"
          : key === "asn"
            ? "https://www.spamhaus.org/drop/asndrop.json"
            : "https://raw.githubusercontent.com/stamparm/ipsum/master/ipsum.txt";
      let text = await download(sess, url, signal, 12000000);
      if (key === "tor")
        text = JSON.stringify({
          date: now,
          addresses: text.trim().split(/\s+/),
        });
      const item = decode(key, text);
      if (
        !Number.isFinite(item.date) ||
        item.date > now + 3600000 ||
        item.date < now - 3 * day
      )
        throw Error();
      if (item.date > latest) {
        const file = path.join(root(), key + "-" + item.date + ".gz");
        const tmp = file + "." + require("node:crypto").randomUUID() + ".tmp";
        try {
          fs.writeFileSync(tmp, zlib.gzipSync(text, { level: 1 }), {
            mode: 0o600,
            flag: "wx",
          });
          fs.renameSync(tmp, file);
        } catch (err) {
          try { fs.rmSync(tmp, { force: true }); } catch {}
          throw err;
        }
        c.entries.set(item.date, item);
      }
      c.next = Date.now() + 6 * 3600000;
    })()
      .catch(() => {
        c.next = signal.aborted ? 0 : Date.now() + 60000;
      })
      .finally(() => {
        c.pending = null;
      });
  }
  await c.pending;
  for (const date of c.entries.keys()) {
    if (
      now - date > 8 * day ||
      (key !== "ipsum" && date < Math.max(...c.entries.keys()))
    ) {
      c.entries.delete(date);
      try {
        fs.unlinkSync(path.join(root(), key + "-" + date + ".gz"));
      } catch {}
    }
  }
  return [...c.entries.values()].sort((a, b) => b.date - a.date);
}
async function evidence(sess, signal, ip, asn) {
  const [ips, asns, tor] = await Promise.all([
    ip.includes(":") ? [] : lists("ipsum", sess, signal).catch(() => []),
    asn ? lists("asn", sess, signal).catch(() => []) : [],
    ip.includes(":") ? [] : lists("tor", sess, signal).catch(() => []),
  ]);
  const fresh = (item) => item && Date.now() - item.date < day * 3;
  const current = fresh(ips[0]) ? ips[0] : null;
  const prev = ips.filter(
    (x) => x !== current && Date.now() - x.date <= 7 * day,
  );
  const drop = fresh(asns[0]) ? asns[0] : null;
  return {
    tor: tor[0] && Date.now() - tor[0].date < day ? tor[0].set.has(ip) : null,
    hits: current ? current.set.get(ip) || 0 : null,
    ipDate: current?.date,
    history: prev.length ? prev.filter((x) => x.set.has(ip)).length : null,
    days: prev.length,
    blocked: drop ? drop.set.has(Number(asn.slice(2))) : null,
    asnDate: drop?.date,
    copyright: drop?.copyright,
  };
}
module.exports = { download, evidence };
let reader;
function classify(ip) {
  try {
    reader ??= new (require("mmdb-lib").Reader)(
      fs.readFileSync(
        path.join(
          app.isPackaged
            ? path.resolve(
                process.resourcesPath,
                process.platform === "win32" ? "../.." : "../../..",
              )
            : __dirname,
          "vendor",
          "openasn.mmdb",
        ),
      ),
    );
    const built = reader.metadata.buildEpoch.getTime();
    if (Date.now() - built > day * 90) return { expired: true };
    return { ...reader.get(ip), built };
  } catch {
    return {};
  }
}
module.exports.classify = classify;
