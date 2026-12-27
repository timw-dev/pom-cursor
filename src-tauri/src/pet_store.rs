use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::fs;
use std::path::{Path, PathBuf};
use std::time::{SystemTime, UNIX_EPOCH};
use tauri::{AppHandle, Manager};

pub const BUILTIN_PET_ID: &str = "builtin-pom";

const MAX_IMAGE_BYTES: usize = 600_000;
const MAX_AUDIO_BYTES: usize = 2_000_000;

const IMAGE_EXTENSIONS: &[&str] = &["png", "webp", "jpg", "jpeg"];
const AUDIO_EXTENSIONS: &[&str] = &["wav", "mp3", "ogg", "m4a", "webm"];

const B64_TABLE: &[u8; 64] =
    b"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct PetPackMeta {
    pub id: String,
    pub name: String,
    pub species: String,
    pub builtin: bool,
    pub sprite_count: usize,
    pub sound_count: usize,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct PetPackAssets {
    pub pet_id: String,
    pub sprites: HashMap<String, String>,
    pub sounds: HashMap<String, String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct PetManifest {
    name: String,
    species: String,
}

pub fn sanitize_id(raw: &str) -> Option<String> {
    if raw.is_empty() || raw.len() > 40 || raw.contains("..") {
        return None;
    }
    if raw
        .bytes()
        .all(|b| b.is_ascii_alphanumeric() || b == b'-' || b == b'_')
    {
        Some(raw.to_string())
    } else {
        None
    }
}

pub fn base64_encode(input: &[u8]) -> String {
    if input.is_empty() {
        return String::new();
    }
    let mut out = String::with_capacity(input.len().div_ceil(3) * 4);
    for chunk in input.chunks(3) {
        let b0 = chunk[0] as u32;
        let b1 = chunk.get(1).copied().unwrap_or(0) as u32;
        let b2 = chunk.get(2).copied().unwrap_or(0) as u32;
        let n = (b0 << 16) | (b1 << 8) | b2;

        out.push(B64_TABLE[((n >> 18) & 0x3F) as usize] as char);
        out.push(B64_TABLE[((n >> 12) & 0x3F) as usize] as char);
        if chunk.len() > 1 {
            out.push(B64_TABLE[((n >> 6) & 0x3F) as usize] as char);
        } else {
            out.push('=');
        }
        if chunk.len() > 2 {
            out.push(B64_TABLE[(n & 0x3F) as usize] as char);
        } else {
            out.push('=');
        }
    }
    out
}

fn b64_val(b: u8) -> Option<u8> {
    match b {
        b'A'..=b'Z' => Some(b - b'A'),
        b'a'..=b'z' => Some(b - b'a' + 26),
        b'0'..=b'9' => Some(b - b'0' + 52),
        b'+' => Some(62),
        b'/' => Some(63),
        _ => None,
    }
}

pub fn base64_decode(input: &str) -> Option<Vec<u8>> {
    let clean: Vec<u8> = input
        .bytes()
        .filter(|b| !b.is_ascii_whitespace())
        .collect();
    if clean.is_empty() {
        return Some(Vec::new());
    }
    if clean.len() % 4 != 0 {
        return None;
    }

    let mut out = Vec::with_capacity((clean.len() / 4) * 3);
    let num_chunks = clean.len() / 4;
    for (idx, chunk) in clean.chunks_exact(4).enumerate() {
        let is_last = idx + 1 == num_chunks;
        let c0 = b64_val(chunk[0])?;
        let c1 = b64_val(chunk[1])?;

        match (chunk[2], chunk[3]) {
            (b'=', b'=') => {
                if !is_last {
                    return None;
                }
                let n = ((c0 as u32) << 18) | ((c1 as u32) << 12);
                out.push((n >> 16) as u8);
            }
            (b'=', _) => {
                return None;
            }
            (c2_byte, b'=') => {
                if !is_last {
                    return None;
                }
                let c2 = b64_val(c2_byte)?;
                let n = ((c0 as u32) << 18) | ((c1 as u32) << 12) | ((c2 as u32) << 6);
                out.push((n >> 16) as u8);
                out.push((n >> 8) as u8);
            }
            (c2_byte, c3_byte) => {
                let c2 = b64_val(c2_byte)?;
                let c3 = b64_val(c3_byte)?;
                let n = ((c0 as u32) << 18)
                    | ((c1 as u32) << 12)
                    | ((c2 as u32) << 6)
                    | (c3 as u32);
                out.push((n >> 16) as u8);
                out.push((n >> 8) as u8);
                out.push(n as u8);
            }
        }
    }
    Some(out)
}

pub fn parse_data_url(data_url: &str, expected_prefix: &str) -> Option<(&'static str, Vec<u8>)> {
    let rest = data_url.strip_prefix("data:")?;
    let (mime_raw, b64) = rest.split_once(";base64,")?;
    let mime = mime_raw
        .split(';')
        .next()
        .unwrap_or(mime_raw)
        .trim()
        .to_ascii_lowercase();
    let prefix = expected_prefix
        .strip_prefix("data:")
        .unwrap_or(expected_prefix)
        .to_ascii_lowercase();

    if !mime.starts_with(&prefix) {
        return None;
    }

    let (ext, max_bytes) = match mime.as_str() {
        "image/png" => ("png", MAX_IMAGE_BYTES),
        "image/webp" => ("webp", MAX_IMAGE_BYTES),
        "image/jpeg" => ("jpg", MAX_IMAGE_BYTES),
        "audio/wav" => ("wav", MAX_AUDIO_BYTES),
        "audio/mpeg" => ("mp3", MAX_AUDIO_BYTES),
        "audio/ogg" => ("ogg", MAX_AUDIO_BYTES),
        "audio/mp4" | "audio/x-m4a" => ("m4a", MAX_AUDIO_BYTES),
        "audio/webm" => ("webm", MAX_AUDIO_BYTES),
        _ => return None,
    };

    if b64.len() > max_bytes * 2 {
        return None;
    }
    let decoded = base64_decode(b64)?;
    if decoded.is_empty() || decoded.len() > max_bytes {
        return None;
    }
    Some((ext, decoded))
}

fn extension_to_mime(ext: &str, is_image: bool) -> Option<&'static str> {
    if is_image {
        match ext {
            "png" => Some("image/png"),
            "webp" => Some("image/webp"),
            "jpg" | "jpeg" => Some("image/jpeg"),
            _ => None,
        }
    } else {
        match ext {
            "wav" => Some("audio/wav"),
            "mp3" => Some("audio/mpeg"),
            "ogg" => Some("audio/ogg"),
            "m4a" => Some("audio/mp4"),
            "webm" => Some("audio/webm"),
            _ => None,
        }
    }
}

