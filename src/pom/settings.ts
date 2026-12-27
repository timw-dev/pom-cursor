import { invoke, isTauri } from '@tauri-apps/api/core';
import type { Lang } from './i18n';

export type CursorMode = 'normal' | 'smooth3d' | 'illustrated';
export type CompanionMode = 'cursor' | 'wander';
export type WanderTool = 'normal' | 'toy' | 'glove';
export type WanderCursorReaction = 'fade' | 'flee' | 'watch';
export type PointerMode = 'system' | 'pet' | 'ball' | 'bone';
export type IdleBehavior = 'playful' | 'calm' | 'awake';

export type BallColor = '#C8EB4A' | '#FF7B9C' | '#57B8FF' | '#FFD15C';
export type BoneColor = '#F8EED8' | '#FFD6E0' | '#C9F2E3' | '#FFE8A3';

export const BALL_COLORS: readonly BallColor[] = ['#C8EB4A', '#FF7B9C', '#57B8FF', '#FFD15C'] as const;
export const BONE_COLORS: readonly BoneColor[] = ['#F8EED8', '#FFD6E0', '#C9F2E3', '#FFE8A3'] as const;

export const MAX_CUSTOM_SOUND_DATA_URL_LEN = 2_200_000;
export const MAX_CUSTOM_SOUND_NAME_LEN = 80;
export const MAX_CUSTOM_SPRITES = 40;
export const MAX_CUSTOM_SPRITE_DATA_URL_LEN = 450_000;
const CUSTOM_SPRITE_KEY_RE = /^[a-z0-9_]{1,32}$/i;

export interface PomSettings {
  lang: Lang;
  cursorMode: CursorMode;
  companionMode: CompanionMode;
  wanderTool: WanderTool;
  wanderCursorReaction: WanderCursorReaction;
  wanderAvoidRadius: number;
  windowPerchEnabled: boolean;
  reminderEnabled: boolean;
  reminderIntervalMin: number;
  pointerMode: PointerMode;
  ballColor: BallColor;
  boneColor: BoneColor;
  petSize: number;
  toySize: number;
  toyFollowDistance: number;
  approachToyOnIdle: boolean;
  followSpeed: number;
  opacity: number;
  idleBehavior: IdleBehavior;
  dustPuffs: boolean;
  showBubbles: boolean;
  soundEnabled: boolean;
  soundVolume: number;
  customSoundName: string | null;
  customSoundDataUrl: string | null;
  customSprites: Record<string, string>;
  customYipDataUrl: string | null;
  customYawnDataUrl: string | null;
  runAtStartup: boolean;
  hotkey: string;
}

export const DEFAULT_SETTINGS: PomSettings = {
  lang: 'vi',
  cursorMode: 'illustrated',
  companionMode: 'cursor',
  wanderTool: 'normal',
  wanderCursorReaction: 'fade',
  wanderAvoidRadius: 110,
  windowPerchEnabled: true,
  reminderEnabled: false,
  reminderIntervalMin: 45,
  pointerMode: 'bone',
  ballColor: '#C8EB4A',
  boneColor: '#FFE8A3',
  petSize: 72,
  toySize: 18,
  toyFollowDistance: 52,
  approachToyOnIdle: true,
  followSpeed: 1.85,
  opacity: 1.0,
  idleBehavior: 'playful',
  dustPuffs: true,
  showBubbles: true,
  soundEnabled: true,
  soundVolume: 1.5,
  customSoundName: null,
  customSoundDataUrl: null,
  customSprites: {},
  customYipDataUrl: null,
  customYawnDataUrl: null,
  runAtStartup: true,
  hotkey: 'CommandOrControl+Shift+P',
};

const STORAGE_KEY = 'pom-cursor:settings:v2';

