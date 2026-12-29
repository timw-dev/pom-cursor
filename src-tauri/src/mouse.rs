use serde::Serialize;
use std::thread;
use std::time::{Duration, Instant};
use tauri::{AppHandle, Emitter, Manager};

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct MouseStatePayload {
    pub x: f64,
    pub y: f64,
    pub left: bool,
    pub right: bool,
    pub middle: bool,
    pub wheel_delta: i32,
    pub double_click: bool,
    pub display_id: u32,
    #[serde(rename = "floorInset")]
    pub floor_inset: f64,
}

#[derive(Debug, Clone, Copy)]
#[allow(dead_code)]
pub struct DesktopBounds {
    pub x: f64,
    pub y: f64,
    pub width: f64,
    pub height: f64,
    pub is_logical: bool,
}

#[cfg(target_os = "macos")]
mod platform {
    use super::DesktopBounds;
    use std::ffi::{c_char, c_void};
    use std::sync::OnceLock;
    use std::time::{Duration, Instant};
    use tauri::{AppHandle, Manager, WebviewWindow};

    #[repr(C)]
    #[derive(Debug, Copy, Clone)]
    pub struct CGPoint {
        pub x: f64,
        pub y: f64,
    }

    #[repr(C)]
    #[derive(Debug, Copy, Clone)]
    pub struct CGSize {
        pub width: f64,
        pub height: f64,
    }

    #[repr(C)]
    #[derive(Debug, Copy, Clone)]
    pub struct CGRect {
        pub origin: CGPoint,
        pub size: CGSize,
    }

    #[link(name = "ApplicationServices", kind = "framework")]
    extern "C" {
        fn CGEventCreate(source: *const c_void) -> *const c_void;
        fn CGEventGetLocation(event: *const c_void) -> CGPoint;
        fn CGEventSourceButtonState(state_id: u32, button: u32) -> bool;
        fn CGMainDisplayID() -> u32;
        fn CGDisplayBounds(display: u32) -> CGRect;
        fn CGGetActiveDisplayList(
            max_displays: u32,
            active_displays: *mut u32,
            display_count: *mut u32,
        ) -> i32;
        fn CFRelease(cf: *const c_void);
    }

    #[link(name = "objc")]
    extern "C" {
        fn objc_getClass(name: *const c_char) -> *mut c_void;
        fn objc_allocateClassPair(
            superclass: *const c_void,
            name: *const c_char,
            extra_bytes: usize,
        ) -> *mut c_void;
        fn objc_registerClassPair(cls: *mut c_void);
        fn class_addMethod(
            cls: *mut c_void,
            name: *mut c_void,
            imp: *const c_void,
            types: *const c_char,
        ) -> bool;
        fn class_getInstanceSize(cls: *const c_void) -> usize;
        fn object_getClass(obj: *const c_void) -> *mut c_void;
        fn object_setClass(obj: *mut c_void, cls: *mut c_void) -> *mut c_void;
        fn sel_registerName(name: *const c_char) -> *mut c_void;
        fn objc_msgSend();
    }

    extern "C" {
        fn pthread_main_np() -> i32;
    }

    extern "C" fn panel_return_no(_this: *mut c_void, _cmd: *mut c_void) -> bool {
        false
    }

    static OVERLAY_PANEL_CLASS: OnceLock<usize> = OnceLock::new();

    unsafe fn overlay_panel_class() -> Option<*mut c_void> {
        let addr = *OVERLAY_PANEL_CLASS.get_or_init(|| {
            let nswindow_cls = objc_getClass(b"NSWindow\0".as_ptr().cast());
            let nspanel_cls = objc_getClass(b"NSPanel\0".as_ptr().cast());
            if nswindow_cls.is_null() || nspanel_cls.is_null() {
                eprintln!("[pom-cursor] Failed to look up NSWindow/NSPanel classes");
                return 0;
            }
            // NSPanel must match NSWindow's exact instance size (0 extra ivars)
            // so switching a TaoWindow instance's isa via object_setClass preserves
            // both AppKit state and TaoWindow's trailing WindowState ivar.
            let win_size = class_getInstanceSize(nswindow_cls);
            let panel_size = class_getInstanceSize(nspanel_cls);
            if win_size != panel_size {
                eprintln!(
                    "[pom-cursor] Refusing NSPanel isa switch: NSWindow size ({win_size}) != NSPanel size ({panel_size})"
                );
                return 0;
            }

            let existing = objc_getClass(b"PomOverlayPanel\0".as_ptr().cast());
            if !existing.is_null() {
                return existing as usize;
            }

            let cls = objc_allocateClassPair(
                nspanel_cls,
                b"PomOverlayPanel\0".as_ptr().cast(),
                0,
            );
            if cls.is_null() {
                eprintln!("[pom-cursor] objc_allocateClassPair(PomOverlayPanel) returned null");
                return 0;
            }

            let sel_key = sel_registerName(b"canBecomeKeyWindow\0".as_ptr().cast());
            let sel_main = sel_registerName(b"canBecomeMainWindow\0".as_ptr().cast());
            let bool_encoding = b"B@:\0".as_ptr().cast();
            let _ = class_addMethod(cls, sel_key, panel_return_no as *const c_void, bool_encoding);
            let _ = class_addMethod(cls, sel_main, panel_return_no as *const c_void, bool_encoding);
            objc_registerClassPair(cls);
            cls as usize
        });

        if addr == 0 {
            None
        } else {
            Some(addr as *mut c_void)
        }
    }

