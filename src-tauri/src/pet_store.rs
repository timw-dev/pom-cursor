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
    #[serde(default)]
    name: String,
    #[serde(default)]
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
    let builtin_manifest = read_manifest(&builtin_dir, "Pom (Built-in)", "dog");
    let builtin_meta = PetPackMeta {
        id: BUILTIN_PET_ID.to_string(),
        name: builtin_manifest.name,
        species: builtin_manifest.species,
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

fn allocate_pet_pack_id(pets_dir: &Path) -> Result<String, String> {
    let base_ms = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_millis())
        .unwrap_or(0);

    for offset in 0..1000u128 {
        let candidate = format!("pet-{}", base_ms + offset);
        if sanitize_id(&candidate).is_some() && !pets_dir.join(&candidate).exists() {
            return Ok(candidate);
        }
    }
    Err("Failed to allocate unique pet pack id".to_string())
}

fn sanitize_manifest_fields(
    name: &str,
    species: &str,
    default_species: &str,
) -> Result<(String, String), String> {
    let clean_name: String = name.trim().chars().take(60).collect();
    if clean_name.is_empty() {
        return Err("Pet name cannot be empty".to_string());
    }
    let clean_species_raw: String = species.trim().chars().take(32).collect();
    let clean_species = if clean_species_raw.is_empty() {
        default_species.to_string()
    } else {
        clean_species_raw
    };
    Ok((clean_name, clean_species))
}

fn write_manifest(pack_dir: &Path, name: &str, species: &str) -> Result<(), String> {
    let manifest = PetManifest {
        name: name.to_string(),
        species: species.to_string(),
    };
    let manifest_json = serde_json::to_string_pretty(&manifest)
        .map_err(|e| format!("Failed to serialize manifest.json: {e}"))?;
    fs::write(pack_dir.join("manifest.json"), manifest_json)
        .map_err(|e| format!("Failed to write manifest.json: {e}"))
}

