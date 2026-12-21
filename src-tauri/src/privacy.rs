// Each observation uses a fresh browser directory, never a user's live storage.
use super::*;
use std::io::Read;
use std::net::{TcpListener, TcpStream};
use std::thread::sleep;
const PAGE: &str = include_str!("diagnostic.html");

fn settings(state: &Shared, a: &V) -> Res<(V, PathBuf)> {
    let w = state.lock().unwrap();
    let p =
        w.db.profiles
            .iter()
            .find(|p| p["id"] == a["id"])
            .ok_or("空间已删除")?;
    if p["proxy"] != a["proxy"] {
        return Err("代理已变更，请重新检测".into());
    }
    Ok((p.clone(), w.res.clone()))
}

// Only the explicitly requested network check contacts outside services.
pub fn route(state: &Shared, a: &V) -> Res<V> {
    let (p, res) = settings(state, a)?;
    let id = text(&p["proxy"]);
    let tunnel = if id.is_empty() {
        None
    } else {
        let node = state.lock().unwrap().db.node(id)?.clone();
        Some(network::tunnel(&res, &node)?)
    };
    tauri::async_runtime::block_on(async {
        let mut builder = reqwest::Client::builder()
            .no_proxy()
            .redirect(reqwest::redirect::Policy::none())
            .timeout(Duration::from_secs(7));
        if let Some(t) = &tunnel {
            builder = builder.proxy(reqwest::Proxy::all(format!("http://127.0.0.1:{}", t.port))?);
        }
        let c = builder.build()?;
        let (a, b, d, v4, v6) = tokio::join!(
            audit::get(&c, "IPQuery", "https://api.ipquery.io/?format=json"),
            audit::get(&c, "ipwho.is", "https://ipwho.is/"),
            audit::get(&c, "IP2Location", "https://api.ip2location.io/"),
            audit::get(&c, "IPv4", "https://api.ipify.org?format=json"),
            audit::get(&c, "IPv6", "https://api6.ipify.org?format=json")
        );
        Ok(json!({"checks":[a,b,d],"v4":v4["data"]["ip"],"v6":v6["data"]["ip"]}))
    })
}

