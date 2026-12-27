import { invoke, isTauri } from '@tauri-apps/api/core';
import { BUILTIN_PET_ID, MAX_CUSTOM_SOUND_DATA_URL_LEN, MAX_CUSTOM_SPRITES } from './settings';
import type { PomSettings } from './settings';
import { setPetPackSounds } from './sound';
import { setPetPackSprites } from './spriteRenderer';

export interface PetPackMeta {
  id: string;
  name: string;
  species?: string;
  isBuiltin?: boolean;
}

export interface PetPackAssets {
  sprites: Record<string, string>;
  barkDataUrl: string | null;
  barkName: string | null;
  yipDataUrl: string | null;
  yawnDataUrl: string | null;
}

interface LocalPackEntry {
  id: string;
  name: string;
  species?: string;
  assets: PetPackAssets;
}

const PACKS_STORAGE_KEY = 'pom-cursor:pet-packs:v1';
const SAFE_PACK_ID_RE = /^[a-z0-9_-]{1,48}$/i;

function emptyAssets(): PetPackAssets {
  return {
    sprites: {},
    barkDataUrl: null,
    barkName: null,
    yipDataUrl: null,
    yawnDataUrl: null,
  };
}

function readLocalStore(): Record<string, LocalPackEntry> {
  try {
    const raw = localStorage.getItem(PACKS_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
    return parsed as Record<string, LocalPackEntry>;
  } catch {
    return {};
  }
}

function writeLocalStore(store: Record<string, LocalPackEntry>): void {
  try {
    localStorage.setItem(PACKS_STORAGE_KEY, JSON.stringify(store));
  } catch {
    // Ignore quota errors in localStorage fallback
  }
}

function sanitizePackId(rawId: string): string {
  const trimmed = rawId.trim();
  if (SAFE_PACK_ID_RE.test(trimmed)) return trimmed;
  return BUILTIN_PET_ID;
}

function makePackIdFromName(name: string, existingIds: Set<string>): string {
  const slug = name
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 28);
  const base = slug ? `pet-${slug}` : 'pet-custom';
  if (!existingIds.has(base)) return base;
  for (let i = 2; i < 100; i++) {
    const candidate = `${base}-${i}`;
    if (!existingIds.has(candidate)) return candidate;
  }
  return `pet-${Date.now().toString(36)}`;
}

function sanitizeAssets(raw: Partial<PetPackAssets> | null | undefined): PetPackAssets {
  const out = emptyAssets();
  if (!raw || typeof raw !== 'object') return out;
  if (raw.sprites && typeof raw.sprites === 'object' && !Array.isArray(raw.sprites)) {
    let count = 0;
    for (const [k, v] of Object.entries(raw.sprites)) {
      if (count >= MAX_CUSTOM_SPRITES) break;
      if (typeof v === 'string' && v.length > 0) {
        out.sprites[k] = v;
        count += 1;
      }
    }
  }
  if (
    typeof raw.barkDataUrl === 'string' &&
    raw.barkDataUrl.startsWith('data:audio/') &&
    raw.barkDataUrl.length <= MAX_CUSTOM_SOUND_DATA_URL_LEN
  ) {
    out.barkDataUrl = raw.barkDataUrl;
    out.barkName = typeof raw.barkName === 'string' ? raw.barkName : null;
  }
  if (
    typeof raw.yipDataUrl === 'string' &&
    raw.yipDataUrl.startsWith('data:audio/') &&
    raw.yipDataUrl.length <= MAX_CUSTOM_SOUND_DATA_URL_LEN
  ) {
    out.yipDataUrl = raw.yipDataUrl;
  }
  if (
    typeof raw.yawnDataUrl === 'string' &&
    raw.yawnDataUrl.startsWith('data:audio/') &&
    raw.yawnDataUrl.length <= MAX_CUSTOM_SOUND_DATA_URL_LEN
  ) {
    out.yawnDataUrl = raw.yawnDataUrl;
  }
  return out;
}

export function applyPackAssetsToRuntime(petId: string, assets: PetPackAssets): void {
  setPetPackSprites(petId, assets.sprites);
  setPetPackSounds(petId, {
    barkDataUrl: assets.barkDataUrl,
    yipDataUrl: assets.yipDataUrl,
    yawnDataUrl: assets.yawnDataUrl,
  });
}

