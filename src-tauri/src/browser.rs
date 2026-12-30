use super::*;
use crate::network::{tunnel_with_auth, Tunnel};
use std::io::{BufRead, BufReader};
#[cfg(unix)]
use std::os::unix::process::CommandExt;
use std::sync::mpsc::{self, Receiver};

pub fn helper(resources: &Path) -> PathBuf {
    #[cfg(windows)]
    return resources.join("Engine/Chromier.exe");
    #[cfg(target_os = "macos")]
    return resources.join("Engine.app/Contents/MacOS/Chromier");
    #[cfg(not(any(windows, target_os = "macos")))]
    return resources.join("Engine/chromier");
}

#[cfg(windows)]
pub fn chrome() -> Option<PathBuf> {
    ["LOCALAPPDATA", "ProgramFiles", "ProgramFiles(x86)"]
        .iter()
        .filter_map(std::env::var_os)
        .map(|dir| PathBuf::from(dir).join("Google/Chrome/Application/chrome.exe"))
        .find(|p| p.is_file())
}

#[cfg(target_os = "macos")]
pub fn chrome() -> Option<PathBuf> {
    [
        PathBuf::from("/Applications"),
        Path::new(&std::env::var("HOME").ok()?).join("Applications"),
    ]
    .iter()
    .map(|p| p.join("Google Chrome.app/Contents/MacOS/Google Chrome"))
    .find(|p| p.is_file())
}

#[cfg(not(any(windows, target_os = "macos")))]
pub fn chrome() -> Option<PathBuf> {
    [
        "/usr/bin/google-chrome",
        "/usr/bin/google-chrome-stable",
        "/usr/bin/chromium",
    ]
    .iter()
    .map(PathBuf::from)
    .find(|p| p.is_file())
}

fn home(value: &str) -> Res<String> {
    let s = value.trim();
    if s.is_empty() {
        return Ok("chrome://newtab/".into());
    }
    if s.chars().any(char::is_control) || s.len() > 8192 {
        return Err("无效网址".into());
    }
    let raw = if s.contains("://") {
        s.to_string()
    } else if s.starts_with("127.0.0.1") || s.starts_with("localhost") || s.starts_with("[::1]") {
        format!("http://{s}")
    } else if s.contains('.') && !s.contains(char::is_whitespace) {
        format!("https://{s}")
    } else {
        let mut u = url::Url::parse("https://www.google.com/search")?;
        u.query_pairs_mut().append_pair("q", s);
        return Ok(u.into());
    };
    let u = url::Url::parse(&raw)?;
    if !matches!(u.scheme(), "http" | "https") {
        return Err("仅支持 HTTP 和 HTTPS".into());
    }
    Ok(u.into())
}

fn ensure_safe_path(p: &Path) -> Res<()> {
    if p.is_symlink() {
        return Err("用户目录不允许使用符号链接".into());
    }
    if let Some(parent) = p.parent() {
        if parent.is_symlink() {
            return Err("用户目录不允许使用符号链接".into());
        }
    }
    Ok(())
}

fn profile_dir(root: &Path, id: &str) -> Res<PathBuf> {
    check_id(id)?;
    let d = root.join("chrome-profiles").join(id);
    ensure_safe_path(&d)?;
    #[cfg(windows)]
    {
        use std::os::windows::fs::OpenOptionsExt;
        let lock = d.join("lockfile");
        if lock.exists()
            && fs::OpenOptions::new()
                .read(true)
                .share_mode(0)
                .open(lock)
                .is_err()
        {
            return Err("请先关闭此空间的 Chrome".into());
        }
    }
    #[cfg(unix)]
    {
        let lock = d.join("SingletonLock");
        if let Ok(target) = fs::read_link(&lock) {
            let pid = target
                .to_string_lossy()
                .rsplit('-')
                .next()
                .and_then(|s| s.parse::<i32>().ok())
                .unwrap_or(0);
            if pid <= 0
                || unsafe { libc::kill(pid, 0) } == 0
                || std::io::Error::last_os_error().raw_os_error() != Some(libc::ESRCH)
            {
                return Err("请先退出此环境的 Google Chrome".into());
            }
        } else if lock.exists() {
            return Err("此浏览器数据目录已锁定".into());
        }
    }
    Ok(d)
}

/// 清理指定环境的浏览数据（Cookie/缓存/存储），保留配置与书签
pub fn clear_data(root: &Path, id: &str) -> Res<()> {
    let dir = profile_dir(root, id)?;
    for sub in ["Partitions", "embedded"] {
        if root.join(sub).is_symlink() {
            return Err("数据目录异常".into());
        }
    }
    for d in [
        dir,
        root.join(format!("Partitions/profile-{id}")),
        root.join("embedded").join(id),
    ] {
        ensure_safe_path(&d)?;
        if d.exists() {
            fs::remove_dir_all(d)?;
        }
    }
    Ok(())
}