fn pets_root_dir(app: &AppHandle) -> Result<PathBuf, String> {
    let dir = app
        .path()
        .app_data_dir()
        .map_err(|e| format!("Failed to resolve app_data_dir: {e}"))?
        .join("pets");
    fs::create_dir_all(&dir).map_err(|e| format!("Failed to create pets dir: {e}"))?;
    Ok(dir)
}

fn count_asset_files(dir: &Path, is_image: bool) -> usize {
    let Ok(entries) = fs::read_dir(dir) else {
        return 0;
    };
    entries
        .flatten()
        .filter(|entry| {
            let path = entry.path();
            if !path.is_file() {
                return false;
            }
            let Some(stem) = path.file_stem().and_then(|s| s.to_str()) else {
                return false;
            };
            if sanitize_id(stem).is_none() {
                return false;
            }
            let Some(ext) = path.extension().and_then(|e| e.to_str()) else {
                return false;
            };
            extension_to_mime(&ext.to_ascii_lowercase(), is_image).is_some()
        })
        .count()
}

fn read_asset_dir(dir: &Path, is_image: bool) -> HashMap<String, String> {
    let mut map = HashMap::new();
    let Ok(entries) = fs::read_dir(dir) else {
        return map;
    };
    let max_bytes = if is_image {
        MAX_IMAGE_BYTES
    } else {
        MAX_AUDIO_BYTES
    };

    for entry in entries.flatten() {
        let path = entry.path();
        if !path.is_file() {
            continue;
        }
        let Some(stem) = path.file_stem().and_then(|s| s.to_str()) else {
            continue;
        };
        let Some(clean_key) = sanitize_id(stem) else {
            continue;
        };
        let Some(ext) = path.extension().and_then(|e| e.to_str()) else {
            continue;
        };
        let Some(mime) = extension_to_mime(&ext.to_ascii_lowercase(), is_image) else {
            continue;
        };
        let Ok(bytes) = fs::read(&path) else {
            continue;
        };
        if bytes.is_empty() || bytes.len() > max_bytes {
            continue;
        }
        let data_url = format!("data:{mime};base64,{}", base64_encode(&bytes));
        map.insert(clean_key, data_url);
    }

    map
}