export async function listPetPacks(builtinLabel = 'Pom mặc định'): Promise<PetPackMeta[]> {
  const packs: PetPackMeta[] = [
    { id: BUILTIN_PET_ID, name: builtinLabel, species: 'dog', isBuiltin: true },
  ];
  const seen = new Set<string>([BUILTIN_PET_ID]);

  if (isTauri()) {
    try {
      const fromTauri = await invoke<unknown>('list_pet_packs');
      if (Array.isArray(fromTauri)) {
        for (const item of fromTauri) {
          if (typeof item === 'string') {
            const id = sanitizePackId(item);
            if (!seen.has(id)) {
              seen.add(id);
              packs.push({ id, name: id, isBuiltin: false });
            }
          } else if (item && typeof item === 'object') {
            const rec = item as {
              id?: unknown;
              name?: unknown;
              species?: unknown;
              builtin?: unknown;
              isBuiltin?: unknown;
            };
            if (typeof rec.id === 'string') {
              const id = sanitizePackId(rec.id);
              if (!seen.has(id)) {
                seen.add(id);
                packs.push({
                  id,
                  name: typeof rec.name === 'string' && rec.name.trim() ? rec.name.trim() : id,
                  species:
                    typeof rec.species === 'string' && rec.species.trim()
                      ? rec.species.trim()
                      : undefined,
                  isBuiltin: Boolean(rec.builtin ?? rec.isBuiltin),
                });
              }
            }
          }
        }
      }
    } catch {
      // Fall back to localStorage pack registry below
    }
  }

  const local = readLocalStore();
  for (const entry of Object.values(local)) {
    if (!entry || typeof entry.id !== 'string') continue;
    const id = sanitizePackId(entry.id);
    if (!seen.has(id)) {
      seen.add(id);
      packs.push({
        id,
        name: entry.name?.trim() || id,
        species: entry.species?.trim() || undefined,
        isBuiltin: false,
      });
    }
  }

  return packs;
}

function normalizePackMeta(raw: unknown, fallbackId = BUILTIN_PET_ID, fallbackName = 'New Pet'): PetPackMeta {
  if (!raw || typeof raw !== 'object') {
    return { id: sanitizePackId(fallbackId), name: fallbackName, isBuiltin: false };
  }
  const rec = raw as {
    id?: unknown;
    name?: unknown;
    species?: unknown;
    builtin?: unknown;
    isBuiltin?: unknown;
  };
  const id = typeof rec.id === 'string' ? sanitizePackId(rec.id) : sanitizePackId(fallbackId);
  const name =
    typeof rec.name === 'string' && rec.name.trim() ? rec.name.trim() : fallbackName;
  const species =
    typeof rec.species === 'string' && rec.species.trim() ? rec.species.trim() : undefined;
  return {
    id,
    name,
    species,
    isBuiltin: Boolean(rec.builtin ?? rec.isBuiltin) || id === BUILTIN_PET_ID,
  };
}

export async function createPetPack(name: string, species = 'dog'): Promise<PetPackMeta> {
  const trimmed = name.trim().slice(0, 32) || 'New Pet';
  const existing = await listPetPacks();
  const existingIds = new Set(existing.map((p) => p.id));
  let id = makePackIdFromName(trimmed, existingIds);
  let createdInBackend = false;

  if (isTauri()) {
    try {
      const created = await invoke<unknown>('create_pet_pack', {
        name: trimmed,
        species,
      });
      if (typeof created === 'string' && SAFE_PACK_ID_RE.test(created.trim())) {
        id = created.trim();
        createdInBackend = true;
      } else if (
        created &&
        typeof created === 'object' &&
        typeof (created as { id?: unknown }).id === 'string'
      ) {
        id = sanitizePackId((created as { id: string }).id);
        createdInBackend = true;
      }
    } catch {
      // Gracefully keep local pack fallback
    }
  }

  if (!createdInBackend) {
    const store = readLocalStore();
    if (!store[id]) {
      store[id] = { id, name: trimmed, species, assets: emptyAssets() };
      writeLocalStore(store);
    }
  }
  return { id, name: trimmed, species, isBuiltin: false };
}

