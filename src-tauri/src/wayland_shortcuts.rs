use serde::Serialize;
use std::collections::HashMap;
use std::sync::{Arc, Mutex};
use tauri::AppHandle;

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ShortcutEnvInfo {
    pub platform: String,
    pub is_wayland: bool,
    pub portal_available: bool,
    pub portal_bound: bool,
    pub bound_triggers: HashMap<String, String>,
}

#[derive(Default)]
pub struct WaylandShortcutState {
    #[cfg(target_os = "linux")]
    inner: Arc<Mutex<LinuxPortalInner>>,
    #[cfg(not(target_os = "linux"))]
    _unused: Arc<Mutex<()>>,
}

#[cfg(target_os = "linux")]
#[derive(Default)]
struct LinuxPortalInner {
    session_path: Option<String>,
    listener_started: bool,
    portal_available: bool,
    portal_bound: bool,
    bound_triggers: HashMap<String, String>,
}

pub fn is_wayland_session() -> bool {
    #[cfg(target_os = "linux")]
    {
        let wayland_display = std::env::var("WAYLAND_DISPLAY")
            .map(|v| !v.trim().is_empty())
            .unwrap_or(false);
        let session_type = std::env::var("XDG_SESSION_TYPE")
            .map(|v| v.eq_ignore_ascii_case("wayland"))
            .unwrap_or(false);
        wayland_display || session_type
    }
    #[cfg(not(target_os = "linux"))]
    {
        false
    }
}

/// Convert Tauri accelerator syntax (e.g. `Alt+P`, `Ctrl+Shift+Right`)
/// to XDG Shortcuts Specification (`ALT+p`, `CTRL+SHIFT+Right`).
pub fn to_xdg_trigger(accel: &str) -> String {
    let parts: Vec<&str> = accel
        .split('+')
        .map(|s| s.trim())
        .filter(|s| !s.is_empty())
        .collect();
    if parts.is_empty() {
        return String::new();
    }

    let mut out = Vec::with_capacity(parts.len());
    for (idx, part) in parts.iter().enumerate() {
        let is_last = idx + 1 == parts.len();
        if !is_last {
            let mapped = match part.to_ascii_lowercase().as_str() {
                "ctrl" | "control" | "commandorcontrol" | "cmdorctrl" => "CTRL",
                "alt" | "option" => "ALT",
                "shift" => "SHIFT",
                "super" | "meta" | "cmd" | "command" | "logo" => "LOGO",
                _ => part,
            };
            out.push(mapped.to_string());
        } else {
            let key = match part.to_ascii_lowercase().as_str() {
                "right" | "arrowright" => "Right".to_string(),
                "left" | "arrowleft" => "Left".to_string(),
                "up" | "arrowup" => "Up".to_string(),
                "down" | "arrowdown" => "Down".to_string(),
                "space" => "space".to_string(),
                "enter" | "return" => "Return".to_string(),
                "backspace" => "BackSpace".to_string(),
                "delete" => "Delete".to_string(),
                "insert" => "Insert".to_string(),
                "home" => "Home".to_string(),
                "end" => "End".to_string(),
                "pageup" => "Prior".to_string(),
                "pagedown" => "Next".to_string(),
                "tab" => "Tab".to_string(),
                "mediaplaypause" => "XF86AudioPlay".to_string(),
                "mediatracknext" => "XF86AudioNext".to_string(),
                "mediatrackprevious" => "XF86AudioPrev".to_string(),
                "mediastop" => "XF86AudioStop".to_string(),
                "audiovolumeup" => "XF86AudioRaiseVolume".to_string(),
                "audiovolumedown" => "XF86AudioLowerVolume".to_string(),
                "audiovolumemute" => "XF86AudioMute".to_string(),
                other if other.len() == 1 && other.chars().all(|c| c.is_ascii_alphabetic()) => {
                    other.to_string()
                }
                other if other.starts_with('f') && other[1..].chars().all(|c| c.is_ascii_digit()) => {
                    other.to_ascii_uppercase()
                }
                _ => part.to_string(),
            };
            out.push(key);
        }
    }

    out.join("+")
}

fn shortcut_description(id: &str) -> &'static str {
    match id {
        "playPause" => "金丝楠音乐：播放 / 暂停",
        "next" => "金丝楠音乐：下一首",
        "prev" => "金丝楠音乐：上一首",
        "volUp" => "金丝楠音乐：增加音量",
        "volDown" => "金丝楠音乐：减小音量",
        _ => "金丝楠音乐快捷键",
    }
}