fn read_manifest(pack_dir: &Path, fallback_name: &str, fallback_species: &str) -> PetManifest {
    let manifest_path = pack_dir.join("manifest.json");
    if let Ok(raw) = fs::read_to_string(manifest_path) {
        if let Ok(parsed) = serde_json::from_str::<PetManifest>(&raw) {
            let name = parsed.name.trim().chars().take(60).collect::<String>();
            let species = parsed.species.trim().chars().take(32).collect::<String>();
            return PetManifest {
                name: if name.is_empty() {
                    fallback_name.to_string()
                } else {
                    name
                },
                species: if species.is_empty() {
                    fallback_species.to_string()
                } else {
                    species
                },
            };
        }
    }
    PetManifest {
        name: fallback_name.to_string(),
        species: fallback_species.to_string(),
    }
}

pub fn list_pet_packs_in_dir(pets_dir: &Path) -> Vec<PetPackMeta> {
    let builtin_dir = pets_dir.join(BUILTIN_PET_ID);
    let builtin_meta = PetPackMeta {
        id: BUILTIN_PET_ID.to_string(),
        name: "Pom (Built-in)".to_string(),
        species: "dog".to_string(),
        builtin: true,
        sprite_count: count_asset_files(&builtin_dir.join("sprites"), true),
        sound_count: count_asset_files(&builtin_dir.join("sounds"), false),
    };

    let mut custom_packs = Vec::new();
    if let Ok(entries) = fs::read_dir(pets_dir) {
        for entry in entries.flatten() {
            let path = entry.path();
            if !path.is_dir() {
                continue;
            }
            let Some(dir_name) = path.file_name().and_then(|n| n.to_str()) else {
                continue;
            };
            if dir_name == BUILTIN_PET_ID {
                continue;
            }
            let Some(clean_id) = sanitize_id(dir_name) else {
                continue;
            };
            let manifest = read_manifest(&path, &clean_id, "custom");
            custom_packs.push(PetPackMeta {
                id: clean_id,
                name: manifest.name,
                species: manifest.species,
                builtin: false,
                sprite_count: count_asset_files(&path.join("sprites"), true),
                sound_count: count_asset_files(&path.join("sounds"), false),
            });
        }
    }

    custom_packs.sort_by(|a, b| a.id.cmp(&b.id));

    let mut result = Vec::with_capacity(1 + custom_packs.len());
    result.push(builtin_meta);
    result.extend(custom_packs);
    result
}

pub fn create_pet_pack_in_dir(
    pets_dir: &Path,
    name: String,
    species: String,
) -> Result<PetPackMeta, String> {
    let clean_name: String = name.trim().chars().take(60).collect();
    if clean_name.is_empty() {
        return Err("Pet name cannot be empty".to_string());
    }
    let clean_species_raw: String = species.trim().chars().take(32).collect();
    let clean_species = if clean_species_raw.is_empty() {
        "custom".to_string()
    } else {
        clean_species_raw
    };

    fs::create_dir_all(pets_dir).map_err(|e| format!("Failed to create pets dir: {e}"))?;

    let base_ms = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_millis())
        .unwrap_or(0);

    let mut chosen_id = None;
    for offset in 0..1000u128 {
        let candidate = format!("pet-{}", base_ms + offset);
        if sanitize_id(&candidate).is_some() && !pets_dir.join(&candidate).exists() {
            chosen_id = Some(candidate);
            break;
        }
    }
    let id = chosen_id.ok_or_else(|| "Failed to allocate unique pet pack id".to_string())?;

    let pack_dir = pets_dir.join(&id);
    fs::create_dir_all(pack_dir.join("sprites"))
        .map_err(|e| format!("Failed to create sprites dir: {e}"))?;
    fs::create_dir_all(pack_dir.join("sounds"))
        .map_err(|e| format!("Failed to create sounds dir: {e}"))?;

    let manifest = PetManifest {
        name: clean_name.clone(),
        species: clean_species.clone(),
    };
    let manifest_json = serde_json::to_string_pretty(&manifest)
        .map_err(|e| format!("Failed to serialize manifest.json: {e}"))?;
    fs::write(pack_dir.join("manifest.json"), manifest_json)
        .map_err(|e| format!("Failed to write manifest.json: {e}"))?;

    Ok(PetPackMeta {
        id,
        name: clean_name,
        species: clean_species,
        builtin: false,
        sprite_count: 0,
        sound_count: 0,
    })
}