pub fn remove(root: &Path, id: &str) -> Res<()> {
    clear_data(root, id)?;
    if root.join("libraries").is_symlink() {
        return Err("数据目录异常".into());
    }
    for suffix in ["json", "json.tmp"] {
        let f = root.join(format!("libraries/{id}.{suffix}"));
        if f.is_symlink() {
            return Err("数据文件异常".into());
        }
        if f.exists() {
            fs::remove_file(f)?;
        }
    }
    Ok(())
}

/// 安全递归复制目录（跳过符号链接与浏览器运行锁文件，用于深度克隆环境数据）
fn copy_tree(src: &Path, dst: &Path, depth: u8) -> Res<()> {
    if depth > 40 {
        return Err("数据目录层级过深".into());
    }
    storage::mkdir_secure(dst)?;
    for entry in fs::read_dir(src)? {
        let entry = entry?;
        let name = entry.file_name();
        let name_str = name.to_string_lossy();
        if matches!(
            name_str.as_ref(),
            "SingletonLock"
                | "SingletonCookie"
                | "SingletonSocket"
                | "lockfile"
                | "LOCK"
                | ".DS_Store"
        ) {
            continue;
        }
        let path = entry.path();
        let meta = fs::symlink_metadata(&path)?;
        if meta.is_symlink() {
            continue;
        }
        let target = dst.join(&name);
        if meta.is_dir() {
            copy_tree(&path, &target, depth + 1)?;
        } else if meta.is_file() {
            let _ = fs::copy(&path, &target);
        }
    }
    Ok(())
}

/// 克隆环境磁盘数据（包含登录态、Cookie、书签等）
pub fn clone_data(root: &Path, from_id: &str, to_id: &str) -> Res<()> {
    check_id(from_id)?;
    check_id(to_id)?;
    for (src, dst) in [
        (
            root.join("chrome-profiles").join(from_id),
            root.join("chrome-profiles").join(to_id),
        ),
        (
            root.join(format!("Partitions/profile-{from_id}")),
            root.join(format!("Partitions/profile-{to_id}")),
        ),
        (
            root.join("embedded").join(from_id),
            root.join("embedded").join(to_id),
        ),
    ] {
        ensure_safe_path(&src)?;
        ensure_safe_path(&dst)?;
        if src.is_dir() {
            copy_tree(&src, &dst, 0)?;
        }
    }
    let src_lib = root.join(format!("libraries/{from_id}.json"));
    let dst_lib = root.join(format!("libraries/{to_id}.json"));
    if src_lib.is_file() && !src_lib.is_symlink() {
        storage::write(&dst_lib, &fs::read(src_lib)?)?;
    }
    Ok(())
}

pub struct Browser {
    pub child: Child,
    pub input: Option<Box<dyn Write + Send>>,
    pub proxy: Option<Tunnel>,
    args: Vec<String>,
    events: Receiver<String>,
    pub closing: bool,
    pub idle: u64,
    pub since: Instant,
}

