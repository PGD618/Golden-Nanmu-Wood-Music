mod lyrics;
mod media_server;
mod models;
mod scanner;
mod wayland_shortcuts;

use media_server::{MediaServer, MediaServerInfo};
use models::{CacheStats, ScanResult};
use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::sync::Mutex;
use std::time::Duration;
use tauri::{
    menu::{Menu, MenuItem},
    tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent},
    AppHandle, Manager, State,
};
use tauri_plugin_opener::OpenerExt;
use wayland_shortcuts::{ShortcutEnvInfo, WaylandShortcutState};

struct AppConfig {
    close_to_tray: Mutex<bool>,
}

fn cover_cache_dir(app_handle: &AppHandle) -> Result<PathBuf, String> {
    app_handle
        .path()
        .app_cache_dir()
        .map(|d| d.join("covers"))
        .map_err(|e| format!("无法获取应用缓存目录: {}", e))
}

#[tauri::command]
fn get_media_server_info(media: State<'_, MediaServer>) -> MediaServerInfo {
    media.info()
}

#[tauri::command]
fn register_media_paths(
    app_handle: AppHandle,
    media: State<'_, MediaServer>,
    dir_paths: Vec<String>,
    file_paths: Option<Vec<String>>,
) {
    let files = file_paths.unwrap_or_default();
    media.set_scope(&dir_paths, &files);
    let asset_scope = app_handle.asset_protocol_scope();
    for dir in &dir_paths {
        let _ = asset_scope.allow_directory(dir, true);
    }
    for file in &files {
        let _ = asset_scope.allow_file(file);
    }
}

#[tauri::command]
fn set_media_scope(
    app_handle: AppHandle,
    media: State<'_, MediaServer>,
    dir_paths: Vec<String>,
    file_paths: Option<Vec<String>>,
) {
    register_media_paths(app_handle, media, dir_paths, file_paths);
}

#[tauri::command]
fn get_shortcut_environment(state: State<'_, WaylandShortcutState>) -> ShortcutEnvInfo {
    wayland_shortcuts::get_env_info(&state)
}

#[tauri::command]
async fn sync_wayland_shortcuts(
    app_handle: AppHandle,
    state: State<'_, WaylandShortcutState>,
    shortcuts: HashMap<String, String>,
    interactive: bool,
) -> Result<ShortcutEnvInfo, String> {
    wayland_shortcuts::sync_shortcuts(app_handle, &state, shortcuts, interactive).await
}

#[tauri::command]
fn set_close_to_tray(state: State<'_, AppConfig>, enabled: bool) {
    let mut config = state
        .close_to_tray
        .lock()
        .unwrap_or_else(|e| e.into_inner());
    *config = enabled;
}

#[tauri::command]
fn exit_app(app_handle: AppHandle) {
    app_handle.exit(0);
}

#[tauri::command]
fn reveal_in_file_manager(
    app_handle: AppHandle,
    media: State<'_, MediaServer>,
    path: String,
) -> Result<(), String> {
    if !media.is_path_allowed(Path::new(&path)) {
        return Err("拒绝定位未授权的文件路径".to_string());
    }
    app_handle
        .opener()
        .reveal_item_in_dir(&path)
        .map_err(|e| format!("无法在文件管理器中定位该文件: {}", e))
}

#[tauri::command]
fn set_window_theme(app_handle: AppHandle, theme: String) {
    let is_light = theme == "light";
    if let Some(window) = app_handle.get_webview_window("main") {
        let tauri_theme = if is_light {
            tauri::Theme::Light
        } else {
            tauri::Theme::Dark
        };
        let _ = window.set_theme(Some(tauri_theme));

        #[cfg(target_os = "linux")]
        {
            use gtk::prelude::*;
            let win_clone = window.clone();
            let _ = window.run_on_main_thread(move || {
                if let Ok(gtk_win) = win_clone.gtk_window() {
                    let ctx = gtk_win.style_context();
                    if is_light {
                        ctx.add_class("nanmu-theme-light");
                    } else {
                        ctx.remove_class("nanmu-theme-light");
                    }
                }
            });
        }
    }
}

#[tauri::command]
async fn scan_music_directories(
    app_handle: AppHandle,
    media: State<'_, MediaServer>,
    dir_paths: Vec<String>,
) -> Result<ScanResult, String> {
    let cache_dir = cover_cache_dir(&app_handle)?;
    let dirs_for_scan = dir_paths.clone();
    let cache_for_scan = cache_dir.clone();

    let result = tauri::async_runtime::spawn_blocking(move || {
        scanner::scan_directories(&dirs_for_scan, &cache_for_scan)
    })
    .await
    .map_err(|e| format!("扫描任务异常中断: {}", e))??;

    // Rebuild runtime access scope so removed directories are revoked immediately
    let track_and_cover_files: Vec<&str> = result
        .tracks
        .iter()
        .map(|t| t.path.as_str())
        .chain(result.tracks.iter().filter_map(|t| t.cover_path.as_deref()))
        .collect();
    media.set_scope(&result.scanned_dirs, track_and_cover_files);

    let asset_scope = app_handle.asset_protocol_scope();
    let _ = asset_scope.allow_directory(&cache_dir, true);
    for dir in &result.scanned_dirs {
        let _ = asset_scope.allow_directory(dir, true);
    }

    Ok(result)
}