pub fn delete_pet_pack_in_dir(pets_dir: &Path, pet_id: &str) -> Result<(), String> {
    let clean_id = sanitize_id(pet_id).ok_or_else(|| "Invalid pet id".to_string())?;
    if clean_id == BUILTIN_PET_ID {
        return Err("Cannot delete built-in pet pack".to_string());
    }
    let pack_dir = pets_dir.join(&clean_id);
    if pack_dir.exists() {
        fs::remove_dir_all(&pack_dir)
            .map_err(|e| format!("Failed to delete pet pack '{clean_id}': {e}"))?;
    }
    Ok(())
}

pub fn load_pet_pack_assets_in_dir(
    pets_dir: &Path,
    pet_id: &str,
) -> Result<PetPackAssets, String> {
    let clean_id = sanitize_id(pet_id).ok_or_else(|| "Invalid pet id".to_string())?;
    let pack_dir = pets_dir.join(&clean_id);
    if clean_id != BUILTIN_PET_ID && !pack_dir.is_dir() {
        return Err(format!("Pet pack '{clean_id}' not found"));
    }

    Ok(PetPackAssets {
        pet_id: clean_id,
        sprites: read_asset_dir(&pack_dir.join("sprites"), true),
        sounds: read_asset_dir(&pack_dir.join("sounds"), false),
    })
}

fn remove_key_variants(dir: &Path, key: &str, extensions: &[&str]) -> Result<(), String> {
    for ext in extensions {
        let candidate = dir.join(format!("{key}.{ext}"));
        if candidate.exists() {
            fs::remove_file(&candidate)
                .map_err(|e| format!("Failed to remove existing asset '{key}.{ext}': {e}"))?;
        }
    }
    Ok(())
}

fn save_asset_file_in_dir(
    pets_dir: &Path,
    pet_id: &str,
    key: &str,
    data_url: &str,
    is_image: bool,
) -> Result<(), String> {
    let clean_id = sanitize_id(pet_id).ok_or_else(|| "Invalid pet id".to_string())?;
    let clean_key = sanitize_id(key).ok_or_else(|| "Invalid asset key".to_string())?;
    let pack_dir = pets_dir.join(&clean_id);
    if clean_id != BUILTIN_PET_ID && !pack_dir.is_dir() {
        return Err(format!("Pet pack '{clean_id}' not found"));
    }

    let (expected_prefix, subdir, extensions) = if is_image {
        ("image/", "sprites", IMAGE_EXTENSIONS)
    } else {
        ("audio/", "sounds", AUDIO_EXTENSIONS)
    };

    let (ext, bytes) = parse_data_url(data_url, expected_prefix)
        .ok_or_else(|| format!("Invalid or oversized {expected_prefix} data URL"))?;

    let target_dir = pack_dir.join(subdir);
    fs::create_dir_all(&target_dir)
        .map_err(|e| format!("Failed to create {subdir} dir: {e}"))?;

    remove_key_variants(&target_dir, &clean_key, extensions)?;

    let file_path = target_dir.join(format!("{clean_key}.{ext}"));
    fs::write(&file_path, bytes)
        .map_err(|e| format!("Failed to write asset '{clean_key}.{ext}': {e}"))?;
    Ok(())
}

fn delete_asset_file_in_dir(
    pets_dir: &Path,
    pet_id: &str,
    key: &str,
    is_image: bool,
) -> Result<(), String> {
    let clean_id = sanitize_id(pet_id).ok_or_else(|| "Invalid pet id".to_string())?;
    let clean_key = sanitize_id(key).ok_or_else(|| "Invalid asset key".to_string())?;
    let pack_dir = pets_dir.join(&clean_id);
    if clean_id != BUILTIN_PET_ID && !pack_dir.is_dir() {
        return Err(format!("Pet pack '{clean_id}' not found"));
    }

    let (subdir, extensions) = if is_image {
        ("sprites", IMAGE_EXTENSIONS)
    } else {
        ("sounds", AUDIO_EXTENSIONS)
    };

    let target_dir = pack_dir.join(subdir);
    if target_dir.is_dir() {
        remove_key_variants(&target_dir, &clean_key, extensions)?;
    }
    Ok(())
}

