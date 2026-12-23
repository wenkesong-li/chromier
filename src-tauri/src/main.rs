#![cfg_attr(windows, windows_subsystem = "windows")]
mod addons;
mod audit;
mod browser;
mod bulk;
mod network;
mod preview;
mod privacy;
mod storage;
mod tasks;
mod update;
mod usage;
#[cfg(windows)]
mod windows;

use browser::{chrome, helper, Browser};
use serde_json::{json, Value as V};
use std::{
    collections::{HashMap, HashSet},
    fs,
    io::Write,
    path::{Path, PathBuf},
    process::{Child, Command, Stdio},
    sync::{Arc, Mutex, MutexGuard},
    time::{Duration, Instant},
};
use storage::{profile, Db};
use tauri::{AppHandle, Emitter, Manager};

type Res<T> = Result<T, Box<dyn std::error::Error + Send + Sync>>;

fn text(v: &V) -> &str {
    v.as_str().unwrap_or("")
}

fn uuid() -> String {
    uuid::Uuid::new_v4().to_string()
}

fn check_id(id: &str) -> Res<()> {
    if id.len() != 36 || uuid::Uuid::parse_str(id).is_err() {
        return Err("无效环境标识".into());
    }
    Ok(())
}

fn now() -> u64 {
    chrono::Utc::now().timestamp_millis() as u64
}

type Shared = Arc<Mutex<Workspace>>;

/// 安全获取全局状态锁（即使发生毒化也可恢复，避免整机崩溃）
pub(crate) fn lock_state(state: &Shared) -> MutexGuard<'_, Workspace> {
    state.lock().unwrap_or_else(|e| e.into_inner())
}

struct Workspace {
    db: Db,
    res: PathBuf,
    active: HashMap<String, Browser>,
    opening: HashSet<String>,
    refreshing: HashSet<String>,
    lists: Option<Arc<audit::Lists>>,
    cancel: tokio::sync::watch::Sender<bool>,
    quitting: bool,
}

fn changed(app: &AppHandle) {
    let _ = app.emit("changed", ());
}

fn show(app: &AppHandle) {
    if let Some(w) = app.get_webview_window("main") {
        let _ = w.show();
        let _ = w.unminimize();
        let _ = w.set_focus();
    }
}

fn warn(app: &AppHandle, msg: &str) {
    let _ = app.emit("warning", msg);
}

fn start_browser(state: &Shared, app: &AppHandle, id: &str, target: Option<String>) -> Res<V> {
    let (p, root, res, node, restore) = {
        let mut w = lock_state(state);
        if w.quitting {
            return Err("应用正在退出".into());
        }
        if let Some(b) = w.active.get_mut(id) {
            if let Some(url) = target {
                b.navigate(&url)?;
            } else {
                b.show()?;
            }
            return Ok(json!(true));
        }
        let mut p = w
            .db
            .profiles
            .iter()
            .find(|p| p["id"] == id)
            .ok_or("未找到环境")?
            .clone();
        if let Some(url) = target.as_ref() {
            p["home"] = json!(url);
        }
        addons::apply(&w.db.root, &mut p)?;
        let proxy = text(&p["proxy"]);
        let node = if proxy.is_empty() {
            None
        } else {
            Some(w.db.node(proxy)?.clone())
        };
        if !w.opening.insert(id.into()) {
            return Ok(json!(false));
        }
        let restore = target.is_none()
            && w.db.root.join(format!("sleep-{id}")).is_file()
            && p["engine"] == "chrome";
        (p, w.db.root.clone(), w.res.clone(), node, restore)
    };
    changed(app);
    let result = Browser::start(&root, &res, p, node, restore);
    let mut w = lock_state(state);
    w.opening.remove(id);
    if w.quitting {
        return Err("应用正在退出".into());
    }
    let b = result?;
    w.active.insert(id.into(), b);
    Ok(json!(true))
}