    unsafe fn promote_to_overlay_panel(ns_win: *mut c_void) -> bool {
        let Some(panel_cls) = overlay_panel_class() else {
            return false;
        };
        let current_cls = object_getClass(ns_win);
        if current_cls == panel_cls {
            return true;
        }
        let panel_size = class_getInstanceSize(panel_cls);
        let current_size = class_getInstanceSize(current_cls);
        if panel_size > current_size {
            eprintln!(
                "[pom-cursor] Refusing NSPanel isa switch: panel size ({panel_size}) > instance class size ({current_size})"
            );
            return false;
        }
        object_setClass(ns_win, panel_cls);
        true
    }

    unsafe fn ns_window_ptr(window: &WebviewWindow) -> Option<*mut c_void> {
        match window.ns_window() {
            Ok(ptr) if !ptr.is_null() => Some(ptr),
            Ok(_) => {
                eprintln!("[pom-cursor] ns_window() returned null");
                None
            }
            Err(e) => {
                eprintln!("[pom-cursor] ns_window() failed: {e}");
                None
            }
        }
    }

    unsafe fn apply_ns_window_overlay_config(window: &WebviewWindow, show_front: bool) {
        let Some(ns_win) = ns_window_ptr(window) else {
            return;
        };

        // NSWindowStyleMaskNonactivatingPanel = 1 << 7
        const STYLE_MASK_NONACTIVATING_PANEL: usize = 1 << 7;
        // CanJoinAllSpaces (1<<0) | Stationary (1<<4) | IgnoresCycle (1<<6) | FullScreenAuxiliary (1<<8)
        const COLLECTION_BEHAVIOR: usize = (1 << 0) | (1 << 4) | (1 << 6) | (1 << 8);
        // NSScreenSaverWindowLevel / kCGScreenSaverWindowLevel = 1000
        const OVERLAY_WINDOW_LEVEL: isize = 1000;

        let msg_get_usize: unsafe extern "C" fn(*mut c_void, *mut c_void) -> usize =
            std::mem::transmute(objc_msgSend as unsafe extern "C" fn());
        let msg_usize: unsafe extern "C" fn(*mut c_void, *mut c_void, usize) =
            std::mem::transmute(objc_msgSend as unsafe extern "C" fn());
        let msg_isize: unsafe extern "C" fn(*mut c_void, *mut c_void, isize) =
            std::mem::transmute(objc_msgSend as unsafe extern "C" fn());
        let msg_bool: unsafe extern "C" fn(*mut c_void, *mut c_void, bool) =
            std::mem::transmute(objc_msgSend as unsafe extern "C" fn());
        let msg_void: unsafe extern "C" fn(*mut c_void, *mut c_void) =
            std::mem::transmute(objc_msgSend as unsafe extern "C" fn());

        if promote_to_overlay_panel(ns_win) {
            let sel_style_mask = sel_registerName(b"styleMask\0".as_ptr().cast());
            let current_mask = msg_get_usize(ns_win, sel_style_mask);
            if (current_mask & STYLE_MASK_NONACTIVATING_PANEL) == 0 {
                let sel_set_style_mask = sel_registerName(b"setStyleMask:\0".as_ptr().cast());
                msg_usize(
                    ns_win,
                    sel_set_style_mask,
                    current_mask | STYLE_MASK_NONACTIVATING_PANEL,
                );
            }

            let sel_floating = sel_registerName(b"setFloatingPanel:\0".as_ptr().cast());
            msg_bool(ns_win, sel_floating, true);

            let sel_works_when_modal = sel_registerName(b"setWorksWhenModal:\0".as_ptr().cast());
            msg_bool(ns_win, sel_works_when_modal, true);

            let sel_becomes_key = sel_registerName(b"setBecomesKeyOnlyIfNeeded:\0".as_ptr().cast());
            msg_bool(ns_win, sel_becomes_key, true);
        }

        let sel_hides = sel_registerName(b"setHidesOnDeactivate:\0".as_ptr().cast());
        msg_bool(ns_win, sel_hides, false);

        let sel_behavior = sel_registerName(b"setCollectionBehavior:\0".as_ptr().cast());
        msg_usize(ns_win, sel_behavior, COLLECTION_BEHAVIOR);

        let sel_level = sel_registerName(b"setLevel:\0".as_ptr().cast());
        msg_isize(ns_win, sel_level, OVERLAY_WINDOW_LEVEL);

        let sel_accepts_moved = sel_registerName(b"setAcceptsMouseMovedEvents:\0".as_ptr().cast());
        msg_bool(ns_win, sel_accepts_moved, true);

        let sel_ignores_mouse = sel_registerName(b"setIgnoresMouseEvents:\0".as_ptr().cast());
        msg_bool(ns_win, sel_ignores_mouse, true);

        if show_front {
            let sel_order_front = sel_registerName(b"orderFrontRegardless\0".as_ptr().cast());
            msg_void(ns_win, sel_order_front);
        }
    }

    fn cg_rect_to_appkit_rect(bounds: CGRect, main_bounds: CGRect) -> CGRect {
        let appkit_y = main_bounds.size.height - (bounds.origin.y + bounds.size.height);
        CGRect {
            origin: CGPoint {
                x: bounds.origin.x,
                y: appkit_y,
            },
            size: bounds.size,
        }
    }

