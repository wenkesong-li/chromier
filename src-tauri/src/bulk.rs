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