pub fn create_pet_pack_in_dir(
    pets_dir: &Path,
    name: String,
    species: String,
) -> Result<PetPackMeta, String> {
    let (clean_name, clean_species) = sanitize_manifest_fields(&name, &species, "custom")?;

    fs::create_dir_all(pets_dir).map_err(|e| format!("Failed to create pets dir: {e}"))?;

    let id = allocate_pet_pack_id(pets_dir)?;
    let pack_dir = pets_dir.join(&id);
    fs::create_dir_all(pack_dir.join("sprites"))
        .map_err(|e| format!("Failed to create sprites dir: {e}"))?;
    fs::create_dir_all(pack_dir.join("sounds"))
        .map_err(|e| format!("Failed to create sounds dir: {e}"))?;

    write_manifest(&pack_dir, &clean_name, &clean_species)?;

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

const MAX_PETPACK_ZIP_BYTES: usize = 12_582_912;
const MAX_PETPACK_ENTRIES: usize = 64;
const MAX_PETPACK_ENTRY_BYTES: usize = 2_500_000;
const MAX_MANIFEST_BYTES: usize = 32_768;

const ZIP_LOCAL_FILE_HEADER_SIG: u32 = 0x0403_4B50;
const ZIP_CENTRAL_DIR_SIG: u32 = 0x0201_4B50;
const ZIP_EOCD_SIG: u32 = 0x0605_4B50;
const ZIP_FLAG_UTF8: u16 = 0x0800;
const ZIP_DOS_DATE_DEFAULT: u16 = 0x0021;

pub fn crc32_ieee(data: &[u8]) -> u32 {
    let mut crc: u32 = 0xFFFF_FFFF;
    for &b in data {
        crc ^= b as u32;
        for _ in 0..8 {
            let mask = (crc & 1).wrapping_neg();
            crc = (crc >> 1) ^ (0xEDB8_8320 & mask);
        }
    }
    !crc
}

fn read_u16_le(bytes: &[u8], offset: usize) -> Option<u16> {
    let slice = bytes.get(offset..offset + 2)?;
    Some(u16::from_le_bytes([slice[0], slice[1]]))
}

fn read_u32_le(bytes: &[u8], offset: usize) -> Option<u32> {
    let slice = bytes.get(offset..offset + 4)?;
    Some(u32::from_le_bytes([slice[0], slice[1], slice[2], slice[3]]))
}

pub fn write_stored_zip(entries: &[(&str, &[u8])]) -> Vec<u8> {
    struct CdRecord<'a> {
        name: &'a [u8],
        crc: u32,
        size: u32,
        local_offset: u32,
    }

    let total_data: usize = entries.iter().map(|(n, d)| 76 + n.len() * 2 + d.len()).sum();
    let mut out = Vec::with_capacity(total_data + 22);
    let mut cd_records = Vec::with_capacity(entries.len());

    for &(name, data) in entries {
        let name_bytes = name.as_bytes();
        let crc = crc32_ieee(data);
        let size = u32::try_from(data.len()).unwrap_or(u32::MAX);
        let name_len = u16::try_from(name_bytes.len()).unwrap_or(u16::MAX);
        let local_offset = u32::try_from(out.len()).unwrap_or(u32::MAX);

        out.extend_from_slice(&ZIP_LOCAL_FILE_HEADER_SIG.to_le_bytes());
        out.extend_from_slice(&20u16.to_le_bytes());
        out.extend_from_slice(&ZIP_FLAG_UTF8.to_le_bytes());
        out.extend_from_slice(&0u16.to_le_bytes()); // method 0 = STORED
        out.extend_from_slice(&0u16.to_le_bytes());
        out.extend_from_slice(&ZIP_DOS_DATE_DEFAULT.to_le_bytes());
        out.extend_from_slice(&crc.to_le_bytes());
        out.extend_from_slice(&size.to_le_bytes());
        out.extend_from_slice(&size.to_le_bytes());
        out.extend_from_slice(&name_len.to_le_bytes());
        out.extend_from_slice(&0u16.to_le_bytes());
        out.extend_from_slice(name_bytes);
        out.extend_from_slice(data);

        cd_records.push(CdRecord {
            name: name_bytes,
            crc,
            size,
            local_offset,
        });
    }

    let cd_offset = out.len() as u32;
    for rec in &cd_records {
        let name_len = u16::try_from(rec.name.len()).unwrap_or(u16::MAX);
        out.extend_from_slice(&ZIP_CENTRAL_DIR_SIG.to_le_bytes());
        out.extend_from_slice(&20u16.to_le_bytes()); // version made by
        out.extend_from_slice(&20u16.to_le_bytes()); // version needed
        out.extend_from_slice(&ZIP_FLAG_UTF8.to_le_bytes());
        out.extend_from_slice(&0u16.to_le_bytes()); // method 0 = STORED
        out.extend_from_slice(&0u16.to_le_bytes());
        out.extend_from_slice(&ZIP_DOS_DATE_DEFAULT.to_le_bytes());
        out.extend_from_slice(&rec.crc.to_le_bytes());
        out.extend_from_slice(&rec.size.to_le_bytes());
        out.extend_from_slice(&rec.size.to_le_bytes());
        out.extend_from_slice(&name_len.to_le_bytes());
        out.extend_from_slice(&0u16.to_le_bytes()); // extra len
        out.extend_from_slice(&0u16.to_le_bytes()); // comment len
        out.extend_from_slice(&0u16.to_le_bytes()); // disk start
        out.extend_from_slice(&0u16.to_le_bytes()); // internal attrs
        out.extend_from_slice(&0u32.to_le_bytes()); // external attrs
        out.extend_from_slice(&rec.local_offset.to_le_bytes());
        out.extend_from_slice(rec.name);
    }

    let cd_size = (out.len() as u32).saturating_sub(cd_offset);
    let count = u16::try_from(cd_records.len()).unwrap_or(u16::MAX);
    out.extend_from_slice(&ZIP_EOCD_SIG.to_le_bytes());
    out.extend_from_slice(&0u16.to_le_bytes());
    out.extend_from_slice(&0u16.to_le_bytes());
    out.extend_from_slice(&count.to_le_bytes());
    out.extend_from_slice(&count.to_le_bytes());
    out.extend_from_slice(&cd_size.to_le_bytes());
    out.extend_from_slice(&cd_offset.to_le_bytes());
    out.extend_from_slice(&0u16.to_le_bytes());
    out
}

