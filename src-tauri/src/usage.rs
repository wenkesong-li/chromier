use super::*;

// macOS reports resident memory in KiB. Select descendants by ancestry so
// independent Chrome sessions and unrelated browser helpers are excluded.
#[cfg(windows)]
use crate::windows::{disk, resident};
#[cfg(target_os = "macos")]
fn resident() -> Option<u64> {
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
    let root = std::process::id();
    sizes.get(&root)?;
    let mut queue = vec![root];
    let mut total = 0;
    while let Some(pid) = queue.pop() {
        if let Some(size) = sizes.remove(&pid) {
            total += size;
            if let Some(next) = children.remove(&pid) {
                queue.extend(next)
            }
        }
    }
    Some(total * 1024)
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
        let root = state.lock().unwrap().db.root.clone();
        json!(disk(&root))
    } else {
        json!(resident())
    }
}
