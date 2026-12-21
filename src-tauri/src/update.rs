use super::*;
use base64::{engine::general_purpose::URL_SAFE_NO_PAD as B64, Engine};
use ring::{digest, signature};

const BASE: &str = "https://github.com/wenkesong-li/chromier/releases";
const VERSION: &str = env!("CARGO_PKG_VERSION");

fn version(s: &str) -> Res<[u32; 3]> {
    let mut v = [0; 3];
    let parts: Vec<_> = s.split('.').collect();
    if parts.len() != 3 {
        return Err("版本号无效".into());
    }
    for (i, part) in parts.into_iter().enumerate() {
        v[i] = part.parse()?;
        if v[i].to_string() != part {
            return Err("版本号格式错误".into());
        }
    }
    Ok(v)
}
pub fn kind() -> &'static str {
    if cfg!(windows) {
        if std::env::current_exe().is_ok_and(|p| p.with_file_name("portable.flag").is_file()) {
            "windows-x64.zip"
        } else {
            "windows-x64.msi"
        }
    } else {
        "arm64.zip"
    }
}
fn verify(manifest: &V) -> Res<V> {
    let public = B64.decode(include_str!("update-key.txt").trim())?;
    let bytes = B64.decode(text(&manifest["payload"]))?;
    let sig = B64.decode(text(&manifest["signature"]))?;
    signature::UnparsedPublicKey::new(&signature::ED25519, public)
        .verify(&bytes, &sig)
        .map_err(|_| "更新签名验证未通过")?;
    Ok(serde_json::from_slice(&bytes)?)
}
async fn request(client: &reqwest::Client, url: String, limit: u64) -> Res<reqwest::Response> {
    let res = client.get(url).send().await?.error_for_status()?;
    if res.content_length().is_some_and(|n| n > limit) {
        return Err("更新文件超出大小限制".into());
    }
    Ok(res)
}
pub async fn fetch(app: &AppHandle, state: &Shared, requested: Option<String>) -> Res<V> {
    let client = reqwest::Client::builder()
        .https_only(true)
        .connect_timeout(Duration::from_secs(12))
        .timeout(Duration::from_secs(30))
        .build()?;
    let mut response = request(
        &client,
        format!("{BASE}/latest/download/update.json"),
        65536,
    )
    .await?;
    let mut raw = vec![];
    while let Some(chunk) = response.chunk().await? {
        if raw.len() + chunk.len() > 65536 {
            return Err("更新清单过大".into());
        }
        raw.extend_from_slice(&chunk);
    }
    let signed = verify(&serde_json::from_slice(&raw)?)?;
    let latest = text(&signed["version"]);
    let newer = version(latest)? > version(VERSION)?;
    let name = format!("Chromier-{latest}-{}", kind());
    let expected = text(&signed["files"][&name]);
    if expected.len() != 64 {
        return Err("未找到对应系统的正式包".into());
    }
    let Some(wanted) = requested else {
        return Ok(json!({"version":latest,"newer":newer}));
    };
    if !newer || wanted != latest {
        return Err("版本已变化，请重新检查".into());
    }
    let idle = |w: &Workspace| -> Res<()> {
        if w.quitting
            || !w.active.is_empty()
            || !w.opening.is_empty()
            || w.lists.is_some()
            || !w.refreshing.is_empty()
        {
            return Err("请先关闭所有浏览器环境并等待检测结束".into());
        }
        Ok(())
    };
    idle(&state.lock().unwrap())?;
    let dir = tempfile::Builder::new()
        .prefix("chromier-upgrade-")
        .tempdir()?;
    let file = dir.path().join(&name);
    let mut f = fs::OpenOptions::new()
        .create_new(true)
        .write(true)
        .open(&file)?;
    let client = reqwest::Client::builder()
        .https_only(true)
        .connect_timeout(Duration::from_secs(15))
        .timeout(Duration::from_secs(1800))
        .build()?;
    let max = 600 * 1024 * 1024u64;
    let mut res = request(&client, format!("{BASE}/download/v{latest}/{name}"), max).await?;
    let mut hash = digest::Context::new(&digest::SHA256);
    let mut size = 0u64;
    let mut tick = Instant::now();
    while let Some(chunk) = res.chunk().await? {
        size += chunk.len() as u64;
        if size > max {
            return Err("文件过大".into());
        }
        f.write_all(&chunk)?;
        hash.update(&chunk);
        if tick.elapsed() > Duration::from_millis(250) {
            let _ = app.emit(
                "updateProgress",
                json!({"bytes":size,"total":res.content_length()}),
            );
            tick = Instant::now()
        }
    }
    f.sync_all()?;
    drop(f);
    let actual: String = hash
        .finish()
        .as_ref()
        .iter()
        .map(|b| format!("{b:02x}"))
        .collect();
    if actual != expected {
        return Err("更新包校验失败，已取消安装".into());
    }
    let _ = app.emit("updateProgress", json!({"verified":true}));
    let mut w = state.lock().unwrap();
    idle(&w)?;
    let exe = std::env::current_exe()?;
    if kind() == "windows-x64.zip" && w.db.root.starts_with(exe.parent().ok_or("安装路径无效")?)
    {
        return Err("自定义工作区位于程序目录内，请手动更新".into());
    }
    backup(&w.db.root, latest)?;
    install(&exe, &file)?;
    #[cfg(windows)]
    let _ = dir.keep();
    w.quitting = true;
    drop(w);
    app.exit(0);
    Ok(json!(true))
}