fn monitor(state: Shared, app: AppHandle) {
    std::thread::spawn(move || loop {
        // 缩短至 250ms，提高代理断连检测和预览响应速度
        std::thread::sleep(Duration::from_millis(250));
        let mut w = lock_state(&state);
        if w.quitting {
            break;
        }
        let root = w.db.root.clone();
        let mut updated = false;
        let mut focus = false;
        w.active.retain(|id, b| {
            while let Some(line) = b.message() {
                if let Some(image) = line.strip_prefix("preview:") {
                    if image.len() < 1_000_000 {
                        let _ = app.emit(
                            "preview",
                            json!({"id": id, "image": image, "native": false}),
                        );
                    }
                } else if line == "extensions" {
                    let _ = app.emit("extensions", ());
                    focus = true;
                } else if line == "manager" {
                    focus = true;
                } else if line == "error" {
                    warn(&app, "内嵌浏览器启动失败");
                }
            }
            if b.child.try_wait().ok().flatten().is_some() {
                if b.since.elapsed() < Duration::from_millis(900) && !b.closing {
                    warn(&app, "浏览器提前退出，请检查环境配置");
                }
                updated = true;
                return false;
            }
            let flag = root.join(format!("sleep-{id}"));
            if !b.closing && b.since.elapsed().as_secs() >= 2 && flag.exists() {
                let _ = fs::remove_file(&flag);
            }
            if !b.closing
                && b.proxy
                    .as_mut()
                    .is_some_and(|t| t.proc.try_wait().ok().flatten().is_some())
            {
                // 立即通知内嵌引擎切断网络并关闭窗口（Fail-Closed）
                b.proxy_down();
                b.stop(true);
                warn(&app, "代理已中断，已立即阻断并关闭对应的浏览器环境");
                focus = true;
            } else if !b.closing
                && b.idle > 0
                && b.since.elapsed().as_secs() >= b.idle
                && browser::idle_seconds() >= b.idle
            {
                if storage::write(&flag, b"restore").is_ok() {
                    b.stop(true);
                    updated = true;
                }
            }
            true
        });
        let restore = updated && w.active.is_empty();
        drop(w);
        if updated {
            changed(&app);
        }
        if focus
            || restore
                && app
                    .get_webview_window("main")
                    .is_some_and(|w| !w.is_visible().unwrap_or(true))
        {
            show(&app);
        }
    });
}

fn refresh(state: &Shared, a: &V, new: bool) -> Res<V> {
    let (f, input) = if new {
        let local = a["local"] == true;
        let input = if local {
            let Some(p) = rfd::FileDialog::new()
                .add_filter("Clash", &["yaml", "yml", "txt"])
                .pick_file()
            else {
                return Ok(json!(false));
            };
            if fs::metadata(&p)?.len() > 8388608 {
                return Err("订阅文件超过 8 MB".into());
            }
            fs::read_to_string(p)?
        } else {
            text(&a["input"]).trim().to_owned()
        };
        let remote = !local
            && a["manual"] != true
            && !input.contains(char::is_whitespace)
            && url::Url::parse(&input).is_ok_and(|u| {
                matches!(u.scheme(), "http" | "https")
                    && u.username().is_empty()
                    && u.password().is_none()
            });
        if remote {
            network::validate_public_url(&input)?;
        }
        let name: String = text(&a["name"]).trim().chars().take(80).collect();
        let f = json!({
            "id": uuid(),
            "name": if name.is_empty() { "本地代理" } else { &name },
            "url": if remote { &input } else { "" },
            "auto": false,
            "nodes": []
        });
        (f, (!remote).then_some(input))
    } else {
        (
            lock_state(state)
                .db
                .feeds
                .iter()
                .find(|f| f["id"] == *a)
                .ok_or("未找到订阅")?
                .clone(),
            None,
        )
    };
    let id = text(&f["id"]).to_owned();
    {
        let mut w = lock_state(state);
        if w.lists.is_some() {
            return Err("请等待批量检测完成".into());
        }
        if !w.refreshing.insert(id.clone()) {
            return Err("正在更新订阅".into());
        }
    }
    let result = tauri::async_runtime::block_on(network::refresh(f, input));
    let mut w = lock_state(state);
    w.refreshing.remove(&id);
    let f = result?;
    let old = w.db.feeds.clone();
    if new {
        w.db.feeds.push(f);
    } else if let Some(prev) = w.db.feeds.iter_mut().find(|x| x["id"] == id) {
        *prev = f;
    } else {
        return Ok(json!(false));
    }
    if let Err(e) = w.db.save() {
        w.db.feeds = old;
        return Err(e);
    }
    Ok(json!(true))
}

