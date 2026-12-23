use super::*;

fn locked(w: &Workspace, id: &str) -> bool {
    w.active.contains_key(id) || w.opening.contains(id)
}

pub fn assign(w: &mut Workspace, payload: &V) -> Res<()> {
    let changes = payload
        .as_array()
        .filter(|v| !v.is_empty())
        .ok_or("请先选择空间")?;
    let mut profiles = w.db.profiles.clone();
    for change in changes {
        let id = text(&change["id"]);
        if locked(w, id) {
            return Err("空间已启动，请关闭后再更换代理".into());
        }
        let row = profiles
            .iter_mut()
            .find(|p| p["id"] == id)
            .ok_or("空间已删除")?;
        if row["proxy"] != change["previous"] {
            return Err("绑定已变更，请重新选择".into());
        }
        let proxy = change["proxy"].as_str().ok_or("请选择代理")?;
        if !proxy.is_empty() {
            w.db.node(proxy)?;
        }
        row["proxy"] = json!(proxy);
    }
    w.db.profiles = profiles;
    Ok(())
}

pub fn edit(w: &mut Workspace, payload: &V) -> Res<()> {
    if w.lists.is_some() || !w.refreshing.is_empty() {
        return Err("请等待检测或订阅更新完成".into());
    }
    let ids = payload["ids"]
        .as_array()
        .filter(|v| !v.is_empty())
        .ok_or("请先选择节点")?;
    if w.db
        .profiles
        .iter()
        .any(|p| ids.contains(&p["proxy"]) && locked(w, text(&p["id"])))
    {
        return Err("有空间正在使用所选节点，请先关闭对应空间".into());
    }
    let patch = &payload["patch"];
    let server = text(&patch["server"]).trim().trim_matches(['[', ']']);
    let port = text(&patch["port"]).trim();
    let username = text(&patch["username"]);
    let password = text(&patch["password"]);
    let uuid = text(&patch["uuid"]).trim();
    if [server, port, username, password, uuid]
        .iter()
        .all(|x| x.is_empty())
    {
        return Err("请填写要修改的字段".into());
    }
    if !server.is_empty()
        && server.parse::<std::net::IpAddr>().is_err()
        && (server.len() > 253
            || server.split('.').any(|s| {
                s.is_empty()
                    || s.len() > 63
                    || s.starts_with('-')
                    || s.ends_with('-')
                    || !s.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'-')
            }))
    {
        return Err("请填写有效域名或 IP 地址".into());
    }
    if !uuid.is_empty() {
        check_id(uuid).map_err(|_| "UUID 格式无效")?;
    }
    let mut feeds = w.db.feeds.clone();
    for id in ids {
        let n = feeds
            .iter_mut()
            .flat_map(|f| f["nodes"].as_array_mut().into_iter().flatten())
            .find(|n| n["id"] == *id)
            .ok_or("节点已失效，请重新选择")?;
        let out = &mut n["out"];
        let original = out.clone();
        let kind = text(&original["type"]);
        if !server.is_empty() {
            if out["tls"]["server_name"] == out["server"] {
                out["tls"]["server_name"] = json!(server);
            }
            out["server"] = json!(server);
        }
        if !port.is_empty() {
            out["server_port"] = json!(port
                .parse::<u16>()
                .ok()
                .filter(|p| *p != 0)
                .ok_or("端口范围为 1 至 65535")?);
        }
        if !username.is_empty() {
            if !matches!(kind, "socks" | "http") {
                return Err("用户名仅适用于 HTTP 或 SOCKS 节点".into());
            }
            out["username"] = json!(username);
        }
        if !password.is_empty() {
            if kind == "vless" {
                return Err("VLESS 节点请使用 UUID".into());
            }
            out["password"] = json!(password);
        }
        if !uuid.is_empty() {
            if kind != "vless" {
                return Err("仅 VLESS 节点使用 UUID".into());
            }
            out["uuid"] = json!(uuid);
        }
        if *out != original {
            n["audit"] = V::Null;
            n["trend"] = V::Null;
        }
    }
    w.db.feeds = feeds;
    Ok(())
}

/// 删除单个或多个未绑定的代理节点（若来源无剩余节点则自动移除空来源）
pub fn delete_nodes(w: &mut Workspace, payload: &V) -> Res<()> {
    if w.lists.is_some() || !w.refreshing.is_empty() {
        return Err("请等待检测或订阅更新完成".into());
    }
    let ids = payload
        .as_array()
        .filter(|v| !v.is_empty())
        .ok_or("请先选择要删除的节点")?;
    let set: HashSet<&str> = ids.iter().filter_map(V::as_str).collect();
    if set.is_empty() {
        return Err("节点列表无效".into());
    }
    if w.db
        .profiles
        .iter()
        .any(|p| set.contains(text(&p["proxy"])))
    {
        return Err("所选节点中有已被环境绑定的节点，请先解除绑定".into());
    }
    for feed in &mut w.db.feeds {
        if let Some(nodes) = feed["nodes"].as_array_mut() {
            nodes.retain(|n| !set.contains(text(&n["id"])));
        }
    }
    w.db.feeds.retain(|f| {
        f["nodes"]
            .as_array()
            .is_some_and(|nodes| !nodes.is_empty())
    });
    Ok(())
}

