pub mod cli;
pub mod deeplink;
pub mod health;
pub mod notify;
pub mod settings;
pub mod tray;

use std::path::PathBuf;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex, RwLock};
use std::time::Duration;
use tauri::{webview::PageLoadEvent, AppHandle, Emitter, Manager, Runtime, State, WindowEvent};
use tauri_plugin_deep_link::DeepLinkExt;
use tauri_plugin_opener::OpenerExt;
use url::Url;

use cli::{CliCloudStatusResult, CliDetectionResult};
use deeplink::{
    build_remote_url, extract_deep_link_from_args, parse_deep_link, DeepLinkAction, ParsedDeepLink,
};
use health::{build_http_client, probe_server_health, HealthStatus};
use notify::{send_call_notification, CallEventKind, CallNotificationPayload};
use settings::{
    load_settings_from_dir, save_settings_to_dir, DesktopSettings, DEFAULT_SERVER_URL,
};

pub const MAIN_WINDOW_LABEL: &str = "main";
pub const EVENT_DEEP_LINK: &str = "bluebox://deep-link";
pub const EVENT_HEALTH_UPDATE: &str = "bluebox://health";

pub struct AppState {
    pub config_dir: PathBuf,
    pub settings: RwLock<DesktopSettings>,
    pub http: reqwest::Client,
    pub shell_url: RwLock<String>,
    pub pending_deep_link: Mutex<Option<ParsedDeepLink>>,
    pub offline_watchdog_active: Arc<AtomicBool>,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum NavigationDecision {
    AllowInApp,
    HandleDeepLink(String),
    OpenExternal(String),
    Deny,
}

/// Evaluates whether a webview navigation target should remain inside the Bluebox desktop window,
/// route through the `blueboxphone://` deep-link handler, open in the OS browser, or be denied.
pub fn decide_navigation(target: &Url, configured_server_url: &str) -> NavigationDecision {
    match target.scheme() {
        "blueboxphone" => NavigationDecision::HandleDeepLink(target.as_str().to_string()),
        "about" if target.as_str() == "about:blank" => NavigationDecision::AllowInApp,
        "tauri" => {
            if target.host_str() == Some("localhost") {
                NavigationDecision::AllowInApp
            } else {
                NavigationDecision::Deny
            }
        }
        "http" | "https" => {
            if target.host_str() == Some("tauri.localhost") {
                return NavigationDecision::AllowInApp;
            }
            if let Ok(server) = Url::parse(configured_server_url) {
                if target.origin() == server.origin() {
                    return NavigationDecision::AllowInApp;
                }
            }
            NavigationDecision::OpenExternal(target.as_str().to_string())
        }
        _ => NavigationDecision::Deny,
    }
}

pub fn focus_main_window<R: Runtime>(app: &AppHandle<R>) {
    if let Some(window) = app.get_webview_window(MAIN_WINDOW_LABEL) {
        let _ = window.unminimize();
        let _ = window.show();
        let _ = window.set_focus();
    }
}

pub fn navigate_to_shell<R: Runtime>(app: &AppHandle<R>, hash: &str) -> Result<(), String> {
    let state = app.state::<AppState>();
    let base = state
        .shell_url
        .read()
        .map(|u| u.clone())
        .unwrap_or_else(|_| "tauri://localhost/".to_string());
    let mut url =
        Url::parse(&base).map_err(|err| format!("Invalid local shell URL '{base}': {err}"))?;
    let clean_hash = hash.trim_start_matches('#');
    url.set_fragment(if clean_hash.is_empty() {
        None
    } else {
        Some(clean_hash)
    });

    if let Some(window) = app.get_webview_window(MAIN_WINDOW_LABEL) {
        window
            .navigate(url)
            .map_err(|err| format!("Failed to return to desktop shell: {err}"))?;
    }
    Ok(())
}

pub async fn navigate_to_phone<R: Runtime>(
    app: &AppHandle<R>,
    query: Option<&str>,
) -> Result<String, String> {
    let (server_url, client) = {
        let state = app.state::<AppState>();
        let url = state
            .settings
            .read()
            .map(|s| s.server_url.clone())
            .unwrap_or_else(|_| DEFAULT_SERVER_URL.to_string());
        (url, state.http.clone())
    };

    let status = probe_server_health(&client, &server_url).await;
    let _ = app.emit(EVENT_HEALTH_UPDATE, &status);

    if !status.reachable {
        let _ = navigate_to_shell(app, "offline");
        return Err(status
            .error
            .unwrap_or_else(|| "Bluebox Cloud is currently unreachable.".to_string()));
    }

    let mut target = Url::parse(&format!("{server_url}/phone"))
        .map_err(|err| format!("Invalid phone URL: {err}"))?;
    if let Some(q) = query {
        if !q.is_empty() {
            target.set_query(Some(q));
        }
    }

    if let Some(window) = app.get_webview_window(MAIN_WINDOW_LABEL) {
        window
            .navigate(target.clone())
            .map_err(|err| format!("Failed to open Bluebox Cloud Phone: {err}"))?;
        let _ = window.unminimize();
        let _ = window.show();
        let _ = window.set_focus();
    }
    Ok(target.to_string())
}

pub async fn handle_tray_check_connection<R: Runtime>(app: &AppHandle<R>) {
    let (server_url, client) = {
        let state = app.state::<AppState>();
        let url = state
            .settings
            .read()
            .map(|s| s.server_url.clone())
            .unwrap_or_else(|_| DEFAULT_SERVER_URL.to_string());
        (url, state.http.clone())
    };

    let status = probe_server_health(&client, &server_url).await;
    let _ = app.emit(EVENT_HEALTH_UPDATE, &status);

    let (title, body) = if status.reachable && status.ok {
        (
            "Bluebox Cloud Online",
            format!(
                "Connected to {} ({} ms). Cloud calls: {}.",
                status.server_url,
                status.latency_ms,
                if status.capabilities.cloud_calls {
                    "ready"
                } else {
                    "paused"
                }
            ),
        )
    } else {
        focus_main_window(app);
        let _ = navigate_to_shell(app, "offline");
        (
            "Bluebox Cloud Offline",
            status
                .error
                .clone()
                .unwrap_or_else(|| format!("Could not reach {}.", status.server_url)),
        )
    };

    let _ = send_call_notification(
        app,
        &CallNotificationPayload {
            kind: CallEventKind::ConnectionStatus,
            title: Some(title.to_string()),
            body,
            phone_number: None,
        },
    );
}

pub fn handle_deep_link_url<R: Runtime>(app: &AppHandle<R>, raw: &str) {
    let Ok(parsed) = parse_deep_link(raw) else {
        return;
    };

    focus_main_window(app);
    if let Some(state) = app.try_state::<AppState>() {
        if let Ok(mut pending) = state.pending_deep_link.lock() {
            *pending = Some(parsed.clone());
        }
    }
    let _ = app.emit(EVENT_DEEP_LINK, &parsed);

    match &parsed.action {
        DeepLinkAction::OpenSettings => {
            let _ = navigate_to_shell(app, "settings");
            return;
        }
        DeepLinkAction::OpenCli => {
            let _ = navigate_to_shell(app, "cli");
            return;
        }
        DeepLinkAction::NewCall { to, objective, .. } => {
            let detail = match (to, objective) {
                (Some(num), Some(obj)) => format!("Preparing call to {num}: {obj}"),
                (Some(num), None) => format!("Opening composer for {num}"),
                _ => "Opening New Call composer in Bluebox Cloud Phone".to_string(),
            };
            let _ = send_call_notification(
                app,
                &CallNotificationPayload {
                    kind: CallEventKind::CallStarted,
                    title: Some("Bluebox Deep Link".to_string()),
                    body: detail,
                    phone_number: to.clone(),
                },
            );
        }
        _ => {}
    }

    let app_handle = app.clone();
    let action = parsed.action.clone();
    tauri::async_runtime::spawn(async move {
        let (server_url, client) = {
            let state = app_handle.state::<AppState>();
            let url = state
                .settings
                .read()
                .map(|s| s.server_url.clone())
                .unwrap_or_else(|_| DEFAULT_SERVER_URL.to_string());
            (url, state.http.clone())
        };
        let Ok(Some(target)) = build_remote_url(&server_url, &action) else {
            return;
        };
        let status = probe_server_health(&client, &server_url).await;
        if status.reachable {
            if let Some(window) = app_handle.get_webview_window(MAIN_WINDOW_LABEL) {
                let _ = window.navigate(target);
            }
        } else {
            let _ = navigate_to_shell(&app_handle, "offline");
        }
    });
}

#[tauri::command]
fn get_settings(state: State<'_, AppState>) -> DesktopSettings {
    state
        .settings
        .read()
        .map(|s| s.clone())
        .unwrap_or_default()
}

#[tauri::command]
fn save_settings(
    state: State<'_, AppState>,
    settings: DesktopSettings,
) -> Result<DesktopSettings, String> {
    let saved = save_settings_to_dir(&state.config_dir, settings)?;
    if let Ok(mut guard) = state.settings.write() {
        *guard = saved.clone();
    }
    Ok(saved)
}

#[tauri::command]
fn reset_settings(state: State<'_, AppState>) -> Result<DesktopSettings, String> {
    let defaults = DesktopSettings::default();
    let saved = save_settings_to_dir(&state.config_dir, defaults)?;
    if let Ok(mut guard) = state.settings.write() {
        *guard = saved.clone();
    }
    Ok(saved)
}

#[tauri::command]
async fn check_connection<R: Runtime>(
    app: AppHandle<R>,
    state: State<'_, AppState>,
    override_url: Option<String>,
) -> Result<HealthStatus, String> {
    let url = match override_url {
        Some(raw) if !raw.trim().is_empty() => settings::normalize_server_url(&raw)?,
        _ => state
            .settings
            .read()
            .map(|s| s.server_url.clone())
            .unwrap_or_else(|_| DEFAULT_SERVER_URL.to_string()),
    };
    let status = probe_server_health(&state.http, &url).await;
    if status.reachable && status.ok {
        state.offline_watchdog_active.store(false, Ordering::SeqCst);
    } else {
        start_offline_watchdog(&app, &state.offline_watchdog_active);
    }
    Ok(status)
}

fn start_offline_watchdog<R: Runtime>(app: &AppHandle<R>, flag: &Arc<AtomicBool>) {
    if flag.swap(true, Ordering::SeqCst) {
        return;
    }
    let app_handle = app.clone();
    let active = Arc::clone(flag);
    tauri::async_runtime::spawn(async move {
        while active.load(Ordering::SeqCst) {
            tokio::time::sleep(Duration::from_secs(15)).await;
            if !active.load(Ordering::SeqCst) {
                break;
            }
            let (server_url, client) = {
                let state = app_handle.state::<AppState>();
                let url = state
                    .settings
                    .read()
                    .map(|s| s.server_url.clone())
                    .unwrap_or_else(|_| DEFAULT_SERVER_URL.to_string());
                (url, state.http.clone())
            };
            let status = probe_server_health(&client, &server_url).await;
            let _ = app_handle.emit(EVENT_HEALTH_UPDATE, &status);
            if status.reachable && status.ok {
                active.store(false, Ordering::SeqCst);
                break;
            }
        }
    });
}

#[tauri::command]
async fn open_cloud_phone<R: Runtime>(
    app: AppHandle<R>,
    action: Option<String>,
) -> Result<String, String> {
    let query = match action.as_deref() {
        Some("new-call") => Some("action=new-call"),
        _ => None,
    };
    navigate_to_phone(&app, query).await
}

#[tauri::command]
fn return_to_shell<R: Runtime>(app: AppHandle<R>, section: Option<String>) -> Result<(), String> {
    navigate_to_shell(&app, section.as_deref().unwrap_or("settings"))
}

#[tauri::command]
async fn detect_bluebox_cli() -> CliDetectionResult {
    cli::detect_bluebox_cli().await
}

#[tauri::command]
async fn check_cli_cloud_status() -> CliCloudStatusResult {
    cli::check_cli_cloud_status().await
}

#[tauri::command]
fn notify_call_event<R: Runtime>(
    app: AppHandle<R>,
    payload: CallNotificationPayload,
) -> Result<bool, String> {
    send_call_notification(&app, &payload)
}

#[tauri::command]
fn take_pending_deep_link(state: State<'_, AppState>) -> Option<ParsedDeepLink> {
    state
        .pending_deep_link
        .lock()
        .ok()
        .and_then(|mut guard| guard.take())
}

#[tauri::command]
fn open_external_url<R: Runtime>(app: AppHandle<R>, url: String) -> Result<(), String> {
    let parsed = Url::parse(url.trim()).map_err(|err| format!("Invalid URL: {err}"))?;
    if parsed.scheme() != "https" {
        return Err("Only https:// links can be opened in the external browser.".to_string());
    }
    app.opener()
        .open_url(parsed.as_str(), None::<&str>)
        .map_err(|err| format!("Failed to open browser: {err}"))
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let mut builder = tauri::Builder::default();

    #[cfg(desktop)]
    {
        builder = builder.plugin(tauri_plugin_single_instance::init(|app, args, _cwd| {
            focus_main_window(app);
            if let Some(link) = extract_deep_link_from_args(&args) {
                handle_deep_link_url(app, &link);
            }
        }));
    }

    builder
        .plugin(tauri_plugin_deep_link::init())
        .plugin(tauri_plugin_notification::init())
        .plugin(tauri_plugin_opener::init())
        .setup(|app| {
            let config_dir = app
                .path()
                .app_config_dir()
                .unwrap_or_else(|_| std::env::temp_dir().join("bluebox-desktop"));
            let initial_settings = load_settings_from_dir(&config_dir);

            let initial_shell_url = app
                .get_webview_window(MAIN_WINDOW_LABEL)
                .and_then(|w| w.url().ok())
                .map(|u| u.to_string())
                .unwrap_or_else(|| "tauri://localhost/".to_string());

            app.manage(AppState {
                config_dir,
                settings: RwLock::new(initial_settings),
                http: build_http_client(),
                shell_url: RwLock::new(initial_shell_url),
                pending_deep_link: Mutex::new(None),
                offline_watchdog_active: Arc::new(AtomicBool::new(false)),
            });

            tray::setup_tray(app.handle())?;

            #[cfg(any(target_os = "windows", target_os = "linux"))]
            {
                let _ = app.deep_link().register_all();
            }

            if let Ok(Some(urls)) = app.deep_link().get_current() {
                if let Some(first) = urls.first() {
                    handle_deep_link_url(app.handle(), first.as_str());
                }
            }

            let deep_link_handle = app.handle().clone();
            app.deep_link().on_open_url(move |event| {
                for url in event.urls() {
                    handle_deep_link_url(&deep_link_handle, url.as_str());
                }
            });

            if let Some(window) = app.get_webview_window(MAIN_WINDOW_LABEL) {
                let nav_app = app.handle().clone();
                window.on_window_event(move |event| {
                    if let WindowEvent::CloseRequested { api, .. } = event {
                        let minimize = nav_app
                            .try_state::<AppState>()
                            .and_then(|s| s.settings.read().ok().map(|cfg| cfg.minimize_to_tray))
                            .unwrap_or(false);
                        if minimize {
                            api.prevent_close();
                            if let Some(win) = nav_app.get_webview_window(MAIN_WINDOW_LABEL) {
                                let _ = win.hide();
                            }
                        }
                    }
                });
            }

            Ok(())
        })
        .on_page_load(|webview, payload| {
            if payload.event() != PageLoadEvent::Started {
                return;
            }
            let app = webview.app_handle();
            let url = payload.url();
            let configured = app
                .try_state::<AppState>()
                .and_then(|s| s.settings.read().ok().map(|cfg| cfg.server_url.clone()))
                .unwrap_or_else(|| DEFAULT_SERVER_URL.to_string());
            match decide_navigation(url, &configured) {
                NavigationDecision::AllowInApp => {}
                NavigationDecision::HandleDeepLink(raw) => {
                    handle_deep_link_url(app, &raw);
                }
                NavigationDecision::OpenExternal(ext) => {
                    let _ = app.opener().open_url(ext, None::<&str>);
                    if let Ok(phone) = Url::parse(&format!("{configured}/phone")) {
                        let _ = webview.navigate(phone);
                    }
                }
                NavigationDecision::Deny => {
                    let _ = navigate_to_shell(app, "settings");
                }
            }
        })
        .invoke_handler(tauri::generate_handler![
            get_settings,
            save_settings,
            reset_settings,
            check_connection,
            open_cloud_phone,
            return_to_shell,
            detect_bluebox_cli,
            check_cli_cloud_status,
            notify_call_event,
            take_pending_deep_link,
            open_external_url,
        ])
        .run(tauri::generate_context!())
        .expect("error while running Bluebox Desktop");
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn navigation_policy_enforces_origin_and_deep_link_safety() {
        let server = "https://app.blueboxphone.com";

        assert_eq!(
            decide_navigation(&Url::parse("https://app.blueboxphone.com/phone").unwrap(), server),
            NavigationDecision::AllowInApp
        );
        assert_eq!(
            decide_navigation(&Url::parse("tauri://localhost/index.html").unwrap(), server),
            NavigationDecision::AllowInApp
        );
        assert_eq!(
            decide_navigation(&Url::parse("http://tauri.localhost/").unwrap(), server),
            NavigationDecision::AllowInApp
        );
        assert_eq!(
            decide_navigation(
                &Url::parse("blueboxphone://new-call?to=+14155550199").unwrap(),
                server
            ),
            NavigationDecision::HandleDeepLink(
                "blueboxphone://new-call?to=+14155550199".to_string()
            )
        );
        assert_eq!(
            decide_navigation(&Url::parse("https://docs.blueboxphone.com/").unwrap(), server),
            NavigationDecision::OpenExternal("https://docs.blueboxphone.com/".to_string())
        );
        assert_eq!(
            decide_navigation(&Url::parse("file:///etc/passwd").unwrap(), server),
            NavigationDecision::Deny
        );
        assert_eq!(
            decide_navigation(&Url::parse("javascript:alert(1)").unwrap(), server),
            NavigationDecision::Deny
        );
    }
}