fn manage(state: &Shared, app: &AppHandle, op: &str, a: V) -> Res<V> {
    let id = text(&a);
    match op {
        "projectLink" => {
            if !matches!(
                id,
                "https://github.com/wenkesong-li"
                    | "https://github.com/wenkesong-li/chromier"
                    | "https://github.com/wenkesong-li/chromier/blob/main/LICENSE"
            ) {
                return Err("无效的项目链接".into());
            }
            #[cfg(target_os = "macos")]
            let status = Command::new("/usr/bin/open").arg(id).status()?;
            #[cfg(windows)]
            let status = Command::new("rundll32.exe")
                .args(["url.dll,FileProtocolHandler", id])
                .status()?;
            #[cfg(not(any(target_os = "macos", windows)))]
            let status = Command::new("xdg-open").arg(id).status()?;
            if !status.success() {
                return Err("无法打开项目链接".into());
            }
            return Ok(json!(true));
        }
        #[cfg(windows)]
        "shortcuts" => {
            windows::shortcuts(true)?;
            return Ok(json!(true));
        }
        "installAddon" => return addons::install(state),
        "addons" | "setAddon" | "removeAddon" => {
            return addons::manage(&lock_state(state), op, &a)
        }
        "fingerprint" => return privacy::inspect(state, &a),
        "privacyRoute" => return privacy::route(state, &a),
        "usage" => return Ok(usage::read(state, a == "disk")),
        "previewPermission" => return Ok(preview::permission(a == true)),
        "preview" => return preview::refresh(state, app, &a),
        "focus" => {
            let mut w = lock_state(state);
            let b = w.active.get_mut(id).ok_or("环境已经关闭")?;
            if b.input.is_some() {
                b.show()?;
            } else {
                #[cfg(windows)]
                if !windows::window(b.child.id(), false) {
                    return Err("请从任务栏切换到该浏览器窗口".into());
                }
                #[cfg(target_os = "macos")]
                {
                    use objc2_app_kit::{NSApplicationActivationOptions, NSRunningApplication};
                    let native = NSRunningApplication::runningApplicationWithProcessIdentifier(
                        b.child.id() as i32,
                    )
                    .ok_or("浏览器尚未准备好")?;
                    native.activateWithOptions(NSApplicationActivationOptions::ActivateAllWindows);
                }
            }
            return Ok(json!(true));
        }
        "open" => return start_browser(state, app, id, None),
        "batchOpen" => {
            let ids = a
                .as_array()
                .filter(|v| !v.is_empty())
                .ok_or("请先选择要启动的环境")?;
            let mut started = 0usize;
            for v in ids.iter().take(20) {
                let pid = text(v);
                if check_id(pid).is_ok() && start_browser(state, app, pid, None).is_ok() {
                    started += 1;
                }
            }
            return Ok(json!({"started": started}));
        }
        "runTask" => return tasks::run(state, app, &a),
        "tasks" => return Ok(json!(tasks::read(&lock_state(state).db.root)?)),
        "saveTasks" => return tasks::save(&lock_state(state), a),
        "feed" | "refresh" => return refresh(state, &a, op == "feed"),
        "ping" => {
            let out = lock_state(state).db.node(id)?["out"].clone();
            return Ok(json!(network::ping(&out)));
        }
        "listBackups" => {
            let root = lock_state(state).db.root.clone();
            return Ok(json!(update::list_backups(&root)?));
        }
        "createBackup" => {
            let root = lock_state(state).db.root.clone();
            let name = update::create_manual_backup(&root)?;
            return Ok(json!({"name": name}));
        }
        "restoreBackup" => {
            let mut w = lock_state(state);
            if !w.active.is_empty()
                || !w.opening.is_empty()
                || w.lists.is_some()
                || !w.refreshing.is_empty()
            {
                return Err("请先关闭所有运行中的环境并等待检测结束后再恢复备份".into());
            }
            let root = w.db.root.clone();
            let res = w.res.clone();
            update::restore_backup(&root, text(&a))?;
            w.db = Db::read(root, &res)?;
            return Ok(json!(true));
        }
        "export" => {
            let Some(path) = rfd::FileDialog::new()
                .set_file_name("Chromier.json")
                .save_file()
            else {
                return Ok(json!(false));
            };
            let filter_ids: Option<HashSet<String>> = a["ids"].as_array().map(|arr| {
                arr.iter()
                    .filter_map(V::as_str)
                    .map(ToOwned::to_owned)
                    .collect()
            });
            let mut profiles: Vec<V> = lock_state(state)
                .db
                .profiles
                .iter()
                .filter(|p| {
                    filter_ids
                        .as_ref()
                        .is_none_or(|set| set.contains(text(&p["id"])))
                })
                .cloned()
                .collect();
            if profiles.is_empty() {
                return Err("没有可导出的环境".into());
            }
            // 仅剥离内部 ID、代理引用与自启标记；保留指纹/标签/设备/跟随设置以便完整迁移
            for p in &mut profiles {
                if let Some(obj) = p.as_object_mut() {
                    for k in ["id", "proxy", "startup"] {
                        obj.remove(k);
                    }
                }
            }
            storage::write(&path, &serde_json::to_vec_pretty(&profiles)?)?;
            return Ok(json!(true));
        }
        "import" => {
            let Some(path) = rfd::FileDialog::new()
                .add_filter("Chromier", &["json"])
                .pick_file()
            else {
                return Ok(json!(false));
            };
            if fs::metadata(&path)?.len() > 4194304 {
                return Err("环境配置文件过大".into());
            }
            let rows: Vec<V> = serde_json::from_slice(&fs::read(path)?)?;
            if rows.is_empty() || rows.len() > 500 {
                return Err("环境数量无效".into());
            }
            let rows = rows
                .iter()
                .map(|x| profile(x, true))
                .collect::<Res<Vec<_>>>()?;
            let mut w = lock_state(state);
            let len = w.db.profiles.len();
            let count = rows.len();
            w.db.profiles.extend(rows);
            if let Err(e) = w.db.save() {
                w.db.profiles.truncate(len);
                return Err(e);
            }
            return Ok(json!({"count": count}));
        }
        "probe" => {
            let (root, res, node, lists, mut cancel) = {
                let w = lock_state(state);
                (
                    w.db.root.clone(),
                    w.res.clone(),
                    if id == "@direct" {
                        None
                    } else {
                        Some(w.db.node(id)?.clone())
                    },
                    w.lists.clone().ok_or("未启动检测")?,
                    w.cancel.subscribe(),
                )
            };
            return tauri::async_runtime::block_on(async move {
                if *cancel.borrow() {
                    return Err("检测已取消".into());
                }
                tokio::select! {
                    _ = cancel.changed() => Err("检测已取消".into()),
                    value = tokio::time::timeout(Duration::from_secs(22), audit::probe(root, res, node, lists)) => value.map_err(|_| "检测超时")?
                }
            });
        }
        _ => {}
    }

    let mut w = lock_state(state);
    match op {
        "state" => {
            let mut data = w.db.public();
            data["packageType"] = json!(update::kind());
            data["active"] = json!(w.active.keys().collect::<Vec<_>>());
            data["opening"] = json!(w.opening);
            data["engineAvailable"] = json!(helper(&w.res).is_file());
            data["sleeping"] = json!(w
                .db
                .profiles
                .iter()
                .filter(|p| w.db.root.join(format!("sleep-{}", text(&p["id"]))).exists())
                .map(|p| &p["id"])
                .collect::<Vec<_>>());
            return Ok(data);
        }
        "close" => {
            if let Some(b) = w.active.get_mut(id) {
                b.stop(false);
            }
            return Ok(json!(true));
        }
        "closeAll" => {
            for b in w.active.values_mut() {
                b.stop(false);
            }
            return Ok(json!(true));
        }
        "tileWindows" => {
            let scr_w = a["width"].as_i64().unwrap_or(1440).clamp(800, 7680) as i32;
            let scr_h = a["height"].as_i64().unwrap_or(900).clamp(600, 4320) as i32;
            let base_x = a["x"].as_i64().unwrap_or(0).clamp(-4000, 4000) as i32;
            let base_y = a["y"].as_i64().unwrap_or(28).clamp(-4000, 4000) as i32;
            let ids: Vec<String> = w
                .active
                .iter()
                .filter(|(_, b)| b.input.is_some() && !b.closing)
                .map(|(k, _)| k.clone())
                .collect();
            let count = ids.len();
            if count == 0 {
                return Err("当前没有正在运行的内嵌浏览器窗口".into());
            }
            let cols = (count as f64).sqrt().ceil() as i32;
            let rows = ((count as i32) + cols - 1) / cols;
            let gap = 8;
            let cell_w = ((scr_w - gap * (cols + 1)) / cols).max(670);
            let cell_h = ((scr_h - gap * (rows + 1)) / rows).max(420);
            for (idx, pid) in ids.iter().enumerate() {
                let c = (idx as i32) % cols;
                let r = (idx as i32) / cols;
                let x = base_x + gap + c * (cell_w + gap);
                let y = base_y + gap + r * (cell_h + gap);
                if let Some(b) = w.active.get_mut(pid) {
                    let _ = b.set_bounds(x, y, cell_w, cell_h);
                    let _ = b.show();
                }
            }
            return Ok(json!({"tiled": count}));
        }
        "beginScan" => {
            if w.lists.is_some() || !w.refreshing.is_empty() {
                return Err("请等待当前任务完成".into());
            }
            w.lists = Some(Arc::default());
            w.cancel = tokio::sync::watch::channel(false).0;
            return Ok(json!(true));
        }
        "cancelScan" => {
            w.cancel.send_replace(true);
            return Ok(json!(true));
        }
        "endScan" => {
            w.lists = None;
            w.db.save()?;
            return Ok(json!(true));
        }
        "audit" => {
            if w.lists.is_none() {
                return Err("任务已结束".into());
            }
            // 校验审计结果结构与体积，防止写入超大异常 JSON
            let serialized = serde_json::to_vec(&a["result"])?;
            if !a["result"].is_object() || serialized.len() > 32768 {
                return Err("检测结果格式异常".into());
            }
            for feed in &mut w.db.feeds {
                if let Some(nodes) = feed["nodes"].as_array_mut() {
                    if let Some(node) = nodes.iter_mut().find(|n| n["id"] == a["id"]) {
                        node["audit"] = a["result"].clone();
                        if a["result"]["score"].is_number() {
                            let mut trend = node["trend"]
                                .take()
                                .as_array()
                                .cloned()
                                .unwrap_or_default();
                            trend.push(json!({
                                "time": now(),
                                "score": a["result"]["score"],
                                "ip": a["result"]["ip"]
                            }));
                            trend.drain(..trend.len().saturating_sub(8));
                            node["trend"] = V::Array(trend);
                        }
                        return Ok(json!(true));
                    }
                }
            }
            return Err("节点已删除".into());
        }
        _ => {}
    }

    let old = (w.db.profiles.clone(), w.db.feeds.clone());
    let mut response = json!(true);
    match op {
        "assign" => bulk::assign(&mut w, &a)?,
        "hardwarePrivacy" => bulk::hardware(&mut w, &a)?,
        "followExit" => bulk::follow_exit(&mut w, &a)?,
        "editNodes" => bulk::edit(&mut w, &a)?,
        "deleteNodes" => bulk::delete_nodes(&mut w, &a)?,
        "purgeFailedNodes" => response = bulk::purge_failed_nodes(&mut w, &a)?,
        "batchGroup" => bulk::batch_group(&mut w, &a)?,
        "batchRemove" => bulk::batch_remove(&mut w, &a)?,
        "clearProfileData" => {
            check_id(id)?;
            if w.active.contains_key(id) || w.opening.contains(id) {
                return Err("请先关闭环境再清理数据".into());
            }
            if !w.db.profiles.iter().any(|x| x["id"] == id) {
                return Err("找不到环境".into());
            }
            browser::clear_data(&w.db.root, id)?;
            let _ = fs::remove_file(w.db.root.join(format!("sleep-{id}")));
            return Ok(json!(true));
        }
        "cloneProfile" => {
            let src_id = text(&a["id"]);
            check_id(src_id)?;
            let with_data = a["withData"] == true;
            if with_data && (w.active.contains_key(src_id) || w.opening.contains(src_id)) {
                return Err("完整克隆浏览数据需先关闭原环境".into());
            }
            let src = w
                .db
                .profiles
                .iter()
                .find(|x| x["id"] == src_id)
                .ok_or("原环境不存在")?
                .clone();
            let mut copy = profile(&src, false)?;
            let custom_name = text(&a["name"]).trim();
            let next_name: String = if !custom_name.is_empty() {
                custom_name.chars().take(80).collect()
            } else {
                format!("{} (副本)", text(&src["name"])).chars().take(80).collect()
            };
            copy["name"] = json!(next_name);
            // 克隆时始终分配全新的独立指纹种子，防止账号关联
            if copy["engine"] == "embedded" {
                copy["fingerprint"]["seed"] = json!(storage::random_seed());
            }
            let new_id = text(&copy["id"]).to_string();
            if with_data {
                browser::clone_data(&w.db.root, src_id, &new_id)?;
            }
            w.db.profiles.push(copy);
        }
        "updateMeta" => {
            // 支持运行中在线修改名称、分组、标签、备注、颜色等非内核元数据
            let pid = text(&a["id"]);
            check_id(pid)?;
            let target = w
                .db
                .profiles
                .iter_mut()
                .find(|x| x["id"] == pid)
                .ok_or("环境不存在")?;
            if let Some(name) = a["name"].as_str() {
                let clean: String = name.trim().chars().take(80).collect();
                if clean.is_empty() {
                    return Err("环境名称不能为空".into());
                }
                target["name"] = json!(clean);
            }
            if let Some(group) = a["group"].as_str() {
                target["group"] = json!(group.trim().chars().take(60).collect::<String>());
            }
            if let Some(note) = a["note"].as_str() {
                target["note"] = json!(note.chars().take(1000).collect::<String>());
            }
            if a["color"].as_u64().unwrap_or(9) < 6 {
                target["color"] = a["color"].clone();
            }
            if a["tags"].is_array() {
                target["tags"] = json!(storage::clean_tags(&a["tags"]));
            }
        }
        "profile" => {
            let mut p = profile(&a, false)?;
            let pid = text(&a["id"]);
            if !text(&p["proxy"]).is_empty() {
                w.db.node(text(&p["proxy"]))?;
            }
            if !pid.is_empty() {
                if w.active.contains_key(pid) || w.opening.contains(pid) {
                    return Err("请先关闭环境".into());
                }
                p["id"] = a["id"].clone();
                *w.db
                    .profiles
                    .iter_mut()
                    .find(|x| x["id"] == pid)
                    .ok_or("环境不存在")? = p;
            } else {
                w.db.profiles.push(p);
            }
        }
        "remove" => {
            if w.active.contains_key(id) || w.opening.contains(id) {
                return Err("请先关闭环境".into());
            }
            if !w.db.profiles.iter().any(|x| x["id"] == id) {
                return Err("找不到环境".into());
            }
            browser::remove(&w.db.root, id)?;
            let _ = fs::remove_file(w.db.root.join(format!("sleep-{id}")));
            w.db.profiles.retain(|p| p["id"] != id);
        }
        "auto" | "drop" => {
            if w.refreshing.contains(id) || w.lists.is_some() {
                return Err("请等待任务结束".into());
            }
            let i = w
                .db
                .feeds
                .iter()
                .position(|f| f["id"] == id)
                .ok_or("未找到订阅")?;
            if op == "auto" {
                let f = &mut w.db.feeds[i];
                f["auto"] = json!(f["auto"] != true);
            } else {
                let bound = w.db.feeds[i]["nodes"].as_array().is_some_and(|nodes| {
                    w.db.profiles
                        .iter()
                        .any(|p| nodes.iter().any(|n| n["id"] == p["proxy"]))
                });
                if bound {
                    return Err("请先解除环境绑定".into());
                }
                w.db.feeds.remove(i);
            }
        }
        _ => return Err("不支持的操作".into()),
    }
    if let Err(e) = w.db.save() {
        w.db.profiles = old.0;
        w.db.feeds = old.1;
        return Err(e);
    }
    Ok(response)
}

