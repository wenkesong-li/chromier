use super::*;
use serde::{Deserialize, Serialize};

/// 会破坏代理隔离、隐私防护或与内嵌调试器冲突的禁止权限
const BLOCKED_PERMISSIONS: &[&str] = &["proxy", "privacy", "debugger", "nativeMessaging"];
/// 需向用户高亮提示的高敏权限
const HIGH_RISK_PERMISSIONS: &[&str] = &[
    "<all_urls>",
    "http://*/*",
    "https://*/*",
    "*://*/*",
    "cookies",
    "webRequest",
    "webRequestBlocking",
    "clipboardRead",
    "management",
];

#[derive(Default, Serialize, Deserialize)]
struct Catalog {
    scripts: Vec<String>,
    extensions: Vec<Extension>,
}

#[derive(Serialize, Deserialize)]
struct Extension {
    id: String,
    name: String,
    version: String,
    access: Vec<String>,
    enabled: Vec<String>,
    #[serde(default)]
    risk: String,
}

fn classify_risk(access: &[String]) -> String {
    if access
        .iter()
        .any(|p| HIGH_RISK_PERMISSIONS.contains(&p.as_str()))
    {
        "high".into()
    } else if !access.is_empty() {
        "medium".into()
    } else {
        "low".into()
    }
}

fn read(root: &Path) -> Res<Catalog> {
    let path = root.join("addons.json");
    if !path.try_exists()? {
        return Ok(Catalog::default());
    }
    let mut cat: Catalog = serde_json::from_slice(&fs::read(path)?)?;
    for ext in &mut cat.extensions {
        if ext.risk.is_empty() {
            ext.risk = classify_risk(&ext.access);
        }
    }
    Ok(cat)
}

fn save(root: &Path, data: &Catalog) -> Res<()> {
    storage::write(
        &root.join("addons.json"),
        &serde_json::to_vec_pretty(data)?,
    )
}

pub fn apply(root: &Path, profile: &mut V) -> Res<()> {
    if profile["engine"] != "embedded" {
        return Ok(());
    }
    let data = read(root)?;
    let id = text(&profile["id"]).to_owned();
    profile["scripts"] = json!(data.scripts.contains(&id));
    profile["extensions"] = json!(data
        .extensions
        .iter()
        .filter(|x| x.enabled.contains(&id))
        .map(|x| json!({"id": x.id, "name": x.name, "version": x.version}))
        .collect::<Vec<_>>());
    Ok(())
}

// 保存只读安装快照，启动时绝不直接从原始目录加载
fn copy_dir(src: &Path, dst: &Path, remaining: &mut (usize, u64), depth: u8) -> Res<()> {
    if depth > 32 {
        return Err("扩展目录层级过深".into());
    }
    storage::mkdir_secure(dst)?;
    for item in fs::read_dir(src)? {
        let item = item?;
        let name = item.file_name();
        if name == ".git" || name == "_metadata" || name == ".DS_Store" {
            continue;
        }
        let meta = fs::symlink_metadata(item.path())?;
        #[cfg(windows)]
        {
            use std::os::windows::fs::MetadataExt;
            if meta.file_attributes() & 0x400 != 0 {
                return Err("扩展包含重解析点".into());
            }
        }
        if meta.is_symlink() || (!meta.is_file() && !meta.is_dir()) {
            return Err("不支持链接或特殊文件".into());
        }
        if remaining.0 == 0 || meta.len() > remaining.1 {
            return Err("扩展超过 100 MB 或 5000 项".into());
        }
        remaining.0 -= 1;
        let target = dst.join(name);
        if meta.is_dir() {
            copy_dir(&item.path(), &target, remaining, depth + 1)?
        } else {
            remaining.1 -= meta.len();
            fs::copy(item.path(), target)?;
        }
    }
    Ok(())
}

