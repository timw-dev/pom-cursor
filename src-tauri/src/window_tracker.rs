use crate::SharedState;
use serde::Serialize;
use std::collections::VecDeque;
use std::thread;
use std::time::{Duration, Instant};
use tauri::{AppHandle, Emitter, Manager};

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct WindowRectPayload {
    pub x: f64,
    pub y: f64,
    pub width: f64,
    pub height: f64,
    pub shaken: bool,
    pub visible: bool,
}

#[derive(Debug)]
pub struct ShakeDetector {
    anchor_x: Option<f64>,
    last_dir: i8,
    reversals: VecDeque<Instant>,
    cooldown_until: Option<Instant>,
}

impl ShakeDetector {
    const MIN_SWING_PX: f64 = 18.0;
    const WINDOW_MS: u64 = 500;
    const REQUIRED_REVERSALS: usize = 3;
    const COOLDOWN_MS: u64 = 700;

    pub fn new() -> Self {
        Self {
            anchor_x: None,
            last_dir: 0,
            reversals: VecDeque::new(),
            cooldown_until: None,
        }
    }

    pub fn reset(&mut self) {
        self.anchor_x = None;
        self.last_dir = 0;
        self.reversals.clear();
    }

    pub fn update(&mut self, x: f64, now: Instant) -> bool {
        if let Some(until) = self.cooldown_until {
            if now < until {
                self.anchor_x = None;
                self.last_dir = 0;
                self.reversals.clear();
                return false;
            }
            self.cooldown_until = None;
        }

        let max_age = Duration::from_millis(Self::WINDOW_MS);
        while let Some(&front) = self.reversals.front() {
            if now.saturating_duration_since(front) > max_age {
                self.reversals.pop_front();
            } else {
                break;
            }
        }

        let Some(anchor) = self.anchor_x else {
            self.anchor_x = Some(x);
            return false;
        };

        let dx = x - anchor;
        match self.last_dir {
            0 => {
                if dx >= Self::MIN_SWING_PX {
                    self.last_dir = 1;
                    self.anchor_x = Some(x);
                } else if dx <= -Self::MIN_SWING_PX {
                    self.last_dir = -1;
                    self.anchor_x = Some(x);
                }
            }
            1 => {
                if x > anchor {
                    self.anchor_x = Some(x);
                } else if dx <= -Self::MIN_SWING_PX {
                    self.last_dir = -1;
                    self.anchor_x = Some(x);
                    self.reversals.push_back(now);
                }
            }
            -1 => {
                if x < anchor {
                    self.anchor_x = Some(x);
                } else if dx >= Self::MIN_SWING_PX {
                    self.last_dir = 1;
                    self.anchor_x = Some(x);
                    self.reversals.push_back(now);
                }
            }
            _ => unreachable!(),
        }

        if self.reversals.len() >= Self::REQUIRED_REVERSALS {
            self.reversals.clear();
            self.last_dir = 0;
            self.anchor_x = Some(x);
            self.cooldown_until = Some(now + Duration::from_millis(Self::COOLDOWN_MS));
            return true;
        }

        false
    }
}

#[cfg(target_os = "macos")]
mod platform {
    use super::WindowRectPayload;
    use crate::mouse::{self, CGPoint, CGRect, CGSize};
    use std::ffi::c_void;
    use tauri::AppHandle;

    const CG_WINDOW_LIST_OPTION_ON_SCREEN_ONLY: u32 = 1 << 0;
    const CG_WINDOW_LIST_EXCLUDE_DESKTOP_ELEMENTS: u32 = 1 << 4;
    const CF_NUMBER_SINT64_TYPE: isize = 4;

    #[link(name = "CoreGraphics", kind = "framework")]
    extern "C" {
        static kCGWindowLayer: *const c_void;
        static kCGWindowOwnerPID: *const c_void;
        static kCGWindowBounds: *const c_void;

        fn CGWindowListCopyWindowInfo(option: u32, relative_to_window: u32) -> *const c_void;
        fn CGRectMakeWithDictionaryRepresentation(dict: *const c_void, rect: *mut CGRect) -> u8;
    }

