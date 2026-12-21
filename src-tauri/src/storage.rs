use super::*;
use base64::{engine::general_purpose::STANDARD, Engine};
use ring::{
    aead::*,
    rand::{SecureRandom, SystemRandom},
};
#[cfg(target_os = "macos")]
use security_framework::passwords::{get_generic_password, set_generic_password};
#[cfg(unix)]
use std::os::unix::fs::OpenOptionsExt;

pub fn write(file: &Path, data: &[u8]) -> Res<()> {
    let tmp = file.with_extension(format!("{}.tmp", uuid()));
    let mut opts = fs::OpenOptions::new();
    opts.write(true).create_new(true);
    #[cfg(unix)]
    opts.mode(0o600);
    let mut f = opts.open(&tmp)?;
    f.write_all(data)?;
    f.sync_all()?;
    drop(f);
    fs::rename(tmp, file)?;
    Ok(())
}
fn load_key(create: bool) -> Res<LessSafeKey> {
    #[cfg(windows)]
    let key = windows::key(create)?;
    #[cfg(target_os = "macos")]
    let key = {
        let service = "local.chromier.workspace";
        let key = match get_generic_password(service, "v4") {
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
        };
        key
    };
    Ok(LessSafeKey::new(
        UnboundKey::new(&AES_256_GCM, &key).map_err(|_| "工作区密钥无效")?,
    ))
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

pub fn profile(input: &V, import: bool) -> Res<V> {
    let mut p = json!({"id":uuid(),"engine":"chrome","name":"默认环境","color":0,"group":"","note":"","home":"","proxy":"","zone":"","lang":"zh-CN","theme":"","privacy":false,"idle":0,"startup":false});
    for k in ["name", "group", "note", "zone", "lang", "theme", "engine"] {
        if input[k].is_string() {
            p[k] = input[k].clone()
        }
    }
    if p["engine"] == "embedded" {
        for &field in HARDWARE_FIELDS {
            if let Some(value) = input["hardware"][field].as_bool() {
                p["hardware"][field] = json!(value);
            }
        }
    }
    if !import && p["engine"] == "embedded" {
        p["strict"] = json!(input["strict"] == true);
        for field in ["gps", "zone", "lang"] {
            if input["follow"][field] == true {
                p["follow"][field] = json!(true);
            }
        }
        if let Some(g) = input["gps"].as_object() {
            let lat = g
                .get("lat")
                .and_then(V::as_f64)
                .filter(|n| n.abs() <= 90.)
                .ok_or("纬度范围为 -90 到 90")?;
            let lon = g
                .get("lon")
                .and_then(V::as_f64)
                .filter(|n| n.abs() <= 180.)
                .ok_or("经度范围为 -180 到 180")?;
            p["gps"] = json!({"lat":lat,"lon":lon});
        }
        if matches!(text(&input["device"]), "Pixel 8" | "Galaxy S23") {
            p["device"] = input["device"].clone();
        }
    }
    if !import {
        for k in ["home", "proxy"] {
            if input[k].is_string() {
                p[k] = input[k].clone()
            }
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
        fs::create_dir_all(&root)?;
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
            db.profiles.push(profile(&V::Null, false)?);
            db.save()?;
            return Ok(db);
        }
        let raw: V = serde_json::from_slice(&fs::read(if legacy { old } else { file.clone() })?)?;
        for x in raw["profiles"].as_array().ok_or("环境配置损坏")? {
            check_id(text(&x["id"]))?;
            let mut p = profile(x, false)?;
            p["id"] = x["id"].clone();
            if legacy && x["engine"].is_null() {
                p["engine"] = json!("embedded")
            }
            db.profiles.push(p)
        }
        if let Some(s) = raw["sealed"].as_str() {
            if legacy {
                let mut child = Command::new(helper(resources))
                    .arg("--chromier-migrate")
                    .arg(format!(
                        "--user-data-dir={}",
                        db.root.join("migration").display()
                    ))
                    .stdin(Stdio::piped())
                    .stdout(Stdio::piped())
                    .stderr(Stdio::null())
                    .spawn()
                    .map_err(|_| "旧版订阅迁移需要使用正式版启动一次")?;
                child.stdin.take().unwrap().write_all(s.as_bytes())?;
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
                let nonce =
                    Nonce::try_assume_unique_for_key(&bytes[..12]).map_err(|_| "订阅文件损坏")?;
                let clear = key
                    .open_in_place(nonce, aad(), &mut bytes[12..])
                    .map_err(|_| "订阅校验失败，原文件已保留")?;
                db.feeds = serde_json::from_slice(clear)?;
                db.key = Some(key);
            }
        }
        if legacy {
            db.save()?
        }
        Ok(db)
    }
    pub fn save(&mut self) -> Res<()> {
        let mut data = json!({"profiles":self.profiles,"version":4});
        if !self.feeds.is_empty() {
            if self.key.is_none() {
                self.key = Some(load_key(true)?)
            }
            let mut nonce = [0; 12];
            SystemRandom::new()
                .fill(&mut nonce)
                .map_err(|_| "无法生成随机数")?;
            let mut payload = serde_json::to_vec(&self.feeds)?;
            self.key
                .as_ref()
                .unwrap()
                .seal_in_place_append_tag(Nonce::assume_unique_for_key(nonce), aad(), &mut payload)
                .map_err(|_| "无法保存订阅")?;
            data["sealed"] = json!(STANDARD.encode([nonce.as_slice(), &payload].concat()));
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
            f["remote"] = json!(!text(&f["url"]).is_empty());
            f.as_object_mut().unwrap().remove("url");
            for n in f["nodes"].as_array_mut().unwrap() {
                n["type"] = n["out"]["type"].clone();
                n.as_object_mut().unwrap().remove("out");
            }
        }
        json!({"profiles":self.profiles,"feeds":feeds,"version":env!("CARGO_PKG_VERSION"),"nativeAvailable":chrome().is_some(),"chrome":"本机"})
    }
}
