use super::*;
use std::mem::size_of;
use std::ptr::null_mut;
use windows_sys::Win32::{
    Foundation::*,
    Security::Credentials::*,
    System::{
        Diagnostics::ToolHelp::*, ProcessStatus::*, SystemInformation::GetTickCount, Threading::*,
    },
    UI::{Input::KeyboardAndMouse::*, WindowsAndMessaging::*},
};

pub fn key(create: bool) -> Res<Vec<u8>> {
    use ring::rand::{SecureRandom, SystemRandom};
    let mut target: Vec<_> = "local.chromier.workspace.v4\0".encode_utf16().collect();
    let mut raw = null_mut();
    unsafe {
        if CredReadW(target.as_ptr(), CRED_TYPE_GENERIC, 0, &mut raw) != 0 {
            let c = &*raw;
            let key = if c.CredentialBlobSize == 32 && !c.CredentialBlob.is_null() {
                Some(std::slice::from_raw_parts(c.CredentialBlob, 32).to_vec())
            } else {
                None
            };
            CredFree(raw.cast());
            return key.ok_or_else(|| "Windows 凭据格式无效".into());
        }
        if GetLastError() != ERROR_NOT_FOUND || !create {
            return Err("无法读取 Windows 凭据，已保留原数据".into());
        }
        let mut bytes = vec![0; 32];
        SystemRandom::new()
            .fill(&mut bytes)
            .map_err(|_| "生成密钥失败")?;
        let c = CREDENTIALW {
            Type: CRED_TYPE_GENERIC,
            TargetName: target.as_mut_ptr(),
            CredentialBlobSize: 32,
            CredentialBlob: bytes.as_mut_ptr(),
            Persist: CRED_PERSIST_LOCAL_MACHINE,
            ..Default::default()
        };
        if CredWriteW(&c, 0) == 0 {
            return Err("无法保存到 Windows 凭据管理器".into());
        }
        Ok(bytes)
    }
}

pub fn idle_seconds() -> u64 {
    unsafe {
        let mut input = LASTINPUTINFO {
            cbSize: size_of::<LASTINPUTINFO>() as u32,
            dwTime: 0,
        };
        if GetLastInputInfo(&mut input) == 0 {
            return 0;
        }
        (GetTickCount().wrapping_sub(input.dwTime) / 1000) as u64
    }
}

struct Windows {
    pid: u32,
    handles: Vec<HWND>,
}
unsafe extern "system" fn collect(hwnd: HWND, ctx: LPARAM) -> i32 {
    let windows = &mut *(ctx as *mut Windows);
    let mut pid = 0;
    GetWindowThreadProcessId(hwnd, &mut pid);
    if pid == windows.pid && IsWindowVisible(hwnd) != 0 && GetWindow(hwnd, GW_OWNER).is_null() {
        windows.handles.push(hwnd)
    }
    1
}
pub fn window(pid: u32, close: bool) -> bool {
    let mut windows = Windows {
        pid,
        handles: vec![],
    };
    unsafe {
        EnumWindows(Some(collect), &mut windows as *mut Windows as LPARAM);
        if close {
            let mut sent = false;
            for h in windows.handles {
                sent |= PostMessageW(h, WM_CLOSE, 0, 0) != 0
            }
            return sent;
        }
        if let Some(&h) = windows.handles.first() {
            if IsIconic(h) != 0 {
                ShowWindow(h, SW_RESTORE);
            }
            return SetForegroundWindow(h) != 0;
        }
    }
    false
}
pub fn physical() -> Option<u64> {
    use windows_sys::Win32::System::SystemInformation::{GlobalMemoryStatusEx, MEMORYSTATUSEX};
    let mut mem = MEMORYSTATUSEX {
        dwLength: size_of::<MEMORYSTATUSEX>() as u32,
        ..Default::default()
    };
    (unsafe { GlobalMemoryStatusEx(&mut mem) } != 0 && mem.ullTotalPhys > 0)
        .then_some(mem.ullTotalPhys)
}
pub fn resident(roots: &[u32]) -> Option<HashMap<u32, u64>> {
    let mut children: HashMap<u32, Vec<u32>> = HashMap::new();
    let mut result = HashMap::new();
    unsafe {
        let snap = CreateToolhelp32Snapshot(TH32CS_SNAPPROCESS, 0);
        if snap == INVALID_HANDLE_VALUE {
            return None;
        }
        let mut entry = PROCESSENTRY32W {
            dwSize: size_of::<PROCESSENTRY32W>() as u32,
            ..Default::default()
        };
        let mut ok = Process32FirstW(snap, &mut entry);
        while ok != 0 {
            children
                .entry(entry.th32ParentProcessID)
                .or_default()
                .push(entry.th32ProcessID);
            ok = Process32NextW(snap, &mut entry);
        }
        CloseHandle(snap);
        for &root in roots {
            let mut total = 0u64;
            let mut stack = vec![root];
            let mut seen = HashSet::new();
            while let Some(pid) = stack.pop() {
                if !seen.insert(pid) {
                    continue;
                }
                if let Some(next) = children.remove(&pid) {
                    stack.extend(next)
                }
                let h = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION | PROCESS_VM_READ, 0, pid);
                if h.is_null() {
                    continue;
                }
                let mut mem = PROCESS_MEMORY_COUNTERS::default();
                if GetProcessMemoryInfo(h, &mut mem, size_of::<PROCESS_MEMORY_COUNTERS>() as u32)
                    != 0
                {
                    total += mem.WorkingSetSize as u64;
                }
                CloseHandle(h);
            }
            if total > 0 {
                result.insert(root, total);
            }
        }
    }
    Some(result)
}

