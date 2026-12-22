use super::*;
use base64::{engine::general_purpose::STANDARD, Engine};
use ring::{
    aead::*,
    rand::{SecureRandom, SystemRandom},
};
#[cfg(target_os = "macos")]
use security_framework::passwords::{get_generic_password, set_generic_password};
#[cfg(unix)]
use std::os::unix::fs::{DirBuilderExt, OpenOptionsExt, PermissionsExt};

/// 安全创建目录（Unix 下默认收紧为 0o700，避免同机其他用户枚举工作区）
pub fn mkdir_secure(dir: &Path) -> Res<()> {
    if dir.is_symlink() {
        return Err("目录不允许为符号链接".into());
    }
    if dir.exists() {
        return Ok(());
    }
    #[cfg(unix)]
    {
        fs::DirBuilder::new()
            .recursive(true)
            .mode(0o700)
            .create(dir)?;
        let _ = fs::set_permissions(dir, fs::Permissions::from_mode(0o700));
    }
    #[cfg(not(unix))]
    {
        fs::create_dir_all(dir)?;
    }
    Ok(())
}

/// 原子写入文件：Unix 0o600 权限，失败自动清理临时文件，Windows 下含重试退避
pub fn write(file: &Path, data: &[u8]) -> Res<()> {
    if let Some(parent) = file.parent() {
        mkdir_secure(parent)?;
    }
    let tmp = file.with_extension(format!("{}.tmp", uuid()));
    let write_res = (|| -> Res<()> {
        let mut opts = fs::OpenOptions::new();
        opts.write(true).create_new(true);
        #[cfg(unix)]
        opts.mode(0o600);
        let mut f = opts.open(&tmp)?;
        f.write_all(data)?;
        f.sync_all()?;
        drop(f);
        #[cfg(windows)]
        {
            let mut last_err = None;
            for attempt in 0..5 {
                match fs::rename(&tmp, file) {
                    Ok(()) => {
                        last_err = None;
                        break;
                    }
                    Err(e) => {
                        last_err = Some(e);
                        std::thread::sleep(Duration::from_millis(25 * (attempt + 1)));
                    }
                }
            }
            if let Some(e) = last_err {
                return Err(e.into());
            }
        }
        #[cfg(not(windows))]
        fs::rename(&tmp, file)?;
        Ok(())
    })();
    if write_res.is_err() {
        let _ = fs::remove_file(&tmp);
    }
    write_res
}

/// 生成非零随机 32 位指纹种子
pub fn random_seed() -> u32 {
    let mut buf = [0u8; 4];
    let _ = SystemRandom::new().fill(&mut buf);
    let n = u32::from_le_bytes(buf);
    if n == 0 {
        0x5a3c_91e7
    } else {
        n
    }
}

fn load_key(create: bool) -> Res<LessSafeKey> {
    #[cfg(windows)]
    let mut key = windows::key(create)?;
    #[cfg(target_os = "macos")]
    let mut key = {
        let service = "local.chromier.workspace";
        match get_generic_password(service, "v4") {
            Ok(k) => k,
            Err(e) if e.code() == -25300 && create => {
                let mut k = vec![0; 32];
                SystemRandom::new()
                    .fill(&mut k)
                    .map_err(|_| "无法生成工作区密钥")?;
                set_generic_password(service, "v4", &k).map_err(|_| "无法写入钥匙串")?;
                k
            }
            _ => return Err("读取钥匙串失败，订阅数据已保留".into()),
        }
    };
    #[cfg(not(any(windows, target_os = "macos")))]
    let mut key = {
        let _ = create;
        return Err("当前系统暂不支持钥匙串加密存储".into());
    };
    let unbound = UnboundKey::new(&AES_256_GCM, &key).map_err(|_| "工作区密钥无效");
    // 使用后立即清零内存中的明文密钥字节
    key.fill(0);
    Ok(LessSafeKey::new(unbound?))
}

fn aad() -> Aad<&'static [u8]> {
    Aad::from(b"local.chromier.v4.feeds".as_slice())
}

pub struct Db {
    pub root: PathBuf,
    pub profiles: Vec<V>,
    pub feeds: Vec<V>,
    key: Option<LessSafeKey>,
}

pub const HARDWARE_FIELDS: &[&str] = &["cpu", "ram", "gpu"];

fn clamp_str(s: &str, max_chars: usize) -> String {
    s.chars().take(max_chars).collect()
}