pub fn save_pet_sprite_file_in_dir(
    pets_dir: &Path,
    pet_id: &str,
    key: &str,
    data_url: &str,
) -> Result<(), String> {
    save_asset_file_in_dir(pets_dir, pet_id, key, data_url, true)
}

pub fn delete_pet_sprite_file_in_dir(
    pets_dir: &Path,
    pet_id: &str,
    key: &str,
) -> Result<(), String> {
    delete_asset_file_in_dir(pets_dir, pet_id, key, true)
}

pub fn save_pet_sound_file_in_dir(
    pets_dir: &Path,
    pet_id: &str,
    key: &str,
    data_url: &str,
) -> Result<(), String> {
    save_asset_file_in_dir(pets_dir, pet_id, key, data_url, false)
}

pub fn delete_pet_sound_file_in_dir(
    pets_dir: &Path,
    pet_id: &str,
    key: &str,
) -> Result<(), String> {
    delete_asset_file_in_dir(pets_dir, pet_id, key, false)
}

pub fn reset_pet_pack_overrides_in_dir(pets_dir: &Path, pet_id: &str) -> Result<(), String> {
    let clean_id = sanitize_id(pet_id).ok_or_else(|| "Invalid pet id".to_string())?;
    let pack_dir = pets_dir.join(&clean_id);
    if clean_id != BUILTIN_PET_ID && !pack_dir.is_dir() {
        return Err(format!("Pet pack '{clean_id}' not found"));
    }

    for subdir in ["sprites", "sounds"] {
        let dir = pack_dir.join(subdir);
        if dir.exists() {
            fs::remove_dir_all(&dir)
                .map_err(|e| format!("Failed to clear {subdir} dir: {e}"))?;
        }
        if clean_id != BUILTIN_PET_ID {
            fs::create_dir_all(&dir)
                .map_err(|e| format!("Failed to recreate {subdir} dir: {e}"))?;
        }
    }
    Ok(())
}

#[tauri::command]
pub fn list_pet_packs(app: AppHandle) -> Vec<PetPackMeta> {
    match pets_root_dir(&app) {
        Ok(dir) => list_pet_packs_in_dir(&dir),
        Err(_) => vec![PetPackMeta {
            id: BUILTIN_PET_ID.to_string(),
            name: "Pom (Built-in)".to_string(),
            species: "dog".to_string(),
            builtin: true,
            sprite_count: 0,
            sound_count: 0,
        }],
    }
}

#[tauri::command]
pub fn create_pet_pack(
    app: AppHandle,
    name: String,
    species: String,
) -> Result<PetPackMeta, String> {
    let dir = pets_root_dir(&app)?;
    create_pet_pack_in_dir(&dir, name, species)
}

#[tauri::command]
pub fn delete_pet_pack(app: AppHandle, pet_id: String) -> Result<(), String> {
    let dir = pets_root_dir(&app)?;
    delete_pet_pack_in_dir(&dir, &pet_id)
}

#[tauri::command]
pub fn load_pet_pack_assets(app: AppHandle, pet_id: String) -> Result<PetPackAssets, String> {
    let dir = pets_root_dir(&app)?;
    load_pet_pack_assets_in_dir(&dir, &pet_id)
}

#[tauri::command]
pub fn save_pet_sprite_file(
    app: AppHandle,
    pet_id: String,
    key: String,
    data_url: String,
) -> Result<(), String> {
    let dir = pets_root_dir(&app)?;
    save_pet_sprite_file_in_dir(&dir, &pet_id, &key, &data_url)
}

#[tauri::command]
pub fn delete_pet_sprite_file(
    app: AppHandle,
    pet_id: String,
    key: String,
) -> Result<(), String> {
    let dir = pets_root_dir(&app)?;
    delete_pet_sprite_file_in_dir(&dir, &pet_id, &key)
}

#[tauri::command]
pub fn save_pet_sound_file(
    app: AppHandle,
    pet_id: String,
    key: String,
    data_url: String,
) -> Result<(), String> {
    let dir = pets_root_dir(&app)?;
    save_pet_sound_file_in_dir(&dir, &pet_id, &key, &data_url)
}

#[tauri::command]
pub fn delete_pet_sound_file(
    app: AppHandle,
    pet_id: String,
    key: String,
) -> Result<(), String> {
    let dir = pets_root_dir(&app)?;
    delete_pet_sound_file_in_dir(&dir, &pet_id, &key)
}

