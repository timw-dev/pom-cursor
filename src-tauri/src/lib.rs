mod mouse;
mod pet_store;
mod settings;
mod win_cursor;
mod window_tracker;

use serde::Serialize;
use settings::{
    load_settings_file, sanitize_settings, save_settings_file, set_startup_enabled, AppSettings,
};
use std::sync::{Arc, Mutex};
use tauri::menu::{MenuBuilder, MenuItemBuilder, PredefinedMenuItem};
use tauri::tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent};
#[cfg(not(target_os = "macos"))]
use tauri::{LogicalPosition, LogicalSize, PhysicalPosition, PhysicalSize};
use tauri::{AppHandle, Emitter, Manager, State, WebviewWindow, WindowEvent};
use tauri_plugin_global_shortcut::{GlobalShortcutExt, Shortcut, ShortcutState};

const HOTKEY_TOGGLE_PET: &str = "CommandOrControl+Shift+P";
const HOTKEY_TOGGLE_MODE: &str = "CommandOrControl+Shift+M";
const HOTKEY_CYCLE_TOOL: &str = "CommandOrControl+Shift+T";
const HOTKEY_CALL_PET: &str = "CommandOrControl+Shift+C";
const HOTKEY_OPEN_SETTINGS: &str = "CommandOrControl+Shift+O";

