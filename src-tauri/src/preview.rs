use super::*;
#[cfg(target_os = "macos")]
use std::ffi::CStr;

#[cfg(target_os = "macos")]
extern "C" {
    fn chromePreview(pid: i32) -> *mut libc::c_char;
    fn previewPermission(request: i32) -> i32;
}
#[cfg(windows)]
pub fn permission(_: bool) -> V {
    json!(-1)
}
#[cfg(target_os = "macos")]
pub fn permission(request: bool) -> V {
    json!(unsafe { previewPermission(request as i32) })
}
pub fn refresh(state: &Shared, app: &AppHandle, ids: &V) -> Res<V> {
    let mut native = vec![];
    {
        let mut w = state.lock().unwrap();
        for v in ids.as_array().ok_or("需要环境列表")? {
            let id = text(v);
            let Some(b) = w.active.get_mut(id) else {
                continue;
            };
            if b.closing || b.child.try_wait()?.is_some() {
                continue;
            }
            if let Some(input) = b.child.stdin.as_mut() {
                let _ = writeln!(input, "preview");
            } else {
                native.push((id.to_string(), b.child.id()))
            }
        }
    }
    #[cfg(windows)]
    let _ = app;
    #[cfg(target_os = "macos")]
    for (id, pid) in native {
        if !app
            .get_webview_window("main")
            .is_some_and(|w| w.is_focused().unwrap_or(false))
        {
            break;
        }
        let ptr = unsafe { chromePreview(pid as i32) };
        if !ptr.is_null() {
            let image = unsafe {
                let s = CStr::from_ptr(ptr).to_string_lossy().into_owned();
                libc::free(ptr.cast());
                s
            };
            if state
                .lock()
                .unwrap()
                .active
                .get(&id)
                .is_some_and(|b| b.child.id() == pid && !b.closing)
            {
                let _ = app.emit("preview", json!({"id":id,"image":image,"native":true}));
            }
        }
    }
    Ok(json!(true))
}