impl Browser {
    pub fn start(root: &Path, res: &Path, p: V, node: Option<V>, restore: bool) -> Res<Self> {
        let id = text(&p["id"]);
        check_id(id)?;
        let embedded = p["engine"] == "embedded";
        let exe = if embedded {
            helper(res)
        } else {
            chrome().ok_or("请先安装 Google Chrome")?
        };
        if !exe.is_file() {
            return Err("使用内嵌 Chromium 请重新解压正式版，原环境数据已保留".into());
        }
        let dir = if embedded {
            let d = root.join("embedded").join(id);
            ensure_safe_path(&d)?;
            d
        } else {
            profile_dir(root, id)?
        };
        storage::mkdir_secure(&dir)?;
        // 内嵌引擎开启本地代理随机一次性鉴权；本机 Chrome 保持无弹窗回环隧道
        let proxy = node
            .as_ref()
            .map(|n| tunnel_with_auth(res, n, embedded))
            .transpose()?;
        let (tx, events) = mpsc::channel();
        let mut args = vec![format!("--user-data-dir={}", dir.display())];
        let mut cmd = Command::new(exe);
        cmd.stderr(Stdio::null());
        #[cfg(unix)]
        cmd.process_group(0);
        #[cfg(windows)]
        let control = if embedded {
            Some(windows::Control::prepare(&mut cmd)?)
        } else {
            None
        };

        let lang = p["startupLanguage"]
            .as_str()
            .unwrap_or_else(|| text(&p["lang"]));
        let valid_lang = !lang.is_empty()
            && lang != "system"
            && lang.len() <= 35
            && lang
                .bytes()
                .all(|c| c.is_ascii_alphanumeric() || c == b'-');
        let zone = text(&p["zone"]);
        let valid_zone = !zone.is_empty()
            && zone.len() <= 64
            && zone
                .bytes()
                .all(|c| c.is_ascii_alphanumeric() || matches!(c, b'/' | b'_' | b'-' | b'+'));
        let webrtc_mode = text(&p["fingerprint"]["webrtc"]);

        if embedded {
            cmd.env("CHROMIER_STRICT", if p["strict"] == true { "1" } else { "0" });
            if valid_lang {
                cmd.env("CHROMIER_LOCALE", lang);
            } else {
                cmd.env_remove("CHROMIER_LOCALE");
            }
            if p["diagnostic"] == true {
                cmd.env("CHROMIER_DIAGNOSTIC", "1");
            } else {
                cmd.env_remove("CHROMIER_DIAGNOSTIC");
            }
            // 启动期即通过命令行参数配置代理、防 DNS 泄漏与反自动化，杜绝启动瞬间直连泄漏
            args.push("--disable-blink-features=AutomationControlled".into());
            if let Some(t) = &proxy {
                args.push(format!("--proxy-server=http://127.0.0.1:{}", t.port));
                args.push("--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1, EXCLUDE localhost".into());
            }
            if proxy.is_some()
                || p["privacy"] == true
                || p["strict"] == true
                || webrtc_mode != "real"
            {
                args.push("--force-webrtc-ip-handling-policy=disable_non_proxied_udp".into());
            }
            #[cfg(windows)]
            cmd.stdin(Stdio::null()).stdout(Stdio::null());
            #[cfg(unix)]
            cmd.stdin(Stdio::piped()).stdout(Stdio::piped());
        } else {
            args.extend([
                "--no-first-run".into(),
                "--no-default-browser-check".into(),
                "--disable-blink-features=AutomationControlled".into(),
                "--disable-background-networking".into(),
                "--disable-sync".into(),
                "--disable-component-update".into(),
                "--no-pings".into(),
                "--metrics-recording-only".into(),
            ]);
            if valid_lang {
                args.push(format!("--lang={lang}"));
            }
            #[cfg(unix)]
            if valid_zone {
                cmd.env("TZ", zone);
            }
            if let Some(t) = &proxy {
                args.extend([
                    format!("--proxy-server=http://127.0.0.1:{}", t.port),
                    "--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1, EXCLUDE localhost".into(),
                    "--force-webrtc-ip-handling-policy=disable_non_proxied_udp".into(),
                ]);
            } else {
                args.push("--no-proxy-server".into());
                if p["privacy"] == true {
                    args.push("--force-webrtc-ip-handling-policy=disable_non_proxied_udp".into());
                }
            }
            cmd.stdin(Stdio::null()).stdout(Stdio::null());
        }

        cmd.args(&args);
        if !embedded {
            if restore {
                cmd.arg("--restore-last-session");
            } else {
                // 使用 -- 终止命令行选项，彻底阻断 URL 参数注入
                cmd.arg("--").arg(home(text(&p["home"]))?);
            }
        }
        let mut child = cmd.spawn()?;
        let mut input: Option<Box<dyn Write + Send>> = None;
        if embedded {
            let (proxy_user, proxy_pass) = proxy
                .as_ref()
                .and_then(|t| t.auth.as_ref())
                .map(|(u, p)| (Some(u.as_str()), Some(p.as_str())))
                .unwrap_or((None, None));
            let data = json!({
                "profile": p,
                "root": root,
                "name": node.as_ref().map(|n| &n["name"]),
                "audit": node.as_ref().map(|n| &n["audit"]),
                "port": proxy.as_ref().map(|t| t.port),
                "proxyUser": proxy_user,
                "proxyPass": proxy_pass,
            });
            #[cfg(unix)]
            let (mut writer, pipe) = (
                child.stdin.take().ok_or("控制管道不可用")?,
                child.stdout.take().ok_or("事件管道不可用")?,
            );
            #[cfg(windows)]
            let (mut writer, pipe) = match control
                .ok_or("控制通道初始化失败")?
                .accept(&mut child)
                .and_then(|s| Ok((s.try_clone()?, s)))
            {
                Ok(streams) => streams,
                Err(e) => {
                    let _ = child.kill();
                    let _ = child.wait();
                    return Err(e);
                }
            };
            if writeln!(writer, "{data}").is_err() {
                let _ = child.kill();
                let _ = child.wait();
                return Err("内嵌内核启动失败".into());
            }
            input = Some(Box::new(writer));
            std::thread::spawn(move || {
                for line in BufReader::new(pipe).lines().map_while(Result::ok) {
                    let _ = tx.send(line);
                }
            });
            args.clear();
        }
        let idle = if embedded {
            0
        } else {
            p["idle"].as_u64().unwrap_or(0) * 60
        };
        Ok(Self {
            child,
            input,
            proxy,
            args,
            events,
            closing: false,
            idle,
            since: Instant::now(),
        })
    }