    #[link(name = "CoreFoundation", kind = "framework")]
    extern "C" {
        fn CFArrayGetCount(the_array: *const c_void) -> isize;
        fn CFArrayGetValueAtIndex(the_array: *const c_void, idx: isize) -> *const c_void;
        fn CFDictionaryGetValue(the_dict: *const c_void, key: *const c_void) -> *const c_void;
        fn CFNumberGetValue(
            number: *const c_void,
            the_type: isize,
            value_ptr: *mut c_void,
        ) -> u8;
        fn CFRelease(cf: *const c_void);
    }

    struct CfOwned(*const c_void);

    impl Drop for CfOwned {
        fn drop(&mut self) {
            if !self.0.is_null() {
                unsafe {
                    CFRelease(self.0);
                }
            }
        }
    }

    pub fn sample_foreground_window(_app: &AppHandle) -> Option<WindowRectPayload> {
        unsafe {
            let raw_list = CGWindowListCopyWindowInfo(
                CG_WINDOW_LIST_OPTION_ON_SCREEN_ONLY | CG_WINDOW_LIST_EXCLUDE_DESKTOP_ELEMENTS,
                0,
            );
            if raw_list.is_null() {
                return None;
            }
            let _list_guard = CfOwned(raw_list);

            let count = CFArrayGetCount(raw_list);
            let self_pid = std::process::id() as i64;

            for i in 0..count {
                let dict = CFArrayGetValueAtIndex(raw_list, i);
                if dict.is_null() {
                    continue;
                }

                let layer_ref = CFDictionaryGetValue(dict, kCGWindowLayer);
                if layer_ref.is_null() {
                    continue;
                }
                let mut layer: i64 = -1;
                if CFNumberGetValue(
                    layer_ref,
                    CF_NUMBER_SINT64_TYPE,
                    (&mut layer as *mut i64).cast(),
                ) == 0
                    || layer != 0
                {
                    continue;
                }

                let pid_ref = CFDictionaryGetValue(dict, kCGWindowOwnerPID);
                if pid_ref.is_null() {
                    continue;
                }
                let mut owner_pid: i64 = 0;
                if CFNumberGetValue(
                    pid_ref,
                    CF_NUMBER_SINT64_TYPE,
                    (&mut owner_pid as *mut i64).cast(),
                ) == 0
                    || owner_pid == self_pid
                {
                    continue;
                }

                let bounds_ref = CFDictionaryGetValue(dict, kCGWindowBounds);
                if bounds_ref.is_null() {
                    continue;
                }
                let mut rect = CGRect {
                    origin: CGPoint { x: 0.0, y: 0.0 },
                    size: CGSize {
                        width: 0.0,
                        height: 0.0,
                    },
                };
                if CGRectMakeWithDictionaryRepresentation(bounds_ref, &mut rect) == 0 {
                    continue;
                }

                if !rect.origin.x.is_finite()
                    || !rect.origin.y.is_finite()
                    || !rect.size.width.is_finite()
                    || !rect.size.height.is_finite()
                {
                    continue;
                }

                if rect.size.width < 180.0 || rect.size.height < 120.0 {
                    continue;
                }

                let display_bounds = mouse::active_display_bounds_for_point(
                    rect.origin.x + rect.size.width * 0.5,
                    rect.origin.y + rect.size.height * 0.5,
                );
                let local_x = rect.origin.x - display_bounds.origin.x;
                let local_y = rect.origin.y - display_bounds.origin.y;
                let visible = local_y >= 24.0;

                return Some(WindowRectPayload {
                    x: local_x,
                    y: local_y,
                    width: rect.size.width,
                    height: rect.size.height,
                    shaken: false,
                    visible,
                });
            }

            None
        }
    }
}

#[cfg(windows)]
mod platform {
    use super::WindowRectPayload;
    use std::ffi::c_void;
    use tauri::{AppHandle, Manager};
    use windows_sys::Win32::Foundation::RECT;
    use windows_sys::Win32::Graphics::Dwm::{DwmGetWindowAttribute, DWMWA_EXTENDED_FRAME_BOUNDS};
    use windows_sys::Win32::UI::WindowsAndMessaging::{
        GetForegroundWindow, GetWindowRect, GetWindowThreadProcessId, IsIconic,
    };

