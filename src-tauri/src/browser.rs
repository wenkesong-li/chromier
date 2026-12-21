use super::*;
use crate::network::{tunnel, Tunnel};
use std::io::{BufRead, BufReader};
#[cfg(unix)]
use std::os::unix::process::CommandExt;
use std::sync::mpsc::{self, Receiver};
pub fn helper(resources: &Path) -> PathBuf {
    #[cfg(windows)]
    return resources.join("Engine/Chromier.exe");
    #[cfg(target_os = "macos")]
    resources.join("Engine.app/Contents/MacOS/Chromier")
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
fn home(value: &str) -> Res<String> {
    let s = value.trim();
    if s.is_empty() {
        return Ok("chrome://newtab/".into());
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
fn profile_dir(root: &Path, id: &str) -> Res<PathBuf> {
    check_id(id)?;
    let d = root.join("chrome-profiles").join(id);
    for p in [&d, d.parent().unwrap()] {
        if p.is_symlink() {
            return Err("用户目录不允许使用符号链接".into());
        }
    }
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
pub fn remove(root: &Path, id: &str) -> Res<()> {
    let dir = profile_dir(root, id)?;
    for sub in ["Partitions", "libraries", "embedded"] {
        if root.join(sub).is_symlink() {
            return Err("数据目录异常".into());
        }
    }
    for d in [
        dir,
        root.join(format!("Partitions/profile-{id}")),
        root.join("embedded").join(id),
    ] {
        if d.exists() {
            fs::remove_dir_all(d)?
        }
    }
    for suffix in ["json", "json.tmp"] {
        let f = root.join(format!("libraries/{id}.{suffix}"));
        if f.exists() {
            fs::remove_file(f)?
        }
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
            root.join("embedded").join(id)
        } else {
            profile_dir(root, id)?
        };
        fs::create_dir_all(&dir)?;
        let proxy = node.as_ref().map(|n| tunnel(res, n)).transpose()?;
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
        if embedded {
            let lang = p["startupLanguage"].as_str().unwrap_or_else(|| text(&p["lang"]));
            cmd.env("CHROMIER_STRICT", if p["strict"] == true { "1" } else { "0" });
            if !lang.is_empty()
                && lang != "system"
                && lang.len() <= 35
                && lang.bytes().all(|c| c.is_ascii_alphanumeric() || c == b'-')
            {
                cmd.env("CHROMIER_LOCALE", lang);
            } else {
                cmd.env_remove("CHROMIER_LOCALE");
            }
            if p["diagnostic"] == true {
                cmd.env("CHROMIER_DIAGNOSTIC", "1");
            } else {
                cmd.env_remove("CHROMIER_DIAGNOSTIC");
            }
            #[cfg(windows)]
            cmd.stdin(Stdio::null()).stdout(Stdio::null());
            #[cfg(unix)]
            cmd.stdin(Stdio::piped()).stdout(Stdio::piped());
        } else {
            args.extend(["--no-first-run".into(), "--no-default-browser-check".into()]);
            if let Some(t) = &proxy {
                args.extend([
                    format!("--proxy-server=http://127.0.0.1:{}", t.port),
                    "--proxy-bypass-list=<-loopback>".into(),
                    "--force-webrtc-ip-handling-policy=disable_non_proxied_udp".into(),
                ])
            } else {
                args.push("--no-proxy-server".into())
            }
            cmd.stdin(Stdio::null()).stdout(Stdio::null());
        }
        cmd.args(&args);
        if !embedded {
            cmd.arg(if restore {
                "--restore-last-session".to_string()
            } else {
                home(text(&p["home"]))?
            });
        }
        let mut child = cmd.spawn()?;
        let mut input: Option<Box<dyn Write + Send>> = None;
        if embedded {
            let data = json!({"profile":p,"root":root,"name":node.as_ref().map(|n|&n["name"]),"audit":node.as_ref().map(|n|&n["audit"]),"port":proxy.as_ref().map(|t|t.port)});
            #[cfg(unix)]
            let (mut writer, pipe) = (child.stdin.take().unwrap(), child.stdout.take().unwrap());
            #[cfg(windows)]
            let (mut writer, pipe) = match control
                .unwrap()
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
            args.clear()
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
        if let Some(input) = self.input.as_mut() {
            writeln!(input, "open:{url}")?;
            return Ok(());
        }
        self.chrome_tab(url)
    }
    fn chrome_tab(&self, url: &str) -> Res<()> {
        let mut ch = Command::new(chrome().ok_or("没有找到 Chrome")?)
            .args(&self.args)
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
            writeln!(stdin, "show")?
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
        if !force && self.input.is_some() {
            let _ = writeln!(self.input.as_mut().unwrap(), "close");
            return;
        }
        if !self.closing {
            self.closing = true;
            #[cfg(windows)]
            {
                if let Some(stdin) = self.input.as_mut() {
                    let _ = writeln!(stdin, "close");
                } else if !windows::window(self.child.id(), true) {
                    if force {
                        let _ = self.child.kill();
                    } else {
                        self.closing = false;
                    }
                }
            }
            #[cfg(unix)]
            unsafe {
                libc::kill(self.child.id() as i32, libc::SIGTERM);
            }
        }
    }
}
impl Drop for Browser {
    fn drop(&mut self) {
        self.stop(true)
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