    pub fn message(&mut self) -> Option<String> {
        self.events.try_recv().ok()
    }

    pub fn navigate(&mut self, url: &str) -> Res<()> {
        if self.closing || self.child.try_wait()?.is_some() {
            return Err("环境正在关闭".into());
        }
        if url.chars().any(char::is_control) || url.len() > 8192 {
            return Err("网址格式无效".into());
        }
        let parsed = url::Url::parse(url).map_err(|_| "网址格式无效")?;
        if !matches!(parsed.scheme(), "http" | "https") {
            return Err("仅支持 HTTP 和 HTTPS".into());
        }
        let safe_url = parsed.as_str();
        if let Some(input) = self.input.as_mut() {
            writeln!(input, "open:{safe_url}")?;
            return Ok(());
        }
        self.chrome_tab(safe_url)
    }

    /// 调整内嵌浏览器窗口位置与尺寸（用于多窗口平铺排列）
    pub fn set_bounds(&mut self, x: i32, y: i32, width: i32, height: i32) -> Res<()> {
        if self.closing || self.child.try_wait()?.is_some() {
            return Ok(());
        }
        if let Some(input) = self.input.as_mut() {
            let _ = writeln!(input, "bounds:{x},{y},{width},{height}");
        }
        Ok(())
    }

    /// 通知内嵌引擎代理已断开，立即切换黑洞阻断防止任何泄漏
    pub fn proxy_down(&mut self) {
        if let Some(input) = self.input.as_mut() {
            let _ = writeln!(input, "proxy-down");
        }
    }

    fn chrome_tab(&self, url: &str) -> Res<()> {
        let mut ch = Command::new(chrome().ok_or("没有找到 Chrome")?)
            .args(&self.args)
            .arg("--")
            .arg(url)
            .stdout(Stdio::null())
            .stderr(Stdio::null())
            .spawn()?;
        std::thread::spawn(move || {
            let _ = ch.wait();
        });
        Ok(())
    }

    pub fn show(&mut self) -> Res<()> {
        if self.closing {
            return Err("环境正在关闭".into());
        }
        if let Some(stdin) = self.input.as_mut() {
            writeln!(stdin, "show")?;
        } else {
            if self.child.try_wait()?.is_some() {
                return Err("环境已退出".into());
            }
            self.chrome_tab("chrome://newtab/")?;
        }
        Ok(())
    }

    pub fn stop(&mut self, force: bool) {
        if self.child.try_wait().ok().flatten().is_some() {
            return;
        }
        if !force {
            if let Some(stdin) = self.input.as_mut() {
                let _ = writeln!(stdin, "close");
                return;
            }
        }
        if !self.closing {
            self.closing = true;
            #[cfg(windows)]
            {
                if let Some(stdin) = self.input.as_mut() {
                    let _ = writeln!(stdin, "close");
                    if force {
                        let _ = self.child.kill();
                    }
                } else if !windows::window(self.child.id(), true) {
                    if force {
                        let _ = self.child.kill();
                    } else {
                        self.closing = false;
                    }
                }
            }
            #[cfg(unix)]
            {
                let pid = self.child.id() as i32;
                if pid > 0 {
                    // 向整个进程组发送终止信号，确保子渲染进程一并退出
                    unsafe {
                        libc::kill(-pid, libc::SIGTERM);
                    }
                }
            }
        }
        if force {
            for _ in 0..10 {
                if self.child.try_wait().ok().flatten().is_some() {
                    return;
                }
                std::thread::sleep(Duration::from_millis(25));
            }
            #[cfg(unix)]
            {
                let pid = self.child.id() as i32;
                if pid > 0 {
                    unsafe {
                        libc::kill(-pid, libc::SIGKILL);
                    }
                }
            }
            let _ = self.child.kill();
            let _ = self.child.wait();
        }
    }
}

impl Drop for Browser {
    fn drop(&mut self) {
        self.stop(true);
    }
}

#[cfg(windows)]
pub use crate::windows::idle_seconds;
#[cfg(target_os = "macos")]
#[link(name = "CoreGraphics", kind = "framework")]
extern "C" {
    fn CGEventSourceSecondsSinceLastEventType(state: i32, event: u32) -> f64;
}
#[cfg(target_os = "macos")]
pub fn idle_seconds() -> u64 {
    unsafe { CGEventSourceSecondsSinceLastEventType(0, u32::MAX) as u64 }
}
#[cfg(not(any(windows, target_os = "macos")))]
pub fn idle_seconds() -> u64 {
    0
}