/// 校验并规范化屏幕分辨率字符串，如 "1920x1080"
fn clean_screen(raw: &str) -> String {
    let s = raw.trim();
    if s.is_empty() {
        return String::new();
    }
    let Some((w, h)) = s.split_once('x').or_else(|| s.split_once('×')) else {
        return String::new();
    };
    let (Ok(w), Ok(h)) = (w.trim().parse::<u32>(), h.trim().parse::<u32>()) else {
        return String::new();
    };
    if (320..=7680).contains(&w) && (320..=4320).contains(&h) {
        format!("{w}x{h}")
    } else {
        String::new()
    }
}

/// 校验并规范化持久化指纹配置（确保每个环境都有稳定确定性种子）
pub fn clean_fingerprint(input: &V) -> V {
    let f = &input["fingerprint"];
    let seed = f["seed"]
        .as_u64()
        .and_then(|n| u32::try_from(n).ok())
        .filter(|&n| n != 0)
        .unwrap_or_else(random_seed);
    let os = match text(&f["os"]) {
        "mac" | "win" | "linux" => text(&f["os"]),
        _ => "auto",
    };
    let ua = clamp_str(text(&f["ua"]).trim(), 512);
    let webgl = match text(&f["webgl"]) {
        "noise" | "mask" | "block" | "real" => text(&f["webgl"]),
        _ => "noise",
    };
    let webgl_vendor = clamp_str(text(&f["webglVendor"]).trim(), 128);
    let webgl_renderer = clamp_str(text(&f["webglRenderer"]).trim(), 256);
    let canvas = match text(&f["canvas"]) {
        "noise" | "block" | "real" => text(&f["canvas"]),
        _ => "noise",
    };
    let audio = match text(&f["audio"]) {
        "noise" | "real" => text(&f["audio"]),
        _ => "noise",
    };
    let client_rects = match text(&f["clientRects"]) {
        "noise" | "real" => text(&f["clientRects"]),
        _ => "noise",
    };
    let webrtc = match text(&f["webrtc"]) {
        "proxy_only" | "disabled" | "real" => text(&f["webrtc"]),
        _ => "proxy_only",
    };
    let cpu = match f["cpu"].as_i64() {
        Some(v @ (-1 | 0 | 2 | 4 | 6 | 8 | 12 | 16)) => v,
        _ => 0,
    };
    let ram = match f["ram"].as_i64() {
        Some(v @ (-1 | 0 | 2 | 4 | 8 | 16 | 32)) => v,
        _ => 0,
    };
    let screen = clean_screen(text(&f["screen"]));
    let media_devices = match text(&f["mediaDevices"]) {
        "mask" | "real" => text(&f["mediaDevices"]),
        _ => "mask",
    };
    let fonts = match text(&f["fonts"]) {
        "noise" | "real" => text(&f["fonts"]),
        _ => "noise",
    };
    json!({
        "seed": seed,
        "os": os,
        "ua": ua,
        "webgl": webgl,
        "webglVendor": webgl_vendor,
        "webglRenderer": webgl_renderer,
        "canvas": canvas,
        "audio": audio,
        "clientRects": client_rects,
        "webrtc": webrtc,
        "cpu": cpu,
        "ram": ram,
        "screen": screen,
        "mediaDevices": media_devices,
        "fonts": fonts,
    })
}

/// 校验并规范化标签列表
pub fn clean_tags(val: &V) -> Vec<String> {
    let mut out = Vec::new();
    if let Some(arr) = val.as_array() {
        for item in arr {
            if let Some(raw) = item.as_str() {
                let s = clamp_str(raw.trim(), 32);
                if !s.is_empty() && !out.contains(&s) {
                    out.push(s);
                    if out.len() >= 12 {
                        break;
                    }
                }
            }
        }
    }
    out
}

/// 校验启动网址（导入或保存时禁止非法协议及内嵌凭据）
fn clean_home(raw: &str) -> Res<String> {
    let s = raw.trim();
    if s.is_empty() {
        return Ok(String::new());
    }
    if s.len() > 4096 || s.chars().any(char::is_control) {
        return Err("启动网址格式无效或过长".into());
    }
    if s.contains("://") {
        let u = url::Url::parse(s).map_err(|_| "启动网址格式无效")?;
        if !matches!(u.scheme(), "http" | "https") {
            return Err("启动网址仅支持 HTTP 或 HTTPS 协议".into());
        }
        if !u.username().is_empty() || u.password().is_some() {
            return Err("启动网址不允许包含账号或密码凭据".into());
        }
    }
    Ok(s.to_string())
}

