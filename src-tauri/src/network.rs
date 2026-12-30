use super::*;
use base64::{
    engine::general_purpose::{STANDARD, URL_SAFE_NO_PAD},
    Engine,
};
use ring::rand::{SecureRandom, SystemRandom};
use std::collections::{HashMap, VecDeque};
use std::net::{IpAddr, Ipv4Addr, TcpListener, TcpStream, ToSocketAddrs};
use url::Url;

const MAX_NODES_PER_FEED: usize = 2000;

/// 判断 IP 是否属于回环、私有内网、链路本地、云元数据或保留地址（防 SSRF / 内网扫描）
pub fn is_restricted_ip(ip: IpAddr) -> bool {
    match ip {
        IpAddr::V4(v4) => is_restricted_v4(v4),
        IpAddr::V6(v6) => {
            if let Some(v4) = v6.to_ipv4_mapped() {
                return is_restricted_v4(v4);
            }
            let segs = v6.segments();
            v6.is_loopback()
                || v6.is_unspecified()
                || v6.is_multicast()
                || (segs[0] & 0xfe00) == 0xfc00 // ULA fc00::/7
                || (segs[0] & 0xffc0) == 0xfe80 // Link-local fe80::/10
                || (segs[0] == 0x2001 && segs[1] == 0x0db8) // Documentation
        }
    }
}

fn is_fake_ip_v4(v4: Ipv4Addr) -> bool {
    let [a, b, _, _] = v4.octets();
    a == 198 && (18..=19).contains(&b) // Benchmark / Clash & sing-box TUN fake-ip
}

fn is_fake_ip(ip: IpAddr) -> bool {
    match ip {
        IpAddr::V4(v4) => is_fake_ip_v4(v4),
        IpAddr::V6(v6) => v6.to_ipv4_mapped().is_some_and(is_fake_ip_v4),
    }
}

fn is_restricted_v4(v4: Ipv4Addr) -> bool {
    let [a, b, _, _] = v4.octets();
    v4.is_loopback()
        || v4.is_private()
        || v4.is_link_local()
        || v4.is_unspecified()
        || v4.is_broadcast()
        || v4.is_multicast()
        || v4.is_documentation()
        || a == 0
        || (a == 100 && (64..=127).contains(&b)) // CGNAT 100.64.0.0/10
        || is_fake_ip_v4(v4)
}

/// 校验远程订阅地址合法性，阻止回环/内网 SSRF 和携带凭据的链接
pub fn validate_public_url(raw: &str) -> Res<Url> {
    let u = Url::parse(raw).map_err(|_| "订阅地址格式无效")?;
    if !matches!(u.scheme(), "http" | "https") {
        return Err("订阅地址仅支持 HTTP 或 HTTPS".into());
    }
    if !u.username().is_empty() || u.password().is_some() {
        return Err("订阅地址不允许包含内嵌凭据".into());
    }
    let host = u.host_str().ok_or("订阅地址缺少主机名")?;
    let host_lower = host.to_ascii_lowercase();
    if host_lower == "localhost"
        || host_lower.ends_with(".localhost")
        || host_lower.ends_with(".local")
        || host_lower.ends_with(".internal")
    {
        return Err("安全策略禁止访问本机或内网订阅地址".into());
    }
    if let Ok(ip) = host.trim_matches(['[', ']']).parse::<IpAddr>() {
        if is_restricted_ip(ip) {
            return Err("安全策略禁止访问本机或内网 IP".into());
        }
    } else {
        let port = u.port_or_known_default().unwrap_or(443);
        if let Ok(addrs) = (host, port).to_socket_addrs() {
            for addr in addrs {
                if is_restricted_ip(addr.ip()) && !is_fake_ip(addr.ip()) {
                    return Err("安全策略禁止解析至本机或内网地址".into());
                }
            }
        }
    }
    Ok(u)
}

fn decode(s: &str) -> Res<String> {
    let clean = s.split_whitespace().collect::<String>();
    Ok(String::from_utf8(STANDARD.decode(&clean).or_else(|_| {
        URL_SAFE_NO_PAD.decode(
            clean
                .trim_end_matches('=')
                .replace('+', "-")
                .replace('/', "_"),
        )
    })?)?)
}

fn unescape(s: &str) -> String {
    percent_encoding::percent_decode_str(s)
        .decode_utf8_lossy()
        .into_owned()
}