#[cfg(target_os = "macos")]
fn install(exe: &Path, file: &Path) -> Res<()> {
    let bundle = exe.ancestors().nth(3).ok_or("无法确定应用目录")?;
    if bundle.extension().and_then(|x| x.to_str()) != Some("app") {
        return Err("请从正式版应用检查更新".into());
    }
    let parent = bundle.parent().ok_or("无效安装目录")?;
    let stage = tempfile::Builder::new()
        .prefix(".chromier-")
        .tempdir_in(parent)
        .map_err(|_| "应用目录不可写，请手动下载安装")?;
    if !Command::new("/usr/bin/ditto")
        .args(["-x", "-k"])
        .arg(file)
        .arg(stage.path())
        .status()?
        .success()
    {
        return Err("解压失败".into());
    }
    let new = stage.path().join("Chromier.app");
    if !Command::new("/usr/bin/codesign")
        .args(["--verify", "--deep", "--strict"])
        .arg(&new)
        .status()?
        .success()
    {
        return Err("应用签名结构异常".into());
    }
    Command::new("/bin/sh")
        .arg("-c")
        .arg(include_str!("upgrade-mac.sh"))
        .arg("chromier")
        .arg(std::process::id().to_string())
        .arg(bundle)
        .arg(stage.path())
        .current_dir(parent)
        .stdin(Stdio::null())
        .stdout(Stdio::null())
        .stderr(Stdio::null())
        .spawn()?;
    let _ = stage.keep();
    Ok(())
}
#[cfg(windows)]
fn install(exe: &Path, file: &Path) -> Res<()> {
    use std::os::windows::process::CommandExt;
    Command::new(windows::powershell()?)
        .creation_flags(0x08000000)
        .args([
            "-NoLogo",
            "-NoProfile",
            "-NonInteractive",
            "-Command",
            include_str!("upgrade-win.ps1"),
        ])
        .env("CHROMIER_PID", std::process::id().to_string())
        .env("CHROMIER_EXE", exe)
        .env("CHROMIER_FILE", file)
        .current_dir(file.parent().ok_or("无效更新目录")?)
        .spawn()?;
    Ok(())
}
#[cfg(not(any(windows, target_os = "macos")))]
fn install(_: &Path, _: &Path) -> Res<()> {
    Err("暂不支持当前系统".into())
}

// Snapshot small configuration files once per destination version, before the workspace is opened.
pub fn backup(root: &Path, target: &str) -> Res<()> {
    if !root.join("workspace-v4.json").try_exists()? && !root.join("workspace.json").try_exists()? {
        return Ok(());
    }
    let base = root.join("backups");
    let dst = base.join(format!("before-{target}"));
    if dst.try_exists()? {
        return Ok(());
    }
    fs::create_dir_all(&base)?;
    let temp = tempfile::tempdir_in(&base)?;
    for n in [
        "workspace.json",
        "workspace-v4.json",
        "tasks.json",
        "addons.json",
    ] {
        let path = root.join(n);
        if path.try_exists()? && !path.is_symlink() {
            storage::write(&temp.path().join(n), &fs::read(path)?)?;
        }
    }
    let lib = root.join("libraries");
    if lib.is_dir() && !lib.is_symlink() {
        let out = temp.path().join("libraries");
        fs::create_dir(&out)?;
        for entry in fs::read_dir(lib)? {
            let e = entry?;
            if e.file_type()?.is_file() && e.path().extension().is_some_and(|e| e == "json") {
                storage::write(&out.join(e.file_name()), &fs::read(e.path())?)?
            }
        }
    }
    fs::rename(temp.path(), dst)?;
    Ok(())
}
