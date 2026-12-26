//! Platform-independent toy cursor rasterizer + Windows native `SetSystemCursor` integration.

#[derive(Debug, Clone, PartialEq, Eq)]
#[allow(dead_code)]
pub struct CursorBitmap {
    pub width: u32,
    pub height: u32,
    pub hotspot_x: u32,
    pub hotspot_y: u32,
    pub bgra: Vec<u8>,
}

/// Parses a `#RRGGBB` or `RRGGBB` hex color string into `(r, g, b)`.
#[allow(dead_code)]
pub fn parse_hex_rgb(hex: &str, fallback: (u8, u8, u8)) -> (u8, u8, u8) {
    let trimmed = hex.trim();
    let raw = trimmed.strip_prefix('#').unwrap_or(trimmed);
    if raw.len() != 6 || !raw.is_ascii() {
        return fallback;
    }
    let Ok(r) = u8::from_str_radix(&raw[0..2], 16) else {
        return fallback;
    };
    let Ok(g) = u8::from_str_radix(&raw[2..4], 16) else {
        return fallback;
    };
    let Ok(b) = u8::from_str_radix(&raw[4..6], 16) else {
        return fallback;
    };
    (r, g, b)
}

#[derive(Clone, Copy)]
struct RgbaF {
    r: f64,
    g: f64,
    b: f64,
    a: f64,
}

impl RgbaF {
    fn from_u8(r: u8, g: u8, b: u8, a: f64) -> Self {
        Self {
            r: r as f64 / 255.0,
            g: g as f64 / 255.0,
            b: b as f64 / 255.0,
            a: a.clamp(0.0, 1.0),
        }
    }

    /// Alpha-blends `src` over `self` using straight-alpha input and premultiplied accumulation.
    fn blend_over_premul(self, src: RgbaF, coverage: f64) -> Self {
        let sa = (src.a * coverage).clamp(0.0, 1.0);
        let inv = 1.0 - sa;
        Self {
            r: src.r * sa + self.r * inv,
            g: src.g * sa + self.g * inv,
            b: src.b * sa + self.b * inv,
            a: sa + self.a * inv,
        }
    }
}

#[inline]
fn sd_circle(px: f64, py: f64, cx: f64, cy: f64, r: f64) -> f64 {
    (px - cx).hypot(py - cy) - r
}

#[inline]
fn sd_round_rect(px: f64, py: f64, hx: f64, hy: f64, r: f64) -> f64 {
    let qx = px.abs() - (hx - r);
    let qy = py.abs() - (hy - r);
    qx.max(0.0).hypot(qy.max(0.0)) + qx.max(qy).min(0.0) - r
}

#[inline]
fn sd_segment(px: f64, py: f64, ax: f64, ay: f64, bx: f64, by: f64) -> f64 {
    let pax = px - ax;
    let pay = py - ay;
    let bax = bx - ax;
    let bay = by - ay;
    let denom = bax * bax + bay * bay;
    let h = if denom > 1e-9 {
        ((pax * bax + pay * bay) / denom).clamp(0.0, 1.0)
    } else {
        0.0
    };
    (pax - bax * h).hypot(pay - bay * h)
}

#[inline]
fn sd_bone(u: f64, v: f64, u_end: f64, kr: f64, sw: f64, v_knob: f64) -> f64 {
    let d_shaft = sd_round_rect(u, v, u_end, sw, sw * 0.55);
    let d_k1 = sd_circle(u, v, -u_end, -v_knob, kr);
    let d_k2 = sd_circle(u, v, -u_end, v_knob, kr);
    let d_k3 = sd_circle(u, v, u_end, -v_knob, kr);
    let d_k4 = sd_circle(u, v, u_end, v_knob, kr);
    d_shaft.min(d_k1).min(d_k2).min(d_k3).min(d_k4)
}