    unsafe fn apply_ns_window_frame_and_config(window: &WebviewWindow, bounds: CGRect) {
        let Some(ns_win) = ns_window_ptr(window) else {
            return;
        };

        // Ensure NSPanel class + NonactivatingPanel styleMask are set before framing.
        apply_ns_window_overlay_config(window, false);

        let main_bounds = CGDisplayBounds(CGMainDisplayID());
        let frame = cg_rect_to_appkit_rect(bounds, main_bounds);

        let sel_set_frame = sel_registerName(b"setFrame:display:\0".as_ptr().cast());
        let msg_set_frame: unsafe extern "C" fn(*mut c_void, *mut c_void, CGRect, bool) =
            std::mem::transmute(objc_msgSend as unsafe extern "C" fn());
        msg_set_frame(ns_win, sel_set_frame, frame, true);

        if window.is_visible().unwrap_or(false) {
            let sel_order_front = sel_registerName(b"orderFrontRegardless\0".as_ptr().cast());
            let msg_void: unsafe extern "C" fn(*mut c_void, *mut c_void) =
                std::mem::transmute(objc_msgSend as unsafe extern "C" fn());
            msg_void(ns_win, sel_order_front);
        }
    }

    unsafe fn ensure_ns_window_overlay_zorder(window: &WebviewWindow) {
        if !window.is_visible().unwrap_or(false) {
            return;
        }
        let Some(ns_win) = ns_window_ptr(window) else {
            return;
        };

        let sel_level = sel_registerName(b"level\0".as_ptr().cast());
        let msg_get_isize: unsafe extern "C" fn(*mut c_void, *mut c_void) -> isize =
            std::mem::transmute(objc_msgSend as unsafe extern "C" fn());
        let level = msg_get_isize(ns_win, sel_level);

        let sel_on_active_space = sel_registerName(b"isOnActiveSpace\0".as_ptr().cast());
        let msg_get_bool: unsafe extern "C" fn(*mut c_void, *mut c_void) -> bool =
            std::mem::transmute(objc_msgSend as unsafe extern "C" fn());
        let on_active_space = msg_get_bool(ns_win, sel_on_active_space);

        if level != 1000 || !on_active_space {
            apply_ns_window_overlay_config(window, true);
        }
    }

    pub fn configure_macos_overlay_window(window: &WebviewWindow) {
        unsafe {
            if pthread_main_np() != 0 {
                apply_ns_window_overlay_config(window, true);
            } else {
                let win = window.clone();
                if let Err(e) = window.run_on_main_thread(move || {
                    apply_ns_window_overlay_config(&win, true);
                }) {
                    eprintln!("[pom-cursor] configure_macos_overlay_window run_on_main_thread failed: {e}");
                }
            }
        }
    }

    pub fn set_macos_overlay_frame(window: &WebviewWindow, bounds: CGRect) {
        unsafe {
            if pthread_main_np() != 0 {
                apply_ns_window_frame_and_config(window, bounds);
            } else {
                let win = window.clone();
                if let Err(e) = window.run_on_main_thread(move || {
                    apply_ns_window_frame_and_config(&win, bounds);
                }) {
                    eprintln!("[pom-cursor] set_macos_overlay_frame run_on_main_thread failed: {e}");
                }
            }
        }
    }

    unsafe fn apply_ns_window_ignores_mouse(window: &WebviewWindow, ignores: bool) {
        let Some(ns_win) = ns_window_ptr(window) else {
            return;
        };
        let sel_ignores_mouse = sel_registerName(b"setIgnoresMouseEvents:\0".as_ptr().cast());
        let msg_bool: unsafe extern "C" fn(*mut c_void, *mut c_void, bool) =
            std::mem::transmute(objc_msgSend as unsafe extern "C" fn());
        msg_bool(ns_win, sel_ignores_mouse, ignores);
    }

    pub fn set_macos_overlay_ignores_mouse(window: &WebviewWindow, ignores: bool) {
        unsafe {
            if pthread_main_np() != 0 {
                apply_ns_window_ignores_mouse(window, ignores);
            } else {
                let win = window.clone();
                if let Err(e) = window.run_on_main_thread(move || {
                    apply_ns_window_ignores_mouse(&win, ignores);
                }) {
                    eprintln!(
                        "[pom-cursor] set_macos_overlay_ignores_mouse run_on_main_thread failed: {e}"
                    );
                }
            }
        }
    }

    unsafe fn apply_macos_app_activation(window: &WebviewWindow) {
        let ns_app_cls = objc_getClass(c"NSApplication".as_ptr());
        if !ns_app_cls.is_null() {
            let sel_shared = sel_registerName(c"sharedApplication".as_ptr());
            let msg_get_id: unsafe extern "C" fn(*mut c_void, *mut c_void) -> *mut c_void =
                std::mem::transmute(objc_msgSend as unsafe extern "C" fn());
            let ns_app = msg_get_id(ns_app_cls, sel_shared);
            if !ns_app.is_null() {
                let sel_activate = sel_registerName(c"activateIgnoringOtherApps:".as_ptr());
                let msg_bool: unsafe extern "C" fn(*mut c_void, *mut c_void, bool) =
                    std::mem::transmute(objc_msgSend as unsafe extern "C" fn());
                msg_bool(ns_app, sel_activate, true);
            }
        }

        if let Some(ns_win) = ns_window_ptr(window) {
            let sel_make_key = sel_registerName(c"makeKeyAndOrderFront:".as_ptr());
            let msg_id: unsafe extern "C" fn(*mut c_void, *mut c_void, *mut c_void) =
                std::mem::transmute(objc_msgSend as unsafe extern "C" fn());
            msg_id(ns_win, sel_make_key, std::ptr::null_mut());
        }
    }