pub fn profile(input: &V, import: bool) -> Res<V> {
    let mut p = json!({
        "id": uuid(),
        "engine": "embedded",
        "name": "默认环境",
        "color": 0,
        "group": "",
        "tags": [],
        "note": "",
        "home": "",
        "proxy": "",
        "zone": "",
        "lang": "zh-CN",
        "theme": "",
        "privacy": false,
        "idle": 0,
        "startup": false,
    });
    let limits = [
        ("name", 80usize),
        ("group", 60),
        ("note", 1000),
        ("zone", 64),
        ("lang", 35),
        ("theme", 16),
        ("engine", 16),
    ];
    for (k, max_len) in limits {
        if let Some(s) = input[k].as_str() {
            p[k] = json!(clamp_str(s, max_len));
        }
    }
    // 兼容历史默认配置：输入为空对象且本机无内嵌引擎时可由调用方覆盖，已存字段保持原样
    if !matches!(text(&p["theme"]), "" | "light" | "dark") {
        p["theme"] = json!("");
    }
    let lang = text(&p["lang"]);
    if !lang.is_empty()
        && lang != "system"
        && !lang
            .bytes()
            .all(|c| c.is_ascii_alphanumeric() || c == b'-')
    {
        p["lang"] = json!("zh-CN");
    }
    p["tags"] = json!(clean_tags(&input["tags"]));

    if p["engine"] == "embedded" {
        for &field in HARDWARE_FIELDS {
            if let Some(value) = input["hardware"][field].as_bool() {
                p["hardware"][field] = json!(value);
            }
        }
        p["strict"] = json!(input["strict"] == true);
        p["fingerprint"] = clean_fingerprint(input);
        for field in ["gps", "zone", "lang"] {
            if input["follow"][field] == true {
                p["follow"][field] = json!(true);
            }
        }
        if let Some(g) = input["gps"].as_object() {
            let lat = g
                .get("lat")
                .and_then(V::as_f64)
                .filter(|n| n.is_finite() && n.abs() <= 90.)
                .ok_or("纬度范围为 -90 到 90")?;
            let lon = g
                .get("lon")
                .and_then(V::as_f64)
                .filter(|n| n.is_finite() && n.abs() <= 180.)
                .ok_or("经度范围为 -180 到 180")?;
            p["gps"] = json!({"lat": lat, "lon": lon});
        }
        if matches!(text(&input["device"]), "Pixel 8" | "Galaxy S23") {
            p["device"] = input["device"].clone();
        }
    }

    if let Some(h) = input["home"].as_str() {
        if import {
            // 导入时仅保留合法 HTTP(S) 启动网址，非法网址自动忽略而不阻断导入
            if let Ok(cleaned) = clean_home(h) {
                p["home"] = json!(cleaned);
            }
        } else {
            p["home"] = json!(clean_home(h)?);
        }
    }
    if !import {
        if let Some(proxy_id) = input["proxy"].as_str() {
            p["proxy"] = json!(clamp_str(proxy_id.trim(), 64));
        }
        p["startup"] = json!(input["startup"] == true);
    }
    if input["color"].as_u64().unwrap_or(9) < 6 {
        p["color"] = input["color"].clone();
    }
    if matches!(input["idle"].as_u64(), Some(30 | 60 | 120)) {
        p["idle"] = input["idle"].clone();
    }
    p["privacy"] = json!(input["privacy"] == true);
    if text(&p["name"]).trim().is_empty() || !matches!(text(&p["engine"]), "embedded" | "chrome") {
        return Err("无效的环境名称或浏览器类型".into());
    }
    Ok(p)
}

