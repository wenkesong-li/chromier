// Country hints are defaults for localization, never a claim about the user's language.
function languageFor(code) {
  if (!/^[A-Z]{2}$/.test(code) || code === "ZZ") return null;
  try {
    const region = new Intl.DisplayNames(["en"], {
      type: "region",
      fallback: "none",
    }).of(code);
    if (!region) return null;
    const language = new Intl.Locale("und-" + code).maximize().language;
    return language && language !== "und" ? language + "-" + code : null;
  } catch {
    return null;
  }
}
function zoneFor(value) {
  if (
    typeof value !== "string" ||
    !/^(?:UTC|[A-Za-z_]+\/[A-Za-z0-9_+\-/]+)$/.test(value)
  )
    return null;
  try {
    return new Intl.DateTimeFormat("en", { timeZone: value }).resolvedOptions()
      .timeZone;
  } catch {
    return null;
  }
}
function coordinates(raw) {
  if (
    typeof raw !== "string" ||
    !/^-?\d+(?:\.\d+)?,\s*-?\d+(?:\.\d+)?$/.test(raw)
  )
    return null;
  const [lat, lon] = raw.split(",").map(Number);
  if (Math.abs(lat) > 90 || Math.abs(lon) > 180 || (lat === 0 && lon === 0))
    return null;
  return { lat, lon };
}
function resolveRegion(profile, exit, records = []) {
  const flags = profile.follow || {};
  const valid = exit?.ip && !exit?.error && !exit?.mismatch;
  const codes = new Set(records.map((r) => r.code).filter(Boolean));
  const zones = new Set(records.map((r) => zoneFor(r.zone)).filter(Boolean));
  const conflict = codes.size > 1 || records.some((r) => r.ip !== exit?.ip);
  const usable = valid && !conflict;
  const zone =
    usable && zones.size <= 1 ? zoneFor(exit.zone) || [...zones][0] : null;
  const lang = usable ? languageFor(exit.code) : null;
  const gps = usable && zones.size <= 1 ? coordinates(exit.coords) : null;
  const missing = [];
  if (flags.gps && !gps) missing.push("GPS 已关闭");
  if (flags.zone && !zone) missing.push("时区沿用原设置");
  if (flags.lang && !lang) missing.push("语言沿用原设置");
  const issue =
    conflict || exit?.mismatch
      ? "出口不一致"
      : !valid
        ? "出口检测失败"
        : "地区信息不足";
  return {
    gps: flags.gps ? gps : profile.gps,
    zone: flags.zone && zone ? zone : profile.zone,
    lang: flags.lang && lang ? lang : profile.lang,
    note: missing.length ? [issue, ...missing].join(" · ") : "",
  };
}
module.exports = { resolveRegion };