/// 一键剔除失效节点：自动跳过已被环境绑定的节点，返回实际剔除与跳过数量
pub fn purge_failed_nodes(w: &mut Workspace, payload: &V) -> Res<V> {
    if w.lists.is_some() || !w.refreshing.is_empty() {
        return Err("请等待检测或订阅更新完成".into());
    }
    let ids = payload
        .as_array()
        .filter(|v| !v.is_empty())
        .ok_or("没有可剔除的失效节点")?;
    let requested: HashSet<&str> = ids.iter().filter_map(V::as_str).collect();
    if requested.is_empty() {
        return Err("没有可剔除的失效节点".into());
    }
    let bound: HashSet<&str> = w
        .db
        .profiles
        .iter()
        .map(|p| text(&p["proxy"]))
        .filter(|s| !s.is_empty())
        .collect();
    let removable: HashSet<&str> = requested
        .iter()
        .copied()
        .filter(|id| !bound.contains(id))
        .collect();
    let skipped = requested.len().saturating_sub(removable.len());
    if removable.is_empty() {
        return Err("所有失效节点均已被环境绑定，请先解除环境绑定后再剔除".into());
    }
    let mut removed = 0usize;
    for feed in &mut w.db.feeds {
        if let Some(nodes) = feed["nodes"].as_array_mut() {
            let before = nodes.len();
            nodes.retain(|n| !removable.contains(text(&n["id"])));
            removed += before.saturating_sub(nodes.len());
        }
    }
    w.db.feeds.retain(|f| {
        f["nodes"]
            .as_array()
            .is_some_and(|nodes| !nodes.is_empty())
    });
    Ok(json!({ "removed": removed, "skipped": skipped }))
}

/// 批量修改环境的分组和标签（允许运行中在线修改）
pub fn batch_group(w: &mut Workspace, payload: &V) -> Res<()> {
    let ids = payload["ids"]
        .as_array()
        .filter(|v| !v.is_empty())
        .ok_or("请先选择环境")?;
    let set: HashSet<&str> = ids.iter().filter_map(V::as_str).collect();
    let set_group = payload["group"].as_str();
    let add_tags = payload["addTags"].as_array().map(|_| storage::clean_tags(&payload["addTags"]));
    if set_group.is_none() && add_tags.is_none() {
        return Err("请填写要修改的分组或标签".into());
    }
    for p in &mut w.db.profiles {
        if set.contains(text(&p["id"])) {
            if let Some(g) = set_group {
                let clean: String = g.trim().chars().take(60).collect();
                p["group"] = json!(clean);
            }
            if let Some(tags) = &add_tags {
                let mut existing = storage::clean_tags(&p["tags"]);
                for t in tags {
                    if !existing.contains(t) && existing.len() < 12 {
                        existing.push(t.clone());
                    }
                }
                p["tags"] = json!(existing);
            }
        }
    }
    Ok(())
}

/// 批量删除已关闭的环境及其磁盘数据
pub fn batch_remove(w: &mut Workspace, payload: &V) -> Res<()> {
    let ids = payload
        .as_array()
        .filter(|v| !v.is_empty())
        .ok_or("请先选择要删除的环境")?;
    let mut clean_ids = Vec::new();
    for v in ids {
        let id = text(v);
        check_id(id)?;
        if locked(w, id) {
            return Err("所选环境中有正在运行的窗口，请先关闭后再删除".into());
        }
        if !clean_ids.contains(&id) {
            clean_ids.push(id);
        }
    }
    for id in &clean_ids {
        browser::remove(&w.db.root, id)?;
        let _ = fs::remove_file(w.db.root.join(format!("sleep-{id}")));
    }
    let set: HashSet<&str> = clean_ids.into_iter().collect();
    w.db.profiles.retain(|p| !set.contains(text(&p["id"])));
    Ok(())
}

pub fn follow_exit(w: &mut Workspace, payload: &V) -> Res<()> {
    preferences(w, payload, "follow", &["gps", "zone", "lang"])
}

pub fn hardware(w: &mut Workspace, payload: &V) -> Res<()> {
    preferences(w, payload, "hardware", storage::HARDWARE_FIELDS)
}

fn preferences(w: &mut Workspace, payload: &V, group: &str, fields: &[&str]) -> Res<()> {
    let ids = payload["ids"]
        .as_array()
        .filter(|ids| !ids.is_empty())
        .ok_or("请先选择未启动的环境")?;
    let patch = payload["patch"]
        .as_object()
        .filter(|v| !v.is_empty())
        .ok_or("请选择要修改的项目")?;
    if !patch
        .iter()
        .all(|(key, v)| fields.contains(&key.as_str()) && v.is_boolean())
    {
        return Err("批量设置无效".into());
    }
    if !helper(&w.res).is_file() {
        return Err("此设置需要内嵌引擎，请重新解压正式版".into());
    }
    let mut profiles = w.db.profiles.clone();
    for id in ids {
        let key = id.as_str().ok_or("环境编号无效")?;
        if locked(w, key) {
            return Err("所选环境已启动，请关闭后重试".into());
        }
        let p = profiles
            .iter_mut()
            .find(|p| p["id"] == *id)
            .ok_or("环境已删除")?;
        if p["engine"] != "embedded" {
            if payload["convert"] != true || !patch.values().any(|v| v == true) {
                return Err("请先切换至内嵌 Chromium".into());
            }
            p["engine"] = json!("embedded");
        }
        for (field, flag) in patch {
            p[group][field] = flag.clone();
        }
    }
    w.db.profiles = profiles;
    Ok(())
}