#[tauri::command]
async fn workspace(
    app: AppHandle,
    state: tauri::State<'_, Shared>,
    op: String,
    a: V,
) -> Result<V, String> {
    let state = state.inner().clone();
    if op == "checkUpdate" || op == "installUpdate" {
        let requested = (op == "installUpdate").then(|| text(&a).to_owned());
        return update::fetch(&app, &state, requested)
            .await
            .map_err(|e| e.to_string());
    }
    tauri::async_runtime::spawn_blocking(move || {
        let result = manage(&state, &app, &op, a);
        if !matches!(
            op.as_str(),
            "state"
                | "usage"
                | "addons"
                | "tasks"
                | "fingerprint"
                | "privacyRoute"
                | "projectLink"
                | "previewPermission"
                | "preview"
                | "probe"
                | "ping"
                | "export"
                | "beginScan"
                | "cancelScan"
                | "listBackups"
                | "tileWindows"
        ) {
            changed(&app);
        }
        result.map_err(|e| e.to_string())
    })
    .await
    .map_err(|e| e.to_string())?
}

#[cfg(target_os = "macos")]
fn application_menu(app: &AppHandle) -> tauri::Result<tauri::menu::Menu<tauri::Wry>> {
    use tauri::menu::{MenuBuilder, SubmenuBuilder};
    let app_menu = SubmenuBuilder::new(app, "Chromier")
        .text("about", "关于 Chromier")
        .separator()
        .hide_with_text("隐藏 Chromier")
        .hide_others_with_text("隐藏其他应用")
        .show_all_with_text("显示全部")
        .separator()
        .quit_with_text("退出 Chromier")
        .build()?;
    let edit = SubmenuBuilder::new(app, "编辑")
        .undo_with_text("撤销")
        .redo_with_text("重做")
        .separator()
        .cut_with_text("剪切")
        .copy_with_text("复制")
        .paste_with_text("粘贴")
        .select_all_with_text("全选")
        .build()?;
    let window = SubmenuBuilder::new(app, "窗口")
        .text("workspace", "显示工作区")
        .minimize_with_text("最小化")
        .fullscreen_with_text("切换全屏")
        .close_window_with_text("关闭窗口")
        .build()?;
    MenuBuilder::new(app)
        .items(&[&app_menu, &edit, &window])
        .build()
}

