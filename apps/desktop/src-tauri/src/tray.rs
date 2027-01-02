use tauri::{
    menu::{Menu, MenuItem, PredefinedMenuItem},
    tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent},
    AppHandle, Runtime,
};

use crate::{
    focus_main_window, handle_tray_check_connection, navigate_to_phone, navigate_to_shell,
};

pub const TRAY_ID: &str = "bluebox-tray";
pub const MENU_OPEN_BLUEBOX: &str = "open-bluebox";
pub const MENU_NEW_CALL: &str = "new-call";
pub const MENU_CHECK_CONNECTION: &str = "check-connection";
pub const MENU_SETTINGS: &str = "settings-cli";
pub const MENU_QUIT: &str = "quit";

pub fn setup_tray<R: Runtime>(app: &AppHandle<R>) -> tauri::Result<()> {
    let open_item = MenuItem::with_id(app, MENU_OPEN_BLUEBOX, "Open Bluebox", true, None::<&str>)?;
    let new_call_item = MenuItem::with_id(app, MENU_NEW_CALL, "New Call", true, None::<&str>)?;
    let check_item = MenuItem::with_id(
        app,
        MENU_CHECK_CONNECTION,
        "Check Connection",
        true,
        None::<&str>,
    )?;
    let sep1 = PredefinedMenuItem::separator(app)?;
    let settings_item = MenuItem::with_id(
        app,
        MENU_SETTINGS,
        "Settings & CLI",
        true,
        None::<&str>,
    )?;
    let sep2 = PredefinedMenuItem::separator(app)?;
    let quit_item = MenuItem::with_id(app, MENU_QUIT, "Quit", true, None::<&str>)?;

    let menu = Menu::with_items(
        app,
        &[
            &open_item,
            &new_call_item,
            &check_item,
            &sep1,
            &settings_item,
            &sep2,
            &quit_item,
        ],
    )?;

    let mut builder = TrayIconBuilder::with_id(TRAY_ID)
        .menu(&menu)
        .tooltip("Bluebox Cloud Phone")
        .show_menu_on_left_click(false)
        .on_menu_event(|app, event| match event.id().as_ref() {
            MENU_OPEN_BLUEBOX => {
                focus_main_window(app);
                let app_handle = app.clone();
                tauri::async_runtime::spawn(async move {
                    let _ = navigate_to_phone(&app_handle, None).await;
                });
            }
            MENU_NEW_CALL => {
                focus_main_window(app);
                let app_handle = app.clone();
                tauri::async_runtime::spawn(async move {
                    let _ = navigate_to_phone(&app_handle, Some("action=new-call")).await;
                });
            }
            MENU_CHECK_CONNECTION => {
                let app_handle = app.clone();
                tauri::async_runtime::spawn(async move {
                    handle_tray_check_connection(&app_handle).await;
                });
            }
            MENU_SETTINGS => {
                focus_main_window(app);
                let _ = navigate_to_shell(app, "settings");
            }
            MENU_QUIT => {
                app.exit(0);
            }
            _ => {}
        })
        .on_tray_icon_event(|tray, event| {
            if let TrayIconEvent::Click {
                button: MouseButton::Left,
                button_state: MouseButtonState::Up,
                ..
            } = event
            {
                focus_main_window(tray.app_handle());
            }
        });

    if let Some(icon) = app.default_window_icon().cloned() {
        builder = builder.icon(icon);
    }

    builder.build(app)?;
    Ok(())
}