#[tauri::command]
async fn get_track_lyrics(
    media: State<'_, MediaServer>,
    track_path: String,
) -> Result<Option<String>, String> {
    let target = PathBuf::from(&track_path);
    if !media.is_path_allowed(&target) || media_server::mime_for_path(&target).is_none() {
        return Err("拒绝读取未授权路径的歌词".to_string());
    }
    tauri::async_runtime::spawn_blocking(move || lyrics::load_track_lyrics(&target))
        .await
        .map_err(|e| format!("读取歌词任务异常: {}", e))
}

#[tauri::command]
async fn get_cover_cache_stats(app_handle: AppHandle) -> Result<CacheStats, String> {
    let cache_dir = cover_cache_dir(&app_handle)?;
    tauri::async_runtime::spawn_blocking(move || scanner::get_cache_stats(&cache_dir))
        .await
        .map_err(|e| format!("读取缓存统计异常: {}", e))
}

#[tauri::command]
async fn clear_cover_cache(app_handle: AppHandle) -> Result<usize, String> {
    let cache_dir = cover_cache_dir(&app_handle)?;
    tauri::async_runtime::spawn_blocking(move || scanner::clear_cache_dir(&cache_dir))
        .await
        .map_err(|e| format!("清理缓存异常: {}", e))?
}

/// Fix two upstream `tao` Linux Wayland GTK3 bugs before the window is realized:
/// 1. `tao::platform_impl::linux::wayland::header::WlHeader` wraps GTK's `HeaderBar` inside
///    an `EventBox` with `set_above_child(true)`. After `hide()` + `show_all()`, the EventBox's
///    input window stacks ABOVE the HeaderBar and swallows clicks on `- / □ / ×`, while also
///    breaking GTK CSD border theming. Unwrapping the HeaderBar directly onto `set_titlebar()`
///    fixes both the dead titlebar buttons and extra outer CSD border glitches.
/// 2. Apply Golden Nanmu obsidian styling to the GTK window & headerbar to prevent gray borders
///    or flashes during maximize/restore transitions.
#[cfg(target_os = "linux")]
fn patch_linux_gtk_window(window: &tauri::WebviewWindow) {
    use gtk::prelude::*;

    let Ok(gtk_win) = window.gtk_window() else {
        return;
    };

    gtk_win.style_context().add_class("nanmu-main-window");

    if let Some(titlebar) = gtk_win.titlebar() {
        if let Ok(event_box) = titlebar.downcast::<gtk::EventBox>() {
            if !gtk_win.is_realized() {
                if let Some(child) = event_box.child() {
                    event_box.remove(&child);
                    gtk_win.set_titlebar(Some(&child));
                } else {
                    event_box.set_above_child(false);
                }
            } else {
                event_box.set_above_child(false);
            }
        }
    }

    let css = r#"
        window.nanmu-main-window,
        window.nanmu-main-window.background {
            background-color: #0b0806;
        }
        window.nanmu-main-window headerbar,
        window.nanmu-main-window .titlebar {
            background-image: none;
            background-color: #130e0a;
            color: #f5efe6;
            border-bottom: 1px solid rgba(212, 155, 56, 0.14);
            box-shadow: none;
            min-height: 36px;
        }
        window.nanmu-main-window headerbar:backdrop,
        window.nanmu-main-window .titlebar:backdrop {
            background-color: #100c09;
            color: #9e8d77;
        }
        window.nanmu-main-window headerbar .title {
            font-weight: 600;
            color: #f5efe6;
        }
        window.nanmu-main-window headerbar button.titlebutton {
            color: #cbbca9;
        }
        window.nanmu-main-window headerbar button.titlebutton:hover {
            color: #fae4a5;
            background-color: rgba(212, 155, 56, 0.16);
        }
        window.nanmu-main-window.nanmu-theme-light,
        window.nanmu-main-window.nanmu-theme-light.background {
            background-color: #f6f0e4;
        }
        window.nanmu-main-window.nanmu-theme-light headerbar,
        window.nanmu-main-window.nanmu-theme-light .titlebar {
            background-image: none;
            background-color: #efe7d8;
            color: #2c2016;
            border-bottom: 1px solid rgba(176, 122, 34, 0.18);
            box-shadow: none;
        }
        window.nanmu-main-window.nanmu-theme-light headerbar:backdrop,
        window.nanmu-main-window.nanmu-theme-light .titlebar:backdrop {
            background-color: #ebe2d2;
            color: #7c6751;
        }
        window.nanmu-main-window.nanmu-theme-light headerbar .title {
            font-weight: 600;
            color: #2c2016;
        }
        window.nanmu-main-window.nanmu-theme-light headerbar button.titlebutton {
            color: #5c4836;
        }
        window.nanmu-main-window.nanmu-theme-light headerbar button.titlebutton:hover {
            color: #9e6612;
            background-color: rgba(184, 125, 30, 0.14);
        }
    "#;

    let provider = gtk::CssProvider::new();
    if provider.load_from_data(css.as_bytes()).is_ok() {
        if let Some(screen) = gtk::prelude::GtkWindowExt::screen(&gtk_win) {
            gtk::StyleContext::add_provider_for_screen(
                &screen,
                &provider,
                gtk::STYLE_PROVIDER_PRIORITY_APPLICATION,
            );
        }
    }
}