fn main() {
    let builder = tauri::Builder::default();
    #[cfg(target_os = "macos")]
    let builder = builder.menu(application_menu);
    builder
        .on_menu_event(|app, e| match e.id().as_ref() {
            "workspace" => show(app),
            "about" => {
                show(app);
                let _ = app.emit("about", ());
            }
            _ => {}
        })
        .plugin(tauri_plugin_single_instance::init(|app, _, _| show(app)))
        .setup(|app| {
            let res = app.path().resource_dir()?;
            let root = std::env::args()
                .find_map(|s| s.strip_prefix("--user-data-dir=").map(PathBuf::from))
                .filter(|p| p.is_absolute() && !p.is_symlink())
                .unwrap_or(app.path().data_dir()?.join("Chromier"));
            if let Err(e) = update::backup(&root, env!("CARGO_PKG_VERSION")) {
                rfd::MessageDialog::new()
                    .set_title("无法备份旧工作区")
                    .set_description(format!("{e}。为保护原数据，本次未升级。"))
                    .show();
                std::process::exit(1);
            }
            #[cfg(windows)]
            if update::kind() == "windows-x64.zip" {
                std::thread::spawn(|| {
                    let _ = windows::shortcuts(false);
                });
            }
            let db = match Db::read(root, &res) {
                Ok(db) => db,
                Err(e) => {
                    rfd::MessageDialog::new()
                        .set_title("无法加载工作区")
                        .set_description(e.to_string())
                        .show();
                    std::process::exit(1);
                }
            };
            let state = Arc::new(Mutex::new(Workspace {
                db,
                res,
                active: HashMap::new(),
                opening: HashSet::new(),
                refreshing: HashSet::new(),
                lists: None,
                cancel: tokio::sync::watch::channel(false).0,
                quitting: false,
            }));
            app.manage(state.clone());
            usage::monitor(state.clone(), app.handle().clone());
            monitor(state, app.handle().clone());
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![workspace])
        .on_window_event(|w, event| {
            if let tauri::WindowEvent::CloseRequested { api, .. } = event {
                let state = w.state::<Shared>();
                let s = lock_state(&state);
                if !s.quitting {
                    if !s.active.is_empty() || !s.opening.is_empty() {
                        api.prevent_close();
                        #[cfg(target_os = "macos")]
                        let _ = w.hide();
                        #[cfg(windows)]
                        let _ = w.minimize();
                    } else if s.lists.is_some() {
                        api.prevent_close();
                        warn(w.app_handle(), "请先取消检测或等待任务结束");
                    }
                }
            }
        })
        .build(tauri::generate_context!())
        .expect("无法启动 Chromier")
        .run(|app, event| match event {
            #[cfg(target_os = "macos")]
            tauri::RunEvent::Reopen { .. } => show(app),
            tauri::RunEvent::ExitRequested { api, .. } => {
                let shared = app.state::<Shared>();
                let active = !lock_state(&shared).active.is_empty();
                if active
                    && !matches!(
                        rfd::MessageDialog::new()
                            .set_title("退出 Chromier")
                            .set_description(
                                "将关闭本应用启动的浏览器环境并中断未完成的下载，请先保存工作。"
                            )
                            .set_buttons(rfd::MessageButtons::OkCancelCustom(
                                "退出".into(),
                                "取消".into()
                            ))
                            .show(),
                        rfd::MessageDialogResult::Custom(s) if s == "退出"
                    )
                {
                    api.prevent_exit();
                    return;
                }
                let mut s = lock_state(&shared);
                s.quitting = true;
                s.cancel.send_replace(true);
                if s.lists.is_some() {
                    let _ = s.db.save();
                }
                for b in s.active.values_mut() {
                    b.stop(true);
                }
            }
            _ => {}
        });
}