pub fn read_zip_entries(bytes: &[u8]) -> Result<Vec<(String, Vec<u8>)>, String> {
    if bytes.len() > MAX_PETPACK_ZIP_BYTES {
        return Err(format!(
            "Pet pack archive exceeds maximum size of {} MiB",
            MAX_PETPACK_ZIP_BYTES / (1024 * 1024)
        ));
    }
    if bytes.len() < 22 {
        return Err("Invalid ZIP archive: file is too small".to_string());
    }

    let min_eocd_pos = bytes.len().saturating_sub(22 + 65_535);
    let mut eocd_pos = None;
    for pos in (min_eocd_pos..=bytes.len() - 22).rev() {
        if read_u32_le(bytes, pos) == Some(ZIP_EOCD_SIG) {
            let comment_len = read_u16_le(bytes, pos + 20).unwrap_or(0) as usize;
            if pos + 22 + comment_len == bytes.len() {
                eocd_pos = Some(pos);
                break;
            }
        }
    }
    let eocd = eocd_pos.ok_or_else(|| "Invalid ZIP archive: missing end-of-central-directory".to_string())?;

    let disk_num = read_u16_le(bytes, eocd + 4).unwrap_or(0);
    let cd_disk = read_u16_le(bytes, eocd + 6).unwrap_or(0);
    if disk_num != 0 || cd_disk != 0 {
        return Err("Multi-disk ZIP archives are not supported".to_string());
    }

    let entries_on_disk = read_u16_le(bytes, eocd + 8).unwrap_or(0) as usize;
    let total_entries = read_u16_le(bytes, eocd + 10).unwrap_or(0) as usize;
    if entries_on_disk != total_entries {
        return Err("Corrupted ZIP central directory entry count".to_string());
    }
    if total_entries > MAX_PETPACK_ENTRIES {
        return Err(format!(
            "Pet pack archive has too many entries ({total_entries} > {MAX_PETPACK_ENTRIES})"
        ));
    }

    let cd_size = read_u32_le(bytes, eocd + 12).unwrap_or(0) as usize;
    let cd_offset = read_u32_le(bytes, eocd + 16).unwrap_or(0) as usize;
    let cd_end = cd_offset
        .checked_add(cd_size)
        .ok_or_else(|| "Invalid ZIP central directory bounds".to_string())?;
    if cd_end > eocd {
        return Err("Invalid ZIP central directory bounds".to_string());
    }

    let mut result = Vec::with_capacity(total_entries);
    let mut cursor = cd_offset;

    for _ in 0..total_entries {
        if cursor + 46 > cd_end {
            return Err("Truncated ZIP central directory record".to_string());
        }
        if read_u32_le(bytes, cursor) != Some(ZIP_CENTRAL_DIR_SIG) {
            return Err("Invalid ZIP central directory signature".to_string());
        }

        let flags = read_u16_le(bytes, cursor + 8).unwrap_or(0);
        if (flags & 0x0001) != 0 {
            return Err("Encrypted ZIP archives are not supported".to_string());
        }
        let method = read_u16_le(bytes, cursor + 10).unwrap_or(u16::MAX);
        let cd_crc = read_u32_le(bytes, cursor + 16).unwrap_or(0);
        let comp_size = read_u32_le(bytes, cursor + 20).unwrap_or(0) as usize;
        let uncomp_size = read_u32_le(bytes, cursor + 24).unwrap_or(0) as usize;
        let name_len = read_u16_le(bytes, cursor + 28).unwrap_or(0) as usize;
        let extra_len = read_u16_le(bytes, cursor + 30).unwrap_or(0) as usize;
        let comment_len = read_u16_le(bytes, cursor + 32).unwrap_or(0) as usize;
        let local_offset = read_u32_le(bytes, cursor + 42).unwrap_or(0) as usize;

        let name_start = cursor + 46;
        let next_cursor = name_start
            .checked_add(name_len)
            .and_then(|v| v.checked_add(extra_len))
            .and_then(|v| v.checked_add(comment_len))
            .ok_or_else(|| "Invalid ZIP entry header size".to_string())?;
        if next_cursor > cd_end {
            return Err("Truncated ZIP entry metadata".to_string());
        }

        let name = std::str::from_utf8(&bytes[name_start..name_start + name_len])
            .map_err(|_| "ZIP entry path is not valid UTF-8".to_string())?
            .to_string();

        if method == 8 {
            return Err(
                "Compressed (DEFLATE) ZIP entries are not supported. Please use an uncompressed .petpack or zip -0 archive."
                    .to_string(),
            );
        }
        if method != 0 {
            return Err(format!("Unsupported ZIP compression method ({method})"));
        }
        if comp_size != uncomp_size {
            return Err(format!("Corrupted STORED ZIP entry size for '{name}'"));
        }
        if uncomp_size > MAX_PETPACK_ENTRY_BYTES {
            return Err(format!(
                "ZIP entry '{name}' exceeds maximum size of {MAX_PETPACK_ENTRY_BYTES} bytes"
            ));
        }

        if local_offset + 30 > cd_offset {
            return Err(format!("Invalid local header offset for '{name}'"));
        }
        if read_u32_le(bytes, local_offset) != Some(ZIP_LOCAL_FILE_HEADER_SIG) {
            return Err(format!("Invalid local file header signature for '{name}'"));
        }

        let lfh_name_len = read_u16_le(bytes, local_offset + 26).unwrap_or(0) as usize;
        let lfh_extra_len = read_u16_le(bytes, local_offset + 28).unwrap_or(0) as usize;
        let data_start = local_offset
            .checked_add(30)
            .and_then(|v| v.checked_add(lfh_name_len))
            .and_then(|v| v.checked_add(lfh_extra_len))
            .ok_or_else(|| format!("Invalid local header size for '{name}'"))?;
        let data_end = data_start
            .checked_add(comp_size)
            .ok_or_else(|| format!("Invalid entry payload size for '{name}'"))?;
        if data_end > cd_offset {
            return Err(format!("Truncated ZIP entry payload for '{name}'"));
        }

        let payload = bytes[data_start..data_end].to_vec();
        if crc32_ieee(&payload) != cd_crc {
            return Err(format!("CRC-32 mismatch for ZIP entry '{name}'"));
        }

        result.push((name, payload));
        cursor = next_cursor;
    }

    Ok(result)
}

