#![cfg_attr(windows, windows_subsystem = "windows")]
mod addons;
mod update;
mod audit;
mod privacy;
mod browser;
mod bulk;
mod network;
mod preview;
mod storage;
mod usage;
mod tasks;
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
    sync::{Arc, Mutex},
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
        let mut w = state.lock().unwrap();
        if w.quitting {return Err("应用正在退出".into())}
        if let Some(b) = w.active.get_mut(id) {
            if let Some(url)=target { b.navigate(&url)?; } else {b.show()?;}
            return Ok(json!(true));
        }
        let mut p =
            w.db.profiles
                .iter()
                .find(|p| p["id"] == id)
                .ok_or("未找到环境")?
                .clone();
        if let Some(url) = target.as_ref() {p["home"]=json!(url);}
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
        let restore = target.is_none() && w.db.root.join(format!("sleep-{id}")).is_file() && p["engine"] == "chrome";
        (p, w.db.root.clone(), w.res.clone(), node, restore)
    };
    changed(app);
    let result = Browser::start(&root, &res, p, node, restore);
    let mut w = state.lock().unwrap();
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
        std::thread::sleep(Duration::from_millis(500));
        let mut w = state.lock().unwrap();
        if w.quitting {
            break;
        }
        let root = w.db.root.clone();
        let mut updated = false;
        let mut focus = false;
        w.active.retain(|id, b| {
            if let Some(line) = b.message() {
                if let Some(image) = line.strip_prefix("preview:") {
                    if image.len() < 1000000 {
                        let _ = app.emit("preview", json!({"id":id,"image":image,"native":false}));
                    }
                }
                if line == "extensions" {
                    let _ = app.emit("extensions", ());
                    focus = true;
                }
                if line == "manager" {
                    focus = true
                }
                if line == "error" {
                    warn(&app, "内嵌浏览器启动失败")
                }
            }
            if b.child.try_wait().ok().flatten().is_some() {
                if b.since.elapsed() < Duration::from_millis(900) && !b.closing {
                    warn(&app, "浏览器提前退出，请检查环境配置")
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
                b.stop(true);
                warn(&app, "代理已中断，正在关闭对应的浏览器环境");
                focus = true;
            } else if !b.closing
                && b.idle > 0
                && b.since.elapsed().as_secs() >= b.idle
                && browser::idle_seconds() >= b.idle
            {
                if storage::write(&flag, b"restore").is_ok() {
                    b.stop(true);
                    updated = true
                }
            }
            true
        });
        let restore = updated && w.active.is_empty();
        drop(w);
        if updated {
            changed(&app)
        }
        if focus
            || restore
                && app
                    .get_webview_window("main")
                    .is_some_and(|w| !w.is_visible().unwrap_or(true))
        {
            show(&app)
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
            && url::Url::parse(&input)
                .is_ok_and(|u| matches!(u.scheme(), "http" | "https") && u.username().is_empty());
        let name = text(&a["name"]).trim();
        let f = json!({"id":uuid(),"name":if name.is_empty(){"本地代理"}else{name},"url":if remote{&input}else{""},"auto":false,"nodes":[]});
        (f, (!remote).then_some(input))
    } else {
        (
            state
                .lock()
                .unwrap()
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
        let mut w = state.lock().unwrap();
        if w.lists.is_some() {
            return Err("请等待批量检测完成".into());
        }
        if !w.refreshing.insert(id.clone()) {
            return Err("正在更新订阅".into());
        }
    }
    let result = tauri::async_runtime::block_on(network::refresh(f, input));
    let mut w = state.lock().unwrap();
    w.refreshing.remove(&id);
    let f = result?;
    let old = w.db.feeds.clone();
    if new {
        w.db.feeds.push(f)
    } else if let Some(prev) = w.db.feeds.iter_mut().find(|x| x["id"] == id) {
        *prev = f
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
            if !matches!(id, "https://github.com/wenkesong-li" | "https://github.com/wenkesong-li/chromier" | "https://github.com/wenkesong-li/chromier/blob/main/LICENSE") {
                return Err("无效的项目链接".into());
            }
            #[cfg(target_os = "macos")]
            let status = Command::new("/usr/bin/open").arg(id).status()?;
            #[cfg(windows)]
            let status = Command::new("rundll32.exe").args(["url.dll,FileProtocolHandler", id]).status()?;
            #[cfg(not(any(target_os = "macos", windows)))]
            let status = Command::new("xdg-open").arg(id).status()?;
            if !status.success() {
                return Err("无法打开项目链接".into());
            }
            return Ok(json!(true));
        }
        #[cfg(windows)]
        "shortcuts" => { windows::shortcuts(true)?; return Ok(json!(true)); }
        "installAddon" => return addons::install(state),
        "addons" | "setAddon" | "removeAddon" => return addons::manage(&state.lock().unwrap(), op, &a),
        "fingerprint" => return privacy::inspect(state, &a),
        "privacyRoute" => return privacy::route(state, &a),
        "usage" => return Ok(usage::read(state, a == "disk")),
        "previewPermission" => return Ok(preview::permission(a == true)),
        "preview" => return preview::refresh(state, app, &a),
        "focus" => {
            let mut w = state.lock().unwrap();
            let b = w.active.get_mut(id).ok_or("环境已经关闭")?;
            if b.input.is_some() {
                b.show()?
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
        "runTask" => return tasks::run(state,app,&a),
        "tasks" => return Ok(json!(tasks::read(&state.lock().unwrap().db.root)?)),
        "saveTasks" => return tasks::save(&state.lock().unwrap(),a),
        "feed" | "refresh" => return refresh(state, &a, op == "feed"),
        "ping" => {
            let out = state.lock().unwrap().db.node(id)?["out"].clone();
            return Ok(json!(network::ping(&out)));
        }
        "export" => {
            let Some(path) = rfd::FileDialog::new()
                .set_file_name("Chromier.json")
                .save_file()
            else {
                return Ok(json!(false));
            };
            let mut profiles = state.lock().unwrap().db.profiles.clone();
            for p in &mut profiles {
                for k in ["id", "home", "proxy", "startup", "gps", "device", "follow"] {
                    p.as_object_mut().unwrap().remove(k);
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
            let mut w = state.lock().unwrap();
            let len = w.db.profiles.len();
            w.db.profiles.extend(rows);
            if let Err(e) = w.db.save() {
                w.db.profiles.truncate(len);
                return Err(e);
            }
            return Ok(json!(true));
        }
        "probe" => {
            let (root, res, node, lists, mut cancel) = {
                let w = state.lock().unwrap();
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
                _=cancel.changed()=>Err("检测已取消".into()),
                value=tokio::time::timeout(Duration::from_secs(22),audit::probe(root,res,node,lists))=>value.map_err(|_|"检测超时")?
                }
            });
        }
        _ => {}
    }
    let mut w = state.lock().unwrap();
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
                b.stop(false)
            }
            return Ok(json!(true));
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
            for feed in &mut w.db.feeds {
                if let Some(node) = feed["nodes"]
                    .as_array_mut()
                    .unwrap()
                    .iter_mut()
                    .find(|n| n["id"] == a["id"])
                {
                    node["audit"] = a["result"].clone();
                    if a["result"]["score"].is_number() {
                        let mut trend =
                            node["trend"].take().as_array().cloned().unwrap_or_default();
                        trend.push(json!({"time":now(),"score":a["result"]["score"],"ip":a["result"]["ip"]}));
                        trend.drain(..trend.len().saturating_sub(8));
                        node["trend"] = V::Array(trend)
                    }
                    return Ok(json!(true));
                }
            }
            return Err("节点已删除".into());
        }
        _ => {}
    }
    let old = (w.db.profiles.clone(), w.db.feeds.clone());
    match op {
        "assign" => bulk::assign(&mut w, &a)?,
        "hardwarePrivacy" => bulk::hardware(&mut w, &a)?,
        "followExit" => bulk::follow_exit(&mut w, &a)?,
        "editNodes" => bulk::edit(&mut w, &a)?,
        "profile" => {
            let mut p = profile(&a, false)?;
            let id = text(&a["id"]);
            if !text(&p["proxy"]).is_empty() {
                w.db.node(text(&p["proxy"]))?;
            }
            if !id.is_empty() {
                if w.active.contains_key(id) || w.opening.contains(id) {
                    return Err("请先关闭环境".into());
                }
                p["id"] = a["id"].clone();
                *w.db
                    .profiles
                    .iter_mut()
                    .find(|x| x["id"] == id)
                    .ok_or("环境不存在")? = p
            } else {
                w.db.profiles.push(p)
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
            w.db.profiles.retain(|p| p["id"] != id)
        }
        "auto" | "drop" => {
            if w.refreshing.contains(id) || w.lists.is_some() {
                return Err("请等待任务结束".into());
            }
            let i =
                w.db.feeds
                    .iter()
                    .position(|f| f["id"] == id)
                    .ok_or("未找到订阅")?;
            if op == "auto" {
                let f = &mut w.db.feeds[i];
                f["auto"] = json!(f["auto"] != true)
            } else {
                if w.db.profiles.iter().any(|p| {
                    w.db.feeds[i]["nodes"]
                        .as_array()
                        .unwrap()
                        .iter()
                        .any(|n| n["id"] == p["proxy"])
                }) {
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
    Ok(json!(true))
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
        return update::fetch(&app, &state, requested).await.map_err(|e| e.to_string());
    }
    tauri::async_runtime::spawn_blocking(move || {
        let result = manage(&state, &app, &op, a);
        if !matches!(
            op.as_str(),
            "state"
                | "usage" | "addons" | "tasks" | "fingerprint" | "privacyRoute"
                | "projectLink"
                | "previewPermission"
                | "preview"
                | "probe"
                | "ping"
                | "export"
                | "beginScan"
                | "cancelScan"
        ) {
            changed(&app)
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
    builder.on_menu_event(|app, e| match e.id().as_ref() {
        "workspace" => show(app),
        "about" => {
            show(app);
            let _ = app.emit("about", ());
        }
        _ => {}
    }).plugin(tauri_plugin_single_instance::init(|app,_,_|show(app)))
 .setup(|app|{
 let res=app.path().resource_dir()?;
 let root=std::env::args().find_map(|s|s.strip_prefix("--user-data-dir=").map(PathBuf::from)).filter(|p|p.is_absolute()).unwrap_or(app.path().data_dir()?.join("Chromier"));
 if let Err(e)=update::backup(&root,env!("CARGO_PKG_VERSION")) {
     rfd::MessageDialog::new().set_title("无法备份旧工作区").set_description(format!("{}。为保护原数据，本次未升级。",e)).show();
     std::process::exit(1)
 }
 #[cfg(windows)]
 if update::kind()=="windows-x64.zip" { std::thread::spawn(|| { let _ = windows::shortcuts(false); }); }
 let db=match Db::read(root,&res){Ok(db)=>db,Err(e)=>{rfd::MessageDialog::new().set_title("无法加载工作区").set_description(e.to_string()).show();std::process::exit(1)}};
 let state=Arc::new(Mutex::new(Workspace{db,res,active:HashMap::new(),opening:HashSet::new(),refreshing:HashSet::new(),lists:None,cancel:tokio::sync::watch::channel(false).0,quitting:false}));
 app.manage(state.clone());usage::monitor(state.clone(),app.handle().clone());monitor(state,app.handle().clone());Ok(())
 }).invoke_handler(tauri::generate_handler![workspace])
 .on_window_event(|w,event|if let tauri::WindowEvent::CloseRequested{api,..}=event{
 let state=w.state::<Shared>();let s=state.lock().unwrap();
 if !s.quitting{
 if !s.active.is_empty()||!s.opening.is_empty(){
 api.prevent_close();
 #[cfg(target_os="macos")]let _=w.hide();
 #[cfg(windows)]let _=w.minimize();
 }
 else if s.lists.is_some(){api.prevent_close();warn(w.app_handle(),"请先取消检测或等待任务结束")}
 }
 })
 .build(tauri::generate_context!()).expect("无法启动 Chromier").run(|app,event|match event{
 #[cfg(target_os="macos")]
 tauri::RunEvent::Reopen{..}=>show(app),
 tauri::RunEvent::ExitRequested{api,..}=>{
 let shared=app.state::<Shared>();
 let active=!shared.lock().unwrap().active.is_empty();
 if active&&!matches!(rfd::MessageDialog::new().set_title("退出 Chromier").set_description("将关闭本应用启动的浏览器环境并中断未完成的下载，请先保存工作。").set_buttons(rfd::MessageButtons::OkCancelCustom("退出".into(),"取消".into())).show(),rfd::MessageDialogResult::Custom(s) if s=="退出"){api.prevent_exit();return}
 let mut s=shared.lock().unwrap();s.quitting=true;s.cancel.send_replace(true);if s.lists.is_some(){let _=s.db.save();}
 for b in s.active.values_mut(){b.stop(true)}
 },
 _=>{}
 });
}