pub fn install(state: &Shared) -> Res<V> {
    let Some(src) = rfd::FileDialog::new()
        .set_title("选择可信扩展的目录（含 manifest.json）")
        .pick_folder()
    else {
        return Ok(V::Null);
    };
    let base = lock_state(state).db.root.join("extensions");
    storage::mkdir_secure(&base)?;
    if base.canonicalize()?.starts_with(src.canonicalize()?) || !src.join("manifest.json").is_file()
    {
        return Err("请选择仅含扩展文件、根目录有 manifest.json 的文件夹".into());
    }
    let temp = tempfile::tempdir_in(&base)?;
    let folder = temp.path().join("package");
    copy_dir(&src, &folder, &mut (5000, 100 * 1024 * 1024), 0)?;
    let path = folder.join("manifest.json");
    if fs::metadata(&path)?.len() > 1024 * 1024 {
        return Err("manifest.json 过大".into());
    }
    let m: V = serde_json::from_slice(&fs::read(path)?)?;
    let name = text(&m["name"]).trim().to_string();
    let version = text(&m["version"]).trim().to_string();
    if !matches!(m["manifest_version"].as_u64(), Some(2 | 3))
        || name.is_empty()
        || version.is_empty()
        || name.len() > 512
        || version.len() > 128
    {
        return Err("无效的扩展名称、版本或清单格式".into());
    }
    let mut access = std::collections::BTreeSet::new();
    for a in [
        "permissions",
        "host_permissions",
        "optional_permissions",
        "optional_host_permissions",
    ]
    .iter()
    .map(|k| &m[*k])
    .chain(
        m["content_scripts"]
            .as_array()
            .into_iter()
            .flatten()
            .map(|s| &s["matches"]),
    ) {
        for v in a.as_array().into_iter().flatten() {
            if let Some(s) = v.as_str() {
                if BLOCKED_PERMISSIONS.contains(&s) {
                    return Err(format!(
                        "安全策略已拦截该扩展：包含冲突或高危权限 \"{s}\"（可能绕过代理或破坏隔离）"
                    )
                    .into());
                }
                access.insert(s.to_owned());
            }
        }
    }
    let w = lock_state(state);
    let mut data = read(&w.db.root)?;
    if data
        .extensions
        .iter()
        .any(|x| x.name == name && x.version == version)
    {
        return Err("已添加相同名称和版本的扩展".into());
    }
    let id = uuid();
    let dst = base.join(&id);
    let access_vec: Vec<String> = access.into_iter().collect();
    let risk = classify_risk(&access_vec);
    data.extensions.push(Extension {
        id: id.clone(),
        name,
        version,
        access: access_vec,
        enabled: vec![],
        risk,
    });
    fs::rename(folder, &dst)?;
    if let Err(e) = save(&w.db.root, &data) {
        let _ = fs::remove_dir_all(dst);
        return Err(e);
    }
    Ok(json!(id))
}

pub fn manage(w: &Workspace, op: &str, a: &V) -> Res<V> {
    let root = &w.db.root;
    let mut data = read(root)?;
    let valid = |id: &String| w.db.profiles.iter().any(|p| p["id"] == id.as_str());
    let prev_scripts = data.scripts.len();
    data.scripts.retain(valid);
    let mut cleaned = data.scripts.len() != prev_scripts;
    for x in &mut data.extensions {
        let prev = x.enabled.len();
        x.enabled.retain(valid);
        if x.enabled.len() != prev {
            cleaned = true;
        }
    }
    if cleaned {
        let _ = save(root, &data);
    }
    if op == "addons" {
        return Ok(json!(data));
    }
    let id = text(&a["id"]);
    let busy = |p: &str| w.active.contains_key(p) || w.opening.contains(p);
    if op == "removeAddon" {
        check_id(id)?;
        let ext = data
            .extensions
            .iter()
            .find(|e| e.id == id)
            .ok_or("扩展不存在")?;
        if ext.enabled.iter().any(|p| busy(p)) {
            return Err("请先关闭使用该扩展的环境".into());
        }
        data.extensions.retain(|e| e.id != id);
        save(root, &data)?;
        let base = root.join("extensions");
        let dir = base.join(id);
        if base.is_symlink() || dir.is_symlink() {
            return Err("扩展目录异常".into());
        }
        if dir.try_exists()? {
            fs::remove_dir_all(dir)?;
        }
    } else {
        let enabled = a["enabled"].as_bool().ok_or("缺少操作")?;
        let raw_ids: Vec<String> = serde_json::from_value(a["profiles"].clone())?;
        let mut ids = Vec::new();
        for pid in raw_ids {
            if !ids.contains(&pid) {
                ids.push(pid);
            }
        }
        if ids.is_empty() || ids.len() > 1000 {
            return Err("请选择有效的内嵌环境".into());
        }
        let targets = if id == "scripts" {
            &mut data.scripts
        } else {
            &mut data
                .extensions
                .iter_mut()
                .find(|x| x.id == id)
                .ok_or("扩展不存在")?
                .enabled
        };
        for pid in ids {
            if busy(&pid)
                || !w
                    .db
                    .profiles
                    .iter()
                    .any(|p| p["id"] == pid && p["engine"] == "embedded")
            {
                return Err("环境已变化，请重新选择已关闭的内嵌环境".into());
            }
            targets.retain(|x| x != &pid);
            if enabled {
                targets.push(pid);
            }
        }
        save(root, &data)?;
    }
    Ok(json!(true))
}
