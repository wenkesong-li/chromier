use super::*;
use base64::{
    engine::general_purpose::{STANDARD, URL_SAFE_NO_PAD},
    Engine,
};
use std::collections::{HashMap, VecDeque};
use std::net::{TcpListener, TcpStream, ToSocketAddrs};
use url::Url;
fn decode(s: &str) -> Res<String> {
    let clean = s.split_whitespace().collect::<String>();
    Ok(String::from_utf8(STANDARD.decode(&clean).or_else(
        |_| {
            URL_SAFE_NO_PAD.decode(
                clean
                    .trim_end_matches('=')
                    .replace('+', "-")
                    .replace('/', "_"),
            )
        },
    )?)?)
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
    let mut x = json!({"name":name,"type":kind,"server":host,"port":u.port(),"username":username,"uuid":username,"cipher":username,
 "password":if matches!(kind,"trojan"|"anytls"){&username}else{&password},
 "network":get("type"),"tls":matches!(get("security"),"tls"|"reality")||get("tls")=="1","sni":get("sni"),"client-fingerprint":get("fp"),"flow":get("flow")});
    if !get("pbk").is_empty() {
        x["reality-opts"] = json!({"public-key":get("pbk"),"short-id":get("sid")})
    }
    if get("type") == "ws" {
        x["ws-opts"] = json!({"path":get("path")});
        if !get("host").is_empty() {
            x["ws-opts"]["headers"] = json!({"Host":get("host")});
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
    let server = text(&x["server"]).trim_matches(['[', ']']);
    let field = |k: &str| match &x[k] {
        V::Number(n) => n.to_string(),
        s => text(s).into(),
    };
    let port = field("port").parse::<u16>()?;
    if !matches!(
        kind,
        "http" | "socks" | "vless" | "shadowsocks" | "trojan" | "anytls"
    ) || server.is_empty()
        || port == 0
        || !x["plugin"].is_null()
        || !x["dialer-proxy"].is_null()
    {
        return Err("节点无效".into());
    }
    let mut out = json!({"type":kind,"server":server,"server_port":port});
    if kind == "vless" {
        if field("uuid").is_empty() {
            return Err("缺少 UUID".into());
        }
        out["uuid"] = x["uuid"].clone();
        if !field("flow").is_empty() {
            out["flow"] = x["flow"].clone();
        }
    } else {
        if matches!(kind, "http" | "socks") && !field("username").is_empty() {
            out["username"] = json!(field("username"))
        }
        if !field("password").is_empty() {
            out["password"] = json!(field("password"))
        }
        if kind == "shadowsocks" {
            out["method"] = x["cipher"].clone()
        }
    }
    let r = &x["reality-opts"];
    if x["tls"] == true || !r.is_null() || matches!(text(&x["type"]), "https" | "anytls" | "trojan")
    {
        let sni = [text(&x["sni"]), text(&x["servername"]), server]
            .into_iter()
            .find(|s| !s.is_empty())
            .unwrap();
        out["tls"] = json!({"enabled":true,"server_name":sni});
        if !field("client-fingerprint").is_empty() || !r.is_null() {
            out["tls"]["utls"] = json!({"enabled":true,"fingerprint":if field("client-fingerprint").is_empty(){"chrome"}else{text(&x["client-fingerprint"])}})
        }
        if !r.is_null() {
            out["tls"]["reality"] =
                json!({"enabled":true,"public_key":r["public-key"],"short_id":text(&r["short-id"])})
        }
    }
    match text(&x["network"]) {
        "" | "tcp" => {}
        "ws" => {
            let w = &x["ws-opts"];
            out["transport"] = json!({"type":"ws","path":if text(&w["path"]).is_empty(){"/"}else{text(&w["path"])}});
            if w["headers"].is_object() {
                out["transport"]["headers"] = w["headers"].clone()
            }
        }
        _ => return Err("不支持的传输协议".into()),
    }
    Ok(json!({"name":x["name"].as_str().unwrap_or(server),"out":out}))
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
        bytes.extend_from_slice(&chunk)
    }
    Ok(String::from_utf8(bytes)?)
}
pub async fn refresh(mut f: V, input: Option<String>) -> Res<V> {
    let mut data = if let Some(input) = input {
        input
    } else {
        let c = reqwest::Client::builder()
            .timeout(Duration::from_secs(15))
            .user_agent("ClashMeta")
            .build()?;
        download(&c, text(&f["url"]), 8388608).await?
    };
    if data.len() > 8388608 {
        return Err("订阅过大".into());
    }
    if !data.contains("proxies:") && !data.contains("://") {
        data = decode(&data).map_err(|_| "请检查订阅格式")?
    }
    let rows = if data.trim_start().starts_with("proxies:") || data.contains("\nproxies:") {
        let parsed: V = serde_yaml::from_str(&data).map_err(|_| "请检查 YAML 格式")?;
        parsed["proxies"]
            .as_array()
            .ok_or("未找到节点列表")?
            .clone()
    } else {
        data.lines()
            .filter(|s| s.contains("://"))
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
        by_name.entry(key(n)).or_default().push_back(n.clone())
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
                n["id"] = json!(uuid())
            }
            nodes.push(n)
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
    let Ok(mut addrs) = (
        text(&n["server"]),
        n["server_port"].as_u64().unwrap_or(0) as u16,
    )
        .to_socket_addrs()
    else {
        return -1;
    };
    if addrs.any(|a| TcpStream::connect_timeout(&a, Duration::from_secs(4)).is_ok()) {
        t.elapsed().as_millis() as i64
    } else {
        -1
    }
}
pub struct Tunnel {
    pub proc: Child,
    pub port: u16,
}
impl Drop for Tunnel {
    fn drop(&mut self) {
        let _ = self.proc.kill();
        let _ = self.proc.wait();
    }
}
pub fn tunnel(resources: &Path, n: &V) -> Res<Tunnel> {
    let port = TcpListener::bind(("127.0.0.1", 0))?.local_addr()?.port();
    let config = json!({"log":{"disabled":true},"inbounds":[{"type":"mixed","listen":"127.0.0.1","listen_port":port}],"outbounds":[n["out"]]});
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
    let mut t = Tunnel { proc, port };
    t.proc
        .stdin
        .take()
        .unwrap()
        .write_all(&serde_json::to_vec(&config)?)?;
    for _ in 0..80 {
        std::thread::sleep(Duration::from_millis(60));
        if t.proc.try_wait()?.is_some() {
            break;
        }
        if TcpStream::connect(("127.0.0.1", port)).is_ok() {
            return Ok(t);
        }
    }
    Err("代理启动失败，请检查节点参数".into())
}