    pub fn activate_macos_app_for_window(window: &WebviewWindow) {
        unsafe {
            if pthread_main_np() != 0 {
                apply_macos_app_activation(window);
            } else {
                let win = window.clone();
                if let Err(e) = window.run_on_main_thread(move || {
                    apply_macos_app_activation(&win);
                }) {
                    eprintln!(
                        "[pom-cursor] activate_macos_app_for_window run_on_main_thread failed: {e}"
                    );
                }
            }
        }
    }

    pub fn main_display_bounds() -> CGRect {
        unsafe { CGDisplayBounds(CGMainDisplayID()) }
    }

    pub fn active_display_bounds_for_point(x: f64, y: f64) -> CGRect {
        let (_id, rect) = display_for_point(x, y);
        rect
    }

    fn rect_contains(rect: &CGRect, x: f64, y: f64) -> bool {
        x >= rect.origin.x
            && x < rect.origin.x + rect.size.width
            && y >= rect.origin.y
            && y < rect.origin.y + rect.size.height
    }

    fn bounds_differ(a: &CGRect, b: &CGRect) -> bool {
        (a.origin.x - b.origin.x).abs() > 0.5
            || (a.origin.y - b.origin.y).abs() > 0.5
            || (a.size.width - b.size.width).abs() > 0.5
            || (a.size.height - b.size.height).abs() > 0.5
    }

    fn display_for_point(x: f64, y: f64) -> (u32, CGRect) {
        unsafe {
            let mut ids = [0u32; 32];
            let mut count: u32 = 0;
            let err = CGGetActiveDisplayList(ids.len() as u32, ids.as_mut_ptr(), &mut count);
            if err == 0 && count > 0 {
                let n = (count as usize).min(ids.len());
                let mut best_id = ids[0];
                let mut best_rect = CGDisplayBounds(best_id);
                let mut best_dist_sq = f64::INFINITY;

                for &id in &ids[..n] {
                    let rect = CGDisplayBounds(id);
                    if rect_contains(&rect, x, y) {
                        return (id, rect);
                    }
                    let clamped_x = x.clamp(rect.origin.x, rect.origin.x + rect.size.width);
                    let clamped_y = y.clamp(rect.origin.y, rect.origin.y + rect.size.height);
                    let dx = x - clamped_x;
                    let dy = y - clamped_y;
                    let dist_sq = dx * dx + dy * dy;
                    if dist_sq < best_dist_sq {
                        best_dist_sq = dist_sq;
                        best_id = id;
                        best_rect = rect;
                    }
                }
                return (best_id, best_rect);
            }
            let main_id = CGMainDisplayID();
            (main_id, CGDisplayBounds(main_id))
        }
    }

    fn try_global_cursor_location() -> Option<CGPoint> {
        unsafe {
            let ev = CGEventCreate(std::ptr::null());
            if ev.is_null() {
                return None;
            }
            let loc = CGEventGetLocation(ev);
            CFRelease(ev);
            Some(loc)
        }
    }

    fn global_cursor_location() -> CGPoint {
        try_global_cursor_location().unwrap_or(CGPoint { x: 0.0, y: 0.0 })
    }

    pub fn current_cursor_local(_app: &AppHandle) -> Option<(f64, f64)> {
        let pt = try_global_cursor_location()?;
        let (_active_id, active_bounds) = display_for_point(pt.x, pt.y);
        Some((pt.x - active_bounds.origin.x, pt.y - active_bounds.origin.y))
    }

    pub struct DisplayTracker {
        current_display_id: u32,
        current_bounds: CGRect,
        last_refresh: Instant,
    }

    impl DisplayTracker {
        pub fn new() -> Self {
            let main_id = unsafe { CGMainDisplayID() };
            let bounds = unsafe { CGDisplayBounds(main_id) };
            Self {
                current_display_id: 0,
                current_bounds: bounds,
                last_refresh: Instant::now() - Duration::from_secs(10),
            }
        }

        pub fn sample(
            &mut self,
            app: &AppHandle,
            _overlay: &WebviewWindow,
        ) -> (f64, f64, bool, bool, bool, i32, u32) {
            let pt = global_cursor_location();
            let needs_refresh = self.current_display_id == 0
                || !rect_contains(&self.current_bounds, pt.x, pt.y)
                || self.last_refresh.elapsed() >= Duration::from_secs(1);

            if needs_refresh {
                let (active_id, active_bounds) = display_for_point(pt.x, pt.y);
                self.last_refresh = Instant::now();

                if active_id != self.current_display_id
                    || bounds_differ(&active_bounds, &self.current_bounds)
                {
                    self.current_display_id = active_id;
                    self.current_bounds = active_bounds;

                    let app_handle = app.clone();
                    if let Err(e) = app.run_on_main_thread(move || {
                        if let Some(ov) = app_handle.get_webview_window("overlay") {
                            set_macos_overlay_frame(&ov, active_bounds);
                        }
                    }) {
                        eprintln!("[pom-cursor] DisplayTracker frame update run_on_main_thread failed: {e}");
                    }
                } else {
                    let app_handle = app.clone();
                    if let Err(e) = app.run_on_main_thread(move || {
                        if let Some(ov) = app_handle.get_webview_window("overlay") {
                            unsafe {
                                ensure_ns_window_overlay_zorder(&ov);
                            }
                        }
                    }) {
                        eprintln!("[pom-cursor] DisplayTracker z-order check run_on_main_thread failed: {e}");
                    }
                }
            }

            // kCGEventSourceStateCombinedSessionState = 1
            let left = unsafe { CGEventSourceButtonState(1, 0) };
            let right = unsafe { CGEventSourceButtonState(1, 1) };
            let middle = unsafe { CGEventSourceButtonState(1, 2) };

            let local_x = pt.x - self.current_bounds.origin.x;
            let local_y = pt.y - self.current_bounds.origin.y;
            (
                local_x,
                local_y,
                left,
                right,
                middle,
                0,
                self.current_display_id,
            )
        }