pub fn get_env_info(state: &WaylandShortcutState) -> ShortcutEnvInfo {
    let platform = std::env::consts::OS.to_string();
    let is_wayland = is_wayland_session();

    #[cfg(target_os = "linux")]
    {
        let guard = state.inner.lock().unwrap_or_else(|e| e.into_inner());
        ShortcutEnvInfo {
            platform,
            is_wayland,
            portal_available: guard.portal_available,
            portal_bound: guard.portal_bound,
            bound_triggers: guard.bound_triggers.clone(),
        }
    }

    #[cfg(not(target_os = "linux"))]
    {
        let _ = state;
        ShortcutEnvInfo {
            platform,
            is_wayland,
            portal_available: false,
            portal_bound: false,
            bound_triggers: HashMap::new(),
        }
    }
}

#[cfg(not(target_os = "linux"))]
pub async fn sync_shortcuts(
    _app: AppHandle,
    state: &WaylandShortcutState,
    _shortcuts: HashMap<String, String>,
    _interactive: bool,
) -> Result<ShortcutEnvInfo, String> {
    Ok(get_env_info(state))
}

#[cfg(target_os = "linux")]
pub async fn sync_shortcuts(
    app: AppHandle,
    state: &WaylandShortcutState,
    shortcuts: HashMap<String, String>,
    interactive: bool,
) -> Result<ShortcutEnvInfo, String> {
    use futures_lite::StreamExt;
    use std::time::{SystemTime, UNIX_EPOCH};
    use tauri::Emitter;
    use zbus::zvariant::{ObjectPath, OwnedObjectPath, OwnedValue, Value};
    use zbus::{Connection, Proxy};

    if !is_wayland_session() {
        return Ok(get_env_info(state));
    }

    let conn = Connection::session()
        .await
        .map_err(|e| format!("无法连接会话 D-Bus: {}", e))?;

    let portal = Proxy::new(
        &conn,
        "org.freedesktop.portal.Desktop",
        "/org/freedesktop/portal/desktop",
        "org.freedesktop.portal.GlobalShortcuts",
    )
    .await
    .map_err(|e| format!("无法连接 GlobalShortcuts Portal: {}", e))?;

    // Check if the portal is available on this desktop
    if portal.get_property::<u32>("version").await.is_err() {
        return Ok(get_env_info(state));
    }
    {
        let mut guard = state.inner.lock().unwrap_or_else(|e| e.into_inner());
        guard.portal_available = true;
    }

    let unique_name = conn
        .unique_name()
        .map(|n| n.as_str().trim_start_matches(':').replace('.', "_"))
        .unwrap_or_else(|| "nanmu".to_string());

    let make_token = |prefix: &str| -> String {
        let nanos = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .map(|d| d.as_nanos())
            .unwrap_or(0);
        format!("{}_{}_{}", prefix, std::process::id(), nanos % 1_000_000_000)
    };

    // 1. Ensure a GlobalShortcuts session exists
    let existing_session = {
        let guard = state.inner.lock().unwrap_or_else(|e| e.into_inner());
        guard.session_path.clone()
    };

    let session_path_str = if let Some(s) = existing_session {
        s
    } else {
        let req_token = make_token("nanmu_create");
        let sess_token = "nanmu_music_session".to_string();
        let req_path = format!(
            "/org/freedesktop/portal/desktop/request/{}/{}",
            unique_name, req_token
        );

        let req_proxy = Proxy::new(
            &conn,
            "org.freedesktop.portal.Desktop",
            req_path.as_str(),
            "org.freedesktop.portal.Request",
        )
        .await
        .map_err(|e| format!("创建 Request 监听失败: {}", e))?;

        let mut resp_stream = req_proxy
            .receive_signal("Response")
            .await
            .map_err(|e| format!("订阅 Request::Response 失败: {}", e))?;

        let mut options: HashMap<&str, Value<'_>> = HashMap::new();
        options.insert("handle_token", Value::from(req_token.as_str()));
        options.insert("session_handle_token", Value::from(sess_token.as_str()));

        let _: OwnedObjectPath = portal
            .call("CreateSession", &(options,))
            .await
            .map_err(|e| format!("CreateSession 失败: {}", e))?;

        let msg = resp_stream
            .next()
            .await
            .ok_or_else(|| "CreateSession 未收到 Portal 响应".to_string())?;
        let (code, results): (u32, HashMap<String, OwnedValue>) = msg
            .body()
            .deserialize()
            .map_err(|e| format!("解析 CreateSession 响应失败: {}", e))?;

        if code != 0 {
            return Err(format!("CreateSession 被拒绝或失败 (code={})", code));
        }

        let session_handle = results
            .get("session_handle")
            .and_then(|v| String::try_from(v.clone()).ok())
            .ok_or_else(|| "Portal 未返回 session_handle".to_string())?;

        {
            let mut guard = state.inner.lock().unwrap_or_else(|e| e.into_inner());
            guard.session_path = Some(session_handle.clone());
        }
        session_handle
    };

    // 2. Start background signal listener once (Activated + ShortcutsChanged)
    let should_start_listener = {
        let mut guard = state.inner.lock().unwrap_or_else(|e| e.into_inner());
        if guard.listener_started {
            false
        } else {
            guard.listener_started = true;
            true
        }
    };

    if should_start_listener {
        let app_for_activated = app.clone();
        let conn_for_activated = conn.clone();
        let expected_session = session_path_str.clone();
        tauri::async_runtime::spawn(async move {
            if let Ok(proxy) = Proxy::new(
                &conn_for_activated,
                "org.freedesktop.portal.Desktop",
                "/org/freedesktop/portal/desktop",
                "org.freedesktop.portal.GlobalShortcuts",
            )
            .await
            {
                if let Ok(mut stream) = proxy.receive_signal("Activated").await {
                    while let Some(msg) = stream.next().await {
                        if let Ok((sess, shortcut_id, _ts, _opts)) = msg.body().deserialize::<(
                            OwnedObjectPath,
                            String,
                            u64,
                            HashMap<String, OwnedValue>,
                        )>() {
                            if sess.as_str() == expected_session {
                                let _ = app_for_activated
                                    .emit("global-shortcut-action", shortcut_id);
                            }
                        }
                    }
                }
            }
        });

        let app_for_changed = app.clone();
        let conn_for_changed = conn.clone();
        let inner_for_changed = Arc::clone(&state.inner);
        let expected_session_2 = session_path_str.clone();
        tauri::async_runtime::spawn(async move {
            if let Ok(proxy) = Proxy::new(
                &conn_for_changed,
                "org.freedesktop.portal.Desktop",
                "/org/freedesktop/portal/desktop",
                "org.freedesktop.portal.GlobalShortcuts",
            )
            .await
            {
                if let Ok(mut stream) = proxy.receive_signal("ShortcutsChanged").await {
                    while let Some(msg) = stream.next().await {
                        if let Ok((sess, list)) = msg.body().deserialize::<(
                            OwnedObjectPath,
                            Vec<(String, HashMap<String, OwnedValue>)>,
                        )>() {
                            if sess.as_str() == expected_session_2 {
                                let triggers = extract_triggers(&list);
                                {
                                    let mut guard = inner_for_changed
                                        .lock()
                                        .unwrap_or_else(|e| e.into_inner());
                                    guard.portal_bound = !triggers.is_empty();
                                    guard.bound_triggers = triggers.clone();
                                }
                                let _ = app_for_changed.emit("wayland-shortcuts-updated", triggers);
                            }
                        }
                    }
                }
            }
        });
    }

    let session_obj = ObjectPath::try_from(session_path_str.as_str())
        .map_err(|e| format!("无效 session_handle: {}", e))?;

    // 3. Check currently bound shortcuts via ListShortcuts
    let list_token = make_token("nanmu_list");
    let list_req_path = format!(
        "/org/freedesktop/portal/desktop/request/{}/{}",
        unique_name, list_token
    );
    let list_req_proxy = Proxy::new(
        &conn,
        "org.freedesktop.portal.Desktop",
        list_req_path.as_str(),
        "org.freedesktop.portal.Request",
    )
    .await
    .map_err(|e| format!("ListShortcuts Request 创建失败: {}", e))?;
    let mut list_stream = list_req_proxy
        .receive_signal("Response")
        .await
        .map_err(|e| format!("ListShortcuts 监听失败: {}", e))?;

    let mut list_opts: HashMap<&str, Value<'_>> = HashMap::new();
    list_opts.insert("handle_token", Value::from(list_token.as_str()));
    let _: OwnedObjectPath = portal
        .call("ListShortcuts", &(session_obj.clone(), list_opts))
        .await
        .map_err(|e| format!("ListShortcuts 调用失败: {}", e))?;

    let mut already_bound = HashMap::new();
    if let Some(msg) = list_stream.next().await {
        if let Ok((0u32, results)) = msg
            .body()
            .deserialize::<(u32, HashMap<String, OwnedValue>)>()
        {
            if let Some(val) = results.get("shortcuts") {
                if let Ok(list) =
                    Vec::<(String, HashMap<String, OwnedValue>)>::try_from(val.clone())
                {
                    already_bound = extract_triggers(&list);
                }
            }
        }
    }

    // 4. Open ConfigureShortcuts if already bound & user clicked configure, or BindShortcuts if unbound
    if interactive && !already_bound.is_empty() {
        let cfg_opts: HashMap<&str, Value<'_>> = HashMap::new();
        let _ = portal
            .call::<_, _, ()>("ConfigureShortcuts", &(session_obj.clone(), "", cfg_opts))
            .await;
    } else if already_bound.is_empty() {
        let bind_token = make_token("nanmu_bind");
        let bind_req_path = format!(
            "/org/freedesktop/portal/desktop/request/{}/{}",
            unique_name, bind_token
        );
        let bind_req_proxy = Proxy::new(
            &conn,
            "org.freedesktop.portal.Desktop",
            bind_req_path.as_str(),
            "org.freedesktop.portal.Request",
        )
        .await
        .map_err(|e| format!("BindShortcuts Request 创建失败: {}", e))?;
        let mut bind_stream = bind_req_proxy
            .receive_signal("Response")
            .await
            .map_err(|e| format!("BindShortcuts 监听失败: {}", e))?;

        let order = ["playPause", "next", "prev", "volUp", "volDown"];
        let mut prepared: Vec<(String, String, String)> = Vec::new();
        for id in order {
            if let Some(accel) = shortcuts.get(id) {
                prepared.push((
                    id.to_string(),
                    shortcut_description(id).to_string(),
                    to_xdg_trigger(accel),
                ));
            }
        }

        let mut shortcut_defs: Vec<(&str, HashMap<&str, Value<'_>>)> = Vec::new();
        for (id, desc, trigger) in &prepared {
            let mut m: HashMap<&str, Value<'_>> = HashMap::new();
            m.insert("description", Value::from(desc.as_str()));
            if !trigger.is_empty() {
                m.insert("preferred_trigger", Value::from(trigger.as_str()));
            }
            shortcut_defs.push((id.as_str(), m));
        }

        let mut bind_opts: HashMap<&str, Value<'_>> = HashMap::new();
        bind_opts.insert("handle_token", Value::from(bind_token.as_str()));

        let _: OwnedObjectPath = portal
            .call(
                "BindShortcuts",
                &(session_obj, shortcut_defs, "", bind_opts),
            )
            .await
            .map_err(|e| format!("BindShortcuts 调用失败: {}", e))?;

        if let Some(msg) = bind_stream.next().await {
            if let Ok((0u32, results)) = msg
                .body()
                .deserialize::<(u32, HashMap<String, OwnedValue>)>()
            {
                if let Some(val) = results.get("shortcuts") {
                    if let Ok(list) =
                        Vec::<(String, HashMap<String, OwnedValue>)>::try_from(val.clone())
                    {
                        already_bound = extract_triggers(&list);
                    }
                }
            }
        }
    }

    {
        let mut guard = state.inner.lock().unwrap_or_else(|e| e.into_inner());
        guard.portal_bound = !already_bound.is_empty();
        guard.bound_triggers = already_bound;
    }

    Ok(get_env_info(state))
}

#[cfg(target_os = "linux")]
fn extract_triggers(
    list: &[(String, HashMap<String, zbus::zvariant::OwnedValue>)],
) -> HashMap<String, String> {
    let mut out = HashMap::new();
    for (id, props) in list {
        if let Some(desc) = props
            .get("trigger_description")
            .and_then(|v| String::try_from(v.clone()).ok())
        {
            if !desc.trim().is_empty() {
                out.insert(id.clone(), desc);
            }
        }
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn converts_tauri_shortcuts_to_xdg_spec() {
        assert_eq!(to_xdg_trigger("Alt+P"), "ALT+p");
        assert_eq!(to_xdg_trigger("Alt+Right"), "ALT+Right");
        assert_eq!(to_xdg_trigger("Ctrl+Shift+Space"), "CTRL+SHIFT+space");
        assert_eq!(to_xdg_trigger("Super+Up"), "LOGO+Up");
        assert_eq!(to_xdg_trigger("F8"), "F8");
    }
}