fn uri(line: &str) -> Res<V> {
    let (head, hash) = line.split_once('#').unwrap_or((line, ""));
    let (head, qs) = head.split_once('?').unwrap_or((head, ""));
    let q: HashMap<_, _> = url::form_urlencoded::parse(qs.as_bytes()).collect();
    let get = |k: &str| q.get(k).map(|v| v.as_ref()).unwrap_or("");
    let (kind, address) = head.split_once("://").ok_or("节点格式不正确")?;
    let mut raw = address.to_string();
    if kind == "vless" && !address.contains('@') {
        raw = decode(address)?
            .strip_prefix("auto:")
            .ok_or("节点格式不正确")?
            .into()
    }
    if kind == "ss" && !address.contains('@') {
        raw = decode(address)?
    }
    let u = Url::parse(&format!("node://{raw}"))?;
    let mut username = unescape(u.username());
    let mut password = unescape(u.password().unwrap_or_default());
    if kind == "ss" && password.is_empty() {
        let auth = decode(&username)?;
        let (a, b) = auth.split_once(':').ok_or("节点格式不正确")?;
        username = a.into();
        password = b.into();
    }
    let host = u.host_str().ok_or("无主机")?;
    let name = if !hash.is_empty() {
        unescape(hash)
    } else if !get("remark").is_empty() {
        get("remark").into()
    } else {
        host.into()
    };
    let skip_verify = matches!(
        get("allowInsecure").to_ascii_lowercase().as_str(),
        "1" | "true"
    ) || matches!(get("insecure").to_ascii_lowercase().as_str(), "1" | "true")
        || matches!(
            get("skip-cert-verify").to_ascii_lowercase().as_str(),
            "1" | "true"
        );
    let mut x = json!({
        "name": name,
        "type": kind,
        "server": host,
        "port": u.port(),
        "username": username,
        "uuid": username,
        "cipher": username,
        "password": if matches!(kind, "trojan" | "anytls") { &username } else { &password },
        "network": get("type"),
        "tls": matches!(get("security"), "tls" | "reality") || get("tls") == "1",
        "sni": get("sni"),
        "skip-cert-verify": skip_verify,
        "client-fingerprint": get("fp"),
        "flow": get("flow")
    });
    if !get("pbk").is_empty() {
        x["reality-opts"] = json!({"public-key": get("pbk"), "short-id": get("sid")});
    }
    if get("type") == "ws" {
        x["ws-opts"] = json!({"path": get("path")});
        if !get("host").is_empty() {
            x["ws-opts"]["headers"] = json!({"Host": get("host")});
        }
    }
    if !get("plugin").is_empty() {
        return Err("不支持插件".into());
    }
    Ok(x)
}

fn convert(x: &V) -> Res<V> {
    let kind = match text(&x["type"]) {
        "socks5" => "socks",
        "https" => "http",
        "ss" => "shadowsocks",
        k => k,
    };
    let server = text(&x["server"]).trim().trim_matches(['[', ']']);
    let field = |k: &str| match &x[k] {
        V::Number(n) => n.to_string(),
        s => text(s).into(),
    };
    let port = field("port").parse::<u16>()?;
    if !matches!(
        kind,
        "http" | "socks" | "vless" | "shadowsocks" | "trojan" | "anytls"
    ) || server.is_empty()
        || server.len() > 253
        || server.chars().any(char::is_control)
        || port == 0
        || !x["plugin"].is_null()
        || !x["dialer-proxy"].is_null()
    {
        return Err("节点无效".into());
    }
    let mut out = json!({"type": kind, "server": server, "server_port": port});
    if kind == "vless" {
        let uid = field("uuid");
        if uid.is_empty() || uid.len() > 64 {
            return Err("缺少有效 UUID".into());
        }
        out["uuid"] = json!(uid);
        let flow = field("flow");
        if !flow.is_empty() {
            if flow.len() > 64 || !flow.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'-') {
                return Err("无效的 VLESS flow 参数".into());
            }
            out["flow"] = json!(flow);
        }
    } else {
        if matches!(kind, "http" | "socks") && !field("username").is_empty() {
            out["username"] = json!(field("username"));
        }
        if !field("password").is_empty() {
            out["password"] = json!(field("password"));
        }
        if kind == "shadowsocks" {
            let cipher = field("cipher");
            if cipher.is_empty()
                || cipher.len() > 64
                || !cipher
                    .bytes()
                    .all(|b| b.is_ascii_alphanumeric() || b == b'-' || b == b'_')
            {
                return Err("无效的加密方式".into());
            }
            out["method"] = json!(cipher);
        }
    }
    let r = &x["reality-opts"];
    if x["tls"] == true || !r.is_null() || matches!(text(&x["type"]), "https" | "anytls" | "trojan")
    {
        let sni = [text(&x["sni"]), text(&x["servername"]), server]
            .into_iter()
            .find(|s| !s.is_empty())
            .unwrap_or(server);
        out["tls"] = json!({"enabled": true, "server_name": sni});
        let skip_verify = x["skip-cert-verify"] == true
            || x["insecure"] == true
            || matches!(
                text(&x["skip-cert-verify"]).to_ascii_lowercase().as_str(),
                "1" | "true"
            )
            || matches!(
                text(&x["insecure"]).to_ascii_lowercase().as_str(),
                "1" | "true"
            );
        if skip_verify && r.is_null() {
            out["tls"]["insecure"] = json!(true);
        }
        let fp = field("client-fingerprint");
        if !fp.is_empty() || !r.is_null() {
            let valid_fp = if fp.is_empty() { "chrome" } else { fp.as_str() };
            if !valid_fp
                .bytes()
                .all(|b| b.is_ascii_alphanumeric() || b == b'_' || b == b'-')
            {
                return Err("无效的 TLS 指纹".into());
            }
            out["tls"]["utls"] = json!({"enabled": true, "fingerprint": valid_fp});
        }
        if !r.is_null() {
            let pbk = text(&r["public-key"]).trim();
            if pbk.is_empty() || pbk.len() > 128 {
                return Err("无效的 Reality 公钥".into());
            }
            out["tls"]["reality"] = json!({
                "enabled": true,
                "public_key": pbk,
                "short_id": text(&r["short-id"]).trim()
            });
        }
    }
    match text(&x["network"]) {
        "" | "tcp" => {}
        "ws" => {
            let w = &x["ws-opts"];
            let ws_path = text(&w["path"]);
            out["transport"] = json!({
                "type": "ws",
                "path": if ws_path.is_empty() { "/" } else { ws_path }
            });
            if let Some(headers) = w["headers"].as_object() {
                let mut clean_headers = serde_json::Map::new();
                for (k, v) in headers {
                    if let Some(s) = v.as_str() {
                        if k.len() <= 64
                            && s.len() <= 512
                            && !k.chars().any(char::is_control)
                            && !s.chars().any(char::is_control)
                        {
                            clean_headers.insert(k.clone(), json!(s));
                        }
                    }
                }
                if !clean_headers.is_empty() {
                    out["transport"]["headers"] = V::Object(clean_headers);
                }
            }
        }
        _ => return Err("不支持的传输协议".into()),
    }
    let name: String = x["name"]
        .as_str()
        .unwrap_or(server)
        .chars()
        .take(120)
        .collect();
    Ok(json!({"name": name, "out": out}))
}