fn is_macos_finder_junk(path: &str) -> bool {
    path == "__MACOSX"
        || path.starts_with("__MACOSX/")
        || path == ".DS_Store"
        || path.ends_with("/.DS_Store")
}

fn validate_zip_entry_path(path: &str) -> Result<(), String> {
    if path.is_empty()
        || path.contains("..")
        || path.starts_with('/')
        || path.starts_with('\\')
        || path.contains('\\')
        || path.contains(':')
        || path.contains('\0')
    {
        return Err(format!("Unsafe or invalid path in pet pack: '{path}'"));
    }
    Ok(())
}

fn collect_dir_zip_entries(
    dir: &Path,
    prefix: &str,
    is_image: bool,
) -> Result<Vec<(String, Vec<u8>)>, String> {
    let mut items = Vec::new();
    let Ok(entries) = fs::read_dir(dir) else {
        return Ok(items);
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
        let ext_lower = ext.to_ascii_lowercase();
        if extension_to_mime(&ext_lower, is_image).is_none() {
            continue;
        }
        let bytes = fs::read(&path)
            .map_err(|e| format!("Failed to read asset '{clean_key}.{ext_lower}': {e}"))?;
        if bytes.is_empty() || bytes.len() > max_bytes {
            continue;
        }
        items.push((format!("{prefix}/{clean_key}.{ext_lower}"), bytes));
    }

    items.sort_by(|a, b| a.0.cmp(&b.0));
    Ok(items)
}

pub fn export_pet_pack_bytes_in_dir(pets_dir: &Path, pet_id: &str) -> Result<Vec<u8>, String> {
    let clean_id = sanitize_id(pet_id).ok_or_else(|| "Invalid pet id".to_string())?;
    let pack_dir = pets_dir.join(&clean_id);
    if clean_id != BUILTIN_PET_ID && !pack_dir.is_dir() {
        return Err(format!("Pet pack '{clean_id}' not found"));
    }

    let manifest = if clean_id == BUILTIN_PET_ID {
        read_manifest(&pack_dir, "Pom (Built-in)", "dog")
    } else {
        read_manifest(&pack_dir, &clean_id, "custom")
    };
    let manifest_bytes = serde_json::to_vec_pretty(&manifest)
        .map_err(|e| format!("Failed to serialize manifest.json: {e}"))?;

    let mut owned_entries = Vec::new();
    owned_entries.push(("manifest.json".to_string(), manifest_bytes));
    owned_entries.extend(collect_dir_zip_entries(&pack_dir.join("sprites"), "sprites", true)?);
    owned_entries.extend(collect_dir_zip_entries(&pack_dir.join("sounds"), "sounds", false)?);

    if owned_entries.len() > MAX_PETPACK_ENTRIES {
        return Err(format!(
            "Pet pack has too many files ({} > {MAX_PETPACK_ENTRIES})",
            owned_entries.len()
        ));
    }

    let borrowed: Vec<(&str, &[u8])> = owned_entries
        .iter()
        .map(|(k, v)| (k.as_str(), v.as_slice()))
        .collect();
    let zip_bytes = write_stored_zip(&borrowed);
    if zip_bytes.len() > MAX_PETPACK_ZIP_BYTES {
        return Err(format!(
            "Exported pet pack exceeds maximum archive size of {} MiB",
            MAX_PETPACK_ZIP_BYTES / (1024 * 1024)
        ));
    }
    Ok(zip_bytes)
}