/// Rasterizes `"bone"` or `"ball"` into a 32-bit premultiplied BGRA bitmap for Win32 cursors.
#[allow(dead_code)]
pub fn render_toy_cursor_bgra(
    pointer_mode: &str,
    toy_color_hex: &str,
    toy_size: f64,
) -> Option<CursorBitmap> {
    if pointer_mode != "bone" && pointer_mode != "ball" {
        return None;
    }

    let base_size = if toy_size.is_finite() { toy_size } else { 18.0 };
    let size = (base_size * 1.5).round().clamp(28.0, 128.0) as u32;
    let s = size as f64;
    let mut bgra = vec![0u8; (size * size * 4) as usize];

    let outline_col = RgbaF::from_u8(0x1C, 0x19, 0x17, 1.0);
    let rim_col = RgbaF::from_u8(0xFF, 0xFF, 0xFF, 0.92);
    let highlight_col = RgbaF::from_u8(0xFF, 0xFF, 0xFF, 0.72);

    const SS: usize = 4;
    let inv_ss = 1.0 / (SS as f64);
    let inv_samples = 1.0 / ((SS * SS) as f64);

    if pointer_mode == "bone" {
        let (fr, fg, fb) = parse_hex_rgb(toy_color_hex, (0xFF, 0xE8, 0xA3));
        let fill_col = RgbaF::from_u8(fr, fg, fb, 1.0);

        // -42 deg OS-arrow diagonal angle (+48 deg from +X in screen coordinates).
        let theta = 48.0_f64.to_radians();
        let cos_t = theta.cos();
        let sin_t = theta.sin();

        let u_end = s * 0.275;
        let kr = s * 0.10;
        let sw = s * 0.064;
        let v_knob = kr * 0.74;
        let outline_w = (s * 0.052).max(1.5);
        let rim_w = (s * 0.032).max(1.0);

        // Shift center slightly down-right so the top-left tip sits cleanly near (hotspot_x, hotspot_y)
        // with balanced margins inside [0, size).
        let cx = s * 0.47;
        let cy = s * 0.47;

        // Place hotspot on the leading top-left tip of the bone (inside the opaque knob head).
        let tip_u = -u_end - kr * 0.45;
        let tip_x = cx + tip_u * cos_t;
        let tip_y = cy + tip_u * sin_t;
        let hotspot_x = (tip_x.round() as u32).min(size - 1);
        let hotspot_y = (tip_y.round() as u32).min(size - 1);

        let hi_half = (u_end - kr * 0.25).max(sw);
        let hi_v = -sw * 0.42;
        let hi_r = (sw * 0.26).max(0.65);

        for y in 0..size {
            for x in 0..size {
                let mut acc_r = 0.0;
                let mut acc_g = 0.0;
                let mut acc_b = 0.0;
                let mut acc_a = 0.0;

                for sy in 0..SS {
                    for sx in 0..SS {
                        let px = x as f64 + (sx as f64 + 0.5) * inv_ss;
                        let py = y as f64 + (sy as f64 + 0.5) * inv_ss;
                        let dx = px - cx;
                        let dy = py - cy;

                        let u = dx * cos_t + dy * sin_t;
                        let v = -dx * sin_t + dy * cos_t;

                        let d = sd_bone(u, v, u_end, kr, sw, v_knob);
                        let mut sample = RgbaF {
                            r: 0.0,
                            g: 0.0,
                            b: 0.0,
                            a: 0.0,
                        };

                        if d <= outline_w + rim_w {
                            sample = sample.blend_over_premul(rim_col, 1.0);
                        }
                        if d <= outline_w {
                            sample = sample.blend_over_premul(outline_col, 1.0);
                        }
                        if d <= 0.0 {
                            sample = sample.blend_over_premul(fill_col, 1.0);
                            let d_hi = sd_segment(u, v, -hi_half, hi_v, hi_half, hi_v) - hi_r;
                            if d_hi <= 0.0 {
                                sample = sample.blend_over_premul(highlight_col, 1.0);
                            }
                        }

                        acc_r += sample.r;
                        acc_g += sample.g;
                        acc_b += sample.b;
                        acc_a += sample.a;
                    }
                }

                let idx = ((y * size + x) * 4) as usize;
                let a = (acc_a * inv_samples * 255.0).round().clamp(0.0, 255.0) as u8;
                let r = (acc_r * inv_samples * 255.0)
                    .round()
                    .clamp(0.0, a as f64) as u8;
                let g = (acc_g * inv_samples * 255.0)
                    .round()
                    .clamp(0.0, a as f64) as u8;
                let b = (acc_b * inv_samples * 255.0)
                    .round()
                    .clamp(0.0, a as f64) as u8;

                bgra[idx] = b;
                bgra[idx + 1] = g;
                bgra[idx + 2] = r;
                bgra[idx + 3] = a;
            }
        }

        Some(CursorBitmap {
            width: size,
            height: size,
            hotspot_x,
            hotspot_y,
            bgra,
        })
    } else {
        let (fr, fg, fb) = parse_hex_rgb(toy_color_hex, (0xC8, 0xEB, 0x4A));
        let fill_col = RgbaF::from_u8(fr, fg, fb, 1.0);
        let seam_col = RgbaF::from_u8(0xFF, 0xFF, 0xFF, 0.96);

        let cx = s * 0.5;
        let cy = s * 0.5;
        let r_ball = s * 0.375;
        let outline_w = (s * 0.052).max(1.5);
        let rim_w = (s * 0.032).max(1.0);
        let seam_half_w = (s * 0.036).max(0.9);
        let seam_offset = r_ball * 0.56;
        let seam_r = r_ball * 0.64;

        let spec_cx = cx - r_ball * 0.34;
        let spec_cy = cy - r_ball * 0.34;
        let spec_r = (r_ball * 0.20).max(1.2);

        for y in 0..size {
            for x in 0..size {
                let mut acc_r = 0.0;
                let mut acc_g = 0.0;
                let mut acc_b = 0.0;
                let mut acc_a = 0.0;

                for sy in 0..SS {
                    for sx in 0..SS {
                        let px = x as f64 + (sx as f64 + 0.5) * inv_ss;
                        let py = y as f64 + (sy as f64 + 0.5) * inv_ss;
                        let d = sd_circle(px, py, cx, cy, r_ball);

                        let mut sample = RgbaF {
                            r: 0.0,
                            g: 0.0,
                            b: 0.0,
                            a: 0.0,
                        };

                        if d <= outline_w + rim_w {
                            sample = sample.blend_over_premul(rim_col, 1.0);
                        }
                        if d <= outline_w {
                            sample = sample.blend_over_premul(outline_col, 1.0);
                        }
                        if d <= 0.0 {
                            sample = sample.blend_over_premul(fill_col, 1.0);

                            let dx = px - cx;
                            let dy = py - cy;
                            let d_left_seam = ((dx + seam_offset).hypot(dy) - seam_r).abs();
                            let d_right_seam = ((dx - seam_offset).hypot(dy) - seam_r).abs();
                            if d_left_seam <= seam_half_w || d_right_seam <= seam_half_w {
                                sample = sample.blend_over_premul(seam_col, 1.0);
                            }

                            if sd_circle(px, py, spec_cx, spec_cy, spec_r) <= 0.0 {
                                sample = sample.blend_over_premul(highlight_col, 1.0);
                            }
                        }

                        acc_r += sample.r;
                        acc_g += sample.g;
                        acc_b += sample.b;
                        acc_a += sample.a;
                    }
                }

                let idx = ((y * size + x) * 4) as usize;
                let a = (acc_a * inv_samples * 255.0).round().clamp(0.0, 255.0) as u8;
                let r = (acc_r * inv_samples * 255.0)
                    .round()
                    .clamp(0.0, a as f64) as u8;
                let g = (acc_g * inv_samples * 255.0)
                    .round()
                    .clamp(0.0, a as f64) as u8;
                let b = (acc_b * inv_samples * 255.0)
                    .round()
                    .clamp(0.0, a as f64) as u8;

                bgra[idx] = b;
                bgra[idx + 1] = g;
                bgra[idx + 2] = r;
                bgra[idx + 3] = a;
            }
        }

        Some(CursorBitmap {
            width: size,
            height: size,
            hotspot_x: size / 2,
            hotspot_y: size / 2,
            bgra,
        })
    }
}