pub fn disk(root: &Path) -> Option<u64> {
    use std::os::windows::fs::MetadataExt;
    let mut total = 0;
    let mut stack = vec![root.to_path_buf()];
    while let Some(dir) = stack.pop() {
        let Ok(entries) = fs::read_dir(dir) else {
            continue;
        };
        for e in entries.flatten() {
            let Ok(m) = e.metadata() else { continue };
            if m.file_attributes() & 0x400 != 0 {
                continue;
            }
            if m.is_dir() {
                stack.push(e.path())
            } else {
                total += m.len()
            }
        }
    }
    Some(total)
}

// Windows GUI executables may lose inherited console streams. Accept one
// authenticated connection from the engine, then drop the loopback listener.
pub struct Control {
    listener: std::net::TcpListener,
    token: String,
}
impl Control {
    pub fn prepare(cmd: &mut Command) -> Res<Self> {
        let listener = std::net::TcpListener::bind(("127.0.0.1", 0))?;
        listener.set_nonblocking(true)?;
        let token = uuid();
        cmd.env(
            "CHROMIER_IPC_PORT",
            listener.local_addr()?.port().to_string(),
        )
        .env("CHROMIER_IPC_TOKEN", &token);
        Ok(Self { listener, token })
    }
    pub fn accept(self, child: &mut Child) -> Res<std::net::TcpStream> {
        use std::io::{ErrorKind, Read};
        let start = Instant::now();
        while start.elapsed() < Duration::from_secs(25) {
            if child.try_wait()?.is_some() {
                return Err("内嵌浏览器提前退出".into());
            }
            match self.listener.accept() {
                Ok((mut stream, _)) => {
                    stream.set_nonblocking(false)?;
                    stream.set_read_timeout(Some(Duration::from_secs(1)))?;
                    let mut token = [0u8; 36];
                    if stream.read_exact(&mut token).is_err()
                        || token.as_slice() != self.token.as_bytes()
                    {
                        continue;
                    }
                    stream.set_read_timeout(None)?;
                    stream.set_write_timeout(Some(Duration::from_secs(2)))?;
                    stream.set_nodelay(true)?;
                    return Ok(stream);
                }
                Err(e) if e.kind() == ErrorKind::WouldBlock => {
                    std::thread::sleep(Duration::from_millis(20))
                }
                Err(e) => return Err(e.into()),
            }
        }
        Err("内嵌浏览器连接超时".into())
    }
}

// Only the ZIP carries portable.flag. Store the last location to respect manual shortcut removal.
pub fn shortcuts(force: bool) -> Res<()> {
    use std::os::windows::process::CommandExt;
    let exe = std::env::current_exe()?;
    let base = exe.parent().ok_or("缺少程序目录")?;
    let flag = base.join("portable.flag");
    if !flag.is_file() { return Err("此功能仅用于 Windows ZIP 版".into()); }
    if !force && fs::read_to_string(&flag).ok().as_deref() == exe.to_str() { return Ok(()); }
    let status = Command::new(powershell()?)
        .creation_flags(0x08000000)
        .args(["-NoLogo", "-NoProfile", "-NonInteractive", "-Command", include_str!("shortcuts.ps1")])
        .env("CHROMIER_EXE", &exe).status()?;
    if !status.success() { return Err("快捷方式创建失败，请检查系统策略".into()); }
    storage::write(&flag, exe.to_str().ok_or("安装路径无效")?.as_bytes())
}
pub fn powershell() -> Res<PathBuf> {
    Ok(PathBuf::from(std::env::var_os("SystemRoot").ok_or("缺少系统路径")?)
        .join(r"System32\WindowsPowerShell\v1.0\powershell.exe"))
}