        pub fn floor_inset(&self) -> f64 {
            0.0
        }

        pub fn on_wake_from_idle(&mut self, _app: &AppHandle) {}
    }

    pub fn windows_taskbar_inset_logical(_app: &AppHandle) -> f64 {
        0.0
    }

    pub fn init_mouse_hook() {
        // macOS polling uses CoreGraphics CGEventGetLocation + CGEventSourceButtonState
        // which works immediately without Accessibility permissions.
    }

    #[allow(dead_code)]
    pub fn desktop_bounds() -> DesktopBounds {
        let pt = global_cursor_location();
        let (_id, rect) = display_for_point(pt.x, pt.y);
        DesktopBounds {
            x: rect.origin.x,
            y: rect.origin.y,
            width: rect.size.width.max(800.0),
            height: rect.size.height.max(600.0),
            is_logical: true,
        }
    }

    #[cfg(test)]
    mod tests {
        use super::*;

        fn rect(x: f64, y: f64, width: f64, height: f64) -> CGRect {
            CGRect {
                origin: CGPoint { x, y },
                size: CGSize { width, height },
            }
        }

        #[test]
        fn converts_cg_bounds_to_appkit_frame_across_displays() {
            let main = rect(0.0, 0.0, 1920.0, 1080.0);

            let converted_main = cg_rect_to_appkit_rect(main, main);
            assert_eq!(converted_main.origin.x, 0.0);
            assert_eq!(converted_main.origin.y, 0.0);
            assert_eq!(converted_main.size.width, 1920.0);
            assert_eq!(converted_main.size.height, 1080.0);

            // Secondary 2560x1440 to the right, top-aligned in CG (y = 0)
            let right_top = cg_rect_to_appkit_rect(rect(1920.0, 0.0, 2560.0, 1440.0), main);
            assert_eq!(right_top.origin.x, 1920.0);
            assert_eq!(right_top.origin.y, -360.0);

            // Secondary 2560x1440 to the right, bottom-aligned in CG (y = -360)
            let right_bottom = cg_rect_to_appkit_rect(rect(1920.0, -360.0, 2560.0, 1440.0), main);
            assert_eq!(right_bottom.origin.x, 1920.0);
            assert_eq!(right_bottom.origin.y, 0.0);

            // Secondary 1920x1080 directly above main in CG (y = -1080)
            let above = cg_rect_to_appkit_rect(rect(0.0, -1080.0, 1920.0, 1080.0), main);
            assert_eq!(above.origin.x, 0.0);
            assert_eq!(above.origin.y, 1080.0);
        }

        #[test]
        fn overlay_panel_class_matches_nspanel_and_nswindow_instance_size() {
            unsafe {
                let nswindow_cls = objc_getClass(b"NSWindow\0".as_ptr().cast());
                let nspanel_cls = objc_getClass(b"NSPanel\0".as_ptr().cast());
                assert!(!nswindow_cls.is_null());
                assert!(!nspanel_cls.is_null());
                assert_eq!(
                    class_getInstanceSize(nswindow_cls),
                    class_getInstanceSize(nspanel_cls)
                );

                let panel_cls = overlay_panel_class().expect("PomOverlayPanel class");
                assert_eq!(
                    class_getInstanceSize(panel_cls),
                    class_getInstanceSize(nspanel_cls)
                );
            }
        }
    }
}

#[cfg(windows)]
mod platform {
    use super::{compute_taskbar_inset_logical, windows_virtual_bounds, DesktopBounds};
    use std::ffi::c_void;
    use std::sync::atomic::{AtomicI32, Ordering};
    use std::thread;
    use std::time::{Duration, Instant};
    use tauri::Manager;
    use windows_sys::Win32::Foundation::{HINSTANCE, HWND, LPARAM, LRESULT, POINT, RECT, WPARAM};
    use windows_sys::Win32::System::LibraryLoader::GetModuleHandleW;
    use windows_sys::Win32::UI::Input::KeyboardAndMouse::{
        GetAsyncKeyState, VK_LBUTTON, VK_MBUTTON, VK_RBUTTON,
    };
    use windows_sys::Win32::UI::WindowsAndMessaging::{
        CallNextHookEx, DispatchMessageW, GetCursorPos, GetMessageW, GetSystemMetrics, IsIconic,
        IsWindowVisible, SetWindowPos, SetWindowsHookExW, ShowWindow, SystemParametersInfoW,
        TranslateMessage, HWND_TOPMOST, MSG, MSLLHOOKSTRUCT, SM_CXVIRTUALSCREEN, SM_CYSCREEN,
        SM_CYVIRTUALSCREEN, SM_XVIRTUALSCREEN, SM_YVIRTUALSCREEN, SPI_GETWORKAREA, SWP_NOACTIVATE,
        SWP_NOOWNERZORDER, SWP_SHOWWINDOW, SW_SHOWNOACTIVATE, WH_MOUSE_LL, WM_MOUSEWHEEL,
    };

    static WHEEL_DELTA_ACCUM: AtomicI32 = AtomicI32::new(0);