pub fn import_pet_pack_bytes_in_dir(pets_dir: &Path, bytes: &[u8]) -> Result<PetPackMeta, String> {
    let entries = read_zip_entries(bytes)?;

    struct ValidatedAsset {
        subdir: &'static str,
        key: String,
        ext: String,
        data: Vec<u8>,
    }

    let mut parsed_manifest: Option<PetManifest> = None;
    let mut assets: Vec<ValidatedAsset> = Vec::new();

    for (raw_name, data) in entries {
        validate_zip_entry_path(&raw_name)?;
        if is_macos_finder_junk(&raw_name) {
            continue;
        }
        if (raw_name == "sprites/" || raw_name == "sounds/") && data.is_empty() {
            continue;
        }

        if raw_name == "manifest.json" {
            if data.len() > MAX_MANIFEST_BYTES {
                return Err(format!(
                    "manifest.json exceeds maximum size of {MAX_MANIFEST_BYTES} bytes"
                ));
            }
            let manifest = serde_json::from_slice::<PetManifest>(&data)
                .map_err(|e| format!("Invalid manifest.json in pet pack: {e}"))?;
            parsed_manifest = Some(manifest);
            continue;
        }

        if let Some(file_name) = raw_name.strip_prefix("sprites/") {
            if file_name.contains('/') {
                return Err(format!("Nested sprite subdirectories are not allowed: '{raw_name}'"));
            }
            let (stem, ext) = file_name
                .rsplit_once('.')
                .ok_or_else(|| format!("Sprite entry missing extension: '{raw_name}'"))?;
            let clean_key = sanitize_id(stem)
                .ok_or_else(|| format!("Invalid sprite filename key: '{raw_name}'"))?;
            let ext_lower = ext.to_ascii_lowercase();
            if !IMAGE_EXTENSIONS.contains(&ext_lower.as_str()) {
                return Err(format!("Disallowed sprite file extension: '{raw_name}'"));
            }
            if data.is_empty() || data.len() > MAX_IMAGE_BYTES {
                return Err(format!(
                    "Sprite '{raw_name}' must be between 1 and {MAX_IMAGE_BYTES} bytes"
                ));
            }
            assets.push(ValidatedAsset {
                subdir: "sprites",
                key: clean_key,
                ext: ext_lower,
                data,
            });
            continue;
        }

        if let Some(file_name) = raw_name.strip_prefix("sounds/") {
            if file_name.contains('/') {
                return Err(format!("Nested sound subdirectories are not allowed: '{raw_name}'"));
            }
            let (stem, ext) = file_name
                .rsplit_once('.')
                .ok_or_else(|| format!("Sound entry missing extension: '{raw_name}'"))?;
            let clean_key = sanitize_id(stem)
                .ok_or_else(|| format!("Invalid sound filename key: '{raw_name}'"))?;
            let ext_lower = ext.to_ascii_lowercase();
            if !AUDIO_EXTENSIONS.contains(&ext_lower.as_str()) {
                return Err(format!("Disallowed sound file extension: '{raw_name}'"));
            }
            if data.is_empty() || data.len() > MAX_AUDIO_BYTES {
                return Err(format!(
                    "Sound '{raw_name}' must be between 1 and {MAX_AUDIO_BYTES} bytes"
                ));
            }
            assets.push(ValidatedAsset {
                subdir: "sounds",
                key: clean_key,
                ext: ext_lower,
                data,
            });
            continue;
        }

        return Err(format!("Disallowed entry in pet pack: '{raw_name}'"));
    }

    if parsed_manifest.is_none() && assets.is_empty() {
        return Err("Pet pack archive contains no valid pet assets or manifest".to_string());
    }

    let (clean_name, clean_species) = match parsed_manifest {
        Some(m) => {
            let trimmed_name: String = m.name.trim().chars().take(60).collect();
            let final_name = if trimmed_name.is_empty() {
                "Imported Pet".to_string()
            } else {
                trimmed_name
            };
            let trimmed_species: String = m.species.trim().chars().take(32).collect();
            let final_species = if trimmed_species.is_empty() {
                "custom".to_string()
            } else {
                trimmed_species
            };
            (final_name, final_species)
        }
        None => ("Imported Pet".to_string(), "custom".to_string()),
    };

    fs::create_dir_all(pets_dir).map_err(|e| format!("Failed to create pets dir: {e}"))?;
    let id = allocate_pet_pack_id(pets_dir)?;
    let pack_dir = pets_dir.join(&id);
    let sprites_dir = pack_dir.join("sprites");
    let sounds_dir = pack_dir.join("sounds");
    fs::create_dir_all(&sprites_dir)
        .map_err(|e| format!("Failed to create sprites dir: {e}"))?;
    fs::create_dir_all(&sounds_dir)
        .map_err(|e| format!("Failed to create sounds dir: {e}"))?;

    write_manifest(&pack_dir, &clean_name, &clean_species)?;

    for asset in assets {
        let (target_dir, exts) = if asset.subdir == "sprites" {
            (&sprites_dir, IMAGE_EXTENSIONS)
        } else {
            (&sounds_dir, AUDIO_EXTENSIONS)
        };
        remove_key_variants(target_dir, &asset.key, exts)?;
        fs::write(target_dir.join(format!("{}.{}", asset.key, asset.ext)), asset.data)
            .map_err(|e| format!("Failed to extract {}/{}.{}: {e}", asset.subdir, asset.key, asset.ext))?;
    }

    Ok(PetPackMeta {
        id,
        name: clean_name,
        species: clean_species,
        builtin: false,
        sprite_count: count_asset_files(&sprites_dir, true),
        sound_count: count_asset_files(&sounds_dir, false),
    })
}