#[tauri::command]
pub fn reset_pet_pack_overrides(app: AppHandle, pet_id: String) -> Result<(), String> {
    let dir = pets_root_dir(&app)?;
    reset_pet_pack_overrides_in_dir(&dir, &pet_id)
}

#[cfg(test)]
mod tests {
    use super::*;

    struct TempDir {
        path: PathBuf,
    }

    impl TempDir {
        fn new(label: &str) -> Self {
            let nanos = SystemTime::now()
                .duration_since(UNIX_EPOCH)
                .map(|d| d.as_nanos())
                .unwrap_or(0);
            let path = std::env::temp_dir().join(format!(
                "pom_cursor_pet_store_test_{label}_{}_{}",
                std::process::id(),
                nanos
            ));
            fs::create_dir_all(&path).expect("create temp dir");
            Self { path }
        }
    }

    impl Drop for TempDir {
        fn drop(&mut self) {
            let _ = fs::remove_dir_all(&self.path);
        }
    }

    #[test]
    fn sanitize_id_rejects_traversal_and_special_chars() {
        assert_eq!(sanitize_id("builtin-pom").as_deref(), Some("builtin-pom"));
        assert_eq!(sanitize_id("pet_12345").as_deref(), Some("pet_12345"));
        assert_eq!(sanitize_id("A").as_deref(), Some("A"));
        assert_eq!(
            sanitize_id(&"a".repeat(40)).as_deref(),
            Some("a".repeat(40).as_str())
        );

        for bad in [
            "",
            "..",
            "../etc",
            "a/../b",
            "a/b",
            r"a\b",
            "a b",
            "pet\t1",
            "pet\n1",
            "pet.json",
            "pet!",
            "cún",
            &"a".repeat(41),
        ] {
            assert_eq!(sanitize_id(bad), None, "expected None for {bad:?}");
        }
    }

    #[test]
    fn base64_roundtrip_and_data_url_parsing() {
        for sample in [
            b"".as_slice(),
            b"f",
            b"fo",
            b"foo",
            b"foob",
            b"fooba",
            b"foobar",
            &[0, 1, 2, 253, 254, 255],
        ] {
            let encoded = base64_encode(sample);
            let decoded = base64_decode(&encoded).expect("decode valid base64");
            assert_eq!(decoded, sample);
        }

        // Invalid base64
        assert_eq!(base64_decode("Zg="), None);
        assert_eq!(base64_decode("Zg==Zg=="), None);
        assert_eq!(base64_decode("Zg=a"), None);
        assert_eq!(base64_decode("Z$=="), None);

        // Image data URLs
        let payload = b"\x89PNG\r\n\x1a\nhello";
        let png_url = format!("data:image/png;base64,{}", base64_encode(payload));
        assert_eq!(
            parse_data_url(&png_url, "image/"),
            Some(("png", payload.to_vec()))
        );
        assert_eq!(parse_data_url(&png_url, "audio/"), None);

        let webp_url = format!("data:image/webp;base64,{}", base64_encode(b"RIFFWEBP"));
        assert_eq!(
            parse_data_url(&webp_url, "image/"),
            Some(("webp", b"RIFFWEBP".to_vec()))
        );

        let jpg_url = format!("data:image/jpeg;base64,{}", base64_encode(b"JFIF"));
        assert_eq!(
            parse_data_url(&jpg_url, "image/"),
            Some(("jpg", b"JFIF".to_vec()))
        );

        assert_eq!(
            parse_data_url("data:image/svg+xml;base64,PHN2Zz4=", "image/"),
            None
        );

        // Audio data URLs
        for (mime, expected_ext) in [
            ("audio/wav", "wav"),
            ("audio/mpeg", "mp3"),
            ("audio/ogg", "ogg"),
            ("audio/mp4", "m4a"),
            ("audio/x-m4a", "m4a"),
            ("audio/webm", "webm"),
        ] {
            let url = format!("data:{mime};base64,{}", base64_encode(b"AUDIODATA"));
            assert_eq!(
                parse_data_url(&url, "audio/"),
                Some((expected_ext, b"AUDIODATA".to_vec()))
            );
        }

        // Size caps
        let oversized_img = vec![0xABu8; MAX_IMAGE_BYTES + 1];
        let oversized_img_url = format!("data:image/png;base64,{}", base64_encode(&oversized_img));
        assert_eq!(parse_data_url(&oversized_img_url, "image/"), None);

        let oversized_audio = vec![0xCDu8; MAX_AUDIO_BYTES + 1];
        let oversized_audio_url =
            format!("data:audio/wav;base64,{}", base64_encode(&oversized_audio));
        assert_eq!(parse_data_url(&oversized_audio_url, "audio/"), None);
    }