    pub fn sample_foreground_window(app: &AppHandle) -> Option<WindowRectPayload> {
        unsafe {
            let hwnd = GetForegroundWindow();
            if hwnd.is_null() || IsIconic(hwnd) != 0 {
                return None;
            }

            let mut pid: u32 = 0;
            GetWindowThreadProcessId(hwnd, &mut pid);
            if pid == 0 || pid == std::process::id() {
                return None;
            }

            let mut rect = RECT {
                left: 0,
                top: 0,
                right: 0,
                bottom: 0,
            };
            let dwm_hr = DwmGetWindowAttribute(
                hwnd,
                DWMWA_EXTENDED_FRAME_BOUNDS as u32,
                (&mut rect as *mut RECT).cast::<c_void>(),
                std::mem::size_of::<RECT>() as u32,
            );
            if dwm_hr != 0 && GetWindowRect(hwnd, &mut rect) == 0 {
                return None;
            }

            let overlay = app.get_webview_window("overlay")?;
            let sf = overlay.scale_factor().unwrap_or(1.0).max(1.0);
            let (ox, oy) = overlay
                .outer_position()
                .map(|p| (p.x as f64, p.y as f64))
                .unwrap_or((0.0, 0.0));

            let local_x = (rect.left as f64 - ox) / sf;
            let local_y = (rect.top as f64 - oy) / sf;
            let width = (rect.right - rect.left) as f64 / sf;
            let height = (rect.bottom - rect.top) as f64 / sf;
            let visible = local_y >= 24.0 && width >= 180.0 && height >= 120.0;

            Some(WindowRectPayload {
                x: local_x,
                y: local_y,
                width,
                height,
                shaken: false,
                visible,
            })
        }
    }
}

#[cfg(not(any(target_os = "macos", windows)))]
mod platform {
    use super::WindowRectPayload;
    use tauri::AppHandle;

    pub fn sample_foreground_window(_app: &AppHandle) -> Option<WindowRectPayload> {
        None
    }
}

pub fn sample_foreground_window(app: &AppHandle) -> Option<WindowRectPayload> {
    platform::sample_foreground_window(app)
}

fn rect_changed(a: &WindowRectPayload, b: &WindowRectPayload) -> bool {
    (a.x - b.x).abs() > 1.5
        || (a.y - b.y).abs() > 1.5
        || (a.width - b.width).abs() > 1.5
        || (a.height - b.height).abs() > 1.5
}

