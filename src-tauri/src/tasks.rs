use super::*;
pub fn read(root: &Path) -> Res<Vec<V>> {
    let file = root.join("tasks.json");
    if !file.exists() {
        return Ok(Vec::new());
    }
    Ok(serde_json::from_slice(&fs::read(file)?)?)
}
fn target(row: &V) -> Res<String> {
    let s = text(&row["value"]).trim();
    if s.is_empty() || s.len() > 8192 || s.chars().any(char::is_control) {
        return Err("请填写有效网址或搜索内容".into());
    }
    let (base, key) = match text(&row["engine"]) {
        "url" => {
            let url = url::Url::parse(s).map_err(|_| "请输入完整的 HTTP 或 HTTPS 网址")?;
            if !matches!(url.scheme(), "http" | "https")
                || !url.username().is_empty()
                || url.password().is_some()
            {
                return Err("仅支持不含凭据的 HTTP 或 HTTPS 网址".into());
            }
            return Ok(url.into());
        }
        "google" => ("https://www.google.com/search", "q"),
        "bing" => ("https://www.bing.com/search", "q"),
        "baidu" => ("https://www.baidu.com/s", "wd"),
        "duckduckgo" => ("https://duckduckgo.com/", "q"),
        _ => return Err("请选择操作".into()),
    };
    let mut u = url::Url::parse(base)?;
    u.query_pairs_mut().append_pair(key, s);
    Ok(u.into())
}
pub fn save(w: &Workspace, mut a: V) -> Res<V> {
    if let Some(rows) = a.as_array_mut() {
        for row in rows
            .iter_mut()
            .filter(|t| t.is_object() && t["id"].is_null())
        {
            row["id"] = json!(uuid());
        }
    }
    let rows = a.as_array().ok_or("任务格式错误")?;
    let mut ids = HashSet::new();
    for row in rows {
        let id = text(&row["id"]);
        check_id(id)?;
        if !ids.insert(id) || text(&row["name"]).trim().is_empty() {
            return Err("请确认任务名称与编号".into());
        }
        target(row)?;
        let targets = row["profiles"].as_array().ok_or("请选择环境")?;
        if targets.is_empty() {
            return Err("请选择环境".into());
        }
        for t in targets {
            check_id(text(t))?;
        }
    }
    storage::write(&w.db.root.join("tasks.json"), &serde_json::to_vec(rows)?)?;
    Ok(a)
}
pub fn run(state: &Shared, app: &AppHandle, a: &V) -> Res<V> {
    let id = text(&a["profile"]);
    let root = state.lock().unwrap().db.root.clone();
    let row = read(&root)?
        .into_iter()
        .find(|r| r["id"] == a["task"])
        .ok_or("任务不存在")?;
    if !row["profiles"]
        .as_array()
        .is_some_and(|v| v.contains(&a["profile"]))
    {
        return Err("任务未关联此环境".into());
    }
    start_browser(state, app, id, Some(target(&row)?))
}
