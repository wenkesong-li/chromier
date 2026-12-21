use super::*;
use flate2::{read::GzDecoder, write::GzEncoder, Compression};
use network::download;
use reqwest::Client;
use std::{
    collections::{BTreeMap, HashSet},
    io::Read,
    net::IpAddr,
    sync::OnceLock,
};
const DAY: u64 = 86400000;
enum Items {
    Ips(HashMap<String, u64>),
    Tor(HashSet<String>),
    Asns(HashSet<u64>, V),
}
#[derive(Default)]
struct Cache {
    entries: BTreeMap<u64, Items>,
    next: u64,
}
#[derive(Default)]
pub struct Lists {
    ips: tokio::sync::Mutex<Cache>,
    tor: tokio::sync::Mutex<Cache>,
    asn: tokio::sync::Mutex<Cache>,
    db: OnceLock<Option<maxminddb::Reader<Vec<u8>>>>,
}
fn parse(key: &str, raw: &str) -> Option<(u64, Items)> {
    match key {
        "tor" => {
            let v: V = serde_json::from_str(raw).ok()?;
            let addrs = v["addresses"].as_array()?;
            if addrs.len() < 200
                || !addrs
                    .iter()
                    .all(|x| text(x).parse::<std::net::Ipv4Addr>().is_ok())
            {
                return None;
            }
            Some((
                v["date"].as_u64()?,
                Items::Tor(addrs.iter().map(|a| text(a).into()).collect()),
            ))
        }
        "asn" => {
            let mut lines = raw.trim().lines();
            let m: V = serde_json::from_str(lines.next_back()?).ok()?;
            if m["type"] != "metadata" {
                return None;
            }
            let mut set = HashSet::new();
            for line in lines {
                let v: V = serde_json::from_str(line).ok()?;
                set.insert(v["asn"].as_u64()?);
            }
            if set.is_empty() || set.len() as u64 != m["records"].as_u64()? {
                return None;
            }
            Some((
                m["timestamp"].as_u64()?.checked_mul(1000)?,
                Items::Asns(set, m["copyright"].clone()),
            ))
        }
        _ => {
            let stamp = raw
                .lines()
                .find_map(|s| s.strip_prefix("# Last update: "))?;
            let ts = chrono::DateTime::parse_from_rfc2822(stamp)
                .ok()?
                .timestamp_millis() as u64;
            let set: HashMap<String, u64> = raw
                .lines()
                .filter_map(|s| {
                    let mut cols = s.split_whitespace();
                    let ip = cols.next()?;
                    ip.parse::<std::net::Ipv4Addr>().ok()?;
                    Some((ip.into(), cols.next()?.parse().ok()?))
                })
                .collect();
            (set.len() >= 1000).then_some((ts, Items::Ips(set)))
        }
    }
}
fn unpack(file: &Path) -> Option<String> {
    let mut s = String::new();
    GzDecoder::new(fs::File::open(file).ok()?)
        .take(16000000)
        .read_to_string(&mut s)
        .ok()?;
    Some(s)
}
impl Cache {
    async fn update(&mut self, c: &Client, root: &Path, res: &Path, key: &str) {
        let dir = root.join("intelligence");
        let t = now();
        let _ = fs::create_dir_all(&dir);
        if self.next == 0 {
            let mut files: Vec<_> = fs::read_dir(&dir)
                .into_iter()
                .flatten()
                .flatten()
                .filter(|f| {
                    f.file_name()
                        .to_string_lossy()
                        .starts_with(&format!("{key}-"))
                        && f.path().extension().is_some_and(|x| x == "gz")
                })
                .map(|f| f.path())
                .collect();
            if key == "ipsum" {
                files.push(res.join("vendor/ipsum.txt.gz"))
            }
            for file in files {
                if let Some((ts, items)) = unpack(&file).and_then(|s| parse(key, &s)) {
                    if ts <= t + 3600000 && t.saturating_sub(ts) < 8 * DAY {
                        self.entries.insert(ts, items);
                    } else if file.starts_with(&dir) {
                        let _ = fs::remove_file(file);
                    }
                }
            }
        }
        let last = self.entries.keys().next_back().copied().unwrap_or(0);
        if t >= self.next && t.saturating_sub(last) > if key == "tor" { DAY / 4 } else { DAY } {
            let url = match key {
                "tor" => "https://check.torproject.org/torbulkexitlist",
                "asn" => "https://www.spamhaus.org/drop/asndrop.json",
                _ => "https://raw.githubusercontent.com/stamparm/ipsum/master/ipsum.txt",
            };
            if let Ok(mut raw) = download(c, url, 12000000).await {
                if key == "tor" {
                    raw = json!({"date":t,"addresses":raw.split_whitespace().collect::<Vec<_>>()})
                        .to_string()
                }
                if let Some((ts, items)) = parse(key, &raw) {
                    if ts <= t + 3600000 && ts > last && t.saturating_sub(ts) < 3 * DAY {
                        let mut gz = GzEncoder::new(Vec::new(), Compression::fast());
                        if gz.write_all(raw.as_bytes()).is_ok() {
                            if let Ok(bytes) = gz.finish() {
                                let _ = storage::write(&dir.join(format!("{key}-{ts}.gz")), &bytes);
                            }
                        }
                        self.entries.insert(ts, items);
                    }
                }
            }
            self.next = t + 60000
        } else if self.next == 0 {
            self.next = t
        }
        let newest = self.entries.keys().next_back().copied().unwrap_or(0);
        self.entries.retain(|ts, _| {
            let keep = t.saturating_sub(*ts) < 8 * DAY && (key == "ipsum" || *ts == newest);
            if !keep {
                let _ = fs::remove_file(dir.join(format!("{key}-{ts}.gz")));
            }
            keep
        });
    }
}
impl Lists {
    async fn evidence(
        &self,
        client: &Client,
        root: &Path,
        res: &Path,
        ip: &str,
        asn: Option<u64>,
    ) -> V {
        let v4 = !ip.contains(':');
        tokio::join!(
            async {
                if v4 {
                    self.ips
                        .lock()
                        .await
                        .update(client, root, res, "ipsum")
                        .await
                }
            },
            async {
                if v4 {
                    self.tor.lock().await.update(client, root, res, "tor").await
                }
            },
            async {
                if asn.is_some() {
                    self.asn.lock().await.update(client, root, res, "asn").await
                }
            }
        );
        let mut e = json!({"hits":null,"history":null,"days":0,"blocked":null,"tor":null});
        let t = now();
        if v4 {
            let ips = self.ips.lock().await;
            let mut days = 0;
            let mut hits = 0;
            for (&ts, items) in ips.entries.iter().rev() {
                if let Items::Ips(set) = items {
                    if e["hits"].is_null() && t.saturating_sub(ts) < 3 * DAY {
                        e["hits"] = json!(set.get(ip).copied().unwrap_or(0));
                        e["ipDate"] = json!(ts)
                    } else if t.saturating_sub(ts) <= 7 * DAY {
                        days += 1;
                        if set.contains_key(ip) {
                            hits += 1
                        }
                    }
                }
            }
            if days > 0 {
                e["history"] = json!(hits);
                e["days"] = json!(days)
            }
            if let Some((&ts, Items::Tor(set))) = self.tor.lock().await.entries.last_key_value() {
                if t.saturating_sub(ts) < DAY {
                    e["tor"] = json!(set.contains(ip))
                }
            }
        }
        if let Some(n) = asn {
            if let Some((&ts, Items::Asns(set, copy))) =
                self.asn.lock().await.entries.last_key_value()
            {
                if t.saturating_sub(ts) < 3 * DAY {
                    e["blocked"] = json!(set.contains(&n));
                    e["asnDate"] = json!(ts);
                    e["copyright"] = copy.clone()
                }
            }
        }
        e
    }
    fn classify(&self, res: &Path, ip: IpAddr) -> V {
        let reader = self
            .db
            .get_or_init(|| maxminddb::Reader::open_readfile(res.join("vendor/openasn.mmdb")).ok());
        let Some(db) = reader else { return json!({}) };
        let built = db.metadata.build_epoch * 1000;
        if now().saturating_sub(built) > 90 * DAY {
            return json!({"expired":true});
        }
        let mut local = db.lookup::<V>(ip).ok().flatten().unwrap_or(json!({}));
        local["built"] = json!(built);
        local
    }
}
pub(crate) async fn get(c: &Client, name: &str, url: &str) -> V {
    let start = Instant::now();
    let result = download(c, url, 150000).await;
    let mut status = "响应无效".to_string();
    match result {
        Ok(s) => {
            if let Ok(mut d) = serde_json::from_str::<V>(&s) {
                if let Ok(ip) = text(&d["ip"]).parse::<IpAddr>() {
                    if d["success"] != false {
                        d["ip"] = json!(ip.to_string());
                        return json!({"name":name,"status":"已响应","ms":start.elapsed().as_millis(),"data":d});
                    }
                }
            }
        }
        Err(e) => status = e.to_string(),
    }
    json!({"name":name,"status":status})
}
async fn registration(c: &Client, ip: &str) -> Option<String> {
    let s = download(
        c,
        &format!("https://stat.ripe.net/data/whois/data.json?resource={ip}"),
        500000,
    )
    .await
    .ok()?;
    let raw: V = serde_json::from_str(&s).ok()?;
    let set: HashSet<_> = raw["data"]["records"]
        .as_array()?
        .iter()
        .flat_map(|x| x.as_array().into_iter().flatten())
        .filter(|r| r["key"] == "country")
        .map(|r| text(&r["value"]))
        .filter(|s| s.len() == 2 && s.bytes().all(|c| c.is_ascii_uppercase()))
        .collect();
    if set.len() == 1 {
        Some(set.into_iter().next()?.into())
    } else {
        None
    }
}
pub async fn probe(root: PathBuf, res: PathBuf, node: Option<V>, lists: Arc<Lists>) -> Res<V> {
    let path = res.clone();
    let tunnel = if let Some(node) = node {
        Some(tauri::async_runtime::spawn_blocking(move || network::tunnel(&path, &node)).await??)
    } else {
        None
    };
    let mut builder = Client::builder().no_proxy();
    if let Some(t) = &tunnel {
        builder = builder.proxy(reqwest::Proxy::all(format!("http://127.0.0.1:{}", t.port))?);
    }
    let c = builder
        .timeout(Duration::from_millis(6500))
        .redirect(reqwest::redirect::Policy::none())
        .build()?;
    let (a, b, d) = tokio::join!(
        get(&c, "IPQuery", "https://api.ipquery.io/?format=json"),
        get(&c, "ipwho.is", "https://ipwho.is/"),
        get(&c, "IP2Location", "https://api.ip2location.io/")
    );
    let mut checks = vec![a, b, d];
    if checks.iter().filter(|r| r["data"].is_object()).count() == 1 {
        checks.push(get(&c, "IP.SB", "https://api.ip.sb/geoip").await)
    }
    let rows: Vec<_> = checks.iter().filter_map(|r| r.get("data")).collect();
    if rows.len() < 2 || rows.iter().any(|r| r["ip"] != rows[0]["ip"]) {
        return Ok(json!({"checks":checks}));
    }
    let ip = text(&rows[0]["ip"]);
    let asn = rows.iter().find_map(|d| {
        [&d["connection"]["asn"], &d["isp"]["asn"], &d["asn"]]
            .iter()
            .find_map(|v| {
                v.as_u64().or_else(|| {
                    text(v)
                        .to_ascii_uppercase()
                        .trim_start_matches("AS")
                        .parse()
                        .ok()
                })
            })
    });
    let (intel, reg) = tokio::join!(
        lists.evidence(&c, &root, &res, ip, asn),
        registration(&c, ip)
    );
    let local = lists.classify(&res, ip.parse()?);
    Ok(json!({"checks":checks,"intel":intel,"reg":reg,"local":local}))
}