pub fn prepare_pet_pack_dir(pets_dir: &Path, pet_id: &str) -> Result<PathBuf, String> {
    let clean_id = sanitize_id(pet_id).ok_or_else(|| "Invalid pet id".to_string())?;
    let pack_dir = pets_dir.join(&clean_id);
    if clean_id != BUILTIN_PET_ID && !pack_dir.is_dir() {
        return Err(format!("Pet pack '{clean_id}' not found"));
    }
    fs::create_dir_all(pack_dir.join("sprites"))
        .map_err(|e| format!("Failed to create sprites dir: {e}"))?;
    fs::create_dir_all(pack_dir.join("sounds"))
        .map_err(|e| format!("Failed to create sounds dir: {e}"))?;
    Ok(pack_dir)
}

pub fn rename_pet_pack_in_dir(
    pets_dir: &Path,
    pet_id: &str,
    name: String,
    species: String,
) -> Result<PetPackMeta, String> {
    let clean_id = sanitize_id(pet_id).ok_or_else(|| "Invalid pet id".to_string())?;
    let is_builtin = clean_id == BUILTIN_PET_ID;
    let pack_dir = pets_dir.join(&clean_id);
    if !is_builtin && !pack_dir.is_dir() {
        return Err(format!("Pet pack '{clean_id}' not found"));
    }
    fs::create_dir_all(&pack_dir)
        .map_err(|e| format!("Failed to create pet pack dir: {e}"))?;

    let default_species = if is_builtin { "dog" } else { "custom" };
    let (clean_name, clean_species) = sanitize_manifest_fields(&name, &species, default_species)?;
    write_manifest(&pack_dir, &clean_name, &clean_species)?;

    Ok(PetPackMeta {
        id: clean_id,
        name: clean_name,
        species: clean_species,
        builtin: is_builtin,
        sprite_count: count_asset_files(&pack_dir.join("sprites"), true),
        sound_count: count_asset_files(&pack_dir.join("sounds"), false),
    })
}

#[tauri::command]
pub fn export_pet_pack_bytes(app: AppHandle, pet_id: String) -> Result<Vec<u8>, String> {
    let dir = pets_root_dir(&app)?;
    export_pet_pack_bytes_in_dir(&dir, &pet_id)
}

#[tauri::command]
pub fn import_pet_pack_bytes(app: AppHandle, bytes: Vec<u8>) -> Result<PetPackMeta, String> {
    let dir = pets_root_dir(&app)?;
    import_pet_pack_bytes_in_dir(&dir, &bytes)
}

#[tauri::command]
pub fn open_pet_pack_dir(app: AppHandle, pet_id: String) -> Result<(), String> {
    let root = pets_root_dir(&app)?;
    let dir = prepare_pet_pack_dir(&root, &pet_id)?;

    #[cfg(target_os = "macos")]
    std::process::Command::new("open")
        .arg(&dir)
        .spawn()
        .map_err(|e| format!("Failed to open folder: {e}"))?;

    #[cfg(windows)]
    std::process::Command::new("explorer")
        .arg(&dir)
        .spawn()
        .map_err(|e| format!("Failed to open folder: {e}"))?;

    #[cfg(not(any(target_os = "macos", windows)))]
    std::process::Command::new("xdg-open")
        .arg(&dir)
        .spawn()
        .map_err(|e| format!("Failed to open folder: {e}"))?;

    Ok(())
}

