use super::*;

// macOS reports resident memory in KiB. Select descendants by ancestry so
// independent Chrome sessions and unrelated browser helpers are excluded.
#[cfg(windows)]
use crate::windows::{disk, physical, resident};
#[cfg(target_os = "macos")]
fn resident(roots: &[u32]) -> Option<HashMap<u32, u64>> {
    let child = Command::new("/bin/ps")
        .args(["-axo", "pid=,ppid=,rss="])
        .stdout(Stdio::piped())
        .spawn()
        .ok()?;
    let sampler = child.id();
    let ps = child.wait_with_output().ok()?;
    if !ps.status.success() {
        return None;
    }
    let mut children: HashMap<u32, Vec<u32>> = HashMap::new();
    let mut sizes = HashMap::new();
    for line in std::str::from_utf8(&ps.stdout).ok()?.lines() {
        let mut fields = line.split_whitespace();
        let (Some(pid), Some(parent), Some(rss)) = (fields.next(), fields.next(), fields.next())
        else {
            continue;
        };
        let (Ok(pid), Ok(parent), Ok(rss)) = (
            pid.parse::<u32>(),
            parent.parse::<u32>(),
            rss.parse::<u64>(),
        ) else {
            continue;
        };
        if pid == sampler {
            continue;
        }
        children.entry(parent).or_default().push(pid);
        sizes.insert(pid, rss);
    }
    Some(
        roots
            .iter()
            .filter_map(|&root| {
                sizes.get(&root)?;
                let mut total = 0;
                let mut queue = vec![root];
                let mut seen = HashSet::new();
                while let Some(pid) = queue.pop() {
                    if !seen.insert(pid) {
                        continue;
                    }
                    total += sizes.get(&pid).copied().unwrap_or(0);
                    if let Some(next) = children.get(&pid) {
                        queue.extend(next)
                    }
                }
                Some((root, total * 1024))
            })
            .collect(),
    )
}
#[cfg(target_os = "macos")]
fn physical() -> Option<u64> {
    let mut bytes = 0u64;
    let mut len = std::mem::size_of::<u64>();
    let rc = unsafe {
        libc::sysctlbyname(
            c"hw.memsize".as_ptr(),
            (&mut bytes as *mut u64).cast(),
            &mut len,
            std::ptr::null_mut(),
            0,
        )
    };
    (rc == 0 && bytes > 0).then_some(bytes)
}
#[cfg(target_os = "macos")]
fn disk(root: &Path) -> Option<u64> {
    let du = Command::new("/usr/bin/du")
        .arg("-sk")
        .arg(root)
        .output()
        .ok()?;
    if !du.status.success() {
        return None;
    }
    String::from_utf8_lossy(&du.stdout)
        .split_whitespace()
        .next()?
        .parse::<u64>()
        .ok()?
        .checked_mul(1024)
}
pub fn read(state: &Shared, storage: bool) -> V {
    if storage {
        let root = lock_state(state).db.root.clone();
        json!(disk(&root))
    } else {
        let pid = std::process::id();
        json!(resident(&[pid]).and_then(|m| m.get(&pid).copied()))
    }
}

fn profile_disk(root: &Path, id: &str, embedded: bool) -> Option<u64> {
    let paths = if embedded {
        vec![
            root.join(format!("Partitions/profile-{id}")),
            root.join("embedded").join(id),
        ]
    } else {
        vec![root.join("chrome-profiles").join(id)]
    };
    let mut total = 0;
    for path in paths {
        if path.is_symlink() || path.parent()?.is_symlink() {
            return None;
        }
        if path.exists() {
            total += disk(&path)?
        }
    }
    if embedded {
        total += fs::metadata(root.join(format!("libraries/{id}.json")))
            .map(|m| m.len())
            .unwrap_or(0);
    }
    Some(total)
}
pub fn monitor(state: Shared, app: AppHandle) {
    std::thread::spawn(move || {
        let ram = physical();
        let mut storage = HashMap::<u32, (Instant, Option<u64>)>::new();
        loop {
            std::thread::sleep(Duration::from_secs(4));
            let (root, active) = {
                let w = lock_state(&state);
                if w.quitting {
                    return;
                }
                (
                    w.db.root.clone(),
                    w.active
                        .iter()
                        .map(|(id, b)| (id.clone(), b.child.id(), b.input.is_some()))
                        .collect::<Vec<_>>(),
                )
            };
            let pids: Vec<_> = active.iter().map(|(_, pid, _)| *pid).collect();
            storage.retain(|pid, _| pids.contains(pid));
            if pids.is_empty() {
                continue;
            }
            let rss = resident(&pids).unwrap_or_default();
            let mut rows = json!({});
            for (id, pid, embedded) in active {
                if !storage
                    .get(&pid)
                    .is_some_and(|v| v.0.elapsed() < Duration::from_secs(15))
                {
                    storage.insert(pid, (Instant::now(), profile_disk(&root, &id, embedded)));
                }
                let disk_val = storage.get(&pid).and_then(|v| v.1);
                let data = json!({"ram": rss.get(&pid), "total": ram, "disk": disk_val});
                let mut w = lock_state(&state);
                if let Some(b) = w
                    .active
                    .get_mut(&id)
                    .filter(|b| b.child.id() == pid && !b.closing)
                {
                    if let Some(input) = b.input.as_mut() {
                        let _ = writeln!(input, "stats:{data}");
                    }
                    rows[&id] = data;
                }
            }
            let _ = app.emit("windowStats", rows);
        }
    });
}
