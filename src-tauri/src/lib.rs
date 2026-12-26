mod mouse;
mod settings;
mod win_cursor;
mod window_tracker;

use settings::{
    load_settings_file, sanitize_settings, save_settings_file, set_startup_enabled, AppSettings,
};
use std::sync::{Arc, Mutex};
use tauri::menu::{MenuBuilder, MenuItemBuilder, PredefinedMenuItem};
use tauri::tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent};
#[cfg(not(target_os = "macos"))]
use tauri::{LogicalPosition, LogicalSize, PhysicalPosition, PhysicalSize};
use tauri::{AppHandle, Emitter, Manager, State, WebviewWindow, WindowEvent};
use tauri_plugin_global_shortcut::{GlobalShortcutExt, ShortcutState};

#[derive(Clone)]
pub struct SharedState {
    settings: Arc<Mutex<AppSettings>>,
    last_pet_mode: Arc<Mutex<String>>,
}

fn should_force_overlay_ignore(settings: &AppSettings) -> bool {
    settings.companion_mode != "wander"
        || settings.wander_tool != "glove"
        || settings.cursor_mode == "normal"
}

fn set_overlay_ignores_mouse(overlay: &WebviewWindow, ignores: bool) {
    #[cfg(target_os = "macos")]
    {
        mouse::set_macos_overlay_ignores_mouse(overlay, ignores);
    }
    #[cfg(not(target_os = "macos"))]
    {
        let _ = overlay.set_ignore_cursor_events(ignores);
    }
}

fn apply_overlay_visibility(app: &AppHandle, settings: &AppSettings) {
    if let Some(overlay) = app.get_webview_window("overlay") {
        if settings.cursor_mode == "normal" {
            set_overlay_ignores_mouse(&overlay, true);
            let _ = overlay.hide();
        } else {
            #[cfg(target_os = "macos")]
            {
                mouse::configure_macos_overlay_window(&overlay);
            }
            #[cfg(not(target_os = "macos"))]
            {
                let _ = overlay.show();
                let _ = overlay.set_ignore_cursor_events(true);
                let _ = overlay.set_always_on_top(true);
            }
            if should_force_overlay_ignore(settings) {
                set_overlay_ignores_mouse(&overlay, true);
            }
        }
    }
}

fn show_settings_window(app: &AppHandle) {
    if let Some(win) = app.get_webview_window("settings") {
        let _ = win.show();
        let _ = win.unminimize();
        let _ = win.set_focus();
    }
}

fn resolve_native_pointer_mode(settings: &AppSettings) -> &str {
    if settings.companion_mode == "wander" {
        if settings.wander_tool == "toy" {
            if settings.pointer_mode == "ball" || settings.pointer_mode == "bone" {
                settings.pointer_mode.as_str()
            } else {
                "bone"
            }
        } else {
            "system"
        }
    } else {
        settings.pointer_mode.as_str()
    }
}

fn sync_native_cursor(settings: &AppSettings) {
    let pointer_mode = resolve_native_pointer_mode(settings);
    let toy_color = if pointer_mode == "ball" {
        &settings.ball_color
    } else {
        &settings.bone_color
    };
    win_cursor::sync_windows_cursor(
        &settings.cursor_mode,
        pointer_mode,
        toy_color,
        settings.toy_size as f64,
    );
}

fn switch_cursor_mode(app: &AppHandle, state: &SharedState, new_mode: &str) {
    let updated = {
        let mut s = state.settings.lock().unwrap();
        if new_mode != "normal" {
            *state.last_pet_mode.lock().unwrap() = new_mode.to_string();
        }
        s.cursor_mode = new_mode.to_string();
        s.clone()
    };
    let _ = save_settings_file(app, &updated);
    apply_overlay_visibility(app, &updated);
    sync_native_cursor(&updated);
    let _ = app.emit("settings-updated", &updated);
}

fn toggle_pet_cursor(app: &AppHandle, state: &SharedState) {
    let target_mode = {
        let s = state.settings.lock().unwrap();
        if s.cursor_mode == "normal" {
            state.last_pet_mode.lock().unwrap().clone()
        } else {
            "normal".to_string()
        }
    };
    switch_cursor_mode(app, state, &target_mode);
}

#[tauri::command]
fn load_settings(app: AppHandle, state: State<SharedState>) -> AppSettings {
    let loaded = load_settings_file(&app);
    *state.settings.lock().unwrap() = loaded.clone();
    if loaded.cursor_mode != "normal" {
        *state.last_pet_mode.lock().unwrap() = loaded.cursor_mode.clone();
    }
    loaded
}