#[cfg(windows)]
mod platform {
    use super::render_toy_cursor_bgra;
    use std::ffi::c_void;
    use std::ptr;
    use std::sync::atomic::{AtomicBool, Ordering};
    use std::sync::Mutex;
    use windows_sys::Win32::Graphics::Gdi::{
        CreateBitmap, CreateDIBSection, DeleteObject, GetDC, ReleaseDC, BITMAPINFO,
        BITMAPV5HEADER, BI_BITFIELDS, DIB_RGB_COLORS,
    };
    use windows_sys::Win32::UI::WindowsAndMessaging::{
        CreateIconIndirect, DestroyIcon, SetSystemCursor, SystemParametersInfoW, ICONINFO,
        OCR_NORMAL, SPI_SETCURSORS,
    };

    static CURSOR_REPLACED: AtomicBool = AtomicBool::new(false);
    static LAST_SIGNATURE: Mutex<Option<(String, String, u64)>> = Mutex::new(None);

    pub fn sync_windows_cursor(
        cursor_mode: &str,
        pointer_mode: &str,
        toy_color: &str,
        toy_size: f64,
    ) {
        let overlay_active = cursor_mode != "normal" && cursor_mode != "off";
        let wants_toy_cursor =
            overlay_active && (pointer_mode == "bone" || pointer_mode == "ball");

        if !wants_toy_cursor {
            if let Ok(mut sig) = LAST_SIGNATURE.try_lock() {
                *sig = None;
            }
            if CURSOR_REPLACED.swap(false, Ordering::SeqCst) {
                restore_system_cursors();
            }
            return;
        }

        let normalized_size = if toy_size.is_finite() {
            toy_size
        } else {
            18.0
        };
        let sig = (
            pointer_mode.to_string(),
            toy_color.to_string(),
            normalized_size.to_bits(),
        );

        if CURSOR_REPLACED.load(Ordering::SeqCst) {
            if let Ok(guard) = LAST_SIGNATURE.lock() {
                if guard.as_ref() == Some(&sig) {
                    return;
                }
            }
        }

        let Some(bmp) = render_toy_cursor_bgra(pointer_mode, toy_color, normalized_size) else {
            return;
        };

        unsafe {
            let mut bi: BITMAPV5HEADER = std::mem::zeroed();
            bi.bV5Size = std::mem::size_of::<BITMAPV5HEADER>() as u32;
            bi.bV5Width = bmp.width as i32;
            bi.bV5Height = -(bmp.height as i32); // negative => top-down DIB
            bi.bV5Planes = 1;
            bi.bV5BitCount = 32;
            bi.bV5Compression = BI_BITFIELDS;
            bi.bV5RedMask = 0x00FF_0000;
            bi.bV5GreenMask = 0x0000_FF00;
            bi.bV5BlueMask = 0x0000_00FF;
            bi.bV5AlphaMask = 0xFF00_0000;

            let hdc = GetDC(ptr::null_mut());
            let mut bits_ptr: *mut c_void = ptr::null_mut();
            let hbm_color = CreateDIBSection(
                hdc,
                (&bi as *const BITMAPV5HEADER).cast::<BITMAPINFO>(),
                DIB_RGB_COLORS,
                &mut bits_ptr,
                ptr::null_mut(),
                0,
            );
            if !hdc.is_null() {
                ReleaseDC(ptr::null_mut(), hdc);
            }

            if hbm_color.is_null() || bits_ptr.is_null() {
                if !hbm_color.is_null() {
                    DeleteObject(hbm_color);
                }
                eprintln!("[pom-cursor] CreateDIBSection failed for native toy cursor");
                return;
            }

            ptr::copy_nonoverlapping(
                bmp.bgra.as_ptr(),
                bits_ptr.cast::<u8>(),
                bmp.bgra.len(),
            );

            let mask_stride = ((bmp.width as usize + 15) / 16) * 2;
            let mask_bits = vec![0u8; mask_stride * bmp.height as usize];
            let hbm_mask = CreateBitmap(
                bmp.width as i32,
                bmp.height as i32,
                1,
                1,
                mask_bits.as_ptr().cast(),
            );
            if hbm_mask.is_null() {
                DeleteObject(hbm_color);
                eprintln!("[pom-cursor] CreateBitmap failed for cursor mask");
                return;
            }

            let icon_info = ICONINFO {
                fIcon: 0,
                xHotspot: bmp.hotspot_x,
                yHotspot: bmp.hotspot_y,
                hbmMask: hbm_mask,
                hbmColor: hbm_color,
            };
            let hcursor = CreateIconIndirect(&icon_info);
            DeleteObject(hbm_color);
            DeleteObject(hbm_mask);

            if hcursor.is_null() {
                eprintln!("[pom-cursor] CreateIconIndirect failed");
                return;
            }

            // Win32 SetSystemCursor takes ownership and destroys `hcursor` when it succeeds.
            if SetSystemCursor(hcursor, OCR_NORMAL) != 0 {
                CURSOR_REPLACED.store(true, Ordering::SeqCst);
                if let Ok(mut guard) = LAST_SIGNATURE.lock() {
                    *guard = Some(sig);
                }
            } else {
                DestroyIcon(hcursor);
                eprintln!("[pom-cursor] SetSystemCursor failed");
            }
        }
    }