pub async fn download(client: &reqwest::Client, url: &str, limit: usize) -> Res<String> {
    let mut res = client.get(url).send().await.map_err(|e| {
        if e.is_timeout() {
            "请求超时"
        } else {
            "网络失败"
        }
    })?;
    if !res.status().is_success() {
        return Err(format!("HTTP {}", res.status().as_u16()).into());
    }
    let mut bytes = Vec::new();
    while let Some(chunk) = res.chunk().await.map_err(|_| "网络中断")? {
        if bytes.len() + chunk.len() > limit {
            return Err("响应过大".into());
        }
        bytes.extend_from_slice(&chunk);
    }
    Ok(String::from_utf8(bytes)?)
}

pub async fn refresh(mut f: V, input: Option<String>) -> Res<V> {
    let mut data = if let Some(input) = input {
        input
    } else {
        let target_url = text(&f["url"]).to_string();
        validate_public_url(&target_url)?;
        let redirect_policy = reqwest::redirect::Policy::custom(|attempt| {
            if attempt.previous().len() >= 5 {
                return attempt.error("重定向次数过多");
            }
            if validate_public_url(attempt.url().as_str()).is_err() {
                return attempt.error("安全策略阻止重定向到受限地址");
            }
            attempt.follow()
        });
        let c = reqwest::Client::builder()
            .timeout(Duration::from_secs(15))
            .redirect(redirect_policy)
            .user_agent("ClashMeta")
            .build()?;
        download(&c, &target_url, 8388608).await?
    };
    if data.len() > 8388608 {
        return Err("订阅过大".into());
    }
    if !data.contains("proxies:") && !data.contains("://") {
        data = decode(&data).map_err(|_| "请检查订阅格式")?;
    }
    let rows: Vec<V> = if data.trim_start().starts_with("proxies:") || data.contains("\nproxies:") {
        let parsed: V = serde_yaml::from_str(&data).map_err(|_| "请检查 YAML 格式")?;
        parsed["proxies"]
            .as_array()
            .ok_or("未找到节点列表")?
            .iter()
            .take(MAX_NODES_PER_FEED)
            .cloned()
            .collect()
    } else {
        data.lines()
            .filter(|s| s.contains("://"))
            .take(MAX_NODES_PER_FEED)
            .map(|s| uri(s.trim()).unwrap_or(V::Null))
            .collect()
    };
    let mut by_name: HashMap<(String, String), VecDeque<V>> = HashMap::new();
    let key = |x: &V| {
        (
            text(&x["name"]).to_string(),
            text(&x["out"]["type"]).to_string(),
        )
    };
    for n in f["nodes"].take().as_array().into_iter().flatten() {
        by_name.entry(key(n)).or_default().push_back(n.clone());
    }
    let mut nodes = vec![];
    for x in &rows {
        if let Ok(mut n) = convert(x) {
            if let Some(prev) = by_name.get_mut(&key(&n)).and_then(VecDeque::pop_front) {
                n["id"] = prev["id"].clone();
                if prev["out"] == n["out"] {
                    n["audit"] = prev["audit"].clone();
                    n["trend"] = prev["trend"].clone();
                }
            } else {
                n["id"] = json!(uuid());
            }
            nodes.push(n);
        }
    }
    if nodes.is_empty() {
        return Err("未找到支持的节点，请检查格式".into());
    }
    f["time"] = json!(now());
    f["skipped"] = json!(rows.len() - nodes.len());
    f["nodes"] = V::Array(nodes);
    Ok(f)
}