fn exchange(mut stream: TcpStream, origin: &str, route: &str) -> Res<Option<V>> {
    stream.set_read_timeout(Some(Duration::from_millis(700)))?;
    stream.set_write_timeout(Some(Duration::from_secs(1)))?;
    let mut buf = [0u8; 24576];
    let mut size = 0;
    let start = Instant::now();
    loop {
        if start.elapsed() > Duration::from_secs(2) {
            return Ok(None);
        }
        let n = stream.read(&mut buf[size..])?;
        if n == 0 {
            return Ok(None);
        }
        size += n;
        let mut headers = [httparse::EMPTY_HEADER; 64];
        let mut req = httparse::Request::new(&mut headers);
        let httparse::Status::Complete(offset) = req.parse(&buf[..size])? else {
            continue;
        };
        let get = |name: &str| {
            req.headers
                .iter()
                .find(|h| h.name.eq_ignore_ascii_case(name))
                .and_then(|h| std::str::from_utf8(h.value).ok())
                .unwrap_or("")
        };
        if get("Host") != &origin[7..] || req.path != Some(route) {
            stream.write_all(
                b"HTTP/1.1 404 Not Found\r\nContent-Length: 0\r\nConnection: close\r\n\r\n",
            )?;
            return Ok(None);
        }
        if req.method == Some("GET") {
            write!(stream,"HTTP/1.1 200 OK\r\nContent-Type: text/html; charset=utf-8\r\nCache-Control: no-store\r\nAccept-CH: Sec-CH-Device-Memory, Device-Memory\r\nContent-Security-Policy: default-src 'none'; script-src 'unsafe-inline'; connect-src 'self'; worker-src blob:; frame-ancestors 'none'\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{}",PAGE.len(),PAGE)?;
            return Ok(None);
        }
        if req.method != Some("POST") || get("Origin") != origin {
            return Ok(None);
        }
        let len: usize = get("Content-Length").parse()?;
        if len > 16384 {
            return Ok(None);
        }
        if size < offset + len {
            continue;
        }
        let mut d: V = serde_json::from_slice(&buf[offset..offset + len])?;
        if !d.is_object() || !d["storage"].is_array() {
            return Ok(None);
        }
        d["memoryHint"] = json!(!get("Sec-CH-Device-Memory").is_empty() || !get("Device-Memory").is_empty());
        d["accept"] = json!(get("Accept-Language"));
        d["dnt"] = json!(get("DNT") == "1");
        d["uaMatch"] = json!(get("User-Agent") == text(&d["ua"]));
        d["chPlatform"] = json!(get("Sec-CH-UA-Platform").trim_matches('"'));
        d.as_object_mut().unwrap().remove("ua");
        stream.write_all(b"HTTP/1.1 204 No Content\r\nConnection: close\r\n\r\n")?;
        return Ok(Some(d));
    }
}
fn observe(state: &Shared, server: &TcpListener, res: &Path, mut p: V) -> Res<V> {
    let dir = tempfile::Builder::new()
        .prefix("chromier-check-")
        .tempdir()?;
    let origin = format!("http://{}", server.local_addr()?);
    let path = format!("/{}", uuid());
    let url = origin.clone() + &path;
    p["id"] = json!(uuid());
    p["home"] = json!(url);
    p["diagnostic"] = json!(true);
    p["name"] = json!("本地隐私检测");
    let mut embedded = None;
    let mut native = None;
    let child = if p["engine"] == "embedded" {
        embedded = Some(Browser::start(dir.path(), res, p, None, false)?);
        &mut embedded.as_mut().unwrap().child
    } else {
        let mut cmd = Command::new(chrome().ok_or("请先安装 Google Chrome")?);
        cmd.arg(format!("--user-data-dir={}", dir.path().display()))
            .args([
                "--headless",
                "--no-first-run",
                "--no-default-browser-check",
                "--disable-background-networking",
                "--disable-sync",
                "--disable-component-update",
                "--no-proxy-server",
                "--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1",
            ]);
        if !text(&p["proxy"]).is_empty() {
            cmd.arg("--force-webrtc-ip-handling-policy=disable_non_proxied_udp");
        }
        native = Some(
            cmd.arg(url)
                .stdout(Stdio::null())
                .stderr(Stdio::null())
                .stdin(Stdio::null())
                .spawn()?,
        );
        native.as_mut().unwrap()
    };
    let start = Instant::now();
    let result = loop {
        if start.elapsed() > Duration::from_secs(16) {
            break Err("本地检测超时，请重试".into());
        }
        if state.lock().unwrap().quitting {
            break Err("应用退出".into());
        }
        if child.try_wait().ok().flatten().is_some() {
            break Err("检测浏览器提前退出".into());
        }
        match server.accept() {
            Ok((stream, _)) => {
                if let Ok(Some(value)) = exchange(stream, &origin, &path) {
                    break Ok(value);
                }
            }
            Err(e) if e.kind() == std::io::ErrorKind::WouldBlock => {
                sleep(Duration::from_millis(18))
            }
            Err(e) => break Err(e.into()),
        }
    };
    if let Some(engine) = embedded.as_mut() {
        engine.stop(false);
        for _ in 0..30 {
            if engine.child.try_wait().ok().flatten().is_some() {
                break;
            }
            sleep(Duration::from_millis(25))
        }
        if engine.child.try_wait().ok().flatten().is_none() {
            let _ = engine.child.kill();
        }
        let _ = engine.child.wait();
    } else if let Some(child) = native.as_mut() {
        let _ = child.kill();
        let _ = child.wait();
    }
    result
}
pub fn inspect(state: &Shared, a: &V) -> Res<V> {
    let (mut p, res) = settings(state, a)?;
    if p["engine"] == "embedded" {
        // Worker locale is fixed when the engine starts, before exit matching.
        let original_language = p["lang"].clone();
        for field in ["lang", "zone"] {
            if p["follow"][field] == true && !a["region"][field].is_null() {
                p[field] = a["region"][field].clone()
            }
        }
        // No location prompt or background exit lookup in the local checker.
        p["gps"] = V::Null;
        p["follow"] = V::Null;
        p = profile(&p, false)?;
        p["startupLanguage"] = original_language;
    }
    let listener = TcpListener::bind(("127.0.0.1", 0))?;
    listener.set_nonblocking(true)?;
    let mut first = observe(state, &listener, &res, p.clone())?;
    let other = observe(state, &listener, &res, p)?;
    first["control"] = other["storage"].clone();
    first["time"] = json!(now());
    Ok(first)
}