#[tauri::command]
fn save_settings(
    app: AppHandle,
    state: State<SharedState>,
    mut settings: AppSettings,
) -> Result<(), String> {
    sanitize_settings(&mut settings);
    let prev_startup = {
        let mut guard = state.settings.lock().unwrap();
        let prev = guard.run_at_startup;
        if settings.cursor_mode != "normal" {
            *state.last_pet_mode.lock().unwrap() = settings.cursor_mode.clone();
        }
        *guard = settings.clone();
        prev
    };

    save_settings_file(&app, &settings)?;
    if prev_startup != settings.run_at_startup {
        set_startup_enabled(settings.run_at_startup);
    }
    apply_overlay_visibility(&app, &settings);
    if should_force_overlay_ignore(&settings) {
        if let Some(overlay) = app.get_webview_window("overlay") {
            set_overlay_ignores_mouse(&overlay, true);
        }
    }
    sync_native_cursor(&settings);
    let _ = app.emit("settings-updated", &settings);
    Ok(())
}

#[tauri::command]
fn set_overlay_interactive(
    app: AppHandle,
    state: State<SharedState>,
    interactive: bool,
) {
    let force_ignore = {
        let s = state.settings.lock().unwrap();
        should_force_overlay_ignore(&s)
    };
    let ignores = if force_ignore { true } else { !interactive };
    if let Some(overlay) = app.get_webview_window("overlay") {
        set_overlay_ignores_mouse(&overlay, ignores);
    }
}

#[tauri::command]
fn open_settings_window(app: AppHandle) {
    show_settings_window(&app);
}

#[tauri::command]
fn is_native_toy_cursor_supported() -> bool {
    cfg!(windows)
}