export async function renamePetPack(
  petId: string,
  name: string,
  species: string,
): Promise<PetPackMeta> {
  const id = sanitizePackId(petId);
  const cleanName = name.trim().slice(0, 60) || 'Custom Pet';
  const cleanSpecies = species.trim().slice(0, 120) || 'custom';

  if (isTauri()) {
    const res = await invoke<unknown>('rename_pet_pack', {
      petId: id,
      name: cleanName,
      species: cleanSpecies,
    });
    const meta = normalizePackMeta(res, id, cleanName);
    const store = readLocalStore();
    if (store[id]) {
      store[id].name = meta.name;
      store[id].species = meta.species ?? cleanSpecies;
      writeLocalStore(store);
    }
    return meta;
  }

  const store = readLocalStore();
  if (!store[id]) {
    store[id] = { id, name: cleanName, species: cleanSpecies, assets: emptyAssets() };
  } else {
    store[id].name = cleanName;
    store[id].species = cleanSpecies;
  }
  writeLocalStore(store);
  return {
    id,
    name: cleanName,
    species: cleanSpecies,
    isBuiltin: id === BUILTIN_PET_ID,
  };
}

export async function exportPetPackBytes(petId: string): Promise<Uint8Array | null> {
  if (!isTauri()) return null;
  const id = sanitizePackId(petId);
  try {
    const res = await invoke<unknown>('export_pet_pack_bytes', { petId: id });
    if (res instanceof Uint8Array) return res;
    if (res instanceof ArrayBuffer) return new Uint8Array(res);
    if (Array.isArray(res)) return new Uint8Array(res);
    return null;
  } catch {
    return null;
  }
}

export async function importPetPackBytes(bytes: Uint8Array): Promise<PetPackMeta> {
  const res = await invoke<unknown>('import_pet_pack_bytes', {
    bytes: Array.from(bytes),
  });
  return normalizePackMeta(res, `pet-${Date.now().toString(36)}`, 'Imported Pet');
}

export async function openPetPackDir(petId: string): Promise<boolean> {
  if (!isTauri()) return false;
  const id = sanitizePackId(petId);
  try {
    await invoke('open_pet_pack_dir', { petId: id });
    return true;
  } catch {
    return false;
  }
}

export async function resetPetPackOverrides(petId: string): Promise<void> {
  const id = sanitizePackId(petId);
  if (isTauri()) {
    try {
      await invoke('reset_pet_pack_overrides', { petId: id });
    } catch {
      // Fallback handled by caller if needed
    }
  }
  const store = readLocalStore();
  if (store[id]) {
    store[id].assets = emptyAssets();
    writeLocalStore(store);
  }
  applyPackAssetsToRuntime(id, emptyAssets());
}

export async function deletePetPack(petId: string): Promise<void> {
  const id = sanitizePackId(petId);
  if (id === BUILTIN_PET_ID) return;

  if (isTauri()) {
    try {
      await invoke('delete_pet_pack', { petId: id });
    } catch {
      // Ignore if backend command unavailable
    }
  }

  const store = readLocalStore();
  if (store[id]) {
    delete store[id];
    writeLocalStore(store);
  }
  applyPackAssetsToRuntime(id, emptyAssets());
}

