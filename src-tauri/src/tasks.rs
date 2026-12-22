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

pub fn save(w: &Workspace, a: V) -> Res<V> {
    let rows = a.as_array().ok_or("任务格式错误")?;
    if rows.len() > 200 {
        return Err("任务数量不能超过 200 条".into());
    }
    let mut ids = HashSet::new();
    let mut clean_rows = Vec::with_capacity(rows.len());
    for row in rows {
        let id = if row["id"].is_null() {
            uuid()
        } else {
            let s = text(&row["id"]).to_string();
            check_id(&s)?;
            s
        };
        let name: String = text(&row["name"]).trim().chars().take(120).collect();
        if !ids.insert(id.clone()) || name.is_empty() {
            return Err("请确认任务名称与编号".into());
        }
        target(row)?;
        let raw_targets = row["profiles"].as_array().ok_or("请选择环境")?;
        let mut profiles = Vec::new();
        for t in raw_targets {
            let pid = text(t);
            check_id(pid)?;
            if !w.db.profiles.iter().any(|p| p["id"] == pid) {
                return Err("包含不存在的环境，请刷新后重试".into());
            }
            if !profiles.iter().any(|x: &String| x == pid) {
                profiles.push(pid.to_string());
            }
        }
        if profiles.is_empty() {
            return Err("请选择环境".into());
        }
        // 白名单字段落盘，阻止前端注入冗余脏字段
        clean_rows.push(json!({
            "id": id,
            "name": name,
            "engine": text(&row["engine"]),
            "value": text(&row["value"]).trim(),
            "profiles": profiles,
        }));
    }
    storage::write(
        &w.db.root.join("tasks.json"),
        &serde_json::to_vec(&clean_rows)?,
    )?;
    Ok(V::Array(clean_rows))
}

pub fn run(state: &Shared, app: &AppHandle, a: &V) -> Res<V> {
    let id = text(&a["profile"]);
    let root = lock_state(state).db.root.clone();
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