impl Db {
    pub fn read(root: PathBuf, resources: &Path) -> Res<Self> {
        mkdir_secure(&root)?;
        let file = root.join("workspace-v4.json");
        let old = root.join("workspace.json");
        let legacy = !file.exists() && old.exists();
        let mut db = Self {
            root,
            profiles: vec![],
            feeds: vec![],
            key: None,
        };
        if !legacy && !file.exists() {
            let mut initial = json!({
                "engine": if helper(resources).is_file() { "embedded" } else { "chrome" }
            });
            initial["name"] = json!("默认环境");
            db.profiles.push(profile(&initial, false)?);
            db.save()?;
            return Ok(db);
        }
        let raw: V =
            serde_json::from_slice(&fs::read(if legacy { &old } else { &file })?)?;
        for x in raw["profiles"].as_array().ok_or("环境配置损坏")? {
            check_id(text(&x["id"]))?;
            let mut p = profile(x, false)?;
            p["id"] = x["id"].clone();
            if legacy && x["engine"].is_null() {
                p["engine"] = json!("embedded");
            }
            db.profiles.push(p);
        }
        if let Some(s) = raw["sealed"].as_str() {
            if legacy {
                let migrate_token = uuid();
                let mut child = Command::new(helper(resources))
                    .arg("--chromier-migrate")
                    .arg(format!(
                        "--user-data-dir={}",
                        db.root.join("migration").display()
                    ))
                    .env("CHROMIER_MIGRATE_TOKEN", &migrate_token)
                    .stdin(Stdio::piped())
                    .stdout(Stdio::piped())
                    .stderr(Stdio::null())
                    .spawn()
                    .map_err(|_| "旧版订阅迁移需要使用正式版启动一次")?;
                if let Some(mut stdin) = child.stdin.take() {
                    stdin.write_all(format!("{migrate_token}\n{s}").as_bytes())?;
                }
                let out = child.wait_with_output()?;
                if !out.status.success() {
                    return Err("旧版订阅迁移失败，请允许访问钥匙串。原文件已保留".into());
                }
                db.feeds = serde_json::from_slice(&out.stdout)?;
            } else {
                let key = load_key(false)?;
                let mut bytes = STANDARD.decode(s)?;
                if bytes.len() < 28 {
                    return Err("订阅文件损坏".into());
                }
                let nonce = Nonce::try_assume_unique_for_key(&bytes[..12])
                    .map_err(|_| "订阅文件损坏")?;
                let clear = key
                    .open_in_place(nonce, aad(), &mut bytes[12..])
                    .map_err(|_| "订阅校验失败，原文件已保留")?;
                db.feeds = serde_json::from_slice(clear)?;
                bytes.fill(0);
                db.key = Some(key);
            }
        }
        if legacy {
            db.save()?;
        }
        Ok(db)
    }

    pub fn save(&mut self) -> Res<()> {
        let mut data = json!({"profiles": self.profiles, "version": 4});
        if !self.feeds.is_empty() {
            if self.key.is_none() {
                self.key = Some(load_key(true)?);
            }
            let mut nonce = [0; 12];
            SystemRandom::new()
                .fill(&mut nonce)
                .map_err(|_| "无法生成随机数")?;
            let mut payload = serde_json::to_vec(&self.feeds)?;
            let sealed_res = self
                .key
                .as_ref()
                .ok_or("工作区密钥不可用")?
                .seal_in_place_append_tag(
                    Nonce::assume_unique_for_key(nonce),
                    aad(),
                    &mut payload,
                );
            if sealed_res.is_err() {
                payload.fill(0);
                return Err("无法保存订阅".into());
            }
            data["sealed"] = json!(STANDARD.encode([nonce.as_slice(), &payload].concat()));
            payload.fill(0);
        }
        write(
            &self.root.join("workspace-v4.json"),
            &serde_json::to_vec(&data)?,
        )
    }

    pub fn node(&self, id: &str) -> Res<&V> {
        self.feeds
            .iter()
            .flat_map(|f| f["nodes"].as_array().into_iter().flatten())
            .find(|n| n["id"] == id)
            .ok_or("节点已失效，请重新选择".into())
    }

    pub fn public(&self) -> V {
        let mut feeds = self.feeds.clone();
        for f in &mut feeds {
            let remote = !text(&f["url"]).is_empty();
            if let Some(obj) = f.as_object_mut() {
                obj.insert("remote".into(), json!(remote));
                obj.remove("url");
                if let Some(nodes) = obj.get_mut("nodes").and_then(V::as_array_mut) {
                    for n in nodes {
                        let kind = n["out"]["type"].clone();
                        let server = text(&n["out"]["server"]).to_string();
                        let port = n["out"]["server_port"].clone();
                        if let Some(nobj) = n.as_object_mut() {
                            nobj.insert("type".into(), kind);
                            // 仅暴露脱敏后的主机与端口用于检索识别，绝不暴露密码/UUID/私钥
                            nobj.insert("host".into(), json!(server));
                            nobj.insert("port".into(), port);
                            nobj.remove("out");
                        }
                    }
                }
            }
        }
        json!({
            "profiles": self.profiles,
            "feeds": feeds,
            "version": env!("CARGO_PKG_VERSION"),
            "nativeAvailable": chrome().is_some(),
            "chrome": "本机"
        })
    }
}