#[tauri::command]
fn restore_system_cursor() {
    win_cursor::restore_system_cursors();
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let prev_hook = std::panic::take_hook();
    std::panic::set_hook(Box::new(move |info| {
        win_cursor::restore_system_cursors();
        prev_hook(info);
    }));

    let app = tauri::Builder::default()
        .plugin(
            tauri_plugin_global_shortcut::Builder::new()
                .with_handler(|app, _shortcut, event| {
                    if event.state == ShortcutState::Pressed {
                        let state = app.state::<SharedState>();
                        toggle_pet_cursor(app, &state);
                    }
                })
                .build(),
        )
        .invoke_handler(tauri::generate_handler![
            load_settings,
            save_settings,
            open_settings_window,
            is_native_toy_cursor_supported,
            restore_system_cursor,
            set_overlay_interactive
        ])
        .setup(|app| {
            #[cfg(target_os = "macos")]
            app.set_activation_policy(tauri::ActivationPolicy::Accessory);

            let handle = app.handle();
            let initial = load_settings_file(handle);
            let last_pet = if initial.cursor_mode == "normal" {
                "illustrated".to_string()
            } else {
                initial.cursor_mode.clone()
            };
            if initial.run_at_startup {
                set_startup_enabled(true);
            }

            let shared = SharedState {
                settings: Arc::new(Mutex::new(initial.clone())),
                last_pet_mode: Arc::new(Mutex::new(last_pet)),
            };
            app.manage(shared.clone());
            sync_native_cursor(&initial);

            // Position & configure full-screen transparent click-through overlay
            if let Some(overlay) = app.get_webview_window("overlay") {
                #[cfg(target_os = "macos")]
                {
                    let main_bounds = mouse::main_display_bounds();
                    mouse::set_macos_overlay_frame(&overlay, main_bounds);
                    apply_overlay_visibility(handle, &initial);

                    // Re-assert overlay window config once after initial tao WindowMessage queue settles
                    let app_handle = handle.clone();
                    std::thread::spawn(move || {
                        std::thread::sleep(std::time::Duration::from_millis(150));
                        let app_for_main = app_handle.clone();
                        if let Err(e) = app_handle.run_on_main_thread(move || {
                            if let Some(ov) = app_for_main.get_webview_window("overlay") {
                                if ov.is_visible().unwrap_or(false) {
                                    mouse::configure_macos_overlay_window(&ov);
                                }
                            }
                        }) {
                            eprintln!(
                                "[pom-cursor] startup re-assert run_on_main_thread failed: {e}"
                            );
                        }
                    });
                }
                #[cfg(not(target_os = "macos"))]
                {
                    let bounds = mouse::desktop_bounds();
                    if bounds.is_logical {
                        let _ = overlay.set_position(LogicalPosition::new(bounds.x, bounds.y));
                        let _ = overlay.set_size(LogicalSize::new(bounds.width, bounds.height));
                    } else {
                        let _ = overlay.set_position(PhysicalPosition::new(
                            bounds.x as i32,
                            bounds.y as i32,
                        ));
                        let _ = overlay.set_size(PhysicalSize::new(
                            bounds.width as u32,
                            bounds.height as u32,
                        ));
                    }
                    let _ = overlay.set_ignore_cursor_events(true);
                    let _ = overlay.set_always_on_top(true);
                    apply_overlay_visibility(handle, &initial);
                }
            }

            // System Tray icon & menu
            let item_open = MenuItemBuilder::with_id("open", "Mở Cài đặt / Open Settings")
                .build(app)?;
            let sep1 = PredefinedMenuItem::separator(app)?;
            let item_illustrated =
                MenuItemBuilder::with_id("mode_illustrated", "Cún 2D / 2D Pup")
                    .build(app)?;
            let item_smooth3d =
                MenuItemBuilder::with_id("mode_smooth3d", "Cún 3D / 3D Pup")
                    .build(app)?;
            let item_normal =
                MenuItemBuilder::with_id("mode_normal", "Chuột thường / Standard")
                    .build(app)?;
            let item_restore_cursor = MenuItemBuilder::with_id(
                "restore_cursor",
                "Khôi phục chuột gốc / Restore Cursor",
            )
            .build(app)?;
            let sep2 = PredefinedMenuItem::separator(app)?;
            let item_quit = MenuItemBuilder::with_id("quit", "Thoát / Quit").build(app)?;

            let menu = MenuBuilder::new(app)
                .items(&[
                    &item_open,
                    &sep1,
                    &item_smooth3d,
                    &item_illustrated,
                    &item_normal,
                    &item_restore_cursor,
                    &sep2,
                    &item_quit,
                ])
                .build()?;

            let tray_img = tauri::image::Image::from_bytes(include_bytes!("../icons/tray.png"))?;
            let _tray = TrayIconBuilder::with_id("pom-tray")
                .icon(tray_img)
                .tooltip("Pom Cursor")
                .menu(&menu)
                .show_menu_on_left_click(false)
                .on_menu_event(|app, event| {
                    let state = app.state::<SharedState>();
                    match event.id().as_ref() {
                        "open" => show_settings_window(app),
                        "mode_smooth3d" => switch_cursor_mode(app, &state, "smooth3d"),
                        "mode_illustrated" => switch_cursor_mode(app, &state, "illustrated"),
                        "mode_normal" => switch_cursor_mode(app, &state, "normal"),
                        "restore_cursor" => win_cursor::restore_system_cursors(),
                        "quit" => {
                            win_cursor::restore_system_cursors();
                            app.exit(0);
                        }
                        _ => {}
                    }
                })
                .on_tray_icon_event(|tray, event| {
                    if let TrayIconEvent::Click {
                        button: MouseButton::Left,
                        button_state: MouseButtonState::Up,
                        ..
                    } = event
                    {
                        show_settings_window(tray.app_handle());
                    }
                })
                .build(app)?;

            // Global Hotkey: CommandOrControl+Shift+P
            let _ = app
                .global_shortcut()
                .register("CommandOrControl+Shift+P");

            // Start 60Hz global mouse poller (+ Windows wheel hook)
            mouse::start_mouse_poller(handle.clone());
            // Start 15Hz foreground window tracker for wander perch mode
            window_tracker::start_window_tracker(handle.clone(), shared);

            #[cfg(target_os = "macos")]
            show_settings_window(handle);

            Ok(())
        })
        .on_window_event(|window, event| {
            if window.label() == "settings" {
                if let WindowEvent::CloseRequested { api, .. } = event {
                    api.prevent_close();
                    let _ = window.hide();
                }
            }
        })
        .build(tauri::generate_context!())
        .expect("error while building Pom Cursor");

    app.run(|_app_handle, event| {
        if matches!(
            event,
            tauri::RunEvent::Exit | tauri::RunEvent::ExitRequested { .. }
        ) {
            win_cursor::restore_system_cursors();
        }
    });
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn resolve_native_pointer_mode_respects_companion_mode_and_wander_tool() {
        let mut s = AppSettings::default();
        assert_eq!(resolve_native_pointer_mode(&s), "bone");

        s.pointer_mode = "ball".to_string();
        assert_eq!(resolve_native_pointer_mode(&s), "ball");

        s.pointer_mode = "system".to_string();
        assert_eq!(resolve_native_pointer_mode(&s), "system");

        s.companion_mode = "wander".to_string();
        s.wander_tool = "normal".to_string();
        s.pointer_mode = "ball".to_string();
        assert_eq!(resolve_native_pointer_mode(&s), "system");

        s.wander_tool = "glove".to_string();
        assert_eq!(resolve_native_pointer_mode(&s), "system");

        s.wander_tool = "toy".to_string();
        assert_eq!(resolve_native_pointer_mode(&s), "ball");

        s.pointer_mode = "bone".to_string();
        assert_eq!(resolve_native_pointer_mode(&s), "bone");

        s.pointer_mode = "system".to_string();
        assert_eq!(resolve_native_pointer_mode(&s), "bone");

        s.pointer_mode = "pet".to_string();
        assert_eq!(resolve_native_pointer_mode(&s), "bone");
    }
}