#[tauri::command]
pub fn rename_pet_pack(
    app: AppHandle,
    pet_id: String,
    name: String,
    species: String,
) -> Result<PetPackMeta, String> {
    let dir = pets_root_dir(&app)?;
    rename_pet_pack_in_dir(&dir, &pet_id, name, species)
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

    #[test]
    fn petpack_zip_export_import_roundtrip_preserves_sprites_and_sounds() {
        assert_eq!(crc32_ieee(b"123456789"), 0xCBF4_3926);

        let tmp = TempDir::new("zip_roundtrip");
        let pets_dir = &tmp.path;

        let created = create_pet_pack_in_dir(
            pets_dir,
            "Shiba".to_string(),
            "fox-dog".to_string(),
        )
        .expect("create pack");

        let png_bytes = b"\x89PNG\r\n\x1a\nshiba_idle";
        let png_url = format!("data:image/png;base64,{}", base64_encode(png_bytes));
        save_pet_sprite_file_in_dir(pets_dir, &created.id, "idle_0", &png_url)
            .expect("save sprite");

        let wav_bytes = b"RIFF0000WAVEfmt ";
        let wav_url = format!("data:audio/wav;base64,{}", base64_encode(wav_bytes));
        save_pet_sound_file_in_dir(pets_dir, &created.id, "bark", &wav_url)
            .expect("save sound");

        let zip_bytes = export_pet_pack_bytes_in_dir(pets_dir, &created.id).expect("export zip");
        assert!(zip_bytes.starts_with(b"PK\x03\x04"));

        let imported = import_pet_pack_bytes_in_dir(pets_dir, &zip_bytes).expect("import zip");
        assert_ne!(imported.id, created.id);
        assert_ne!(imported.id, BUILTIN_PET_ID);
        assert!(!imported.builtin);
        assert_eq!(imported.name, "Shiba");
        assert_eq!(imported.species, "fox-dog");
        assert_eq!(imported.sprite_count, 1);
        assert_eq!(imported.sound_count, 1);

        let imported_assets =
            load_pet_pack_assets_in_dir(pets_dir, &imported.id).expect("load imported assets");
        assert_eq!(imported_assets.sprites.get("idle_0"), Some(&png_url));
        assert_eq!(imported_assets.sounds.get("bark"), Some(&wav_url));

        // Exporting builtin-pom synthesizes manifest.json and imports as a separate custom pack
        let builtin_zip =
            export_pet_pack_bytes_in_dir(pets_dir, BUILTIN_PET_ID).expect("export builtin");
        let imported_builtin =
            import_pet_pack_bytes_in_dir(pets_dir, &builtin_zip).expect("import builtin zip");
        assert_ne!(imported_builtin.id, BUILTIN_PET_ID);
        assert!(!imported_builtin.builtin);
        assert_eq!(imported_builtin.name, "Pom (Built-in)");
        assert_eq!(imported_builtin.species, "dog");

        // Finder junk (__MACOSX/..., .DS_Store) and directory entries are silently skipped
        let archive_with_junk = write_stored_zip(&[
            ("__MACOSX/._manifest.json", b"junk"),
            (".DS_Store", b"junk"),
            ("sprites/.DS_Store", b"junk"),
            ("sprites/", b""),
            ("sprites/walk_0.png", png_bytes),
        ]);
        let junk_imported =
            import_pet_pack_bytes_in_dir(pets_dir, &archive_with_junk).expect("import with junk");
        assert_eq!(junk_imported.name, "Imported Pet");
        assert_eq!(junk_imported.species, "custom");
        assert_eq!(junk_imported.sprite_count, 1);
    }

    #[test]
    fn petpack_zip_rejects_zip_slip_and_disallowed_extensions() {
        let tmp = TempDir::new("zip_security");
        let pets_dir = &tmp.path;

        let bad_cases: &[(&str, &[u8])] = &[
            ("../evil.png", b"data"),
            ("sprites/../../evil.png", b"data"),
            ("/etc/passwd", b"data"),
            ("\\windows\\evil.png", b"data"),
            ("C:evil.png", b"data"),
            ("sprites/a\0b.png", b"data"),
            ("sprites/payload.exe", b"MZ"),
            ("sprites/script.js", b"alert(1)"),
            ("index.html", b"<script>"),
            ("run.sh", b"#!/bin/sh"),
            ("run.bat", b"@echo off"),
            ("sprites/nested/idle_0.png", b"data"),
            ("sounds/bark.exe", b"MZ"),
            ("unknown/file.png", b"data"),
        ];

        for &(bad_path, payload) in bad_cases {
            let zip = write_stored_zip(&[(bad_path, payload)]);
            let err = import_pet_pack_bytes_in_dir(pets_dir, &zip)
                .expect_err(&format!("expected rejection for {bad_path:?}"));
            assert!(!err.is_empty());
        }

        // Verify no leftover pack directories were created on failed imports
        let listed = list_pet_packs_in_dir(pets_dir);
        assert_eq!(listed.len(), 1);
        assert_eq!(listed[0].id, BUILTIN_PET_ID);

        // Verify DEFLATE (method 8) returns a clear error
        let mut deflate_zip = write_stored_zip(&[("sprites/idle_0.png", b"fake")]);
        // Set method = 8 in Local File Header (offset 8..10) and Central Directory (found via EOCD)
        deflate_zip[8] = 8;
        deflate_zip[9] = 0;
        let cd_offset = u32::from_le_bytes([
            deflate_zip[deflate_zip.len() - 6],
            deflate_zip[deflate_zip.len() - 5],
            deflate_zip[deflate_zip.len() - 4],
            deflate_zip[deflate_zip.len() - 3],
        ]) as usize;
        deflate_zip[cd_offset + 10] = 8;
        deflate_zip[cd_offset + 11] = 0;
        let deflate_err =
            import_pet_pack_bytes_in_dir(pets_dir, &deflate_zip).expect_err("reject DEFLATE");
        assert!(deflate_err.contains("DEFLATE"));
    }

    #[test]
    fn rename_pet_pack_updates_manifest_without_losing_files() {
        let tmp = TempDir::new("rename_pack");
        let pets_dir = &tmp.path;

        let created = create_pet_pack_in_dir(
            pets_dir,
            "Kitsune".to_string(),
            "fox".to_string(),
        )
        .expect("create pack");

        let png_url = format!("data:image/png;base64,{}", base64_encode(b"\x89PNG\r\n\x1a\nx"));
        save_pet_sprite_file_in_dir(pets_dir, &created.id, "idle_0", &png_url)
            .expect("save sprite");
        let wav_url = format!("data:audio/wav;base64,{}", base64_encode(b"RIFFWAVE"));
        save_pet_sound_file_in_dir(pets_dir, &created.id, "bark", &wav_url)
            .expect("save sound");

        let renamed = rename_pet_pack_in_dir(
            pets_dir,
            &created.id,
            "  Nine-Tail Kitsune  ".to_string(),
            "spirit-fox".to_string(),
        )
        .expect("rename custom pack");
        assert_eq!(renamed.id, created.id);
        assert!(!renamed.builtin);
        assert_eq!(renamed.name, "Nine-Tail Kitsune");
        assert_eq!(renamed.species, "spirit-fox");
        assert_eq!(renamed.sprite_count, 1);
        assert_eq!(renamed.sound_count, 1);

        let assets = load_pet_pack_assets_in_dir(pets_dir, &created.id).expect("load assets");
        assert_eq!(assets.sprites.get("idle_0"), Some(&png_url));
        assert_eq!(assets.sounds.get("bark"), Some(&wav_url));

        // Built-in pack supports updating species/name while keeping builtin: true
        let renamed_builtin = rename_pet_pack_in_dir(
            pets_dir,
            BUILTIN_PET_ID,
            "Pom (Built-in)".to_string(),
            "fluffy black-tan pomeranian".to_string(),
        )
        .expect("rename builtin");
        assert!(renamed_builtin.builtin);
        assert_eq!(renamed_builtin.id, BUILTIN_PET_ID);
        assert_eq!(renamed_builtin.species, "fluffy black-tan pomeranian");

        let listed = list_pet_packs_in_dir(pets_dir);
        let builtin_listed = listed.iter().find(|p| p.id == BUILTIN_PET_ID).unwrap();
        assert_eq!(builtin_listed.species, "fluffy black-tan pomeranian");

        // prepare_pet_pack_dir ensures sprites & sounds directories exist
        let prepared = prepare_pet_pack_dir(pets_dir, BUILTIN_PET_ID).expect("prepare dir");
        assert!(prepared.join("sprites").is_dir());
        assert!(prepared.join("sounds").is_dir());
    }
}