pub fn ping(n: &V) -> i64 {
    let t = Instant::now();
    let server = text(&n["server"]).trim().trim_matches(['[', ']']);
    let is_ip = server.parse::<IpAddr>().is_ok();
    let local_relay = matches!(text(&n["type"]), "http" | "socks");
    let Ok(addrs) = (server, n["server_port"].as_u64().unwrap_or(0) as u16).to_socket_addrs()
    else {
        return -1;
    };
    let mut valid = addrs.filter(|a| {
        let ip = a.ip();
        !is_restricted_ip(ip)
            || (!is_ip && is_fake_ip(ip))
            || (local_relay && ip.is_loopback())
    });
    if valid.any(|a| TcpStream::connect_timeout(&a, Duration::from_secs(4)).is_ok()) {
        t.elapsed().as_millis() as i64
    } else {
        -1
    }
}

pub struct Tunnel {
    pub proc: Child,
    pub port: u16,
    pub auth: Option<(String, String)>,
}

impl Tunnel {
    pub fn proxy_url(&self) -> String {
        if let Some((u, p)) = &self.auth {
            format!("http://{u}:{p}@127.0.0.1:{}", self.port)
        } else {
            format!("http://127.0.0.1:{}", self.port)
        }
    }
}

impl Drop for Tunnel {
    fn drop(&mut self) {
        let _ = self.proc.kill();
        let _ = self.proc.wait();
    }
}

fn random_hex(bytes_len: usize) -> String {
    let mut buf = vec![0u8; bytes_len];
    let _ = SystemRandom::new().fill(&mut buf);
    buf.iter().map(|b| format!("{b:02x}")).collect()
}

/// 启动受控本地 sing-box 隧道：默认开启随机一次性本地鉴权 + 阻断代理侧私网访问（防 SSRF）
pub fn tunnel(resources: &Path, n: &V) -> Res<Tunnel> {
    tunnel_with_auth(resources, n, true)
}

pub fn tunnel_with_auth(resources: &Path, n: &V, require_auth: bool) -> Res<Tunnel> {
    let port = TcpListener::bind(("127.0.0.1", 0))?.local_addr()?.port();
    let auth = require_auth.then(|| (random_hex(8), random_hex(12)));
    let mut inbound = json!({
        "type": "mixed",
        "listen": "127.0.0.1",
        "listen_port": port
    });
    if let Some((u, p)) = &auth {
        inbound["users"] = json!([{"username": u, "password": p}]);
    }
    let mut out = n["out"].clone();
    if let Some(obj) = out.as_object_mut() {
        obj.insert("tag".into(), json!("proxy"));
    }
    let config = json!({
        "log": {"disabled": true},
        "inbounds": [inbound],
        "outbounds": [out],
        "route": {
            "rules": [
                {"ip_is_private": true, "action": "reject"}
            ],
            "final": "proxy"
        }
    });
    let mut cmd = Command::new(resources.join(if cfg!(windows) {
        "vendor/sing-box.exe"
    } else {
        "vendor/sing-box"
    }));
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        cmd.creation_flags(0x08000000);
    }
    let proc = cmd
        .args(["run", "-c", "stdin"])
        .stdin(Stdio::piped())
        .stdout(Stdio::null())
        .stderr(Stdio::null())
        .spawn()?;
    let mut t = Tunnel { proc, port, auth };
    if let Some(mut stdin) = t.proc.stdin.take() {
        stdin.write_all(&serde_json::to_vec(&config)?)?;
    } else {
        return Err("代理配置管道不可用".into());
    }
    for _ in 0..80 {
        std::thread::sleep(Duration::from_millis(50));
        if t.proc.try_wait()?.is_some() {
            break;
        }
        if TcpStream::connect(("127.0.0.1", port)).is_ok() {
            // 再次确认 sing-box 进程仍在存活，降低端口抢占误判风险
            if t.proc.try_wait()?.is_none() {
                return Ok(t);
            }
            break;
        }
    }
    Err("代理启动失败，请检查节点参数".into())
}