fn show_main_window(app: &AppHandle) {
    if let Some(win) = app.get_webview_window("main") {
        // Show FIRST so `tao` maps the window before unminimize/focus checks `get_visible()`.
        let _ = win.show();
        let win_delayed = win.clone();
        std::thread::spawn(move || {
            std::thread::sleep(Duration::from_millis(45));
            if win_delayed.is_minimized().unwrap_or(false) {
                let _ = win_delayed.unminimize();
            }
            let _ = win_delayed.set_focus();
        });
    }
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .manage(AppConfig {
            close_to_tray: Mutex::new(true),
        })
        .manage(WaylandShortcutState::default())
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_autostart::init(
            tauri_plugin_autostart::MacosLauncher::LaunchAgent,
            None,
        ))
        .plugin(tauri_plugin_global_shortcut::Builder::new().build())
        .plugin(tauri_plugin_store::Builder::default().build())
        .setup(|app| {
            // Initialize cover cache dir and local HTTP/1.1 streaming server
            let cache_dir = cover_cache_dir(app.handle())?;
            let _ = std::fs::create_dir_all(&cache_dir);
            let _ = app
                .handle()
                .asset_protocol_scope()
                .allow_directory(&cache_dir, true);

            let media_server = MediaServer::start(&cache_dir)?;
            app.manage(media_server);

            let show_i = MenuItem::with_id(app, "show", "显示主界面", true, None::<&str>)?;
            let quit_i = MenuItem::with_id(app, "quit", "彻底退出", true, None::<&str>)?;
            let menu = Menu::with_items(app, &[&show_i, &quit_i])?;

            let mut tray_builder = TrayIconBuilder::with_id("main-tray")
                .menu(&menu)
                .show_menu_on_left_click(false)
                .tooltip("金丝楠音乐")
                .on_menu_event(|app, event| match event.id.as_ref() {
                    "quit" => app.exit(0),
                    "show" => show_main_window(app),
                    _ => {}
                })
                .on_tray_icon_event(|tray, event| {
                    if let TrayIconEvent::Click {
                        button: MouseButton::Left,
                        button_state: MouseButtonState::Up,
                        ..
                    } = event
                    {
                        show_main_window(tray.app_handle());
                    }
                });

            if let Some(icon) = app.default_window_icon() {
                tray_builder = tray_builder.icon(icon.clone());
            }

            let tray = tray_builder.build(app)?;
            app.manage(tray);

            if let Some(window) = app.get_webview_window("main") {
                #[cfg(target_os = "linux")]
                patch_linux_gtk_window(&window);

                let win_handle = window.clone();
                window.on_window_event(move |event| {
                    if let tauri::WindowEvent::CloseRequested { api, .. } = event {
                        let state = win_handle.state::<AppConfig>();
                        let is_enabled = *state
                            .close_to_tray
                            .lock()
                            .unwrap_or_else(|e| e.into_inner());
                        if is_enabled {
                            api.prevent_close();
                            // Defer hide briefly so GTK finishes releasing the titlebar close button
                            // pointer grab cleanly before unmapping the Wayland surface.
                            let win_to_hide = win_handle.clone();
                            std::thread::spawn(move || {
                                std::thread::sleep(Duration::from_millis(25));
                                let _ = win_to_hide.hide();
                            });
                        }
                    }
                });

                let _ = window.show();
                let _ = window.set_focus();
            }

            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            get_media_server_info,
            register_media_paths,
            set_media_scope,
            get_shortcut_environment,
            sync_wayland_shortcuts,
            scan_music_directories,
            get_track_lyrics,
            get_cover_cache_stats,
            clear_cover_cache,
            set_close_to_tray,
            exit_app,
            reveal_in_file_manager,
            set_window_theme
        ])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