export function clampSettings(raw: Partial<PomSettings>): PomSettings {
  const merged: PomSettings = {
    ...DEFAULT_SETTINGS,
    ...raw,
  };
  merged.petSize = Math.min(360, Math.max(32, Math.round(Number(merged.petSize) || DEFAULT_SETTINGS.petSize)));
  merged.toySize = Math.min(128, Math.max(16, Math.round(Number(merged.toySize) || DEFAULT_SETTINGS.toySize)));
  const rawFollowDist = Number(merged.toyFollowDistance);
  merged.toyFollowDistance = Number.isFinite(rawFollowDist)
    ? Math.min(360, Math.max(20, Math.round(rawFollowDist)))
    : DEFAULT_SETTINGS.toyFollowDistance;
  merged.approachToyOnIdle =
    typeof merged.approachToyOnIdle === 'boolean'
      ? merged.approachToyOnIdle
      : DEFAULT_SETTINGS.approachToyOnIdle;
  merged.followSpeed = Math.min(2.0, Math.max(0.5, Number(merged.followSpeed) || 1.1));
  merged.opacity = Math.min(1.0, Math.max(0.6, Number(merged.opacity) || 1.0));
  const rawVol = Number(merged.soundVolume);
  merged.soundVolume = Number.isFinite(rawVol)
    ? Math.min(3.0, Math.max(0.0, rawVol))
    : DEFAULT_SETTINGS.soundVolume;

  if (
    typeof merged.customSoundDataUrl === 'string' &&
    merged.customSoundDataUrl.startsWith('data:audio/') &&
    merged.customSoundDataUrl.length <= MAX_CUSTOM_SOUND_DATA_URL_LEN
  ) {
    if (typeof merged.customSoundName === 'string') {
      const trimmed = merged.customSoundName.trim().slice(0, MAX_CUSTOM_SOUND_NAME_LEN);
      merged.customSoundName = trimmed.length > 0 ? trimmed : null;
    } else {
      merged.customSoundName = null;
    }
  } else {
    merged.customSoundDataUrl = null;
    merged.customSoundName = null;
  }

  merged.customYipDataUrl =
    typeof merged.customYipDataUrl === 'string' &&
    merged.customYipDataUrl.startsWith('data:audio/') &&
    merged.customYipDataUrl.length <= MAX_CUSTOM_SOUND_DATA_URL_LEN
      ? merged.customYipDataUrl
      : null;

  merged.customYawnDataUrl =
    typeof merged.customYawnDataUrl === 'string' &&
    merged.customYawnDataUrl.startsWith('data:audio/') &&
    merged.customYawnDataUrl.length <= MAX_CUSTOM_SOUND_DATA_URL_LEN
      ? merged.customYawnDataUrl
      : null;

  const cleanSprites: Record<string, string> = {};
  if (raw.customSprites && typeof raw.customSprites === 'object' && !Array.isArray(raw.customSprites)) {
    let count = 0;
    for (const [k, v] of Object.entries(raw.customSprites)) {
      if (count >= MAX_CUSTOM_SPRITES) break;
      if (
        CUSTOM_SPRITE_KEY_RE.test(k) &&
        typeof v === 'string' &&
        v.startsWith('data:image/') &&
        v.length <= MAX_CUSTOM_SPRITE_DATA_URL_LEN
      ) {
        cleanSprites[k] = v;
        count += 1;
      }
    }
  }
  merged.customSprites = cleanSprites;

  if (!BALL_COLORS.includes(merged.ballColor)) merged.ballColor = DEFAULT_SETTINGS.ballColor;
  if (!BONE_COLORS.includes(merged.boneColor)) merged.boneColor = DEFAULT_SETTINGS.boneColor;
  if (merged.lang !== 'vi' && merged.lang !== 'en') merged.lang = DEFAULT_SETTINGS.lang;
  if (merged.cursorMode !== 'normal' && merged.cursorMode !== 'smooth3d' && merged.cursorMode !== 'illustrated') {
    merged.cursorMode = DEFAULT_SETTINGS.cursorMode;
  }
  if (merged.companionMode !== 'cursor' && merged.companionMode !== 'wander') {
    merged.companionMode = DEFAULT_SETTINGS.companionMode;
  }
  if (merged.wanderTool !== 'normal' && merged.wanderTool !== 'toy' && merged.wanderTool !== 'glove') {
    merged.wanderTool = DEFAULT_SETTINGS.wanderTool;
  }
  if (
    merged.wanderCursorReaction !== 'fade' &&
    merged.wanderCursorReaction !== 'flee' &&
    merged.wanderCursorReaction !== 'watch'
  ) {
    merged.wanderCursorReaction = DEFAULT_SETTINGS.wanderCursorReaction;
  }
  const rawAvoidRadius = Number(merged.wanderAvoidRadius);
  merged.wanderAvoidRadius = Number.isFinite(rawAvoidRadius)
    ? Math.min(200, Math.max(60, Math.round(rawAvoidRadius)))
    : DEFAULT_SETTINGS.wanderAvoidRadius;
  merged.windowPerchEnabled =
    typeof merged.windowPerchEnabled === 'boolean'
      ? merged.windowPerchEnabled
      : DEFAULT_SETTINGS.windowPerchEnabled;
  merged.reminderEnabled =
    typeof merged.reminderEnabled === 'boolean'
      ? merged.reminderEnabled
      : DEFAULT_SETTINGS.reminderEnabled;
  const rawReminderMin = Number(merged.reminderIntervalMin);
  merged.reminderIntervalMin = Number.isFinite(rawReminderMin)
    ? Math.min(120, Math.max(15, Math.round(rawReminderMin)))
    : DEFAULT_SETTINGS.reminderIntervalMin;
  if (
    merged.pointerMode !== 'system' &&
    merged.pointerMode !== 'pet' &&
    merged.pointerMode !== 'ball' &&
    merged.pointerMode !== 'bone'
  ) {
    merged.pointerMode = DEFAULT_SETTINGS.pointerMode;
  }
  if (
    merged.idleBehavior !== 'playful' &&
    merged.idleBehavior !== 'calm' &&
    merged.idleBehavior !== 'awake'
  ) {
    merged.idleBehavior = DEFAULT_SETTINGS.idleBehavior;
  }
  return merged;
}

export const sanitizeSettings = clampSettings;

export async function loadSettings(): Promise<PomSettings> {
  if (isTauri()) {
    try {
      const fromTauri = await invoke<Partial<PomSettings>>('load_settings');
      if (fromTauri && typeof fromTauri === 'object') {
        return clampSettings(fromTauri);
      }
    } catch {
      // Fallback to localStorage below
    }
  }

  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) {
      return clampSettings(JSON.parse(raw) as Partial<PomSettings>);
    }
  } catch {
    // Ignore storage parse/access errors
  }
  return { ...DEFAULT_SETTINGS };
}

export async function saveSettings(settings: PomSettings): Promise<void> {
  const clean = clampSettings(settings);
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(clean));
  } catch {
    // Ignore storage quota/access errors
  }

  if (isTauri()) {
    try {
      await invoke('save_settings', { settings: clean });
    } catch {
      // Running in web preview or command unavailable
    }
  }
}
