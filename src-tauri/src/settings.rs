use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::fs;
use std::path::PathBuf;
use tauri::{AppHandle, Manager};

fn default_toy_follow_distance() -> f64 {
    52.0
}

fn default_approach_toy_on_idle() -> bool {
    true
}

fn default_sound_volume() -> f64 {
    1.5
}

fn default_companion_mode() -> String {
    "cursor".to_string()
}

fn default_wander_tool() -> String {
    "normal".to_string()
}

fn default_wander_avoid_radius() -> f64 {
    110.0
}

fn default_window_perch_enabled() -> bool {
    true
}

fn default_wander_cursor_reaction() -> String {
    "fade".to_string()
}

fn default_reminder_enabled() -> bool {
    false
}

fn default_reminder_interval_min() -> u32 {
    45
}

fn default_active_pet_id() -> String {
    crate::pet_store::BUILTIN_PET_ID.to_string()
}

fn default_sound_frequency() -> String {
    "normal".to_string()
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase", default)]
pub struct ExtraPetConfig {
    pub id: String,
    pub name: String,
    pub pet_pack_id: String,
    pub companion_mode: String,
    pub pet_size: u32,
    pub idle_behavior: String,
}

impl Default for ExtraPetConfig {
    fn default() -> Self {
        Self {
            id: String::new(),
            name: String::new(),
            pet_pack_id: crate::pet_store::BUILTIN_PET_ID.to_string(),
            companion_mode: "wander".to_string(),
            pet_size: 64,
            idle_behavior: "playful".to_string(),
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct AppSettings {
    pub lang: String,
    pub cursor_mode: String,
    pub pointer_mode: String,
    pub ball_color: String,
    pub bone_color: String,
    pub pet_size: u32,
    pub toy_size: u32,
    pub follow_speed: f64,
    #[serde(default = "default_toy_follow_distance")]
    pub toy_follow_distance: f64,
    #[serde(default = "default_approach_toy_on_idle")]
    pub approach_toy_on_idle: bool,
    pub opacity: f64,
    pub idle_behavior: String,
    pub dust_puffs: bool,
    pub show_bubbles: bool,
    pub sound_enabled: bool,
    pub sound_volume: f64,
    #[serde(default)]
    pub custom_sound_name: Option<String>,
    #[serde(default)]
    pub custom_sound_data_url: Option<String>,
    #[serde(default)]
    pub custom_yip_data_url: Option<String>,
    #[serde(default)]
    pub custom_yawn_data_url: Option<String>,
    #[serde(default)]
    pub custom_sprites: HashMap<String, String>,
    pub run_at_startup: bool,
    pub hotkey: String,
    #[serde(default = "default_companion_mode")]
    pub companion_mode: String,
    #[serde(default = "default_wander_tool")]
    pub wander_tool: String,
    #[serde(default = "default_wander_avoid_radius")]
    pub wander_avoid_radius: f64,
    #[serde(default = "default_window_perch_enabled")]
    pub window_perch_enabled: bool,
    #[serde(default = "default_wander_cursor_reaction")]
    pub wander_cursor_reaction: String,
    #[serde(default = "default_reminder_enabled")]
    pub reminder_enabled: bool,
    #[serde(default = "default_reminder_interval_min")]
    pub reminder_interval_min: u32,
    #[serde(default = "default_active_pet_id")]
    pub active_pet_id: String,
    #[serde(default = "default_sound_frequency")]
    pub sound_frequency: String,
    #[serde(default)]
    pub action_sounds_enabled: HashMap<String, bool>,
    #[serde(default)]
    pub extra_pets: Vec<ExtraPetConfig>,
}

impl Default for AppSettings {
    fn default() -> Self {
        Self {
            lang: "vi".to_string(),
            cursor_mode: "illustrated".to_string(),
            pointer_mode: "bone".to_string(),
            ball_color: "#C8EB4A".to_string(),
            bone_color: "#FFE8A3".to_string(),
            pet_size: 72,
            toy_size: 18,
            follow_speed: 1.85,
            toy_follow_distance: default_toy_follow_distance(),
            approach_toy_on_idle: default_approach_toy_on_idle(),
            opacity: 1.0,
            idle_behavior: "playful".to_string(),
            dust_puffs: true,
            show_bubbles: true,
            sound_enabled: true,
            sound_volume: default_sound_volume(),
            custom_sound_name: None,
            custom_sound_data_url: None,
            custom_yip_data_url: None,
            custom_yawn_data_url: None,
            custom_sprites: HashMap::new(),
            run_at_startup: true,
            hotkey: "CommandOrControl+Shift+P".to_string(),
            companion_mode: default_companion_mode(),
            wander_tool: default_wander_tool(),
            wander_avoid_radius: default_wander_avoid_radius(),
            window_perch_enabled: default_window_perch_enabled(),
            wander_cursor_reaction: default_wander_cursor_reaction(),
            reminder_enabled: default_reminder_enabled(),
            reminder_interval_min: default_reminder_interval_min(),
            active_pet_id: default_active_pet_id(),
            sound_frequency: default_sound_frequency(),
            action_sounds_enabled: HashMap::new(),
            extra_pets: Vec::new(),
        }
    }
}

fn is_valid_audio_data_url(data_url: &str) -> bool {
    data_url.starts_with("data:audio/") && data_url.len() <= 2_200_000
}

pub fn sanitize_settings(settings: &mut AppSettings) {
    if !matches!(
        settings.pointer_mode.as_str(),
        "system" | "pet" | "ball" | "bone"
    ) {
        settings.pointer_mode = "bone".to_string();
    }

    if !matches!(
        settings.idle_behavior.as_str(),
        "playful" | "calm" | "awake"
    ) {
        settings.idle_behavior = "playful".to_string();
    }

    settings.pet_size = settings.pet_size.clamp(32, 360);
    settings.toy_size = settings.toy_size.clamp(16, 128);

    if !settings.toy_follow_distance.is_finite() {
        settings.toy_follow_distance = default_toy_follow_distance();
    } else {
        settings.toy_follow_distance = settings.toy_follow_distance.clamp(20.0, 360.0);
    }

    if !settings.sound_volume.is_finite() {
        settings.sound_volume = default_sound_volume();
    } else {
        settings.sound_volume = settings.sound_volume.clamp(0.0, 3.0);
    }

    if let Some(ref data_url) = settings.custom_sound_data_url {
        if !is_valid_audio_data_url(data_url) {
            settings.custom_sound_data_url = None;
            settings.custom_sound_name = None;
        }
    }

    if let Some(ref data_url) = settings.custom_yip_data_url {
        if !is_valid_audio_data_url(data_url) {
            settings.custom_yip_data_url = None;
        }
    }

    if let Some(ref data_url) = settings.custom_yawn_data_url {
        if !is_valid_audio_data_url(data_url) {
            settings.custom_yawn_data_url = None;
        }
    }

    let mut kept_sprites = 0usize;
    settings.custom_sprites.retain(|key, value| {
        if kept_sprites >= 40 {
            return false;
        }
        let valid_key = !key.is_empty()
            && key.len() <= 32
            && key.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'_');
        let valid_val = value.starts_with("data:image/") && value.len() <= 450_000;
        if valid_key && valid_val {
            kept_sprites += 1;
            true
        } else {
            false
        }
    });

    if !matches!(settings.companion_mode.as_str(), "cursor" | "wander") {
        settings.companion_mode = default_companion_mode();
    }

    if !matches!(settings.wander_tool.as_str(), "normal" | "toy" | "glove") {
        settings.wander_tool = default_wander_tool();
    }

    if !settings.wander_avoid_radius.is_finite() {
        settings.wander_avoid_radius = default_wander_avoid_radius();
    } else {
        settings.wander_avoid_radius = settings.wander_avoid_radius.clamp(60.0, 200.0);
    }

    if !matches!(
        settings.wander_cursor_reaction.as_str(),
        "fade" | "flee" | "watch"
    ) {
        settings.wander_cursor_reaction = default_wander_cursor_reaction();
    }

    settings.reminder_interval_min = settings.reminder_interval_min.clamp(15, 120);

    settings.active_pet_id = crate::pet_store::sanitize_id(&settings.active_pet_id)
        .unwrap_or_else(default_active_pet_id);

    if !matches!(
        settings.sound_frequency.as_str(),
        "off" | "low" | "normal" | "high"
    ) {
        settings.sound_frequency = default_sound_frequency();
    }

    let mut kept_action_sounds = 0usize;
    settings.action_sounds_enabled.retain(|key, _| {
        if kept_action_sounds >= 64 {
            return false;
        }
        if crate::pet_store::sanitize_id(key).is_some() {
            kept_action_sounds += 1;
            true
        } else {
            false
        }
    });

    settings.extra_pets.truncate(4);
    for (idx, pet) in settings.extra_pets.iter_mut().enumerate() {
        pet.id = crate::pet_store::sanitize_id(&pet.id)
            .unwrap_or_else(|| format!("extra-{}", idx + 1));
        pet.name = pet.name.trim().chars().take(40).collect();
        pet.pet_pack_id = crate::pet_store::sanitize_id(&pet.pet_pack_id)
            .unwrap_or_else(default_active_pet_id);
        if !matches!(pet.companion_mode.as_str(), "wander" | "cursor") {
            pet.companion_mode = "wander".to_string();
        }
        pet.pet_size = pet.pet_size.clamp(32, 360);
        if !matches!(pet.idle_behavior.as_str(), "playful" | "calm" | "awake") {
            pet.idle_behavior = "playful".to_string();
        }
    }
}

fn settings_file_path(app: &AppHandle) -> Result<PathBuf, String> {
    let dir = app
        .path()
        .app_config_dir()
        .map_err(|e| format!("Failed to resolve app_config_dir: {e}"))?;
    fs::create_dir_all(&dir).map_err(|e| format!("Failed to create config dir: {e}"))?;
    Ok(dir.join("settings.json"))
}

pub fn load_settings_file(app: &AppHandle) -> AppSettings {
    let Ok(path) = settings_file_path(app) else {
        return AppSettings::default();
    };
    let Ok(raw) = fs::read_to_string(path) else {
        return AppSettings::default();
    };
    let mut settings = serde_json::from_str::<AppSettings>(&raw).unwrap_or_default();
    sanitize_settings(&mut settings);
    settings
}

pub fn save_settings_file(app: &AppHandle, settings: &AppSettings) -> Result<(), String> {
    let mut sanitized = settings.clone();
    sanitize_settings(&mut sanitized);
    let path = settings_file_path(app)?;
    let json = serde_json::to_string_pretty(&sanitized)
        .map_err(|e| format!("Failed to serialize settings: {e}"))?;
    fs::write(path, json).map_err(|e| format!("Failed to write settings.json: {e}"))?;
    Ok(())
}

#[cfg(windows)]
pub fn set_startup_enabled(enabled: bool) {
    use std::os::windows::process::CommandExt;
    use std::process::Command;

    const CREATE_NO_WINDOW: u32 = 0x0800_0000;
    const REG_KEY: &str = r"HKCU\Software\Microsoft\Windows\CurrentVersion\Run";
    const VALUE_NAME: &str = "PomCursor";

    if enabled {
        if let Ok(exe) = std::env::current_exe() {
            let exe_arg = format!("\"{}\"", exe.display());
            let _ = Command::new("reg.exe")
                .creation_flags(CREATE_NO_WINDOW)
                .args([
                    "add",
                    REG_KEY,
                    "/v",
                    VALUE_NAME,
                    "/t",
                    "REG_SZ",
                    "/d",
                    &exe_arg,
                    "/f",
                ])
                .output();
        }
    } else {
        let _ = Command::new("reg.exe")
            .creation_flags(CREATE_NO_WINDOW)
            .args(["delete", REG_KEY, "/v", VALUE_NAME, "/f"])
            .output();
    }
}

#[cfg(target_os = "macos")]
pub fn set_startup_enabled(enabled: bool) {
    let Some(home) = std::env::var_os("HOME") else {
        return;
    };
    let launch_agents = PathBuf::from(home).join("Library/LaunchAgents");
    let plist_path = launch_agents.join("com.pomcursor.desktop.plist");

    if !enabled {
        let _ = fs::remove_file(plist_path);
        return;
    }

    let Ok(exe) = std::env::current_exe() else {
        return;
    };
    if fs::create_dir_all(&launch_agents).is_err() {
        return;
    }
    let escaped = exe
        .to_string_lossy()
        .replace('&', "&amp;")
        .replace('<', "&lt;")
        .replace('>', "&gt;");

    let plist = format!(
        r#"<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key>
  <string>com.pomcursor.desktop</string>
  <key>AssociatedBundleIdentifiers</key>
  <string>com.pomcursor.desktop</string>
  <key>ProgramArguments</key>
  <array>
    <string>{escaped}</string>
  </array>
  <key>RunAtLoad</key>
  <true/>
</dict>
</plist>
"#
    );
    let _ = fs::write(plist_path, plist);
}

#[cfg(not(any(windows, target_os = "macos")))]
pub fn set_startup_enabled(_enabled: bool) {}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn legacy_json_deserializes_with_new_defaults() {
        let legacy = r#"{
            "lang": "en",
            "cursorMode": "smooth3d",
            "petSize": 96
        }"#;
        let parsed: AppSettings = serde_json::from_str(legacy).expect("deserialize legacy json");
        assert_eq!(parsed.lang, "en");
        assert_eq!(parsed.cursor_mode, "smooth3d");
        assert_eq!(parsed.pet_size, 96);
        assert_eq!(parsed.toy_follow_distance, 52.0);
        assert!(parsed.approach_toy_on_idle);
        assert_eq!(parsed.sound_volume, 1.5);
        assert_eq!(parsed.custom_sound_name, None);
        assert_eq!(parsed.custom_sound_data_url, None);
        assert_eq!(parsed.companion_mode, "cursor");
        assert_eq!(parsed.wander_tool, "normal");
        assert_eq!(parsed.wander_avoid_radius, 110.0);
        assert!(parsed.window_perch_enabled);
        assert_eq!(parsed.wander_cursor_reaction, "fade");
        assert!(!parsed.reminder_enabled);
        assert_eq!(parsed.reminder_interval_min, 45);
    }

    #[test]
    fn sanitize_clamps_sizes_distance_and_rejects_invalid_audio_data_url() {
        let mut s = AppSettings {
            pet_size: 8,
            toy_size: 4,
            toy_follow_distance: 5.0,
            custom_sound_name: Some("bad.mp3".to_string()),
            custom_sound_data_url: Some("https://evil.example/a.mp3".to_string()),
            ..Default::default()
        };
        sanitize_settings(&mut s);
        assert_eq!(s.pet_size, 32);
        assert_eq!(s.toy_size, 16);
        assert_eq!(s.toy_follow_distance, 20.0);
        assert_eq!(s.custom_sound_data_url, None);
        assert_eq!(s.custom_sound_name, None);

        let mut too_big = AppSettings {
            pet_size: 999,
            toy_size: 512,
            toy_follow_distance: 999.0,
            custom_sound_name: Some("big.wav".to_string()),
            custom_sound_data_url: Some(format!("data:audio/wav;base64,{}", "A".repeat(2_200_000))),
            ..Default::default()
        };
        sanitize_settings(&mut too_big);
        assert_eq!(too_big.pet_size, 360);
        assert_eq!(too_big.toy_size, 128);
        assert_eq!(too_big.toy_follow_distance, 360.0);
        assert_eq!(too_big.custom_sound_data_url, None);
        assert_eq!(too_big.custom_sound_name, None);

        let mut valid = AppSettings {
            pet_size: 240,
            toy_size: 80,
            toy_follow_distance: f64::NAN,
            custom_sound_name: Some("bark.wav".to_string()),
            custom_sound_data_url: Some("data:audio/wav;base64,UklGRg==".to_string()),
            ..Default::default()
        };
        sanitize_settings(&mut valid);
        assert_eq!(valid.pet_size, 240);
        assert_eq!(valid.toy_size, 80);
        assert_eq!(valid.toy_follow_distance, 52.0);
        assert_eq!(valid.custom_sound_name.as_deref(), Some("bark.wav"));
        assert!(valid.custom_sound_data_url.is_some());
    }

    #[test]
    fn sanitize_pointer_mode_accepts_system_and_defaults_invalid_to_bone() {
        for mode in ["system", "pet", "ball", "bone"] {
            let mut s = AppSettings {
                pointer_mode: mode.to_string(),
                ..Default::default()
            };
            sanitize_settings(&mut s);
            assert_eq!(s.pointer_mode, mode);
        }

        for invalid in ["", "laser", "cursor"] {
            let mut s = AppSettings {
                pointer_mode: invalid.to_string(),
                ..Default::default()
            };
            sanitize_settings(&mut s);
            assert_eq!(s.pointer_mode, "bone");
        }
    }

    #[test]
    fn sanitize_clamps_sound_volume_with_finite_fallback() {
        let mut low = AppSettings {
            sound_volume: -0.5,
            ..Default::default()
        };
        sanitize_settings(&mut low);
        assert_eq!(low.sound_volume, 0.0);

        let mut high = AppSettings {
            sound_volume: 5.0,
            ..Default::default()
        };
        sanitize_settings(&mut high);
        assert_eq!(high.sound_volume, 3.0);

        let mut boosted = AppSettings {
            sound_volume: 2.4,
            ..Default::default()
        };
        sanitize_settings(&mut boosted);
        assert_eq!(boosted.sound_volume, 2.4);

        for non_finite in [f64::NAN, f64::INFINITY, f64::NEG_INFINITY] {
            let mut invalid = AppSettings {
                sound_volume: non_finite,
                ..Default::default()
            };
            sanitize_settings(&mut invalid);
            assert_eq!(invalid.sound_volume, 1.5);
        }
    }

    #[test]
    fn sanitize_idle_behavior_preserves_valid_modes_and_defaults_invalid_to_playful() {
        for mode in ["playful", "calm", "awake"] {
            let mut s = AppSettings {
                idle_behavior: mode.to_string(),
                ..Default::default()
            };
            sanitize_settings(&mut s);
            assert_eq!(s.idle_behavior, mode);
        }

        for invalid in ["", "sleepy", "nap", "hyper"] {
            let mut s = AppSettings {
                idle_behavior: invalid.to_string(),
                ..Default::default()
            };
            sanitize_settings(&mut s);
            assert_eq!(s.idle_behavior, "playful");
        }
    }

    #[test]
    fn wander_fields_deserialize_camel_case_and_sanitize() {
        let json = r#"{
            "companionMode": "wander",
            "wanderTool": "glove",
            "wanderAvoidRadius": 145.5,
            "windowPerchEnabled": false
        }"#;
        let mut parsed: AppSettings = serde_json::from_str(json).expect("deserialize wander json");
        sanitize_settings(&mut parsed);
        assert_eq!(parsed.companion_mode, "wander");
        assert_eq!(parsed.wander_tool, "glove");
        assert_eq!(parsed.wander_avoid_radius, 145.5);
        assert!(!parsed.window_perch_enabled);

        for mode in ["cursor", "wander"] {
            let mut s = AppSettings {
                companion_mode: mode.to_string(),
                ..Default::default()
            };
            sanitize_settings(&mut s);
            assert_eq!(s.companion_mode, mode);
        }
        for invalid in ["", "roam", "desktop"] {
            let mut s = AppSettings {
                companion_mode: invalid.to_string(),
                ..Default::default()
            };
            sanitize_settings(&mut s);
            assert_eq!(s.companion_mode, "cursor");
        }

        for tool in ["normal", "toy", "glove"] {
            let mut s = AppSettings {
                wander_tool: tool.to_string(),
                ..Default::default()
            };
            sanitize_settings(&mut s);
            assert_eq!(s.wander_tool, tool);
        }
        for invalid in ["", "ball", "bone", "hand"] {
            let mut s = AppSettings {
                wander_tool: invalid.to_string(),
                ..Default::default()
            };
            sanitize_settings(&mut s);
            assert_eq!(s.wander_tool, "normal");
        }

        let mut low = AppSettings {
            wander_avoid_radius: 10.0,
            ..Default::default()
        };
        sanitize_settings(&mut low);
        assert_eq!(low.wander_avoid_radius, 60.0);

        let mut high = AppSettings {
            wander_avoid_radius: 400.0,
            ..Default::default()
        };
        sanitize_settings(&mut high);
        assert_eq!(high.wander_avoid_radius, 200.0);

        for non_finite in [f64::NAN, f64::INFINITY, f64::NEG_INFINITY] {
            let mut invalid = AppSettings {
                wander_avoid_radius: non_finite,
                ..Default::default()
            };
            sanitize_settings(&mut invalid);
            assert_eq!(invalid.wander_avoid_radius, 110.0);
        }
    }

    #[test]
    fn sanitize_custom_sprites_and_extra_audio_data_urls() {
        let mut sprites = HashMap::new();
        sprites.insert(
            "idle_1".to_string(),
            "data:image/png;base64,iVBORw0KGgo=".to_string(),
        );
        sprites.insert(
            "bad_url".to_string(),
            "http://evil.example/pet.png".to_string(),
        );
        sprites.insert(
            "too_big".to_string(),
            format!("data:image/png;base64,{}", "A".repeat(450_000)),
        );
        sprites.insert(
            "bad-key!".to_string(),
            "data:image/png;base64,iVBORw0KGgo=".to_string(),
        );
        sprites.insert(
            "".to_string(),
            "data:image/png;base64,iVBORw0KGgo=".to_string(),
        );
        sprites.insert(
            "k".repeat(33),
            "data:image/png;base64,iVBORw0KGgo=".to_string(),
        );

        let mut s = AppSettings {
            custom_sprites: sprites,
            custom_yip_data_url: Some("data:audio/wav;base64,UklGRg==".to_string()),
            custom_yawn_data_url: Some("https://evil.example/yawn.wav".to_string()),
            ..Default::default()
        };
        sanitize_settings(&mut s);

        assert_eq!(s.custom_sprites.len(), 1);
        assert_eq!(
            s.custom_sprites.get("idle_1").map(String::as_str),
            Some("data:image/png;base64,iVBORw0KGgo=")
        );
        assert!(!s.custom_sprites.contains_key("bad_url"));
        assert!(!s.custom_sprites.contains_key("too_big"));
        assert!(!s.custom_sprites.contains_key("bad-key!"));
        assert!(s.custom_yip_data_url.is_some());
        assert_eq!(s.custom_yawn_data_url, None);

        // Enforce 40-entry cap on valid sprites
        let mut many = HashMap::new();
        for i in 0..45 {
            many.insert(
                format!("frame_{i}"),
                "data:image/png;base64,iVBORw0KGgo=".to_string(),
            );
        }
        let mut capped = AppSettings {
            custom_sprites: many,
            ..Default::default()
        };
        sanitize_settings(&mut capped);
        assert_eq!(capped.custom_sprites.len(), 40);
    }

    #[test]
    fn sanitize_wander_cursor_reaction_and_reminder_fields() {
        let json = r#"{
            "wanderCursorReaction": "watch",
            "reminderEnabled": true,
            "reminderIntervalMin": 60
        }"#;
        let mut parsed: AppSettings = serde_json::from_str(json).expect("deserialize reminder json");
        sanitize_settings(&mut parsed);
        assert_eq!(parsed.wander_cursor_reaction, "watch");
        assert!(parsed.reminder_enabled);
        assert_eq!(parsed.reminder_interval_min, 60);

        for reaction in ["fade", "flee", "watch"] {
            let mut s = AppSettings {
                wander_cursor_reaction: reaction.to_string(),
                ..Default::default()
            };
            sanitize_settings(&mut s);
            assert_eq!(s.wander_cursor_reaction, reaction);
        }

        for invalid in ["", "ignore", "spin", "hide"] {
            let mut s = AppSettings {
                wander_cursor_reaction: invalid.to_string(),
                ..Default::default()
            };
            sanitize_settings(&mut s);
            assert_eq!(s.wander_cursor_reaction, "fade");
        }

        let mut low = AppSettings {
            reminder_interval_min: 1,
            ..Default::default()
        };
        sanitize_settings(&mut low);
        assert_eq!(low.reminder_interval_min, 15);

        let mut high = AppSettings {
            reminder_interval_min: 999,
            ..Default::default()
        };
        sanitize_settings(&mut high);
        assert_eq!(high.reminder_interval_min, 120);

        let mut mid = AppSettings {
            reminder_interval_min: 15,
            ..Default::default()
        };
        sanitize_settings(&mut mid);
        assert_eq!(mid.reminder_interval_min, 15);

        let mut max_ok = AppSettings {
            reminder_interval_min: 120,
            ..Default::default()
        };
        sanitize_settings(&mut max_ok);
        assert_eq!(max_ok.reminder_interval_min, 120);
    }

    #[test]
    fn sanitize_pet_pack_sound_freq_and_extra_pets() {
        let json = r#"{
            "activePetId": "pet-12345",
            "soundFrequency": "low",
            "actionSoundsEnabled": {
                "bark": true,
                "yawn": false,
                "../bad": true
            },
            "extraPets": [
                {
                    "id": "extra_1",
                    "name": "  Mochi  ",
                    "petPackId": "pet-12345",
                    "companionMode": "cursor",
                    "petSize": 48,
                    "idleBehavior": "calm"
                },
                {
                    "id": "../bad-id",
                    "name": "Tiny",
                    "petPackId": "bad/pack",
                    "companionMode": "fly",
                    "petSize": 10,
                    "idleBehavior": "hyper"
                },
                { "id": "p3" },
                { "id": "p4" },
                { "id": "p5-overflow" }
            ]
        }"#;
        let mut parsed: AppSettings =
            serde_json::from_str(json).expect("deserialize new settings fields");
        sanitize_settings(&mut parsed);

        assert_eq!(parsed.active_pet_id, "pet-12345");
        assert_eq!(parsed.sound_frequency, "low");
        assert_eq!(parsed.action_sounds_enabled.len(), 2);
        assert_eq!(parsed.action_sounds_enabled.get("bark"), Some(&true));
        assert_eq!(parsed.action_sounds_enabled.get("yawn"), Some(&false));
        assert!(!parsed.action_sounds_enabled.contains_key("../bad"));

        assert_eq!(parsed.extra_pets.len(), 4);
        assert_eq!(parsed.extra_pets[0].id, "extra_1");
        assert_eq!(parsed.extra_pets[0].name, "Mochi");
        assert_eq!(parsed.extra_pets[0].pet_pack_id, "pet-12345");
        assert_eq!(parsed.extra_pets[0].companion_mode, "cursor");
        assert_eq!(parsed.extra_pets[0].pet_size, 48);
        assert_eq!(parsed.extra_pets[0].idle_behavior, "calm");

        assert_eq!(parsed.extra_pets[1].id, "extra-2");
        assert_eq!(parsed.extra_pets[1].pet_pack_id, "builtin-pom");
        assert_eq!(parsed.extra_pets[1].companion_mode, "wander");
        assert_eq!(parsed.extra_pets[1].pet_size, 32);
        assert_eq!(parsed.extra_pets[1].idle_behavior, "playful");

        // Invalid active_pet_id and sound_frequency fall back cleanly
        let mut bad = AppSettings {
            active_pet_id: "../etc/passwd".to_string(),
            sound_frequency: "loud".to_string(),
            extra_pets: vec![ExtraPetConfig {
                pet_size: 999,
                ..Default::default()
            }],
            ..Default::default()
        };
        sanitize_settings(&mut bad);
        assert_eq!(bad.active_pet_id, "builtin-pom");
        assert_eq!(bad.sound_frequency, "normal");
        assert_eq!(bad.extra_pets[0].pet_size, 360);
    }
}
