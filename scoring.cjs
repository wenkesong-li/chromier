function normalize(d, source) {
  if (!d.ip || d.success === false) throw Error();
  const loc = d.location || d,
    isp = d.connection || d.isp || {};
  const asn = String(isp.asn || d.asn || "").replace(/^as/i, "");
  const code = loc.country_code;
  return {
    ip: d.ip.includes(":")
      ? new URL("https://[" + d.ip + "]").hostname.slice(1, -1)
      : d.ip,
    source,
    asn: /^[1-9]\d*$/.test(asn) ? "AS" + asn : null,
    code: /^[A-Z]{2}$/.test(code) ? code : null,
    country: loc.country || loc.country_name,
    region: loc.region || loc.state || loc.region_name,
    city: loc.city || loc.city_name,
    org: isp.org || d.as || d.asn_organization,
    isp: typeof isp === "string" ? isp : isp.isp,
    postal: loc.zipcode || loc.postal || loc.zip_code,
    zone: loc.timezone?.id || loc.timezone,
    coords: [loc.latitude, loc.longitude].every(Number.isFinite)
      ? [loc.latitude, loc.longitude].map((v) => v.toFixed(3)).join(", ")
      : null,
    risk: d.risk || {},
    proxy: d.is_proxy,
  };
}
const date = (t) => new Date(t).toISOString().slice(0, 10);
function evaluate(base, records, intel, reg, local) {
  const r = base.risk;
  const proxy = records.find((x) => x.source === "IP2Location")?.proxy;

  const conflict = !!(base.asn && local.asn && base.asn !== "AS" + local.asn);
  const kind = conflict ? null : local.core_verdict;
  const offline = local.built
    ? "OpenASN · " +
      date(local.built) +
      (conflict ? "（ASN 不同，未采用）" : "")
    : "OpenASN 快照不可用";
  const tor = r.is_tor === true || kind === "tor" || intel.tor === true,
    relay = r.is_proxy === true || proxy === true || kind === "relay",
    vpn =
      r.is_vpn === true ||
      kind === "vpn" ||
      (!conflict && local.vpn_range === true);
  const knownType = [
    "residential_isp",
    "hosting",
    "business",
    "mobile",
    "vpn",
  ].includes(kind);
  const dc =
    kind === "hosting" ||
    (!conflict && local.datacenter_range === true) ||
    r.is_datacenter === true
      ? true
      : knownType
        ? false
        : r.is_datacenter;
  const mobile =
    kind === "mobile" || r.is_mobile === true
      ? true
      : knownType
        ? false
        : r.is_mobile;
  function mark(hit, ...values) {
    return hit ? true : values.some((v) => v === false) ? false : null;
  }
  const indicators = [
    { label: "Tor 出口", hit: mark(tor, r.is_tor, intel.tor) },
    { label: "公开代理", hit: mark(relay, r.is_proxy, proxy) },
    {
      label: "VPN 网络",
      hit: mark(vpn, r.is_vpn, knownType ? local.vpn_range : null),
    },
    { label: "机房网络", hit: dc ?? null },
    { label: "移动网络", hit: mobile ?? null },
    { label: "黑名单", hit: intel.hits === null ? null : intel.hits > 0 },
  ];
  const complete = [r.is_tor, r.is_proxy, r.is_vpn].every(
    (x) => typeof x === "boolean",
  );
  const fallback =
    !complete && indicators.slice(0, 3).every((x) => x.hit !== null);
  const anonymousKnown = complete || fallback || tor || relay || vpn;
  const network =
    dc && mobile
      ? "网络类型有冲突"
      : dc
        ? "机房 / 托管"
        : mobile
          ? "移动网络"
          : kind === "residential_isp"
            ? "运营商宽带（疑似家宽）"
            : kind === "business"
              ? "企业网络"
              : kind === "vpn"
                ? "VPN 服务商"
                : dc === false && mobile === false
                  ? "非机房 · 家宽待核实"
                  : "用途未知";
  const countries = records.map((x) => x.code).filter(Boolean),
    asns = records.map((x) => x.asn).filter(Boolean);
  const consensus = countries.length >= 2 && asns.length >= 2;
  const consistent =
    !conflict && new Set(countries).size === 1 && new Set(asns).size === 1;
  const aligned =
    reg && base.code && new Set(countries).size === 1
      ? reg === base.code
      : null;
  const dims = [];
  function item(name, weight, loss, reason) {
    dims.push({ name, weight, loss, reason });
  }
  const h = intel.hits;
  item(
    "黑名单",
    25,
    h === null ? null : h >= 3 ? 25 : h === 2 ? 16 : h === 1 ? 6 : 0,
    h === null
      ? "IPv6 或缺少有效快照"
      : "IPsum · " + date(intel.ipDate) + " · 命中 " + h + " 个列表",
  );
  item(
    "近期记录",
    15,
    intel.history === null ? null : h > 0 ? 0 : Math.min(15, 5 * intel.history),
    intel.history === null
      ? "尚无过去 7 天的其他快照"
      : intel.days +
          " 份历史快照中命中 " +
          intel.history +
          " 份" +
          (h > 0 ? "，本期已计扣分" : ""),
  );
  item(
    "匿名网络",
    25,
    tor ? 25 : relay ? 20 : vpn ? 14 : complete || fallback ? 0 : null,
    tor
      ? "Tor 出口"
      : relay
        ? "公开代理"
        : vpn
          ? "VPN 网络"
          : complete
            ? "未发现 Tor、公开代理或 VPN"
            : fallback
              ? "Tor 名单、IP2Location 与 OpenASN 均未命中"
              : "标记不完整",
  );
  item(
    "网络类型",
    10,
    typeof dc !== "boolean" ? null : dc && !tor && !relay && !vpn ? 7 : 0,
    network +
      (kind ? " · OpenASN" : "") +
      (dc && (tor || relay || vpn) ? "，与匿名网络不重复扣分" : ""),
  );
  item(
    "ASN 信誉",
    10,
    intel.blocked === null ? null : intel.blocked ? 10 : 0,
    intel.blocked === null
      ? "缺少有效 ASN 名单"
      : "ASN-DROP · " +
          date(intel.asnDate) +
          (intel.blocked ? " · 命中" : " · 未命中"),
  );
  item(
    "注册地区",
    5,
    aligned === null ? null : aligned ? 0 : 3,
    aligned === null
      ? "注册地或定位不足"
      : "登记 " + reg + " / 定位 " + base.code,
  );
  item(
    "出口复核",
    5,
    records.length >= 2 ? 0 : null,
    records.length + " 个服务返回相同 IP，仅代表本轮",
  );
  item(
    "数据一致性",
    5,
    consensus ? (consistent ? 0 : 5) : null,
    consensus
      ? consistent
        ? "国家和 ASN 一致"
        : "国家或 ASN 存在差异"
      : "缺少交叉数据",
  );
  const valid = dims.filter((d) => d.loss !== null);
  const coverage = valid.reduce((s, d) => s + d.weight, 0);
  const lost = valid.reduce((s, d) => s + d.loss, 0);
  // Missing evidence cannot produce a perfect result. Strong signals impose a ceiling, not a second penalty.
  const limit = Math.min(
    intel.blocked ? 19 : 100,
    h >= 3 ? 29 : h === 2 ? 49 : 100,
    tor ? 29 : relay ? 59 : vpn ? 69 : 100,
    dc ? 79 : 100,
  );
  const score =
    coverage >= 50 &&
    records.length >= 2 &&
    (anonymousKnown ||
      (h !== null && typeof proxy === "boolean" && knownType)) &&
    typeof dc === "boolean"
      ? Math.min(
          limit,
          Math.max(0, Math.round(100 - lost - (100 - coverage) * 0.3)),
        )
      : null;
  const summary =
    score === null
      ? "出口或风险证据不足，暂不评分"
      : "分项扣 " +
        lost +
        " 分，缺失折减 " +
        Number(((100 - coverage) * 0.3).toFixed(1)) +
        " 分" +
        (limit < 100 ? "，风险上限 " + limit + " 分" : "") +
        "。";
  return {
    score,
    indicators,
    summary,
    offline,
    network,
    dims,
    coverage,
    limit,
    lost,
    confidence:
      score === null
        ? "不足"
        : coverage >= 90 &&
            complete &&
            consensus &&
            consistent &&
            records.length >= 3
          ? "高"
          : coverage >= 70 && consensus && consistent && anonymousKnown
            ? "中"
            : "低",
    registered: reg,
    copyright: intel.copyright,
  };
}
function combine(probes) {
  const records = probes
    .filter((x) => x.data)
    .map((x) => normalize(x.data, x.name));
  const checks = probes.map(({ name, status }) => ({ name, status }));
  if (!records.length)
    return { error: "出口请求失败", checks, time: Date.now(), score: null };
  const base = {
    ...records[0],
    checks,
    time: Date.now(),
    source: records.map((x) => x.source).join(" + "),
    missing: probes.filter((x) => !x.data).map((x) => x.name),
  };
  if (records.some((x) => x.ip !== base.ip))
    return {
      ...base,
      mismatch: true,
      score: null,
      network: "多出口 · 暂不合并",
      dims: [],
      indicators: [],
    };
  for (const k of [
    "code",
    "asn",
    "org",
    "isp",
    "country",
    "zone",
    "city",
    "region",
    "postal",
    "coords",
  ])
    base[k] = records.find((x) => x[k])?.[k] || null;
  if (records.length < 2)
    return {
      ...base,
      score: null,
      network: "单一出口来源",
      dims: [],
      indicators: [],
      summary: "至少需要两个出口来源",
    };
  return { base, records };
}
function report({ checks, intel, reg, local }) {
  const result = combine(checks);
  if (!result.base) return result;
  const { base, records } = result;
  return { ...base, ...evaluate(base, records, intel, reg, local) };
}
module.exports = { normalize, evaluate, report, combine };