    unsafe extern "system" fn low_level_mouse_proc(
        n_code: i32,
        w_param: WPARAM,
        l_param: LPARAM,
    ) -> LRESULT {
        if n_code >= 0 && w_param == WM_MOUSEWHEEL as WPARAM {
            let msll = &*(l_param as *const MSLLHOOKSTRUCT);
            let delta = ((msll.mouseData >> 16) as u16) as i16;
            WHEEL_DELTA_ACCUM.fetch_add(delta as i32, Ordering::Relaxed);
        }
        CallNextHookEx(std::ptr::null_mut(), n_code, w_param, l_param)
    }

    pub fn init_mouse_hook() {
        // Mouse-only WH_MOUSE_LL thread for WM_MOUSEWHEEL (zero keyboard hooks!)
        thread::spawn(|| unsafe {
            let h_mod: HINSTANCE = GetModuleHandleW(std::ptr::null()) as HINSTANCE;
            let _hook = SetWindowsHookExW(WH_MOUSE_LL, Some(low_level_mouse_proc), h_mod, 0);
            let mut msg: MSG = std::mem::zeroed();
            while GetMessageW(&mut msg, std::ptr::null_mut(), 0, 0) > 0 {
                TranslateMessage(&msg);
                DispatchMessageW(&msg);
            }
        });
    }

    #[allow(dead_code)]
    pub fn desktop_bounds() -> DesktopBounds {
        unsafe {
            windows_virtual_bounds(
                GetSystemMetrics(SM_XVIRTUALSCREEN),
                GetSystemMetrics(SM_YVIRTUALSCREEN),
                GetSystemMetrics(SM_CXVIRTUALSCREEN),
                GetSystemMetrics(SM_CYVIRTUALSCREEN),
            )
        }
    }

    pub fn ensure_windows_overlay_topmost(window: &tauri::WebviewWindow) {
        let Ok(raw_hwnd) = window.hwnd() else {
            return;
        };
        let hwnd = raw_hwnd.0 as HWND;
        if hwnd.is_null() {
            return;
        }
        let bounds = desktop_bounds();
        unsafe {
            if IsIconic(hwnd) != 0 || IsWindowVisible(hwnd) == 0 {
                ShowWindow(hwnd, SW_SHOWNOACTIVATE);
            }
            SetWindowPos(
                hwnd,
                HWND_TOPMOST,
                bounds.x as i32,
                bounds.y as i32,
                bounds.width as i32,
                bounds.height as i32,
                SWP_NOACTIVATE | SWP_SHOWWINDOW | SWP_NOOWNERZORDER,
            );
        }
    }

    pub fn windows_taskbar_inset_logical(app: &tauri::AppHandle) -> f64 {
        let sf = app
            .get_webview_window("overlay")
            .and_then(|ov| ov.scale_factor().ok())
            .unwrap_or(1.0)
            .max(1.0);
        unsafe {
            let mut work_rect = RECT {
                left: 0,
                top: 0,
                right: 0,
                bottom: 0,
            };
            let ok = SystemParametersInfoW(
                SPI_GETWORKAREA,
                0,
                (&mut work_rect as *mut RECT).cast::<c_void>(),
                0,
            );
            let screen_h = GetSystemMetrics(SM_CYSCREEN);
            if ok == 0 {
                return 48.0;
            }
            compute_taskbar_inset_logical(screen_h, work_rect.bottom, sf)
        }
    }

    pub fn sample_cursor_global(
        scale_factor: f64,
        win_x_phys: f64,
        win_y_phys: f64,
    ) -> (f64, f64, bool, bool, bool, i32) {
        let (wx, wy) = if win_x_phys <= -16000.0 || win_y_phys <= -16000.0 {
            let b = desktop_bounds();
            (b.x, b.y)
        } else {
            (win_x_phys, win_y_phys)
        };
        unsafe {
            let mut pt = POINT { x: 0, y: 0 };
            let _ = GetCursorPos(&mut pt);
            let left = (GetAsyncKeyState(VK_LBUTTON as i32) as u16 & 0x8000) != 0;
            let right = (GetAsyncKeyState(VK_RBUTTON as i32) as u16 & 0x8000) != 0;
            let middle = (GetAsyncKeyState(VK_MBUTTON as i32) as u16 & 0x8000) != 0;
            let wheel = WHEEL_DELTA_ACCUM.swap(0, Ordering::Relaxed);

            let sf = scale_factor.max(1.0);
            (
                (pt.x as f64 - wx) / sf,
                (pt.y as f64 - wy) / sf,
                left,
                right,
                middle,
                wheel,
            )
        }
    }

    pub struct DisplayTracker {
        last_bounds: DesktopBounds,
        last_refresh: Instant,
        floor_inset: f64,
    }

    impl DisplayTracker {
        pub fn new() -> Self {
            Self {
                last_bounds: desktop_bounds(),
                last_refresh: Instant::now() - Duration::from_secs(10),
                floor_inset: 48.0,
            }
        }

        pub fn floor_inset(&self) -> f64 {
            self.floor_inset
        }

        fn refresh_overlay_and_inset(&mut self, app: &tauri::AppHandle, bounds: DesktopBounds) {
            self.last_refresh = Instant::now();
            self.last_bounds = bounds;
            self.floor_inset = windows_taskbar_inset_logical(app);

            if super::is_overlay_expected_visible() {
                let app_handle = app.clone();
                if let Err(e) = app.run_on_main_thread(move || {
                    if let Some(ov) = app_handle.get_webview_window("overlay") {
                        ensure_windows_overlay_topmost(&ov);
                    }
                }) {
                    eprintln!(
                        "[pom-cursor] DisplayTracker topmost refresh run_on_main_thread failed: {e}"
                    );
                }
            }
        }

        pub fn on_wake_from_idle(&mut self, app: &tauri::AppHandle) {
            let bounds = desktop_bounds();
            self.refresh_overlay_and_inset(app, bounds);
        }