    pub fn restore_system_cursors() {
        if let Ok(mut guard) = LAST_SIGNATURE.try_lock() {
            *guard = None;
        }
        unsafe {
            SystemParametersInfoW(SPI_SETCURSORS, 0, ptr::null_mut(), 0);
        }
        CURSOR_REPLACED.store(false, Ordering::SeqCst);
    }
}

#[cfg(not(windows))]
mod platform {
    pub fn sync_windows_cursor(
        _cursor_mode: &str,
        _pointer_mode: &str,
        _toy_color: &str,
        _toy_size: f64,
    ) {
    }

    pub fn restore_system_cursors() {}
}

pub use platform::{restore_system_cursors, sync_windows_cursor};

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parse_hex_rgb_parses_valid_and_falls_back_on_invalid() {
        let fb = (10, 20, 30);
        assert_eq!(parse_hex_rgb("#FFE8A3", fb), (255, 232, 163));
        assert_eq!(parse_hex_rgb("c8ea4e", fb), (200, 234, 78));
        assert_eq!(parse_hex_rgb("  #112233  ", fb), (0x11, 0x22, 0x33));

        assert_eq!(parse_hex_rgb("", fb), fb);
        assert_eq!(parse_hex_rgb("#FFF", fb), fb);
        assert_eq!(parse_hex_rgb("#GGGGGG", fb), fb);
        assert_eq!(parse_hex_rgb("not-a-color", fb), fb);
    }

    #[test]
    fn render_toy_cursor_bgra_returns_none_for_system_and_pet() {
        assert!(render_toy_cursor_bgra("system", "#FFE8A3", 18.0).is_none());
        assert!(render_toy_cursor_bgra("pet", "#FFE8A3", 18.0).is_none());
        assert!(render_toy_cursor_bgra("unknown", "#FFE8A3", 18.0).is_none());
    }

    #[test]
    fn render_toy_cursor_bgra_bone_has_valid_bounds_hotspot_and_opaque_pixels() {
        let bmp = render_toy_cursor_bgra("bone", "#FFE8A3", 18.0)
            .expect("bone mode must produce bitmap");
        assert_eq!(bmp.width, 28);
        assert_eq!(bmp.width, bmp.height);
        assert_eq!(bmp.bgra.len(), (bmp.width * bmp.height * 4) as usize);
        assert!(bmp.hotspot_x < bmp.width);
        assert!(bmp.hotspot_y < bmp.height);

        let opaque_count = bmp
            .bgra
            .chunks_exact(4)
            .filter(|px| px[3] > 200)
            .count();
        assert!(opaque_count > 40, "bone cursor should have opaque pixels");

        // Hotspot itself should land on the solid bone tip (not transparent background).
        let hs_idx = ((bmp.hotspot_y * bmp.width + bmp.hotspot_x) * 4) as usize;
        assert!(
            bmp.bgra[hs_idx + 3] > 200,
            "bone hotspot ({}, {}) should be opaque, alpha={}",
            bmp.hotspot_x,
            bmp.hotspot_y,
            bmp.bgra[hs_idx + 3]
        );

        let medium = render_toy_cursor_bgra("bone", "#FFE8A3", 48.0).expect("medium bone");
        assert_eq!(medium.width, 72);
        let large = render_toy_cursor_bgra("bone", "#FFE8A3", 128.0).expect("large bone");
        assert_eq!(large.width, 128);
        let large_hs_idx = ((large.hotspot_y * large.width + large.hotspot_x) * 4) as usize;
        assert!(large.bgra[large_hs_idx + 3] > 200);
    }

    #[test]
    fn render_toy_cursor_bgra_ball_has_centered_hotspot_and_opaque_center() {
        let bmp = render_toy_cursor_bgra("ball", "#C8EA4E", 24.0)
            .expect("ball mode must produce bitmap");
        assert!(bmp.width >= 28 && bmp.width <= 128);
        assert_eq!(bmp.width, 36);
        assert_eq!(bmp.width, bmp.height);
        assert_eq!(bmp.hotspot_x, bmp.width / 2);
        assert_eq!(bmp.hotspot_y, bmp.height / 2);

        let center_idx = ((bmp.hotspot_y * bmp.width + bmp.hotspot_x) * 4) as usize;
        assert_eq!(bmp.bgra[center_idx + 3], 255);

        let max_ball = render_toy_cursor_bgra("ball", "#C8EA4E", 86.0).expect("max ball");
        assert_eq!(max_ball.width, 128);
    }

    #[test]
    #[ignore]
    fn export_visual_proof_ppm() {
        let out_path = std::env::var("WIN_CURSOR_PROOF_PPM")
            .unwrap_or_else(|_| "win_cursor_proof.ppm".to_string());
        let samples = [
            render_toy_cursor_bgra("bone", "#FFE8A3", 32.0).expect("bone 32"),
            render_toy_cursor_bgra("bone", "#FFE8A3", 80.0).expect("bone 80"),
            render_toy_cursor_bgra("ball", "#C8EA4E", 32.0).expect("ball 32"),
        ];

        let pad = 16usize;
        let max_h = samples.iter().map(|b| b.height as usize).max().unwrap_or(120);
        let row_w: usize = pad + samples.iter().map(|b| b.width as usize + pad).sum::<usize>();
        let row_h = max_h + pad * 2;
        let total_w = row_w;
        let total_h = row_h * 2;
        let mut rgb = vec![0u8; total_w * total_h * 3];

        let backgrounds = [(0xF5u8, 0xF5u8, 0xF5u8), (0x18u8, 0x18u8, 0x1Bu8)];
        for (row_idx, &(bg_r, bg_g, bg_b)) in backgrounds.iter().enumerate() {
            let row_y0 = row_idx * row_h;
            for y in row_y0..(row_y0 + row_h) {
                for x in 0..total_w {
                    let i = (y * total_w + x) * 3;
                    rgb[i] = bg_r;
                    rgb[i + 1] = bg_g;
                    rgb[i + 2] = bg_b;
                }
            }

            let mut cur_x = pad;
            for bmp in &samples {
                let bw = bmp.width as usize;
                let bh = bmp.height as usize;
                let ox = cur_x;
                let oy = row_y0 + pad + (max_h - bh) / 2;

                for y in 0..bh {
                    for x in 0..bw {
                        let s_idx = (y * bw + x) * 4;
                        let sb = bmp.bgra[s_idx] as f64;
                        let sg = bmp.bgra[s_idx + 1] as f64;
                        let sr = bmp.bgra[s_idx + 2] as f64;
                        let sa = bmp.bgra[s_idx + 3] as f64 / 255.0;
                        let inv = 1.0 - sa;

                        // Premultiplied src over opaque bg
                        let d_idx = ((oy + y) * total_w + (ox + x)) * 3;
                        rgb[d_idx] = (sr + bg_r as f64 * inv).round().clamp(0.0, 255.0) as u8;
                        rgb[d_idx + 1] = (sg + bg_g as f64 * inv).round().clamp(0.0, 255.0) as u8;
                        rgb[d_idx + 2] = (sb + bg_b as f64 * inv).round().clamp(0.0, 255.0) as u8;
                    }
                }

                // Bright red 3px crosshair marking (hotspot_x, hotspot_y)
                let hx = (ox + bmp.hotspot_x as usize) as isize;
                let hy = (oy + bmp.hotspot_y as usize) as isize;
                for d in -1isize..=1isize {
                    for (px, py) in [(hx + d, hy), (hx, hy + d)] {
                        if px >= 0
                            && py >= 0
                            && (px as usize) < total_w
                            && (py as usize) < total_h
                        {
                            let c_idx = ((py as usize) * total_w + (px as usize)) * 3;
                            rgb[c_idx] = 255;
                            rgb[c_idx + 1] = 0;
                            rgb[c_idx + 2] = 0;
                        }
                    }
                }

                cur_x += bw + pad;
            }
        }

        let mut out = format!("P6\n{} {}\n255\n", total_w, total_h).into_bytes();
        out.extend_from_slice(&rgb);
        std::fs::write(&out_path, out).expect("write proof ppm");
    }
}