    #[test]
    fn save_load_delete_sprite_in_temp_dir() {
        let tmp = TempDir::new("sprite_lifecycle");
        let pets_dir = &tmp.path;

        // Builtin is always listed even when dir is empty, and cannot be deleted
        let initial = list_pet_packs_in_dir(pets_dir);
        assert_eq!(initial.len(), 1);
        assert_eq!(initial[0].id, BUILTIN_PET_ID);
        assert!(initial[0].builtin);
        assert_eq!(initial[0].sprite_count, 0);
        assert!(delete_pet_pack_in_dir(pets_dir, BUILTIN_PET_ID).is_err());

        // Create custom pack
        let created = create_pet_pack_in_dir(
            pets_dir,
            "  Mochi Cat  ".to_string(),
            "cat".to_string(),
        )
        .expect("create custom pack");
        assert!(!created.builtin);
        assert_eq!(created.name, "Mochi Cat");
        assert_eq!(created.species, "cat");

        // Save PNG sprite for custom pack
        let png_bytes = b"\x89PNG\r\n\x1a\nframe1";
        let png_url = format!("data:image/png;base64,{}", base64_encode(png_bytes));
        save_pet_sprite_file_in_dir(pets_dir, &created.id, "idle_0", &png_url)
            .expect("save png sprite");

        // Replace same key with WebP — old .png must be removed
        let webp_bytes = b"RIFFwebpframe1";
        let webp_url = format!("data:image/webp;base64,{}", base64_encode(webp_bytes));
        save_pet_sprite_file_in_dir(pets_dir, &created.id, "idle_0", &webp_url)
            .expect("replace sprite with webp");

        let sprites_dir = pets_dir.join(&created.id).join("sprites");
        assert!(!sprites_dir.join("idle_0.png").exists());
        assert!(sprites_dir.join("idle_0.webp").exists());

        // Save sound
        let wav_url = format!("data:audio/wav;base64,{}", base64_encode(b"RIFFWAVE"));
        save_pet_sound_file_in_dir(pets_dir, &created.id, "bark", &wav_url)
            .expect("save wav sound");

        // Verify counts in list_pet_packs
        let listed = list_pet_packs_in_dir(pets_dir);
        assert_eq!(listed.len(), 2);
        let custom_meta = listed.iter().find(|p| p.id == created.id).unwrap();
        assert_eq!(custom_meta.sprite_count, 1);
        assert_eq!(custom_meta.sound_count, 1);

        // Load assets and check roundtrip
        let assets = load_pet_pack_assets_in_dir(pets_dir, &created.id).expect("load assets");
        assert_eq!(assets.sprites.get("idle_0"), Some(&webp_url));
        assert_eq!(assets.sounds.get("bark"), Some(&wav_url));

        // Delete sprite and sound
        delete_pet_sprite_file_in_dir(pets_dir, &created.id, "idle_0")
            .expect("delete sprite");
        delete_pet_sound_file_in_dir(pets_dir, &created.id, "bark").expect("delete sound");
        let after_delete =
            load_pet_pack_assets_in_dir(pets_dir, &created.id).expect("load after delete");
        assert!(after_delete.sprites.is_empty());
        assert!(after_delete.sounds.is_empty());

        // Builtin overrides + reset
        save_pet_sprite_file_in_dir(pets_dir, BUILTIN_PET_ID, "walk_0", &png_url)
            .expect("save builtin override");
        let builtin_assets =
            load_pet_pack_assets_in_dir(pets_dir, BUILTIN_PET_ID).expect("load builtin");
        assert_eq!(builtin_assets.sprites.len(), 1);
        reset_pet_pack_overrides_in_dir(pets_dir, BUILTIN_PET_ID).expect("reset builtin");
        let builtin_after_reset =
            load_pet_pack_assets_in_dir(pets_dir, BUILTIN_PET_ID).expect("load after reset");
        assert!(builtin_after_reset.sprites.is_empty());

        // Delete custom pack
        delete_pet_pack_in_dir(pets_dir, &created.id).expect("delete custom pack");
        assert!(load_pet_pack_assets_in_dir(pets_dir, &created.id).is_err());
    }
}