        pub fn sample(
            &mut self,
            app: &tauri::AppHandle,
            overlay: &tauri::WebviewWindow,
        ) -> (f64, f64, bool, bool, bool, i32, u32) {
            let bounds = desktop_bounds();
            let bounds_changed = (bounds.x - self.last_bounds.x).abs() > 0.5
                || (bounds.y - self.last_bounds.y).abs() > 0.5
                || (bounds.width - self.last_bounds.width).abs() > 0.5
                || (bounds.height - self.last_bounds.height).abs() > 0.5;

            if bounds_changed || self.last_refresh.elapsed() >= Duration::from_secs(1) {
                self.refresh_overlay_and_inset(app, bounds);
            }

            let sf = overlay.scale_factor().unwrap_or(1.0);
            let outer = overlay.outer_position().ok();
            let (wx, wy) = outer
                .map(|p| (p.x as f64, p.y as f64))
                .filter(|&(x, y)| x > -16000.0 && y > -16000.0)
                .unwrap_or((bounds.x, bounds.y));
            let (x, y, left, right, middle, wheel) = sample_cursor_global(sf, wx, wy);
            (x, y, left, right, middle, wheel, 0)
        }
    }

    pub fn current_cursor_local(app: &tauri::AppHandle) -> Option<(f64, f64)> {
        let overlay = app.get_webview_window("overlay")?;
        let sf = overlay.scale_factor().unwrap_or(1.0).max(1.0);
        let (wx, wy) = overlay
            .outer_position()
            .ok()
            .map(|p| (p.x as f64, p.y as f64))
            .filter(|&(x, y)| x > -16000.0 && y > -16000.0)
            .unwrap_or_else(|| {
                let b = desktop_bounds();
                (b.x, b.y)
            });
        let mut pt = POINT { x: 0, y: 0 };
        unsafe {
            if GetCursorPos(&mut pt) == 0 {
                return None;
            }
        }
        Some(((pt.x as f64 - wx) / sf, (pt.y as f64 - wy) / sf))
    }
}

#[cfg(not(any(target_os = "macos", windows)))]
mod platform {
    use super::DesktopBounds;

    pub fn init_mouse_hook() {}

    #[allow(dead_code)]
    pub fn desktop_bounds() -> DesktopBounds {
        DesktopBounds {
            x: 0.0,
            y: 0.0,
            width: 1920.0,
            height: 1080.0,
            is_logical: true,
        }
    }

    pub struct DisplayTracker;

    impl DisplayTracker {
        pub fn new() -> Self {
            Self
        }

        pub fn sample(
            &mut self,
            _app: &tauri::AppHandle,
            _overlay: &tauri::WebviewWindow,
        ) -> (f64, f64, bool, bool, bool, i32, u32) {
            (400.0, 300.0, false, false, false, 0, 0)
        }

        pub fn floor_inset(&self) -> f64 {
            0.0
        }

        pub fn on_wake_from_idle(&mut self, _app: &tauri::AppHandle) {}
    }

    pub fn windows_taskbar_inset_logical(_app: &tauri::AppHandle) -> f64 {
        0.0
    }

    pub fn current_cursor_local(_app: &tauri::AppHandle) -> Option<(f64, f64)> {
        None
    }
}

#[cfg(target_os = "macos")]
pub use platform::{
    activate_macos_app_for_window, active_display_bounds_for_point, configure_macos_overlay_window,
    main_display_bounds, set_macos_overlay_frame, set_macos_overlay_ignores_mouse, CGPoint,
    CGRect, CGSize,
};

#[cfg(windows)]
pub use platform::ensure_windows_overlay_topmost;

static LAST_CURSOR_LOCAL: std::sync::Mutex<Option<(f64, f64)>> = std::sync::Mutex::new(None);
static WAKE_POLLER: std::sync::atomic::AtomicBool = std::sync::atomic::AtomicBool::new(false);
static OVERLAY_EXPECTED_VISIBLE: std::sync::atomic::AtomicBool =
    std::sync::atomic::AtomicBool::new(false);

pub fn set_overlay_expected_visible(visible: bool) {
    OVERLAY_EXPECTED_VISIBLE.store(visible, std::sync::atomic::Ordering::Relaxed);
}

pub fn is_overlay_expected_visible() -> bool {
    OVERLAY_EXPECTED_VISIBLE.load(std::sync::atomic::Ordering::Relaxed)
}

#[allow(dead_code)]
pub(crate) fn compute_taskbar_inset_logical(
    screen_h: i32,
    work_bottom: i32,
    scale_factor: f64,
) -> f64 {
    if screen_h <= 0 || work_bottom >= screen_h {
        return 48.0;
    }
    let sf = if scale_factor.is_finite() && scale_factor > 0.0 {
        scale_factor.max(1.0)
    } else {
        1.0
    };
    (((screen_h - work_bottom).max(0) as f64) / sf).clamp(0.0, 96.0)
}

#[allow(dead_code)]
pub(crate) fn windows_virtual_bounds(x: i32, y: i32, w: i32, h: i32) -> DesktopBounds {
    // Windows Explorer treats any HWND_TOPMOST window covering 100% of the
    // monitor height as a fullscreen app and blocks the Auto-Hide Taskbar from
    // popping up at the bottom edge; leaving a 2px strip prevents fullscreen
    // classification while keeping coordinates and topmost sizing identical.
    DesktopBounds {
        x: x as f64,
        y: y as f64,
        width: (w as f64).max(800.0),
        height: ((h as f64) - 2.0).max(598.0),
        is_logical: false,
    }
}