export async function loadPetPackAssets(
  petId: string,
  settingsFallback?: PomSettings,
): Promise<PetPackAssets> {
  const id = sanitizePackId(petId);
  let tauriAssets: PetPackAssets | null = null;

  if (isTauri()) {
    try {
      const res = await invoke<
        Partial<PetPackAssets> & { sounds?: Record<string, string> }
      >('load_pet_pack_assets', { petId: id });
      if (res && typeof res === 'object') {
        const mapped: Partial<PetPackAssets> = {
          sprites: res.sprites,
          barkDataUrl: res.barkDataUrl ?? res.sounds?.bark ?? null,
          barkName: res.barkName ?? (res.sounds?.bark ? 'bark' : null),
          yipDataUrl: res.yipDataUrl ?? res.sounds?.yip ?? null,
          yawnDataUrl: res.yawnDataUrl ?? res.sounds?.yawn ?? null,
        };
        tauriAssets = sanitizeAssets(mapped);
      }
    } catch {
      // Backend command not present or failed; use local fallback
    }
  }

  const store = readLocalStore();
  const localAssets = store[id]?.assets ? sanitizeAssets(store[id].assets) : emptyAssets();

  const merged = emptyAssets();
  if (id === BUILTIN_PET_ID && settingsFallback) {
    Object.assign(merged.sprites, settingsFallback.customSprites);
    merged.barkDataUrl = settingsFallback.customSoundDataUrl;
    merged.barkName = settingsFallback.customSoundName;
    merged.yipDataUrl = settingsFallback.customYipDataUrl;
    merged.yawnDataUrl = settingsFallback.customYawnDataUrl;
  }

  Object.assign(merged.sprites, localAssets.sprites);
  if (localAssets.barkDataUrl) {
    merged.barkDataUrl = localAssets.barkDataUrl;
    merged.barkName = localAssets.barkName;
  }
  if (localAssets.yipDataUrl) merged.yipDataUrl = localAssets.yipDataUrl;
  if (localAssets.yawnDataUrl) merged.yawnDataUrl = localAssets.yawnDataUrl;

  if (tauriAssets) {
    Object.assign(merged.sprites, tauriAssets.sprites);
    if (tauriAssets.barkDataUrl) {
      merged.barkDataUrl = tauriAssets.barkDataUrl;
      merged.barkName = tauriAssets.barkName;
    }
    if (tauriAssets.yipDataUrl) merged.yipDataUrl = tauriAssets.yipDataUrl;
    if (tauriAssets.yawnDataUrl) merged.yawnDataUrl = tauriAssets.yawnDataUrl;
  }

  applyPackAssetsToRuntime(id, merged);
  return merged;
}

export async function savePetSpriteFile(
  petId: string,
  key: string,
  dataUrl: string,
): Promise<{ storedInBackend: boolean }> {
  const id = sanitizePackId(petId);
  let storedInBackend = false;

  if (isTauri()) {
    try {
      await invoke('save_pet_sprite_file', { petId: id, key, dataUrl });
      storedInBackend = true;
    } catch {
      storedInBackend = false;
    }
  }

  const store = readLocalStore();
  if (!store[id]) {
    store[id] = { id, name: id === BUILTIN_PET_ID ? 'Pom mặc định' : id, assets: emptyAssets() };
  }
  if (!storedInBackend || id !== BUILTIN_PET_ID) {
    store[id].assets.sprites[key] = dataUrl;
    writeLocalStore(store);
  }
  return { storedInBackend };
}

export async function deletePetSpriteFile(petId: string, key: string): Promise<void> {
  const id = sanitizePackId(petId);
  if (isTauri()) {
    try {
      await invoke('delete_pet_sprite_file', { petId: id, key });
    } catch {
      // Ignore if backend command unavailable
    }
  }

  const store = readLocalStore();
  if (store[id]?.assets.sprites && key in store[id].assets.sprites) {
    delete store[id].assets.sprites[key];
    writeLocalStore(store);
  }
}

export async function savePetSoundFile(
  petId: string,
  soundType: 'bark' | 'yip' | 'yawn',
  dataUrl: string | null,
  fileName: string | null = null,
): Promise<{ storedInBackend: boolean }> {
  const id = sanitizePackId(petId);
  let storedInBackend = false;

  if (isTauri()) {
    try {
      if (dataUrl) {
        await invoke('save_pet_sound_file', {
          petId: id,
          key: soundType,
          dataUrl,
        });
      } else {
        await invoke('delete_pet_sound_file', {
          petId: id,
          key: soundType,
        });
      }
      storedInBackend = true;
    } catch {
      storedInBackend = false;
    }
  }

  const store = readLocalStore();
  if (!storedInBackend) {
    if (!store[id]) {
      store[id] = { id, name: id === BUILTIN_PET_ID ? 'Pom mặc định' : id, assets: emptyAssets() };
    }
    if (soundType === 'bark') {
      store[id].assets.barkDataUrl = dataUrl;
      store[id].assets.barkName = dataUrl ? fileName : null;
    } else if (soundType === 'yip') {
      store[id].assets.yipDataUrl = dataUrl;
    } else {
      store[id].assets.yawnDataUrl = dataUrl;
    }
    writeLocalStore(store);
  }
  return { storedInBackend };
}