#[derive(Clone, Serialize)]
struct CallPetPayload {
    x: f64,
    y: f64,
}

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
    let expected_visible = settings.cursor_mode != "normal";
    mouse::set_overlay_expected_visible(expected_visible);
    if let Some(overlay) = app.get_webview_window("overlay") {
        if !expected_visible {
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
                #[cfg(windows)]
                mouse::ensure_windows_overlay_topmost(&overlay);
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
        #[cfg(target_os = "macos")]
        mouse::activate_macos_app_for_window(&win);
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

fn emit_settings_updated(app: &AppHandle, settings: &AppSettings) {
    let _ = app.emit_to("settings", "settings-updated", settings);
    let _ = app.emit_to("overlay", "settings-updated", settings);
}

fn next_wander_tool(current: &str) -> &'static str {
    match current {
        "normal" => "toy",
        "toy" => "glove",
        _ => "normal",
    }
}

fn apply_toggle_companion_mode(s: &mut AppSettings, last_pet_mode: &mut String) {
    s.companion_mode = if s.companion_mode == "wander" {
        "cursor".to_string()
    } else {
        "wander".to_string()
    };
    if s.cursor_mode == "normal" {
        s.cursor_mode = "illustrated".to_string();
        *last_pet_mode = "illustrated".to_string();
    }
}

fn apply_cycle_wander_tool(s: &mut AppSettings, last_pet_mode: &mut String) {
    s.companion_mode = "wander".to_string();
    if s.cursor_mode == "normal" {
        s.cursor_mode = "illustrated".to_string();
        *last_pet_mode = "illustrated".to_string();
    }
    s.wander_tool = next_wander_tool(&s.wander_tool).to_string();
}

fn matches_hotkey(shortcut: &Shortcut, spec: &str) -> bool {
    spec.parse::<Shortcut>()
        .map(|parsed| *shortcut == parsed)
        .unwrap_or(false)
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
    emit_settings_updated(app, &updated);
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

fn toggle_companion_mode(app: &AppHandle) {
    let state = app.state::<SharedState>();
    let updated = {
        let mut s = state.settings.lock().unwrap();
        let mut last_pet = state.last_pet_mode.lock().unwrap();
        apply_toggle_companion_mode(&mut s, &mut last_pet);
        s.clone()
    };
    let _ = save_settings_file(app, &updated);
    apply_overlay_visibility(app, &updated);
    if should_force_overlay_ignore(&updated) {
        if let Some(overlay) = app.get_webview_window("overlay") {
            set_overlay_ignores_mouse(&overlay, true);
        }
    }
    sync_native_cursor(&updated);
    emit_settings_updated(app, &updated);
}

fn cycle_wander_tool(app: &AppHandle) {
    let state = app.state::<SharedState>();
    let updated = {
        let mut s = state.settings.lock().unwrap();
        let mut last_pet = state.last_pet_mode.lock().unwrap();
        apply_cycle_wander_tool(&mut s, &mut last_pet);
        s.clone()
    };
    let _ = save_settings_file(app, &updated);
    apply_overlay_visibility(app, &updated);
    if should_force_overlay_ignore(&updated) {
        if let Some(overlay) = app.get_webview_window("overlay") {
            set_overlay_ignores_mouse(&overlay, true);
        }
    }
    sync_native_cursor(&updated);
    emit_settings_updated(app, &updated);
    let _ = app.emit_to("overlay", "wander-tool-toast", updated.wander_tool.as_str());
}

fn call_pet_to_cursor(app: &AppHandle) {
    let state = app.state::<SharedState>();
    let mut woke_from_normal = false;
    let updated = {
        let mut s = state.settings.lock().unwrap();
        if s.cursor_mode == "normal" {
            s.cursor_mode = "illustrated".to_string();
            *state.last_pet_mode.lock().unwrap() = "illustrated".to_string();
            woke_from_normal = true;
        }
        s.clone()
    };

    if woke_from_normal {
        let _ = save_settings_file(app, &updated);
        apply_overlay_visibility(app, &updated);
        sync_native_cursor(&updated);
        emit_settings_updated(app, &updated);
    } else if let Some(overlay) = app.get_webview_window("overlay") {
        if !overlay.is_visible().unwrap_or(false) {
            apply_overlay_visibility(app, &updated);
        } else {
            #[cfg(windows)]
            mouse::ensure_windows_overlay_topmost(&overlay);
        }
    }

    mouse::wake_mouse_poller();

    let (x, y) = mouse::current_cursor_local(app).unwrap_or_else(|| {
        let b = mouse::desktop_bounds();
        (b.width * 0.5, b.height * 0.5)
    });
    let _ = app.emit_to("overlay", "call-pet", CallPetPayload { x, y });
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
    let _ = app.emit_to("overlay", "settings-updated", &settings);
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
fn toggle_companion_mode_cmd(app: AppHandle) {
    toggle_companion_mode(&app);
}

#[tauri::command]
fn cycle_wander_tool_cmd(app: AppHandle) {
    cycle_wander_tool(&app);
}

#[tauri::command]
fn toggle_pet_cursor_cmd(app: AppHandle, state: State<SharedState>) {
    toggle_pet_cursor(&app, &state);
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
                .with_handler(|app, shortcut, event| {
                    if event.state != ShortcutState::Pressed {
                        return;
                    }
                    if matches_hotkey(shortcut, HOTKEY_TOGGLE_PET) {
                        let state = app.state::<SharedState>();
                        toggle_pet_cursor(app, &state);
                    } else if matches_hotkey(shortcut, HOTKEY_TOGGLE_MODE) {
                        toggle_companion_mode(app);
                    } else if matches_hotkey(shortcut, HOTKEY_CYCLE_TOOL) {
                        cycle_wander_tool(app);
                    } else if matches_hotkey(shortcut, HOTKEY_CALL_PET) {
                        call_pet_to_cursor(app);
                    } else if matches_hotkey(shortcut, HOTKEY_OPEN_SETTINGS) {
                        show_settings_window(app);
                    }
                })
                .build(),
        )
        .invoke_handler(tauri::generate_handler![
            load_settings,
            save_settings,
            open_settings_window,
            toggle_companion_mode_cmd,
            cycle_wander_tool_cmd,
            toggle_pet_cursor_cmd,
            is_native_toy_cursor_supported,
            restore_system_cursor,
            set_overlay_interactive,
            pet_store::list_pet_packs,
            pet_store::create_pet_pack,
            pet_store::delete_pet_pack,
            pet_store::load_pet_pack_assets,
            pet_store::save_pet_sprite_file,
            pet_store::delete_pet_sprite_file,
            pet_store::save_pet_sound_file,
            pet_store::delete_pet_sound_file,
            pet_store::reset_pet_pack_overrides,
            pet_store::export_pet_pack_bytes,
            pet_store::import_pet_pack_bytes,
            pet_store::open_pet_pack_dir,
            pet_store::rename_pet_pack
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
            #[cfg(target_os = "macos")]
            let open_label = "Cài đặt / Settings (⌘⇧O)";
            #[cfg(not(target_os = "macos"))]
            let open_label = "Cài đặt / Settings (Ctrl+Shift+O)";
            let item_open = MenuItemBuilder::with_id("open", open_label).build(app)?;
            let sep1 = PredefinedMenuItem::separator(app)?;
            let item_illustrated =
                MenuItemBuilder::with_id("mode_illustrated", "Cún 2D").build(app)?;
            let item_smooth3d =
                MenuItemBuilder::with_id("mode_smooth3d", "Cún 3D").build(app)?;
            let item_normal =
                MenuItemBuilder::with_id("mode_normal", "Chuột mặc định").build(app)?;
            let sep_wander = PredefinedMenuItem::separator(app)?;
            let item_mode_wander = MenuItemBuilder::with_id(
                "mode_wander",
                "Tự chơi trên màn / Desktop Wander",
            )
            .build(app)?;
            let item_tool_cycle = MenuItemBuilder::with_id(
                "tool_cycle",
                "Đổi dụng cụ (Né / Đồ chơi / Găng tay)",
            )
            .build(app)?;
            let item_call_pet =
                MenuItemBuilder::with_id("call_pet", "Gọi cún lại đây / Call Pet")
                    .build(app)?;
            let sep2 = PredefinedMenuItem::separator(app)?;
            let item_restore_cursor = MenuItemBuilder::with_id(
                "restore_cursor",
                "Khôi phục chuột gốc / Restore Cursor",
            )
            .build(app)?;
            let item_quit = MenuItemBuilder::with_id("quit", "Thoát / Quit").build(app)?;

            let menu = MenuBuilder::new(app)
                .items(&[
                    &item_open,
                    &sep1,
                    &item_illustrated,
                    &item_smooth3d,
                    &item_normal,
                    &sep_wander,
                    &item_mode_wander,
                    &item_tool_cycle,
                    &item_call_pet,
                    &sep2,
                    &item_restore_cursor,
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
                        "open" | "settings" => show_settings_window(app),
                        "mode_smooth3d" | "smooth3d" => {
                            switch_cursor_mode(app, &state, "smooth3d")
                        }
                        "mode_illustrated" | "illustrated" => {
                            switch_cursor_mode(app, &state, "illustrated")
                        }
                        "mode_normal" | "normal" => switch_cursor_mode(app, &state, "normal"),
                        "mode_wander" => toggle_companion_mode(app),
                        "tool_cycle" => cycle_wander_tool(app),
                        "call_pet" => call_pet_to_cursor(app),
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

            // Global Hotkeys (warn instead of panicking if another app owns a secondary combo)
            for spec in [
                HOTKEY_TOGGLE_PET,
                HOTKEY_TOGGLE_MODE,
                HOTKEY_CYCLE_TOOL,
                HOTKEY_CALL_PET,
                HOTKEY_OPEN_SETTINGS,
            ] {
                if let Err(e) = app.global_shortcut().register(spec) {
                    eprintln!("[pom-cursor] Failed to register global hotkey {spec}: {e}");
                }
            }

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

    app.run(|app_handle, event| {
        let _ = &app_handle;
        match event {
            tauri::RunEvent::Exit | tauri::RunEvent::ExitRequested { .. } => {
                win_cursor::restore_system_cursors();
            }
            #[cfg(target_os = "macos")]
            tauri::RunEvent::Reopen { .. } => {
                show_settings_window(app_handle);
            }
            _ => {}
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

    #[test]
    fn toggle_companion_mode_switches_cursor_and_wander_and_activates_illustrated() {
        let mut s = AppSettings {
            companion_mode: "cursor".to_string(),
            cursor_mode: "normal".to_string(),
            wander_tool: "glove".to_string(),
            ..Default::default()
        };
        let mut last_pet = "smooth3d".to_string();

        apply_toggle_companion_mode(&mut s, &mut last_pet);
        assert_eq!(s.companion_mode, "wander");
        assert_eq!(s.cursor_mode, "illustrated");
        assert_eq!(last_pet, "illustrated");
        assert!(!should_force_overlay_ignore(&s));

        apply_toggle_companion_mode(&mut s, &mut last_pet);
        assert_eq!(s.companion_mode, "cursor");
        assert_eq!(s.cursor_mode, "illustrated");
        // Leaving wander/glove forces overlay mouse ignore back to true
        assert!(should_force_overlay_ignore(&s));
    }

    #[test]
    fn cycle_wander_tool_activates_wander_and_cycles_in_order() {
        let mut s = AppSettings {
            companion_mode: "cursor".to_string(),
            cursor_mode: "normal".to_string(),
            wander_tool: "normal".to_string(),
            ..Default::default()
        };
        let mut last_pet = "illustrated".to_string();

        apply_cycle_wander_tool(&mut s, &mut last_pet);
        assert_eq!(s.companion_mode, "wander");
        assert_eq!(s.cursor_mode, "illustrated");
        assert_eq!(s.wander_tool, "toy");

        apply_cycle_wander_tool(&mut s, &mut last_pet);
        assert_eq!(s.wander_tool, "glove");

        apply_cycle_wander_tool(&mut s, &mut last_pet);
        assert_eq!(s.wander_tool, "normal");
        assert!(should_force_overlay_ignore(&s));
    }

    #[test]
    fn hotkey_matching_distinguishes_all_registered_shortcuts() {
        let p = HOTKEY_TOGGLE_PET.parse::<Shortcut>().unwrap();
        let m = HOTKEY_TOGGLE_MODE.parse::<Shortcut>().unwrap();
        let t = HOTKEY_CYCLE_TOOL.parse::<Shortcut>().unwrap();
        let c = HOTKEY_CALL_PET.parse::<Shortcut>().unwrap();
        let o = HOTKEY_OPEN_SETTINGS.parse::<Shortcut>().unwrap();

        assert!(matches_hotkey(&p, HOTKEY_TOGGLE_PET));
        assert!(!matches_hotkey(&p, HOTKEY_TOGGLE_MODE));
        assert!(matches_hotkey(&m, HOTKEY_TOGGLE_MODE));
        assert!(matches_hotkey(&t, HOTKEY_CYCLE_TOOL));
        assert!(matches_hotkey(&c, HOTKEY_CALL_PET));
        assert!(matches_hotkey(&o, HOTKEY_OPEN_SETTINGS));
    }
}