pub fn start_window_tracker(app: AppHandle, shared: SharedState) {
    thread::spawn(move || {
        let mut detector = ShakeDetector::new();
        let mut last_emitted: Option<WindowRectPayload> = None;

        loop {
            let active = {
                let s = shared.settings.lock().unwrap();
                s.companion_mode == "wander"
                    && s.window_perch_enabled
                    && s.cursor_mode != "normal"
            };

            if !active {
                detector.reset();
                if let Some(prev) = last_emitted.take() {
                    if prev.visible {
                        let _ = app.emit_to(
                            "overlay",
                            "window-rect",
                            WindowRectPayload {
                                x: 0.0,
                                y: 0.0,
                                width: 0.0,
                                height: 0.0,
                                shaken: false,
                                visible: false,
                            },
                        );
                    }
                }
                thread::sleep(Duration::from_millis(300));
                continue;
            }

            let Some(overlay) = app.get_webview_window("overlay") else {
                thread::sleep(Duration::from_millis(300));
                continue;
            };

            if !overlay.is_visible().unwrap_or(false) {
                detector.reset();
                thread::sleep(Duration::from_millis(300));
                continue;
            }

            let mut payload = sample_foreground_window(&app).unwrap_or(WindowRectPayload {
                x: 0.0,
                y: 0.0,
                width: 0.0,
                height: 0.0,
                shaken: false,
                visible: false,
            });

            if payload.visible {
                payload.shaken = detector.update(payload.x, Instant::now());
            } else {
                detector.reset();
                payload.shaken = false;
            }

            let should_emit = match &last_emitted {
                None => true,
                Some(prev) => {
                    payload.shaken
                        || prev.visible != payload.visible
                        || (payload.visible && rect_changed(prev, &payload))
                }
            };

            if should_emit {
                let _ = app.emit_to("overlay", "window-rect", payload.clone());
                last_emitted = Some(payload);
            }

            thread::sleep(Duration::from_millis(66));
        }
    });
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn shake_detector_triggers_on_three_fast_reversals() {
        let mut detector = ShakeDetector::new();
        let t0 = Instant::now();

        assert!(!detector.update(200.0, t0));
        // Initial swing right (+30px)
        assert!(!detector.update(230.0, t0 + Duration::from_millis(60)));
        // Reversal 1: left (-30px)
        assert!(!detector.update(200.0, t0 + Duration::from_millis(130)));
        // Reversal 2: right (+30px)
        assert!(!detector.update(230.0, t0 + Duration::from_millis(200)));
        // Reversal 3: left (-30px) within 500ms window
        assert!(detector.update(200.0, t0 + Duration::from_millis(270)));
    }

    #[test]
    fn shake_detector_ignores_slow_drag() {
        let mut detector = ShakeDetector::new();
        let t0 = Instant::now();

        // Monotonic slow drag across screen
        assert!(!detector.update(200.0, t0));
        assert!(!detector.update(240.0, t0 + Duration::from_millis(200)));
        assert!(!detector.update(280.0, t0 + Duration::from_millis(400)));
        assert!(!detector.update(320.0, t0 + Duration::from_millis(600)));

        // Slow reversals spaced > 500ms between reversal 1 and reversal 3
        let mut slow_rev = ShakeDetector::new();
        assert!(!slow_rev.update(200.0, t0));
        assert!(!slow_rev.update(230.0, t0 + Duration::from_millis(300)));
        assert!(!slow_rev.update(200.0, t0 + Duration::from_millis(600)));
        assert!(!slow_rev.update(230.0, t0 + Duration::from_millis(900)));
        assert!(!slow_rev.update(200.0, t0 + Duration::from_millis(1200)));

        // Fast small jitter (< 18px)
        let mut jitter = ShakeDetector::new();
        assert!(!jitter.update(200.0, t0));
        assert!(!jitter.update(212.0, t0 + Duration::from_millis(40)));
        assert!(!jitter.update(200.0, t0 + Duration::from_millis(80)));
        assert!(!jitter.update(212.0, t0 + Duration::from_millis(120)));
        assert!(!jitter.update(200.0, t0 + Duration::from_millis(160)));
    }

    #[test]
    fn shake_detector_respects_cooldown() {
        let mut detector = ShakeDetector::new();
        let t0 = Instant::now();

        // Trigger initial shake at t0 + 270ms
        assert!(!detector.update(200.0, t0));
        assert!(!detector.update(230.0, t0 + Duration::from_millis(60)));
        assert!(!detector.update(200.0, t0 + Duration::from_millis(130)));
        assert!(!detector.update(230.0, t0 + Duration::from_millis(200)));
        assert!(detector.update(200.0, t0 + Duration::from_millis(270)));

        // Continued fast reversals within 700ms cooldown (< t0 + 970ms) must not trigger
        assert!(!detector.update(240.0, t0 + Duration::from_millis(340)));
        assert!(!detector.update(200.0, t0 + Duration::from_millis(410)));
        assert!(!detector.update(240.0, t0 + Duration::from_millis(480)));
        assert!(!detector.update(200.0, t0 + Duration::from_millis(550)));
        assert!(!detector.update(240.0, t0 + Duration::from_millis(620)));

        // Once 700ms cooldown has elapsed, a fresh 3-reversal shake triggers again
        let t1 = t0 + Duration::from_millis(980);
        assert!(!detector.update(200.0, t1));
        assert!(!detector.update(230.0, t1 + Duration::from_millis(60)));
        assert!(!detector.update(200.0, t1 + Duration::from_millis(130)));
        assert!(!detector.update(230.0, t1 + Duration::from_millis(200)));
        assert!(detector.update(200.0, t1 + Duration::from_millis(270)));
    }
}