#[allow(dead_code)]
pub fn windows_taskbar_inset_logical(app: &AppHandle) -> f64 {
    platform::windows_taskbar_inset_logical(app)
}

pub fn wake_mouse_poller() {
    WAKE_POLLER.store(true, std::sync::atomic::Ordering::Relaxed);
}

pub fn current_cursor_local(app: &AppHandle) -> Option<(f64, f64)> {
    if let Some(pos) = platform::current_cursor_local(app) {
        if pos.0.is_finite() && pos.1.is_finite() {
            return Some(pos);
        }
    }
    LAST_CURSOR_LOCAL.lock().ok().and_then(|g| *g)
}

#[allow(dead_code)]
pub fn desktop_bounds() -> DesktopBounds {
    platform::desktop_bounds()
}

pub fn start_mouse_poller(app: AppHandle) {
    platform::init_mouse_hook();

    thread::spawn(move || {
        let mut tracker = platform::DisplayTracker::new();
        let mut last_x = 0.0_f64;
        let mut last_y = 0.0_f64;
        let mut last_display_id = 0_u32;
        let mut prev_left = false;
        let mut last_left_down_ts: Option<Instant> = None;
        let mut last_left_down_pos = (0.0_f64, 0.0_f64);
        let mut last_activity = Instant::now();
        let mut was_idle = false;

        loop {
            let Some(overlay) = app.get_webview_window("overlay") else {
                thread::sleep(Duration::from_millis(120));
                continue;
            };

            let visible = overlay.is_visible().unwrap_or(false);
            if !visible && !is_overlay_expected_visible() {
                thread::sleep(Duration::from_millis(80));
                continue;
            }

            let (x, y, left, right, middle, wheel_delta, display_id) =
                tracker.sample(&app, &overlay);

            if let Ok(mut guard) = LAST_CURSOR_LOCAL.lock() {
                *guard = Some((x, y));
            }
            let woke_by_signal = WAKE_POLLER.swap(false, std::sync::atomic::Ordering::Relaxed);
            if woke_by_signal {
                last_activity = Instant::now();
            }

            let mut double_click = false;
            if left && !prev_left {
                let now = Instant::now();
                if let Some(prev_ts) = last_left_down_ts {
                    let dist = (x - last_left_down_pos.0).hypot(y - last_left_down_pos.1);
                    if now.duration_since(prev_ts) <= Duration::from_millis(380) && dist <= 8.0 {
                        double_click = true;
                        last_left_down_ts = None;
                    } else {
                        last_left_down_ts = Some(now);
                        last_left_down_pos = (x, y);
                    }
                } else {
                    last_left_down_ts = Some(now);
                    last_left_down_pos = (x, y);
                }
            }
            prev_left = left;

            let moved = (x - last_x).abs() > 0.2 || (y - last_y).abs() > 0.2;
            let display_changed = display_id != last_display_id;
            let active =
                moved || display_changed || left || right || middle || wheel_delta != 0;

            if active {
                last_x = x;
                last_y = y;
                last_display_id = display_id;
                last_activity = Instant::now();
            }

            if (active || woke_by_signal) && was_idle {
                tracker.on_wake_from_idle(&app);
            }

            // Pause emission after 22s idle for ~0% CPU until cursor wakes up
            if last_activity.elapsed() <= Duration::from_secs(22) {
                was_idle = false;
                let payload = MouseStatePayload {
                    x,
                    y,
                    left,
                    right,
                    middle,
                    wheel_delta,
                    double_click,
                    display_id,
                    floor_inset: tracker.floor_inset(),
                };
                let _ = app.emit_to("overlay", "mouse-state", payload);
                thread::sleep(Duration::from_millis(16)); // ~60Hz
            } else {
                was_idle = true;
                thread::sleep(Duration::from_millis(120));
            }
        }
    });
}

#[cfg(test)]
mod tests {
    use super::{compute_taskbar_inset_logical, windows_virtual_bounds};

    #[test]
    fn windows_virtual_bounds_leaves_2px_bottom_strip() {
        let bounds = windows_virtual_bounds(0, 0, 1920, 1080);
        assert_eq!(bounds.x, 0.0);
        assert_eq!(bounds.y, 0.0);
        assert_eq!(bounds.width, 1920.0);
        assert_eq!(bounds.height, 1078.0);
        assert!(bounds.height < 1080.0);
        assert!(!bounds.is_logical);

        // Multi-monitor negative offset & small-screen floor
        let small = windows_virtual_bounds(-1920, -100, 640, 480);
        assert_eq!(small.x, -1920.0);
        assert_eq!(small.y, -100.0);
        assert_eq!(small.width, 800.0);
        assert_eq!(small.height, 598.0);
    }

    #[test]
    fn taskbar_inset_calculates_logical_height_and_fallbacks() {
        assert_eq!(compute_taskbar_inset_logical(1080, 1032, 1.0), 48.0);
        assert_eq!(compute_taskbar_inset_logical(2160, 2064, 2.0), 48.0);
        assert_eq!(compute_taskbar_inset_logical(1080, 1040, 1.0), 40.0);
        // Full-screen work area or invalid screen height falls back to 48.0
        assert_eq!(compute_taskbar_inset_logical(1080, 1080, 1.0), 48.0);
        assert_eq!(compute_taskbar_inset_logical(0, 0, 1.0), 48.0);
        // Clamped to max 96.0
        assert_eq!(compute_taskbar_inset_logical(1080, 900, 1.0), 96.0);
    }
}
