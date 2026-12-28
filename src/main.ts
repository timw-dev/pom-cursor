import { invoke, isTauri } from '@tauri-apps/api/core';
import { emit, listen } from '@tauri-apps/api/event';
import './style.css';
import { renderBonePlusPomeranian } from './pom/bonePlusRenderer';
import { sampleBonePose } from './pom/boneRig';
import type { ActionId } from './pom/boneTypes';
import { ACTION_CYCLE_MS } from './pom/boneTypes';
import { ENGINE_BONE_CONFIG, PomEngine } from './pom/engine';
import type { Lang, StudioActionId, StudioGroup } from './pom/i18n';
import { UI_STRINGS } from './pom/i18n';
import type { PetPackAssets, PetPackMeta } from './pom/petPacks';
import {
  applyPackAssetsToRuntime,
  createPetPack,
  deletePetPack,
  deletePetSpriteFile,
  exportPetPackBytes,
  importPetPackBytes,
  listPetPacks,
  loadPetPackAssets,
  openPetPackDir,
  renamePetPack,
  resetPetPackOverrides,
  savePetSoundFile,
  savePetSpriteFile,
} from './pom/petPacks';
import type {
  BallColor,
  BoneColor,
  CompanionMode,
  CursorMode,
  ExtraPetConfig,
  IdleBehavior,
  PomSettings,
  PointerMode,
  SoundFrequency,
  WanderCursorReaction,
  WanderTool,
} from './pom/settings';
import {
  BALL_COLORS,
  BONE_COLORS,
  BUILTIN_PET_ID,
  DEFAULT_SETTINGS,
  MAX_CUSTOM_SOUND_DATA_URL_LEN,
  MAX_CUSTOM_SOUND_NAME_LEN,
  MAX_CUSTOM_SPRITE_DATA_URL_LEN,
  MAX_EXTRA_PETS,
  clampSettings,
  isActionSoundEnabled,
  loadSettings,
  saveSettings,
} from './pom/settings';
import { sliceAndCleanSpriteSheet } from './pom/sheetSlicer';
import {
  playPant,
  playPuppyBark,
  playYawn,
  playYip,
  setCustomSound,
  unlockAudio,
} from './pom/sound';
import {
  getSpritePreviewUrl,
  preloadSprites,
  renderSpritePomeranian,
  setCustomSprites,
  setPetPackSprites,
} from './pom/spriteRenderer';
import type { SpriteDirection, SpritePoseHint } from './pom/spriteRenderer';

type ActiveTab = 'settings' | 'custom';

interface StudioActionDef {
  id: StudioActionId;
  group: Exclude<StudioGroup, 'all'>;
  renderAction: ActionId;
  poseHint?: SpritePoseHint;
  climbSide?: -1 | 1;
  hasNativeFrames: boolean;
  frames: readonly { key: string }[];
  audioType?: 'bark' | 'yip' | 'yawn' | 'pant';
  actionSoundKey?: 'bark' | 'pant' | 'petHappy' | 'wakeUp' | 'remind';
}

const STUDIO_ACTIONS: readonly StudioActionDef[] = [
  // Di chuyển (move)
  {
    id: 'run',
    group: 'move',
    renderAction: 'run',
    hasNativeFrames: true,
    frames: [{ key: 'run_e_1' }, { key: 'run_e_2' }, { key: 'run_e_3' }],
  },
  {
    id: 'climb',
    group: 'move',
    renderAction: 'run',
    poseHint: 'climb',
    climbSide: -1,
    hasNativeFrames: false,
    frames: [{ key: 'climb_1' }, { key: 'climb_2' }, { key: 'climb_3' }],
  },
  {
    id: 'roll',
    group: 'move',
    renderAction: 'roll',
    hasNativeFrames: true,
    frames: [{ key: 'roll' }],
  },
  // Nghỉ ngơi (rest)
  {
    id: 'sit',
    group: 'rest',
    renderAction: 'sit',
    hasNativeFrames: true,
    frames: [{ key: 'sit_se' }, { key: 'sit_s' }, { key: 'sit_e' }],
  },
  {
    id: 'pant',
    group: 'rest',
    renderAction: 'pant',
    hasNativeFrames: true,
    frames: [{ key: 'pant' }],
    audioType: 'pant',
    actionSoundKey: 'pant',
  },
  {
    id: 'lieDown',
    group: 'rest',
    renderAction: 'lieDown',
    hasNativeFrames: true,
    frames: [{ key: 'stretch' }],
  },
  {
    id: 'sleep',
    group: 'rest',
    renderAction: 'sleep',
    hasNativeFrames: true,
    frames: [{ key: 'sleep' }, { key: 'sleep_2' }],
  },
  {
    id: 'wakeUp',
    group: 'rest',
    renderAction: 'wakeUp',
    hasNativeFrames: true,
    frames: [{ key: 'wake_1' }, { key: 'wake_2' }],
    audioType: 'yawn',
    actionSoundKey: 'wakeUp',
  },
  {
    id: 'stretch',
    group: 'rest',
    renderAction: 'stretch',
    hasNativeFrames: true,
    frames: [{ key: 'paw_both' }],
  },
  // Tương tác (interact)
  {
    id: 'bark',
    group: 'interact',
    renderAction: 'bark',
    hasNativeFrames: true,
    frames: [{ key: 'bark' }, { key: 'bark_2' }],
    audioType: 'bark',
    actionSoundKey: 'bark',
  },
  {
    id: 'leftPaw',
    group: 'interact',
    renderAction: 'leftPaw',
    hasNativeFrames: true,
    frames: [{ key: 'paw_left' }],
  },
  {
    id: 'rightPaw',
    group: 'interact',
    renderAction: 'rightPaw',
    hasNativeFrames: true,
    frames: [{ key: 'paw_right' }],
  },
  {
    id: 'bothPaws',
    group: 'interact',
    renderAction: 'bothPaws',
    hasNativeFrames: true,
    frames: [{ key: 'sit_neat' }],
  },
  // Tự chơi & Cửa sổ (wander)
  {
    id: 'carried',
    group: 'wander',
    renderAction: 'bothPaws',
    poseHint: 'carried',
    hasNativeFrames: false,
    frames: [{ key: 'carried_1' }, { key: 'carried_2' }, { key: 'carried_3' }],
  },
  {
    id: 'fall',
    group: 'wander',
    renderAction: 'bothPaws',
    poseHint: 'fall',
    hasNativeFrames: false,
    frames: [{ key: 'fall_1' }, { key: 'fall_2' }],
  },
  {
    id: 'peek',
    group: 'wander',
    renderAction: 'sit',
    poseHint: 'peek',
    hasNativeFrames: false,
    frames: [{ key: 'peek_1' }, { key: 'peek_2' }],
  },
  {
    id: 'petHappy',
    group: 'wander',
    renderAction: 'pant',
    poseHint: 'petHappy',
    hasNativeFrames: false,
    frames: [{ key: 'pet_happy_1' }, { key: 'pet_happy_2' }, { key: 'pet_happy_3' }],
    audioType: 'yip',
    actionSoundKey: 'petHappy',
  },
  {
    id: 'remind',
    group: 'wander',
    renderAction: 'bothPaws',
    poseHint: 'remind',
    hasNativeFrames: false,
    frames: [{ key: 'remind_1' }, { key: 'remind_2' }],
    audioType: 'bark',
    actionSoundKey: 'remind',
  },
] as const;

const ACTION_PROMPT_HINTS: Record<StudioActionId, string> = {
  run: '3-frame side-view running cycle facing right (stride extend, mid-air leap, tuck/push-off)',
  climb: '3-frame vertical climbing cycle facing right (left paw reach up, pull up, right paw reach up)',
  roll: 'Single pose curled into a tight cute ball centered in the square for smooth 360-degree rolling',
  sit: '3 angles sitting calmly (3/4 front-right SE, straight front S, side profile E)',
  pant: 'Single happy sitting pose with tongue out panting happily, facing 3/4 front-right',
  lieDown: 'Single relaxed lying-down pose resting paws forward on the ground, facing right',
  sleep: '2-frame peaceful curled-up sleeping breathing cycle (eyes closed, chest down -> chest gently raised)',
  wakeUp: '2-frame waking up sequence (Frame 1: big sleepy yawn stretching; Frame 2: perked up awake & alert)',
  stretch: 'Single playful front-paw play-bow / upward stretch pose',
  bark: '2-frame playful barking hop (Frame 1: crouching inhale; Frame 2: energetic bounce with mouth open)',
  leftPaw: 'Single cute sitting pose waving left front paw up warmly',
  rightPaw: 'Single cute sitting pose waving right front paw up warmly',
  bothPaws: 'Single neat sitting pose lifting both front paws up together happily',
  carried: '3-frame dangling mid-air carried-by-scruff/collar sway (center dangle, gentle sway left, gentle sway right)',
  fall: '2-frame mid-air falling pose (Frame 1: surprised spread paws; Frame 2: tumbling lean downward)',
  peek: '2-frame peeking curiously from behind an edge (Frame 1: shy half-peek; Frame 2: curious wide-eyed lean)',
  petHappy: '3-frame joyful head-petted reaction (eyes squint happily -> happy bounce -> ecstatic wiggle)',
  remind: '2-frame alert break-reminder pose (Frame 1: attentive sit; Frame 2: perked up waving paw to remind user)',
};

function buildActionAiPrompt(def: StudioActionDef, rawPetDesc: string): string {
  const petDesc = rawPetDesc.trim() || 'Black & Tan Pomeranian chibi dog';
  const count = def.frames.length;
  const poseGuide = ACTION_PROMPT_HINTS[def.id];
  const layoutLine =
    count === 1
      ? 'Layout: 1x1 single centered character pose inside a square canvas.'
      : `Layout: Horizontal 1x${count} sprite sheet strip with ${count} evenly spaced equal-width panels side-by-side in a single row (NO grid borders or divider lines).`;
  return [
    `Create a 2D chibi desktop companion game sprite for: ${petDesc}.`,
    layoutLine,
    `Action (${def.id}): ${poseGuide}.`,
    'Style: Clean bold dark-ink outline, soft cel-shading, thick crisp white die-cut sticker border around the character, solid uniform warm light-beige background (#ECEBE6).',
    'Constraints: Keep proportions, colors, and scale strictly consistent across panels. NO text captions, NO numbers, NO speech bubbles, NO extra props or sparkles.',
  ].join('\n');
}

async function copyTextToClipboard(text: string): Promise<boolean> {
  if (navigator.clipboard?.writeText) {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {
      // Fallback below
    }
  }
  try {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.focus();
    ta.select();
    const ok = document.execCommand('copy');
    ta.remove();
    return ok;
  } catch {
    return false;
  }
}

const STUDIO_ACTION_BY_ID = new Map<StudioActionId, StudioActionDef>(
  STUDIO_ACTIONS.map((a) => [a.id, a]),
);

function normalizeSearchText(input: string): string {
  return input
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'D')
    .toLowerCase()
    .trim();
}

interface CustomPetPack {
  version: number;
  sprites: Record<string, string>;
  barkDataUrl?: string | null;
  barkName?: string | null;
  yipDataUrl?: string | null;
  yawnDataUrl?: string | null;
}

async function processUploadedSpriteImage(file: File): Promise<string> {
  const objectUrl = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('Image load failed'));
      el.src = objectUrl;
    });
    const srcW = Math.max(1, img.naturalWidth || img.width);
    const srcH = Math.max(1, img.naturalHeight || img.height);
    const size = 256;
    const canvas = document.createElement('canvas');
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Canvas 2D unavailable');

    ctx.clearRect(0, 0, size, size);
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    const scale = Math.min(size / srcW, size / srcH);
    const dw = srcW * scale;
    const dh = srcH * scale;
    const dx = (size - dw) * 0.5;
    const dy = (size - dh) * 0.5;
    ctx.drawImage(img, dx, dy, dw, dh);

    const data = ctx.getImageData(0, 0, size, size).data;
    let hasTransparency = false;
    for (let i = 3; i < data.length; i += 4) {
      if (data[i] < 250) {
        hasTransparency = true;
        break;
      }
    }

    const candidates: string[] = [];
    if (hasTransparency) {
      candidates.push(canvas.toDataURL('image/png'));
      candidates.push(canvas.toDataURL('image/webp', 0.9));
      candidates.push(canvas.toDataURL('image/webp', 0.78));
      candidates.push(canvas.toDataURL('image/webp', 0.64));
    } else {
      candidates.push(canvas.toDataURL('image/webp', 0.9));
      candidates.push(canvas.toDataURL('image/webp', 0.78));
      candidates.push(canvas.toDataURL('image/webp', 0.64));
      candidates.push(canvas.toDataURL('image/png'));
    }

    for (const url of candidates) {
      if (url.startsWith('data:image/') && url.length <= MAX_CUSTOM_SPRITE_DATA_URL_LEN) {
        return url;
      }
    }
    throw new Error('Encoded image exceeds limit');
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

function readAudioFileAsDataUrl(
  file: File,
  onSuccess: (dataUrl: string) => void,
  onError: () => void,
): void {
  const maxFileBytes = 1_572_864; // 1.5 MiB
  const hasAudioExt = /\.(mp3|wav|ogg|m4a|webm)$/i.test(file.name);
  const isAudioMime = file.type ? file.type.startsWith('audio/') : hasAudioExt;
  if (file.size > maxFileBytes || (!isAudioMime && !hasAudioExt)) {
    onError();
    return;
  }

  const reader = new FileReader();
  reader.addEventListener('load', () => {
    const result = reader.result;
    if (
      typeof result !== 'string' ||
      !result.startsWith('data:audio/') ||
      result.length > MAX_CUSTOM_SOUND_DATA_URL_LEN
    ) {
      onError();
      return;
    }
    onSuccess(result);
  });
  reader.addEventListener('error', onError);
  reader.readAsDataURL(file);
}

interface DirMeta {
  id: SpriteDirection;
  label: string;
  yawDeg: number;
}

const DIR_BY_ID: Record<SpriteDirection, DirMeta> = {
  n: { id: 'n', label: 'N', yawDeg: 270 },
  ne: { id: 'ne', label: 'NE', yawDeg: 315 },
  e: { id: 'e', label: 'E', yawDeg: 0 },
  se: { id: 'se', label: 'SE', yawDeg: 45 },
  s: { id: 's', label: 'S', yawDeg: 90 },
  sw: { id: 'sw', label: 'SW', yawDeg: 135 },
  w: { id: 'w', label: 'W', yawDeg: 180 },
  nw: { id: 'nw', label: 'NW', yawDeg: 225 },
};

function prepareHiDpiCanvas(
  canvas: HTMLCanvasElement,
  cssW: number,
  cssH: number = cssW,
): CanvasRenderingContext2D {
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const wPx = Math.max(1, Math.round(cssW * dpr));
  const hPx = Math.max(1, Math.round(cssH * dpr));
  if (canvas.width !== wPx || canvas.height !== hPx) {
    canvas.width = wPx;
    canvas.height = hPx;
  }
  const ctx = canvas.getContext('2d')!;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  return ctx;
}

const urlParams = new URLSearchParams(window.location.search);
const isOverlayMode = urlParams.get('view') === 'overlay';

let settings: PomSettings = { ...DEFAULT_SETTINGS };

function buildExtraPetSettings(base: PomSettings, extraCfg: ExtraPetConfig): PomSettings {
  return {
    ...base,
    companionMode: extraCfg.companionMode,
    petSize: extraCfg.petSize,
    idleBehavior: extraCfg.idleBehavior,
    activePetId: extraCfg.petPackId,
    pointerMode:
      extraCfg.companionMode === 'cursor' && base.pointerMode === 'pet'
        ? 'bone'
        : base.pointerMode,
  };
}

// ============================================================================
// MODE A: TRANSPARENT FULL-VIEWPORT DESKTOP OVERLAY (?view=overlay)
// ============================================================================
async function initOverlayMode(): Promise<void> {
  document.documentElement.classList.add('is-overlay');
  document.body.classList.add('is-overlay');
  const shell = document.getElementById('app-shell');
  const overlayRoot = document.getElementById('overlay-root');
  if (shell) shell.hidden = true;
  if (overlayRoot) overlayRoot.hidden = false;

  const fxCanvas = document.getElementById('overlay-fx') as HTMLCanvasElement;
  const petCanvas = document.getElementById('overlay-pet') as HTMLCanvasElement;
  const petContextMenu = document.getElementById('pet-context-menu') as HTMLDivElement;
  const ctxPetBtn = document.getElementById('ctx-pet') as HTMLButtonElement;
  const ctxBarkBtn = document.getElementById('ctx-bark') as HTMLButtonElement;
  const ctxCycleToolBtn = document.getElementById('ctx-cycle-tool') as HTMLButtonElement;
  const ctxSwitchModeBtn = document.getElementById('ctx-switch-mode') as HTMLButtonElement;
  const ctxSettingsBtn = document.getElementById('ctx-settings') as HTMLButtonElement;
  const ctxHideBtn = document.getElementById('ctx-hide') as HTMLButtonElement;

  settings = await loadSettings();
  setCustomSound(settings.customSoundDataUrl);
  setCustomSprites(settings.customSprites);
  preloadSprites();

  function syncContextMenuLabels(): void {
    const t = UI_STRINGS[settings.lang];
    ctxPetBtn.textContent = t.ctxPet;
    ctxBarkBtn.textContent = t.ctxBark;
    ctxCycleToolBtn.textContent = t.ctxCycleTool;
    ctxSwitchModeBtn.textContent = t.ctxSwitchMode;
    ctxSettingsBtn.textContent = t.ctxSettings;
    ctxHideBtn.textContent = t.ctxHide;
  }
  syncContextMenuLabels();

  const engine = new PomEngine(window.innerWidth, window.innerHeight, true);
  engine.setIdleAudioEnabled(true);
  engine.petPackId = settings.activePetId;
  let lastOverlayRenderTs = 0;
  let nativeToyCursorSupported = false;
  let lastFloorInset = 0;

  interface ExtraPetSlot {
    configId: string;
    engine: PomEngine;
    canvas: HTMLCanvasElement;
    lastRenderTs: number;
  }
  const extraPool: ExtraPetSlot[] = [];

  function isNativeToyCursorActive(): boolean {
    return (
      nativeToyCursorSupported &&
      ((settings.companionMode === 'cursor' &&
        (settings.pointerMode === 'bone' || settings.pointerMode === 'ball')) ||
        (settings.companionMode === 'wander' && settings.wanderTool === 'toy'))
    );
  }

  async function refreshNeededPetPacks(): Promise<void> {
    const ids = new Set<string>([settings.activePetId]);
    for (const ep of settings.extraPets) {
      ids.add(ep.petPackId);
    }
    await Promise.all(Array.from(ids).map((id) => loadPetPackAssets(id, settings)));
  }

  function syncExtraPetPool(): void {
    const allowExtras =
      settings.cursorMode === 'illustrated' && settings.extraPets.length > 0;
    const desired = allowExtras ? settings.extraPets.slice(0, MAX_EXTRA_PETS) : [];
    const desiredIds = new Set(desired.map((ep) => ep.id));

    for (let i = extraPool.length - 1; i >= 0; i--) {
      if (!desiredIds.has(extraPool[i].configId)) {
        extraPool[i].canvas.remove();
        extraPool.splice(i, 1);
      }
    }

    const w = Math.max(80, window.innerWidth);
    const h = Math.max(80, window.innerHeight);
    const toyCursorActive = isNativeToyCursorActive();

    desired.forEach((ep, idx) => {
      let slot = extraPool.find((s) => s.configId === ep.id);
      if (!slot) {
        const extraEngine = new PomEngine(w, h, true);
        extraEngine.setIdleAudioEnabled(true);
        extraEngine.setFloorInset(lastFloorInset);
        const offset = (idx + 1) * 64 * (idx % 2 === 0 ? 1 : -1);
        const minSpawnX = Math.min(60, w * 0.5);
        const maxSpawnX = Math.max(minSpawnX, Math.min(w - 60, 1400));
        extraEngine.petX = Math.max(minSpawnX, Math.min(maxSpawnX, engine.petX + offset));
        const floorY = Math.max(32, h - lastFloorInset - Math.max(22, ep.petSize * 0.42));
        extraEngine.petY = floorY;

        const extraCanvas = document.createElement('canvas');
        extraCanvas.className = 'overlay-pet';
        extraCanvas.setAttribute('aria-hidden', 'true');
        if (overlayRoot) {
          overlayRoot.appendChild(extraCanvas);
        }
        slot = { configId: ep.id, engine: extraEngine, canvas: extraCanvas, lastRenderTs: 0 };
        extraPool.push(slot);
      }
      slot.engine.petPackId = ep.petPackId;
      slot.engine.resize(w, h);
      slot.engine.setFloorInset(lastFloorInset);
      slot.engine.setNativeToyCursorActive(toyCursorActive);
      prepareHiDpiCanvas(slot.canvas, ep.petSize);
      slot.lastRenderTs = 0;
    });
  }

  void refreshNeededPetPacks();
  syncExtraPetPool();

  if (isTauri()) {
    try {
      nativeToyCursorSupported = Boolean(await invoke<boolean>('is_native_toy_cursor_supported'));
    } catch {
      nativeToyCursorSupported = false;
    }
  }

  function syncNativeToyCursor(): void {
    const active = isNativeToyCursorActive();
    engine.setNativeToyCursorActive(active);
    for (const slot of extraPool) {
      slot.engine.setNativeToyCursorActive(active);
    }
  }
  syncNativeToyCursor();

  function resizeOverlayCanvas(): void {
    const w = Math.max(80, window.innerWidth);
    const h = Math.max(80, window.innerHeight);
    engine.resize(w, h);
    prepareHiDpiCanvas(fxCanvas, w, h);
    prepareHiDpiCanvas(petCanvas, settings.petSize);
    for (const slot of extraPool) {
      slot.engine.resize(w, h);
      slot.lastRenderTs = 0;
    }
    lastOverlayRenderTs = 0;
  }

  window.addEventListener('resize', resizeOverlayCanvas);

  interface NativeMousePayload {
    x: number;
    y: number;
    left?: boolean;
    right?: boolean;
    middle?: boolean;
    wheelDelta?: number;
    doubleClick?: boolean;
    displayId?: number;
    floorInset?: number;
  }

  interface WindowRectPayload {
    x: number;
    y: number;
    width: number;
    height: number;
    shaken: boolean;
    visible: boolean;
  }

  let prevLeft = false;
  let prevRight = false;
  let prevMiddle = false;
  let lastDisplayId: number | null = null;
  let overlayInteractive = false;
  let isOverlayGloveDragging = false;
  let gloveDragMoved = false;
  let gloveDownPos = { x: 0, y: 0 };

  function syncOverlayInteractive(next: boolean): void {
    const effective = !petContextMenu.hidden ? true : next;
    if (effective === overlayInteractive) return;
    overlayInteractive = effective;
    if (isTauri()) {
      void invoke('set_overlay_interactive', { interactive: effective }).catch(() => {});
    }
  }

  function openPetContextMenu(clientX: number, clientY: number): void {
    syncContextMenuLabels();
    petContextMenu.hidden = false;
    const rect = petContextMenu.getBoundingClientRect();
    const menuW = rect.width || 214;
    const menuH = rect.height || 210;
    const left = Math.max(8, Math.min(window.innerWidth - menuW - 8, clientX));
    const top = Math.max(8, Math.min(window.innerHeight - menuH - 8, clientY));
    petContextMenu.style.left = `${left}px`;
    petContextMenu.style.top = `${top}px`;
    syncOverlayInteractive(true);
  }

  function closePetContextMenu(): void {
    if (petContextMenu.hidden) return;
    petContextMenu.hidden = true;
    const stillHoverGlove =
      settings.companionMode === 'wander' &&
      settings.wanderTool === 'glove' &&
      settings.cursorMode !== 'normal' &&
      (isOverlayGloveDragging ||
        engine.isPointOnPet(engine.pointerX, engine.pointerY, settings.petSize));
    syncOverlayInteractive(stillHoverGlove);
  }

  ctxPetBtn.addEventListener('click', () => {
    closePetContextMenu();
    unlockAudio();
    engine.petWithGlove(engine.petX, engine.petY - settings.petSize * 0.12, settings);
  });

  ctxBarkBtn.addEventListener('click', () => {
    closePetContextMenu();
    unlockAudio();
    engine.triggerBark(true, settings);
  });

  ctxCycleToolBtn.addEventListener('click', () => {
    closePetContextMenu();
    if (isTauri()) {
      void invoke('cycle_wander_tool_cmd').catch(() => {});
    } else {
      const nextTool: WanderTool =
        settings.wanderTool === 'normal'
          ? 'toy'
          : settings.wanderTool === 'toy'
            ? 'glove'
            : 'normal';
      settings = clampSettings({ ...settings, companionMode: 'wander', wanderTool: nextTool });
      void saveSettings(settings);
      const t = UI_STRINGS[settings.lang];
      engine.showToolToast(
        nextTool === 'toy' ? t.toastToy : nextTool === 'glove' ? t.toastGlove : t.toastNormal,
      );
    }
  });

  ctxSwitchModeBtn.addEventListener('click', () => {
    closePetContextMenu();
    if (isTauri()) {
      void invoke('toggle_companion_mode_cmd').catch(() => {});
    } else {
      const nextMode: CompanionMode = settings.companionMode === 'wander' ? 'cursor' : 'wander';
      settings = clampSettings({ ...settings, companionMode: nextMode });
      void saveSettings(settings);
    }
  });

  ctxSettingsBtn.addEventListener('click', () => {
    closePetContextMenu();
    if (isTauri()) {
      void invoke('open_settings_window').catch(() => {});
    }
  });

  ctxHideBtn.addEventListener('click', () => {
    closePetContextMenu();
    if (isTauri()) {
      void invoke('toggle_pet_cursor_cmd').catch(() => {});
    } else {
      settings = clampSettings({ ...settings, cursorMode: 'normal' });
      void saveSettings(settings);
    }
  });

  if (isTauri()) {
    void listen<NativeMousePayload>('mouse-state', ({ payload }) => {
      if (
        payload.displayId !== undefined &&
        lastDisplayId !== null &&
        payload.displayId !== lastDisplayId
      ) {
        resizeOverlayCanvas();
        const followDist = settings.pointerMode === 'pet' ? 0 : settings.toyFollowDistance;
        engine.relocateNearPointer(payload.x, payload.y, followDist);
      }
      if (payload.displayId !== undefined) {
        lastDisplayId = payload.displayId;
      }
      if (typeof payload.floorInset === 'number' && Number.isFinite(payload.floorInset)) {
        lastFloorInset = payload.floorInset;
        engine.setFloorInset(lastFloorInset);
        for (const slot of extraPool) {
          slot.engine.setFloorInset(lastFloorInset);
        }
      }

      const menuOpen = !petContextMenu.hidden;
      if (menuOpen) {
        syncOverlayInteractive(true);
      } else if (
        settings.companionMode === 'wander' &&
        settings.wanderTool === 'glove' &&
        settings.cursorMode !== 'normal'
      ) {
        const hoverPet =
          isOverlayGloveDragging || engine.isPointOnPet(payload.x, payload.y, settings.petSize);
        syncOverlayInteractive(hoverPet);
      }

      engine.onPointerMove(payload.x, payload.y);
      for (const slot of extraPool) {
        slot.engine.onPointerMove(payload.x, payload.y);
      }
      const suppressGloveMenuRightClick =
        menuOpen ||
        (settings.companionMode === 'wander' &&
          settings.wanderTool === 'glove' &&
          engine.isPointOnPet(payload.x, payload.y, settings.petSize));
      if (payload.doubleClick) engine.onDoubleClick(settings);
      else if (payload.left && !prevLeft) engine.onLeftClick();
      if (payload.right && !prevRight && !suppressGloveMenuRightClick) engine.onRightClick();
      if (payload.middle && !prevMiddle) engine.onMiddleClick();
      if (payload.wheelDelta && Math.abs(payload.wheelDelta) > 0) {
        engine.onWheel(payload.wheelDelta);
      }
      prevLeft = Boolean(payload.left);
      prevRight = Boolean(payload.right);
      prevMiddle = Boolean(payload.middle);
    });

    void listen<WindowRectPayload>('window-rect', ({ payload }) => {
      if (settings.companionMode === 'wander' && settings.windowPerchEnabled && payload.visible) {
        engine.setWanderPlatform(
          { x: payload.x, y: payload.y, width: payload.width, height: payload.height },
          payload.shaken,
        );
      } else {
        engine.setWanderPlatform(null, false);
      }
      for (const slot of extraPool) {
        const epCfg = settings.extraPets.find((ep) => ep.id === slot.configId);
        if (
          epCfg?.companionMode === 'wander' &&
          settings.windowPerchEnabled &&
          payload.visible
        ) {
          slot.engine.setWanderPlatform(
            { x: payload.x, y: payload.y, width: payload.width, height: payload.height },
            payload.shaken,
          );
        } else {
          slot.engine.setWanderPlatform(null, false);
        }
      }
    });

    void listen<{ x: number; y: number }>('call-pet', ({ payload }) => {
      if (
        payload &&
        typeof payload.x === 'number' &&
        typeof payload.y === 'number' &&
        settings.cursorMode !== 'normal'
      ) {
        unlockAudio();
        engine.callPetTo(payload.x, payload.y, settings);
        if (settings.cursorMode === 'illustrated') {
          extraPool.forEach((slot, idx) => {
            const cfg = settings.extraPets.find((ep) => ep.id === slot.configId);
            if (!cfg) return;
            const offset = (idx + 1) * 56 * (idx % 2 === 0 ? 1 : -1);
            slot.engine.callPetTo(
              payload.x + offset,
              payload.y,
              buildExtraPetSettings(settings, cfg),
            );
          });
        }
      }
    });

    void listen<string>('wander-tool-toast', ({ payload }) => {
      const t = UI_STRINGS[settings.lang];
      const label =
        payload === 'toy'
          ? t.toastToy
          : payload === 'glove'
            ? t.toastGlove
            : payload === 'normal'
              ? t.toastNormal
              : null;
      if (label) {
        engine.showToolToast(label);
      }
    });

    function applyIncomingOverlaySettings(payload: Partial<PomSettings>): void {
      settings = clampSettings({ ...settings, ...payload });
      engine.petPackId = settings.activePetId;
      setCustomSound(settings.customSoundDataUrl);
      setCustomSprites(settings.customSprites);
      void refreshNeededPetPacks();
      syncExtraPetPool();
      syncContextMenuLabels();
      syncNativeToyCursor();
      if (settings.cursorMode === 'normal') {
        closePetContextMenu();
      }
      if (settings.companionMode !== 'wander' || !settings.windowPerchEnabled) {
        engine.setWanderPlatform(null, false);
      }
      for (const slot of extraPool) {
        const epCfg = settings.extraPets.find((ep) => ep.id === slot.configId);
        if (epCfg?.companionMode !== 'wander' || !settings.windowPerchEnabled) {
          slot.engine.setWanderPlatform(null, false);
        }
      }
      if (
        settings.companionMode !== 'wander' ||
        settings.wanderTool !== 'glove' ||
        settings.cursorMode === 'normal'
      ) {
        if (isOverlayGloveDragging) {
          engine.endGloveDrag();
        }
        isOverlayGloveDragging = false;
        syncOverlayInteractive(false);
      }
      lastOverlayRenderTs = 0;
    }

    void listen<Partial<PomSettings>>('settings-updated', async ({ payload }) => {
      if (payload && typeof payload === 'object') {
        const mergedFromStorage = await loadSettings();
        applyIncomingOverlaySettings({
          ...payload,
          activePetId: payload.activePetId ?? mergedFromStorage.activePetId,
          soundFrequency: payload.soundFrequency ?? mergedFromStorage.soundFrequency,
          actionSoundsEnabled:
            payload.actionSoundsEnabled ?? mergedFromStorage.actionSoundsEnabled,
          extraPets: payload.extraPets ?? mergedFromStorage.extraPets,
        });
      }
    });

    void listen<Partial<PomSettings>>('pom-extra-sync', ({ payload }) => {
      if (payload && typeof payload === 'object') {
        applyIncomingOverlaySettings(payload);
      }
    });

    void listen<{ petId?: string }>('pet-pack-updated', () => {
      void refreshNeededPetPacks().then(() => {
        lastOverlayRenderTs = 0;
      });
    });
  } else {
    // Graceful browser preview fallback when testing ?view=overlay directly
    window.addEventListener('pointermove', (e) => {
      engine.onPointerMove(e.clientX, e.clientY);
      for (const slot of extraPool) {
        slot.engine.onPointerMove(e.clientX, e.clientY);
      }
    });
    window.addEventListener('click', (e) => {
      if (!petContextMenu.contains(e.target as Node)) engine.onLeftClick();
    });
    window.addEventListener('dblclick', () => engine.onDoubleClick(settings));
    window.addEventListener('wheel', (e) => engine.onWheel(e.deltaY), { passive: true });
  }

  window.addEventListener('contextmenu', (e) => {
    if (
      settings.cursorMode !== 'normal' &&
      settings.companionMode === 'wander' &&
      settings.wanderTool === 'glove' &&
      engine.isPointOnPet(e.clientX, e.clientY, settings.petSize)
    ) {
      e.preventDefault();
      openPetContextMenu(e.clientX, e.clientY);
      return;
    }
    if (!isTauri()) {
      e.preventDefault();
      engine.onRightClick();
    }
  });

  window.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') closePetContextMenu();
  });
  window.addEventListener('blur', closePetContextMenu);

  window.addEventListener('pointerdown', (e) => {
    if (!petContextMenu.hidden) {
      if (!petContextMenu.contains(e.target as Node)) {
        closePetContextMenu();
      }
      return;
    }
    if (
      settings.companionMode !== 'wander' ||
      settings.wanderTool !== 'glove' ||
      settings.cursorMode === 'normal' ||
      e.button !== 0
    ) {
      return;
    }
    if (engine.isPointOnPet(e.clientX, e.clientY, settings.petSize)) {
      unlockAudio();
      isOverlayGloveDragging = true;
      gloveDragMoved = false;
      gloveDownPos = { x: e.clientX, y: e.clientY };
      engine.startGloveDrag(e.clientX, e.clientY);
    }
  });

  window.addEventListener('pointermove', (e) => {
    if (
      !isOverlayGloveDragging ||
      settings.companionMode !== 'wander' ||
      settings.wanderTool !== 'glove'
    ) {
      return;
    }
    if (Math.hypot(e.clientX - gloveDownPos.x, e.clientY - gloveDownPos.y) > 4) {
      gloveDragMoved = true;
    }
    engine.moveGloveDrag(e.clientX, e.clientY);
  });

  function endOverlayGloveDrag(e: PointerEvent): void {
    if (!isOverlayGloveDragging) return;
    engine.endGloveDrag();
    if (
      !gloveDragMoved &&
      settings.companionMode === 'wander' &&
      settings.wanderTool === 'glove'
    ) {
      unlockAudio();
      engine.petWithGlove(e.clientX, e.clientY, settings);
    }
    isOverlayGloveDragging = false;
    syncOverlayInteractive(
      settings.companionMode === 'wander' &&
        settings.wanderTool === 'glove' &&
        settings.cursorMode !== 'normal' &&
        engine.isPointOnPet(e.clientX, e.clientY, settings.petSize),
    );
  }

  window.addEventListener('pointerup', endOverlayGloveDrag);
  window.addEventListener('pointercancel', endOverlayGloveDrag);

  let lastTs = performance.now();

  function tickOverlay(now: number): void {
    const dtMs = Math.min(60, Math.max(1, now - lastTs));
    lastTs = now;

    if (settings.cursorMode === 'normal') {
      petCanvas.hidden = true;
      for (const slot of extraPool) {
        slot.canvas.hidden = true;
      }
      const fxCtx = prepareHiDpiCanvas(fxCanvas, window.innerWidth, window.innerHeight);
      fxCtx.clearRect(0, 0, window.innerWidth, window.innerHeight);
      requestAnimationFrame(tickOverlay);
      return;
    }

    petCanvas.hidden = false;
    engine.step(dtMs / 1000, dtMs, now, settings);

    const activeExtras: Array<{ slot: ExtraPetSlot; cfg: ExtraPetConfig; extraSettings: PomSettings }> = [];
    if (settings.cursorMode === 'illustrated') {
      for (const slot of extraPool) {
        const cfg = settings.extraPets.find((ep) => ep.id === slot.configId);
        if (!cfg) {
          slot.canvas.hidden = true;
          continue;
        }
        slot.canvas.hidden = false;
        const extraSettings = buildExtraPetSettings(settings, cfg);
        slot.engine.step(dtMs / 1000, dtMs, now, extraSettings);
        activeExtras.push({ slot, cfg, extraSettings });
      }

      // Pairwise Wander peer greeting ("♥" + pant / leftPaw)
      const wanderParticipants: Array<{ eng: PomEngine; cfg: PomSettings }> = [];
      if (settings.companionMode === 'wander') {
        wanderParticipants.push({ eng: engine, cfg: settings });
      }
      for (const item of activeExtras) {
        if (item.cfg.companionMode === 'wander') {
          wanderParticipants.push({ eng: item.slot.engine, cfg: item.extraSettings });
        }
      }
      for (let i = 0; i < wanderParticipants.length; i++) {
        for (let j = i + 1; j < wanderParticipants.length; j++) {
          const a = wanderParticipants[i];
          const b = wanderParticipants[j];
          if (a.eng.interactWithPeer(b.eng.petX, b.eng.petY, a.cfg, now)) {
            b.eng.interactWithPeer(a.eng.petX, a.eng.petY, b.cfg, now);
          }
        }
      }
    } else {
      for (const slot of extraPool) {
        slot.canvas.hidden = true;
      }
    }

    // Throttle render to 4 FPS during deep sleep (when no extra pets are active and awake)
    const anyExtraActive = activeExtras.some((item) => !item.slot.engine.shouldThrottle4Fps());
    const minInterval = engine.shouldThrottle4Fps() && !anyExtraActive ? 240 : 0;
    if (now - lastOverlayRenderTs >= minInterval) {
      lastOverlayRenderTs = now;
      const fxCtx = prepareHiDpiCanvas(fxCanvas, engine.boxW, engine.boxH);
      engine.renderFx(fxCtx, settings, () => false);

      petCanvas.style.width = `${settings.petSize}px`;
      petCanvas.style.height = `${settings.petSize}px`;
      petCanvas.style.left = `${engine.petX}px`;
      petCanvas.style.top = `${engine.petY}px`;
      petCanvas.style.opacity = String(engine.getEffectiveOpacity(settings.opacity));
      const petCtx = prepareHiDpiCanvas(petCanvas, settings.petSize);
      engine.renderPet(petCtx, settings, false, settings.activePetId);

      for (const item of activeExtras) {
        const { slot, cfg, extraSettings } = item;
        slot.engine.renderFx(fxCtx, extraSettings, () => false, true);
        slot.canvas.style.width = `${cfg.petSize}px`;
        slot.canvas.style.height = `${cfg.petSize}px`;
        slot.canvas.style.left = `${slot.engine.petX}px`;
        slot.canvas.style.top = `${slot.engine.petY}px`;
        slot.canvas.style.opacity = String(slot.engine.getEffectiveOpacity(settings.opacity));
        const extraCtx = prepareHiDpiCanvas(slot.canvas, cfg.petSize);
        slot.engine.renderPet(extraCtx, extraSettings, false, cfg.petPackId);
      }
    }

    requestAnimationFrame(tickOverlay);
  }

  requestAnimationFrame(tickOverlay);
}

// ============================================================================
// MODE B: CONSUMER DESKTOP SETTINGS & TRICKS WINDOW
// ============================================================================
async function initSettingsWindow(): Promise<void> {
  settings = await loadSettings();
  setCustomSound(settings.customSoundDataUrl);
  setCustomSprites(settings.customSprites);
  preloadSprites();

  let availablePacks: PetPackMeta[] = await listPetPacks(UI_STRINGS[settings.lang].packDefaultName);
  if (!availablePacks.some((p) => p.id === settings.activePetId)) {
    settings.activePetId = BUILTIN_PET_ID;
  }
  let activePackAssets: PetPackAssets = await loadPetPackAssets(settings.activePetId, settings);
  for (const ep of settings.extraPets) {
    if (ep.petPackId !== settings.activePetId) {
      void loadPetPackAssets(ep.petPackId, settings);
    }
  }

  let activeTab: ActiveTab = 'settings';
  let lastPetRenderMode: 'illustrated' | 'smooth3d' =
    settings.cursorMode === 'smooth3d' ? 'smooth3d' : 'illustrated';
  let studioPetId = settings.activePetId;
  let studioPackAssets: PetPackAssets = activePackAssets;
  let studioRenderMode: 'illustrated' | 'smooth3d' = lastPetRenderMode;
  let studioDir: SpriteDirection = 'se';
  let studioShowBones = false;
  let clickCount = 0;

  // DOM References
  const appTitleEl = document.getElementById('txt-app-title') as HTMLHeadingElement;
  const tabBtnSettings = document.getElementById('tab-settings') as HTMLButtonElement;
  const tabBtnCustom = document.getElementById('tab-custom') as HTMLButtonElement;
  const langButtons = Array.from(document.querySelectorAll<HTMLButtonElement>('[data-lang]'));

  const viewSettings = document.getElementById('view-settings') as HTMLElement;
  const panelCustom = document.getElementById('panel-custom') as HTMLElement;

  // Section 1: Cursor Style & Quick Presets
  const btnPresetFocus = document.getElementById('btn-preset-focus') as HTMLButtonElement;
  const btnPresetPlayful = document.getElementById('btn-preset-playful') as HTMLButtonElement;
  const btnPresetSquad = document.getElementById('btn-preset-squad') as HTMLButtonElement;
  const txtSecCursor = document.getElementById('txt-sec-cursor') as HTMLHeadingElement;
  const modeNormalBtn = document.getElementById('btn-mode-normal') as HTMLButtonElement;
  const modeSmooth3dBtn = document.getElementById('btn-mode-smooth3d') as HTMLButtonElement;
  const modeIllustratedBtn = document.getElementById('btn-mode-illustrated') as HTMLButtonElement;
  const cursorModeButtons = [modeNormalBtn, modeSmooth3dBtn, modeIllustratedBtn];
  const companionModeRow = document.getElementById('companion-mode-row') as HTMLDivElement;
  const txtCompanionMode = document.getElementById('txt-companion-mode') as HTMLSpanElement;
  const btnCompanionCursor = document.getElementById('btn-companion-cursor') as HTMLButtonElement;
  const btnCompanionWander = document.getElementById('btn-companion-wander') as HTMLButtonElement;
  const companionModeButtons = [btnCompanionCursor, btnCompanionWander];
  const txtHotkey = document.getElementById('txt-hotkey') as HTMLSpanElement;
  const hotkeyPill = document.getElementById('hotkey-pill') as HTMLElement;
  const txtStartup = document.getElementById('txt-startup') as HTMLSpanElement;
  const chkStartup = document.getElementById('chk-startup') as HTMLInputElement;

  // Section 2: Toy & Size
  const txtSecToy = document.getElementById('txt-sec-toy') as HTMLHeadingElement;
  const pointerModeRow = document.getElementById('pointer-mode-row') as HTMLDivElement;
  const ptrSystemBtn = document.getElementById('btn-ptr-system') as HTMLButtonElement;
  const ptrPetBtn = document.getElementById('btn-ptr-pet') as HTMLButtonElement;
  const ptrBallBtn = document.getElementById('btn-ptr-ball') as HTMLButtonElement;
  const ptrBoneBtn = document.getElementById('btn-ptr-bone') as HTMLButtonElement;
  const pointerModeButtons = [ptrSystemBtn, ptrPetBtn, ptrBallBtn, ptrBoneBtn];
  const wanderOptions = document.getElementById('wander-options') as HTMLDivElement;
  const txtWanderTool = document.getElementById('txt-wander-tool') as HTMLSpanElement;
  const btnToolNormal = document.getElementById('btn-tool-normal') as HTMLButtonElement;
  const btnToolToy = document.getElementById('btn-tool-toy') as HTMLButtonElement;
  const btnToolGlove = document.getElementById('btn-tool-glove') as HTMLButtonElement;
  const wanderToolButtons = [btnToolNormal, btnToolToy, btnToolGlove];
  const txtWanderReaction = document.getElementById('txt-wander-reaction') as HTMLSpanElement;
  const btnReactFade = document.getElementById('btn-react-fade') as HTMLButtonElement;
  const btnReactFlee = document.getElementById('btn-react-flee') as HTMLButtonElement;
  const btnReactWatch = document.getElementById('btn-react-watch') as HTMLButtonElement;
  const wanderReactionButtons = [btnReactFade, btnReactFlee, btnReactWatch];
  const rowWanderAvoid = document.getElementById('row-wander-avoid') as HTMLDivElement;
  const txtWanderAvoid = document.getElementById('txt-wander-avoid') as HTMLLabelElement;
  const valWanderAvoid = document.getElementById('val-wander-avoid') as HTMLSpanElement;
  const rngWanderAvoid = document.getElementById('rng-wander-avoid') as HTMLInputElement;
  const txtWindowPerch = document.getElementById('txt-window-perch') as HTMLSpanElement;
  const chkWindowPerch = document.getElementById('chk-window-perch') as HTMLInputElement;
  const toyVisualOptions = document.getElementById('toy-visual-options') as HTMLDivElement;
  const txtToyColor = document.getElementById('txt-toy-color') as HTMLSpanElement;
  const swatchGroup = document.getElementById('swatch-group') as HTMLDivElement;

  const txtPetSize = document.getElementById('txt-pet-size') as HTMLLabelElement;
  const valPetSize = document.getElementById('val-pet-size') as HTMLSpanElement;
  const rngPetSize = document.getElementById('rng-pet-size') as HTMLInputElement;

  const txtToySize = document.getElementById('txt-toy-size') as HTMLLabelElement;
  const valToySize = document.getElementById('val-toy-size') as HTMLSpanElement;
  const rngToySize = document.getElementById('rng-toy-size') as HTMLInputElement;
  const txtWinCursorHint = document.getElementById('txt-win-cursor-hint') as HTMLParagraphElement;

  const toyFollowOptions = document.getElementById('toy-follow-options') as HTMLDivElement;
  const txtToyDistance = document.getElementById('txt-toy-distance') as HTMLLabelElement;
  const valToyDistance = document.getElementById('val-toy-distance') as HTMLSpanElement;
  const rngToyDistance = document.getElementById('rng-toy-distance') as HTMLInputElement;
  const txtApproachIdle = document.getElementById('txt-approach-idle') as HTMLSpanElement;
  const chkApproachIdle = document.getElementById('chk-approach-idle') as HTMLInputElement;

  const txtFollowSpeed = document.getElementById('txt-follow-speed') as HTMLLabelElement;
  const valFollowSpeed = document.getElementById('val-follow-speed') as HTMLSpanElement;
  const rngFollowSpeed = document.getElementById('rng-follow-speed') as HTMLInputElement;

  const txtOpacity = document.getElementById('txt-opacity') as HTMLLabelElement;
  const valOpacity = document.getElementById('val-opacity') as HTMLSpanElement;
  const rngOpacity = document.getElementById('rng-opacity') as HTMLInputElement;

  // Section 3: Behavior & Sound
  const txtSecBehavior = document.getElementById('txt-sec-behavior') as HTMLHeadingElement;
  const txtIdleStyle = document.getElementById('txt-idle-style') as HTMLLabelElement;
  const selIdle = document.getElementById('sel-idle') as HTMLSelectElement;
  const optIdleAwake = document.getElementById('opt-idle-awake') as HTMLOptionElement | null;
  const txtDust = document.getElementById('txt-dust') as HTMLSpanElement;
  const chkDust = document.getElementById('chk-dust') as HTMLInputElement;
  const txtBubbles = document.getElementById('txt-bubbles') as HTMLSpanElement;
  const chkBubbles = document.getElementById('chk-bubbles') as HTMLInputElement;
  const txtReminder = document.getElementById('txt-reminder') as HTMLSpanElement;
  const chkReminder = document.getElementById('chk-reminder') as HTMLInputElement;
  const rowReminderInterval = document.getElementById('row-reminder-interval') as HTMLDivElement;
  const txtReminderInterval = document.getElementById('txt-reminder-interval') as HTMLLabelElement;
  const valReminderMin = document.getElementById('val-reminder-min') as HTMLSpanElement;
  const rngReminderMin = document.getElementById('rng-reminder-min') as HTMLInputElement;
  const txtSound = document.getElementById('txt-sound') as HTMLSpanElement;
  const chkSound = document.getElementById('chk-sound') as HTMLInputElement;
  const rowSoundFreq = document.getElementById('row-sound-freq') as HTMLDivElement;
  const txtSoundFreq = document.getElementById('txt-sound-freq') as HTMLSpanElement;
  const soundFreqButtons = Array.from(
    document.querySelectorAll<HTMLButtonElement>('[data-sound-freq]'),
  );
  const rowVolume = document.getElementById('row-volume') as HTMLDivElement;
  const txtVolume = document.getElementById('txt-volume') as HTMLLabelElement;
  const valVolume = document.getElementById('val-volume') as HTMLSpanElement;
  const rngVolume = document.getElementById('rng-volume') as HTMLInputElement;
  const btnTestSound = document.getElementById('btn-test-sound') as HTMLButtonElement;

  // Section 4: Pet Squad
  const txtSecSquad = document.getElementById('txt-sec-squad') as HTMLHeadingElement;
  const btnAddExtraPet = document.getElementById('btn-add-extra-pet') as HTMLButtonElement;
  const txtSquadPrimaryBadge = document.getElementById('txt-squad-primary-badge') as HTMLSpanElement;
  const selPrimaryPack = document.getElementById('sel-primary-pack') as HTMLSelectElement;
  const btnEditPrimaryPet = document.getElementById('btn-edit-primary-pet') as HTMLButtonElement;
  const squad3dHint = document.getElementById('squad-3d-hint') as HTMLParagraphElement;
  const squadEmptyHint = document.getElementById('squad-empty-hint') as HTMLParagraphElement;
  const squadList = document.getElementById('squad-list') as HTMLDivElement;

  // Preview Box
  const txtPreviewTitle = document.getElementById('txt-preview-title') as HTMLHeadingElement;
  const previewStatus = document.getElementById('preview-status') as HTMLSpanElement;
  const txtPreviewHint = document.getElementById('txt-preview-hint') as HTMLParagraphElement;
  const previewArena = document.getElementById('preview-arena') as HTMLDivElement;
  const previewTargets = document.getElementById('preview-targets') as HTMLDivElement;
  const sandboxHint = document.getElementById('sandbox-hint') as HTMLParagraphElement;
  const mockWindow = document.getElementById('mock-window') as HTMLDivElement;
  const previewFx = document.getElementById('preview-fx') as HTMLCanvasElement;
  const previewPet = document.getElementById('preview-pet') as HTMLCanvasElement;
  const btnTestA = document.getElementById('btn-test-a') as HTMLButtonElement;
  const btnTestB = document.getElementById('btn-test-b') as HTMLButtonElement;
  const btnTestReset = document.getElementById('btn-test-reset') as HTMLButtonElement;
  const txtClickCount = document.getElementById('txt-click-count') as HTMLSpanElement;

  // On-Pet Context Menu (shared DOM element)
  const petContextMenu = document.getElementById('pet-context-menu') as HTMLDivElement;
  const ctxPetBtn = document.getElementById('ctx-pet') as HTMLButtonElement;
  const ctxBarkBtn = document.getElementById('ctx-bark') as HTMLButtonElement;
  const ctxCycleToolBtn = document.getElementById('ctx-cycle-tool') as HTMLButtonElement;
  const ctxSwitchModeBtn = document.getElementById('ctx-switch-mode') as HTMLButtonElement;
  const ctxSettingsBtn = document.getElementById('ctx-settings') as HTMLButtonElement;
  const ctxHideBtn = document.getElementById('ctx-hide') as HTMLButtonElement;

  // Pet Studio Tab (Unified Character & Action Viewer + Editor)
  const txtCustomTitle = document.getElementById('txt-custom-title') as HTMLHeadingElement;
  const txtCustomIntro = document.getElementById('txt-custom-intro') as HTMLParagraphElement;
  const customPackInput = document.getElementById('custom-pack-input') as HTMLInputElement;
  const btnImportPack = document.getElementById('btn-import-pack') as HTMLButtonElement;
  const btnExportPack = document.getElementById('btn-export-pack') as HTMLButtonElement;
  const btnOpenPackDir = document.getElementById('btn-open-pack-dir') as HTMLButtonElement;
  const btnReloadPack = document.getElementById('btn-reload-pack') as HTMLButtonElement;
  const btnResetAllCustom = document.getElementById('btn-reset-all-custom') as HTMLButtonElement;
  const customPackError = document.getElementById('custom-pack-error') as HTMLParagraphElement;

  const txtPackBarLabel = document.getElementById('txt-pack-bar-label') as HTMLLabelElement;
  const selPetPack = document.getElementById('sel-pet-pack') as HTMLSelectElement;
  const btnCreatePetPack = document.getElementById('btn-create-pet-pack') as HTMLButtonElement;
  const btnRenamePetPack = document.getElementById('btn-rename-pet-pack') as HTMLButtonElement;
  const btnUseAsPrimary = document.getElementById('btn-use-as-primary') as HTMLButtonElement;
  const btnDeletePetPack = document.getElementById('btn-delete-pet-pack') as HTMLButtonElement;
  const createPetInline = document.getElementById('create-pet-inline') as HTMLDivElement;
  const inpNewPetName = document.getElementById('inp-new-pet-name') as HTMLInputElement;
  const btnConfirmCreatePet = document.getElementById('btn-confirm-create-pet') as HTMLButtonElement;
  const btnCancelCreatePet = document.getElementById('btn-cancel-create-pet') as HTMLButtonElement;
  const renamePetInline = document.getElementById('rename-pet-inline') as HTMLDivElement;
  const inpRenamePetName = document.getElementById('inp-rename-pet-name') as HTMLInputElement;
  const inpRenamePetSpecies = document.getElementById('inp-rename-pet-species') as HTMLInputElement;
  const btnConfirmRenamePet = document.getElementById('btn-confirm-rename-pet') as HTMLButtonElement;
  const btnCancelRenamePet = document.getElementById('btn-cancel-rename-pet') as HTMLButtonElement;
  const txtPromptDescLabel = document.getElementById('txt-prompt-desc-label') as HTMLLabelElement;
  const inpPetPromptDesc = document.getElementById('inp-pet-prompt-desc') as HTMLInputElement;

  const studioGroupButtons = Array.from(
    document.querySelectorAll<HTMLButtonElement>('[data-studio-group]'),
  );
  const customSearchInput = document.getElementById('custom-search') as HTMLInputElement;
  const btnStudio2d = document.getElementById('btn-studio-2d') as HTMLButtonElement;
  const btnStudio3d = document.getElementById('btn-studio-3d') as HTMLButtonElement;
  const btnStudioBones = document.getElementById('btn-studio-bones') as HTMLButtonElement;
  const studioAngleButtons = Array.from(
    document.querySelectorAll<HTMLButtonElement>('[data-studio-dir]'),
  );
  const customStageCanvas = document.getElementById('custom-stage-canvas') as HTMLCanvasElement;
  const btnActionPrev = document.getElementById('btn-action-prev') as HTMLButtonElement;
  const btnActionNext = document.getElementById('btn-action-next') as HTMLButtonElement;
  const customActionCounter = document.getElementById('custom-action-counter') as HTMLSpanElement;
  const btnCustomStageSound = document.getElementById('btn-custom-stage-sound') as HTMLButtonElement;
  const studioActionTitle = document.getElementById('studio-action-title') as HTMLHeadingElement;
  const studioActionGroupTag = document.getElementById('studio-action-group-tag') as HTMLSpanElement;
  const studioStatusBadge = document.getElementById('studio-status-badge') as HTMLSpanElement;
  const studioActionRecipe = document.getElementById('studio-action-recipe') as HTMLParagraphElement;
  const studio3dSlotsNote = document.getElementById('studio-3d-slots-note') as HTMLParagraphElement;
  const customSheetFileInput = document.getElementById('custom-sheet-file-input') as HTMLInputElement;
  const btnCopyActionPrompt = document.getElementById('btn-copy-action-prompt') as HTMLButtonElement;
  const btnSliceActionSheet = document.getElementById('btn-slice-action-sheet') as HTMLButtonElement;
  const studioSliceFeedback = document.getElementById('studio-slice-feedback') as HTMLSpanElement;
  const customPoseFileInput = document.getElementById('custom-pose-file-input') as HTMLInputElement;
  const customFrameSlots = document.getElementById('custom-frame-slots') as HTMLDivElement;
  const customActionSound = document.getElementById('custom-action-sound') as HTMLDivElement;
  const customActionAudioInput = document.getElementById('custom-action-audio-input') as HTMLInputElement;
  const txtActionSoundEnabled = document.getElementById('txt-action-sound-enabled') as HTMLSpanElement;
  const chkActionSoundEnabled = document.getElementById('chk-action-sound-enabled') as HTMLInputElement;
  const customSoundSlotLabel = document.getElementById('custom-sound-slot-label') as HTMLSpanElement;
  const customSoundSlotPill = document.getElementById('custom-sound-slot-pill') as HTMLSpanElement;
  const btnActionAudioChoose = document.getElementById('btn-action-audio-choose') as HTMLButtonElement;
  const btnActionAudioTest = document.getElementById('btn-action-audio-test') as HTMLButtonElement;
  const btnActionAudioReset = document.getElementById('btn-action-audio-reset') as HTMLButtonElement;
  const customActionAudioError = document.getElementById('custom-action-audio-error') as HTMLParagraphElement;
  const customActionList = document.getElementById('custom-action-list') as HTMLDivElement;

  let studioGroup: StudioGroup = 'all';
  let studioSearchQuery = '';
  let studioSelectedAction: StudioActionId = 'run';
  let pendingPoseUploadKey: string | null = null;
  let pendingAudioUploadType: 'bark' | 'yip' | 'yawn' | null = null;
  let lastStudioFilterKey = '';
  let lastStudioListFingerprint = '';
  let lastSquadFingerprint = '';
  let copyFeedbackTimer: number | null = null;

  function getFilteredStudioActions(): StudioActionDef[] {
    const t = UI_STRINGS[settings.lang];
    const q = normalizeSearchText(studioSearchQuery);
    return STUDIO_ACTIONS.filter((def) => {
      if (studioGroup !== 'all' && def.group !== studioGroup) return false;
      if (!q) return true;
      const copy = t.studioActions[def.id];
      const hay = normalizeSearchText(`${copy.title} ${copy.recipe} ${def.id} ${t.studioGroups[def.group]}`);
      return hay.includes(q);
    });
  }

  function getStudioActionStatus(def: StudioActionDef): 'custom' | 'ready' | 'fallback' {
    if (def.frames.some((f) => Boolean(studioPackAssets.sprites[f.key]))) {
      return 'custom';
    }
    return def.hasNativeFrames ? 'ready' : 'fallback';
  }

  function playStudioActionAudio(audioType: StudioActionDef['audioType']): void {
    if (!audioType) return;
    unlockAudio();
    if (audioType === 'bark') {
      playPuppyBark(settings.soundVolume, studioPackAssets.barkDataUrl, true);
    } else if (audioType === 'yip') {
      playYip(settings.soundVolume, studioPackAssets.yipDataUrl, true);
    } else if (audioType === 'yawn') {
      playYawn(settings.soundVolume, studioPackAssets.yawnDataUrl, true);
    } else if (audioType === 'pant') {
      playPant(settings.soundVolume, true);
    }
  }

  function emitPetPackUpdated(petId: string): void {
    if (isTauri()) {
      void emit('pet-pack-updated', { petId }).catch(() => {});
    }
  }

  function getPackDisplayName(petId: string): string {
    const t = UI_STRINGS[settings.lang];
    if (petId === BUILTIN_PET_ID) return t.packDefaultName;
    const found = availablePacks.find((p) => p.id === petId);
    return found?.name || petId;
  }

  function makeSafeExportFileStem(petId: string): string {
    const rawName = getPackDisplayName(petId);
    const slug = rawName
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .toLowerCase()
      .replace(/[^a-z0-9_-]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 48);
    return slug || petId;
  }

  function syncPromptDescForPack(petId: string): void {
    const t = UI_STRINGS[settings.lang];
    const meta = availablePacks.find((p) => p.id === petId);
    if (meta?.species && meta.species !== 'dog' && meta.species !== 'custom') {
      inpPetPromptDesc.value = meta.species;
    } else if (petId === BUILTIN_PET_ID) {
      inpPetPromptDesc.value = t.promptDescDefault;
    } else {
      inpPetPromptDesc.value = meta?.name || t.promptDescDefault;
    }
  }

  async function selectStudioPack(petId: string, switchTab = false): Promise<void> {
    const validId = availablePacks.some((p) => p.id === petId) ? petId : BUILTIN_PET_ID;
    studioPetId = validId;
    createPetInline.hidden = true;
    renamePetInline.hidden = true;
    customPackError.hidden = true;
    studioSliceFeedback.hidden = true;
    syncPromptDescForPack(validId);
    studioPackAssets = await loadPetPackAssets(validId, settings);
    if (validId === settings.activePetId) {
      activePackAssets = studioPackAssets;
    }
    if (switchTab) {
      activeTab = 'custom';
    }
    syncUi();
  }

  const engine = new PomEngine(previewArena.clientWidth || 380, previewArena.clientHeight || 380, true);
  engine.setIdleAudioEnabled(false);
  engine.petPackId = settings.activePetId;
  let lastPreviewRenderTs = 0;

  interface PreviewExtraSlot {
    configId: string;
    engine: PomEngine;
    canvas: HTMLCanvasElement;
    lastRenderTs: number;
  }
  const previewExtraPool: PreviewExtraSlot[] = [];

  function syncPreviewExtraPool(): void {
    const allowExtras =
      settings.cursorMode === 'illustrated' && settings.extraPets.length > 0;
    const desired = allowExtras ? settings.extraPets.slice(0, MAX_EXTRA_PETS) : [];
    const desiredIds = new Set(desired.map((ep) => ep.id));

    for (let i = previewExtraPool.length - 1; i >= 0; i--) {
      if (!desiredIds.has(previewExtraPool[i].configId)) {
        previewExtraPool[i].canvas.remove();
        previewExtraPool.splice(i, 1);
      }
    }

    const w = Math.max(80, previewArena.clientWidth || 380);
    const h = Math.max(80, previewArena.clientHeight || 380);

    desired.forEach((ep, idx) => {
      let slot = previewExtraPool.find((s) => s.configId === ep.id);
      if (!slot) {
        const extraEngine = new PomEngine(w, h, true);
        extraEngine.setIdleAudioEnabled(false);
        const offset = (idx + 1) * 44 * (idx % 2 === 0 ? 1 : -1);
        extraEngine.petX = Math.max(28, Math.min(w - 28, engine.petX + offset));
        const previewExtraCfg = getPreviewSettings(buildExtraPetSettings(settings, ep));
        extraEngine.petY = Math.max(32, h - Math.max(22, previewExtraCfg.petSize * 0.42));

        const extraCanvas = document.createElement('canvas');
        extraCanvas.className = 'preview-pet';
        extraCanvas.setAttribute('aria-hidden', 'true');
        previewArena.appendChild(extraCanvas);
        slot = { configId: ep.id, engine: extraEngine, canvas: extraCanvas, lastRenderTs: 0 };
        previewExtraPool.push(slot);
      }
      slot.engine.petPackId = ep.petPackId;
      slot.engine.resize(w, h);
      const previewExtraCfg = getPreviewSettings(buildExtraPetSettings(settings, ep));
      slot.canvas.style.width = `${previewExtraCfg.petSize}px`;
      slot.canvas.style.height = `${previewExtraCfg.petSize}px`;
      prepareHiDpiCanvas(slot.canvas, previewExtraCfg.petSize);
      slot.lastRenderTs = 0;
    });
  }

  let mockX = 56;
  let mockY = 162;

  function syncMockWindowPlatform(shaken = false): void {
    const isWander = settings.companionMode === 'wander' && settings.cursorMode !== 'normal';
    const arenaW = previewArena.clientWidth || 380;
    const arenaH = previewArena.clientHeight || 380;
    const winW = mockWindow.offsetWidth || 210;
    const winH = mockWindow.offsetHeight || 106;
    mockX = Math.max(12, Math.min(arenaW - winW - 12, mockX));
    mockY = Math.max(72, Math.min(arenaH - winH - 48, mockY));
    const plat = { x: mockX, y: mockY, width: winW, height: winH };

    if (!isWander) {
      engine.setWanderPlatform(null, false);
    } else {
      mockWindow.style.left = `${mockX}px`;
      mockWindow.style.top = `${mockY}px`;
      engine.setWanderPlatform(plat, shaken);
    }

    for (const slot of previewExtraPool) {
      const epCfg = settings.extraPets.find((ep) => ep.id === slot.configId);
      if (isWander && epCfg?.companionMode === 'wander' && settings.windowPerchEnabled) {
        slot.engine.setWanderPlatform(plat, shaken);
      } else {
        slot.engine.setWanderPlatform(null, false);
      }
    }
  }

  // Action Studio Events wired once (frame slots & list rows bind dynamically)

  function renderSwatches(): void {
    swatchGroup.innerHTML = '';
    const isBall = settings.pointerMode === 'ball';
    const colors: readonly string[] = isBall ? BALL_COLORS : BONE_COLORS;
    const activeColor = isBall ? settings.ballColor : settings.boneColor;

    for (const hex of colors) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'swatch-btn';
      btn.style.backgroundColor = hex;
      btn.setAttribute('aria-label', hex);
      btn.classList.toggle('is-active', hex === activeColor);
      btn.addEventListener('click', () => {
        if (isBall) {
          settings.ballColor = hex as BallColor;
        } else {
          settings.boneColor = hex as BoneColor;
        }
        persistAndSync();
      });
      swatchGroup.appendChild(btn);
    }
  }

  function getPreviewSettings(src: PomSettings): PomSettings {
    if (src.petSize <= 130 && src.toySize <= 48) {
      return src;
    }
    const previewScale = Math.min(1, 136 / Math.max(src.petSize, src.toySize * 2.2));
    if (previewScale >= 1) {
      return src;
    }
    return {
      ...src,
      petSize: Math.max(32, Math.round(src.petSize * previewScale)),
      toySize: Math.max(16, Math.round(src.toySize * previewScale)),
      toyFollowDistance: Math.max(20, Math.round(src.toyFollowDistance * previewScale)),
    };
  }

  function formatHotkeyDisplay(hk: string): string {
    const isMac = /Mac|iPhone|iPad/i.test(navigator.platform);
    return hk
      .replace('CommandOrControl+', isMac ? '⌘' : 'Ctrl+')
      .replace('Shift+', isMac ? '⇧' : 'Shift+');
  }

  function syncUi(): void {
    const t = UI_STRINGS[settings.lang];
    document.documentElement.lang = settings.lang;

    appTitleEl.textContent = t.appTitle;
    tabBtnSettings.textContent = t.tabSettings;
    tabBtnCustom.textContent = t.tabCustom;
    tabBtnSettings.classList.toggle('is-active', activeTab === 'settings');
    tabBtnSettings.setAttribute('aria-selected', String(activeTab === 'settings'));
    tabBtnCustom.classList.toggle('is-active', activeTab === 'custom');
    tabBtnCustom.setAttribute('aria-selected', String(activeTab === 'custom'));

    viewSettings.hidden = activeTab !== 'settings';
    panelCustom.hidden = activeTab !== 'custom';

    langButtons.forEach((b) => {
      b.classList.toggle('is-active', (b.dataset.lang as Lang) === settings.lang);
    });

    // Quick Presets Bar
    btnPresetFocus.textContent = t.presetFocus;
    btnPresetPlayful.textContent = t.presetPlayful;
    btnPresetSquad.textContent = t.presetSquad;

    const isFocusPreset =
      settings.companionMode === 'wander' &&
      settings.wanderTool === 'normal' &&
      settings.wanderCursorReaction === 'fade' &&
      settings.soundFrequency === 'low' &&
      settings.reminderEnabled;
    const isPlayfulPreset =
      settings.companionMode === 'cursor' &&
      settings.pointerMode === 'bone' &&
      settings.idleBehavior === 'playful' &&
      settings.soundFrequency === 'normal' &&
      settings.extraPets.length === 0;
    const isSquadPreset = settings.extraPets.length >= 1 && settings.cursorMode === 'illustrated';
    btnPresetFocus.classList.toggle('is-active', isFocusPreset && !isSquadPreset);
    btnPresetPlayful.classList.toggle('is-active', isPlayfulPreset);
    btnPresetSquad.classList.toggle('is-active', isSquadPreset);

    // Cursor Style Card
    txtSecCursor.textContent = t.secCursorStyle;
    modeNormalBtn.textContent = t.modeNormal;
    modeSmooth3dBtn.textContent = t.modeSmooth3d;
    modeIllustratedBtn.textContent = t.modeIllustrated;
    cursorModeButtons.forEach((b) => {
      b.classList.toggle('is-active', (b.dataset.cursorMode as CursorMode) === settings.cursorMode);
    });
    const isNormal = settings.cursorMode === 'normal';
    const isWander = settings.companionMode === 'wander';
    companionModeRow.hidden = isNormal;
    txtCompanionMode.textContent = t.companionModeLabel;
    btnCompanionCursor.textContent = t.modeCursor;
    btnCompanionWander.textContent = t.modeWander;
    companionModeButtons.forEach((b) => {
      b.classList.toggle('is-active', (b.dataset.companionMode as CompanionMode) === settings.companionMode);
    });
    txtHotkey.textContent = t.labelHotkey;
    hotkeyPill.textContent = formatHotkeyDisplay(settings.hotkey);
    txtStartup.textContent = t.labelRunAtStartup;
    chkStartup.checked = settings.runAtStartup;

    // Toy & Size Card
    txtSecToy.textContent = t.secToyAndSize;
    ptrSystemBtn.textContent = t.ptrSystem;
    ptrPetBtn.textContent = t.ptrPet;
    ptrBallBtn.textContent = t.ptrBall;
    ptrBoneBtn.textContent = t.ptrBone;
    pointerModeButtons.forEach((b) => {
      b.classList.toggle('is-active', (b.dataset.pointerMode as PointerMode) === settings.pointerMode);
    });

    pointerModeRow.hidden = isWander;
    wanderOptions.hidden = !isWander;
    txtWanderTool.textContent = t.wanderToolLabel;
    btnToolNormal.textContent = t.toolNormal;
    btnToolToy.textContent = t.toolToy;
    btnToolGlove.textContent = t.toolGlove;
    wanderToolButtons.forEach((b) => {
      b.classList.toggle('is-active', (b.dataset.wanderTool as WanderTool) === settings.wanderTool);
    });
    txtWanderReaction.textContent = t.wanderReactionLabel;
    btnReactFade.textContent = t.reactFade;
    btnReactFlee.textContent = t.reactFlee;
    btnReactWatch.textContent = t.reactWatch;
    wanderReactionButtons.forEach((b) => {
      b.classList.toggle(
        'is-active',
        (b.dataset.wanderReaction as WanderCursorReaction) === settings.wanderCursorReaction,
      );
    });
    rowWanderAvoid.hidden = settings.wanderCursorReaction === 'watch';
    txtWanderAvoid.textContent = t.wanderAvoidLabel;
    valWanderAvoid.textContent = `${settings.wanderAvoidRadius} px`;
    rngWanderAvoid.value = String(settings.wanderAvoidRadius);
    txtWindowPerch.textContent = t.windowPerchLabel;
    chkWindowPerch.checked = settings.windowPerchEnabled;

    const showToyVisuals = isWander
      ? settings.wanderTool === 'toy'
      : settings.pointerMode === 'ball' || settings.pointerMode === 'bone';
    const showToyFollow = !isWander && settings.pointerMode !== 'pet';
    toyVisualOptions.hidden = !showToyVisuals;
    toyFollowOptions.hidden = !showToyFollow;
    txtToyColor.textContent = t.labelToyColor;
    txtWinCursorHint.textContent = t.winNativeCursorHint;
    if (showToyVisuals) renderSwatches();

    txtPetSize.textContent = t.labelPetSize;
    valPetSize.textContent = `${settings.petSize} px`;
    rngPetSize.value = String(settings.petSize);

    txtToySize.textContent = t.labelToySize;
    valToySize.textContent = `${settings.toySize} px`;
    rngToySize.value = String(settings.toySize);

    txtToyDistance.textContent = t.labelToyFollowDistance;
    valToyDistance.textContent = `${settings.toyFollowDistance} px`;
    rngToyDistance.value = String(settings.toyFollowDistance);

    txtApproachIdle.textContent = t.labelApproachToyOnIdle;
    chkApproachIdle.checked = settings.approachToyOnIdle;

    txtFollowSpeed.textContent = t.labelFollowSpeed;
    valFollowSpeed.textContent = `${settings.followSpeed.toFixed(2)}×`;
    rngFollowSpeed.value = String(settings.followSpeed);

    txtOpacity.textContent = t.labelOpacity;
    valOpacity.textContent = `${Math.round(settings.opacity * 100)}%`;
    rngOpacity.value = String(settings.opacity);

    // Behavior & Sound Card
    txtSecBehavior.textContent = t.secBehaviorAndSound;
    txtIdleStyle.textContent = t.labelIdleStyle;
    selIdle.options[0].text = t.idlePlayful;
    selIdle.options[1].text = t.idleCalm;
    if (optIdleAwake) {
      optIdleAwake.textContent = t.idleAwake;
    } else if (selIdle.options[2]) {
      selIdle.options[2].text = t.idleAwake;
    }
    selIdle.value = settings.idleBehavior;

    txtDust.textContent = t.labelDustPuffs;
    chkDust.checked = settings.dustPuffs;
    txtBubbles.textContent = t.labelShowBubbles;
    chkBubbles.checked = settings.showBubbles;
    txtReminder.textContent = t.reminderLabel;
    chkReminder.checked = settings.reminderEnabled;
    rowReminderInterval.hidden = !settings.reminderEnabled;
    txtReminderInterval.textContent = t.reminderIntervalLabel;
    valReminderMin.textContent = `${settings.reminderIntervalMin} ${t.reminderUnitMin}`;
    rngReminderMin.value = String(settings.reminderIntervalMin);
    txtSound.textContent = t.labelSoundEnabled;
    chkSound.checked = settings.soundEnabled;

    rowSoundFreq.hidden = !settings.soundEnabled;
    txtSoundFreq.textContent = t.soundFreqLabel;
    soundFreqButtons.forEach((b) => {
      const freq = b.dataset.soundFreq as SoundFrequency | undefined;
      if (!freq) return;
      if (freq === 'off') b.textContent = t.soundFreqOff;
      else if (freq === 'low') b.textContent = t.soundFreqLow;
      else if (freq === 'normal') b.textContent = t.soundFreqNormal;
      else b.textContent = t.soundFreqHigh;
      b.classList.toggle('is-active', freq === settings.soundFrequency);
    });

    rowVolume.hidden = !settings.soundEnabled;
    txtVolume.textContent = t.labelSoundVolume;
    const volPct = Math.round(settings.soundVolume * 100);
    valVolume.textContent = `${volPct}%`;
    rngVolume.value = String(volPct);
    btnTestSound.textContent = t.btnTestSound;

    // Pet Squad Card
    txtSecSquad.textContent = t.secSquad;
    txtSquadPrimaryBadge.textContent = t.squadPrimaryBadge;
    btnEditPrimaryPet.textContent = t.btnEditPet;
    btnAddExtraPet.textContent = t.btnAddExtraPet;
    btnAddExtraPet.disabled = settings.extraPets.length >= MAX_EXTRA_PETS;
    squad3dHint.textContent = t.squad3dHint;
    squad3dHint.hidden = settings.cursorMode !== 'smooth3d';
    squadEmptyHint.textContent = t.squadEmptyHint;
    squadEmptyHint.hidden = settings.extraPets.length > 0 || settings.cursorMode === 'smooth3d';

    const packOptionsKey = availablePacks
      .map((p) => `${p.id}:${p.id === BUILTIN_PET_ID ? t.packDefaultName : p.name}`)
      .join('|');
    if (selPrimaryPack.dataset.optionsKey !== packOptionsKey) {
      selPrimaryPack.dataset.optionsKey = packOptionsKey;
      selPrimaryPack.innerHTML = '';
      for (const p of availablePacks) {
        const opt = document.createElement('option');
        opt.value = p.id;
        opt.textContent = p.id === BUILTIN_PET_ID ? t.packDefaultName : p.name;
        selPrimaryPack.appendChild(opt);
      }
    }
    selPrimaryPack.value = availablePacks.some((p) => p.id === settings.activePetId)
      ? settings.activePetId
      : BUILTIN_PET_ID;

    const squadFingerprint = [
      settings.lang,
      settings.cursorMode,
      availablePacks.map((p) => `${p.id}:${p.name}`).join(','),
      settings.extraPets
        .map((ep) => `${ep.id}:${ep.name}:${ep.petPackId}:${ep.companionMode}:${ep.petSize}`)
        .join('|'),
    ].join('::');

    if (squadFingerprint !== lastSquadFingerprint) {
      lastSquadFingerprint = squadFingerprint;
      squadList.innerHTML = '';
      settings.extraPets.forEach((ep, idx) => {
        const row = document.createElement('div');
        row.className = 'squad-row';

        const top = document.createElement('div');
        top.className = 'squad-row-top';

        const nameInput = document.createElement('input');
        nameInput.type = 'text';
        nameInput.maxLength = 32;
        nameInput.className = 'squad-name-input';
        nameInput.value = ep.name;
        nameInput.setAttribute('aria-label', ep.name);
        nameInput.addEventListener('change', () => {
          const cleanName = nameInput.value.trim().slice(0, 32) || `Pup #${idx + 2}`;
          ep.name = cleanName;
          persistAndSync();
        });

        const modeBtn = document.createElement('button');
        modeBtn.type = 'button';
        modeBtn.className = `mini-btn${ep.companionMode === 'wander' ? ' is-active' : ''}`;
        modeBtn.textContent =
          ep.companionMode === 'wander' ? t.squadModeWander : t.squadModeCursor;
        modeBtn.addEventListener('click', () => {
          ep.companionMode = ep.companionMode === 'wander' ? 'cursor' : 'wander';
          persistAndSync();
        });

        const removeBtn = document.createElement('button');
        removeBtn.type = 'button';
        removeBtn.className = 'mini-btn mini-btn-icon mini-btn-danger';
        removeBtn.textContent = '✕';
        removeBtn.setAttribute('aria-label', t.btnDeletePet);
        removeBtn.addEventListener('click', () => {
          settings.extraPets = settings.extraPets.filter((item) => item.id !== ep.id);
          persistAndSync();
        });

        top.appendChild(nameInput);
        top.appendChild(modeBtn);
        top.appendChild(removeBtn);

        const controls = document.createElement('div');
        controls.className = 'squad-row-controls';

        const packWrap = document.createElement('div');
        packWrap.className = 'squad-pack-wrap';

        const packSelect = document.createElement('select');
        packSelect.className = 'select-input squad-pack-select';
        packSelect.setAttribute('aria-label', t.squadPackLabel);
        for (const p of availablePacks) {
          const opt = document.createElement('option');
          opt.value = p.id;
          opt.textContent = p.id === BUILTIN_PET_ID ? t.packDefaultName : p.name;
          packSelect.appendChild(opt);
        }
        packSelect.value = availablePacks.some((p) => p.id === ep.petPackId)
          ? ep.petPackId
          : BUILTIN_PET_ID;
        packSelect.addEventListener('change', () => {
          ep.petPackId = packSelect.value;
          void loadPetPackAssets(ep.petPackId, settings).then(() => {
            emitPetPackUpdated(ep.petPackId);
          });
          persistAndSync();
        });

        const editPackBtn = document.createElement('button');
        editPackBtn.type = 'button';
        editPackBtn.className = 'mini-btn mini-btn-icon';
        editPackBtn.textContent = '✏️';
        editPackBtn.title = t.btnEditPackTitle;
        editPackBtn.setAttribute('aria-label', t.btnEditPackTitle);
        editPackBtn.addEventListener('click', () => {
          void selectStudioPack(ep.petPackId, true).then(() => {
            window.scrollTo({ top: 0, behavior: 'smooth' });
          });
        });

        packWrap.appendChild(packSelect);
        packWrap.appendChild(editPackBtn);

        const sizeWrap = document.createElement('div');
        sizeWrap.className = 'squad-size-wrap';

        const sizeLabel = document.createElement('span');
        sizeLabel.className = 'val-pill tabular-nums';
        sizeLabel.textContent = `${t.squadSizeLabel}: ${ep.petSize}px`;

        const sizeRange = document.createElement('input');
        sizeRange.type = 'range';
        sizeRange.className = 'range-input squad-size-slider';
        sizeRange.min = '32';
        sizeRange.max = '240';
        sizeRange.step = '4';
        sizeRange.value = String(ep.petSize);
        sizeRange.addEventListener('input', () => {
          const nextSize = Math.min(240, Math.max(32, Number(sizeRange.value) || 64));
          ep.petSize = nextSize;
          sizeLabel.textContent = `${t.squadSizeLabel}: ${nextSize}px`;
          enqueueSaveSettings(settings);
          if (isTauri()) {
            void emit('pom-extra-sync', { extraPets: settings.extraPets }).catch(() => {});
          }
        });
        sizeRange.addEventListener('change', () => {
          persistAndSync();
        });

        sizeWrap.appendChild(sizeLabel);
        sizeWrap.appendChild(sizeRange);
        controls.appendChild(packWrap);
        controls.appendChild(sizeWrap);

        row.appendChild(top);
        row.appendChild(controls);
        squadList.appendChild(row);
      });
    }

    // Preview Arena
    txtPreviewTitle.textContent = t.previewTitle;
    txtPreviewHint.textContent = t.previewHint;
    btnTestA.textContent = t.previewBtnA;
    btnTestB.textContent = t.previewBtnB;
    btnTestReset.textContent = t.previewReset;
    txtClickCount.textContent = t.previewClicks(clickCount);

    const showWanderSandbox = isWander && !isNormal;
    previewTargets.hidden = showWanderSandbox;
    sandboxHint.hidden = !showWanderSandbox;
    sandboxHint.textContent = t.sandboxHint;
    mockWindow.hidden = !showWanderSandbox;

    const showOsCursor =
      isNormal ||
      (isWander ? settings.wanderTool !== 'toy' : settings.pointerMode === 'system');
    const previewCfg = getPreviewSettings(settings);
    previewArena.classList.toggle('is-normal', isNormal);
    previewArena.classList.toggle('is-os-cursor', showOsCursor);
    if (!showWanderSandbox || settings.wanderTool !== 'glove') {
      previewArena.classList.remove('is-glove-hover', 'is-glove-grabbing');
    }
    previewPet.style.display = isNormal ? 'none' : 'block';
    previewPet.style.width = `${previewCfg.petSize}px`;
    previewPet.style.height = `${previewCfg.petSize}px`;
    syncPreviewExtraPool();
    syncMockWindowPlatform(false);

    // Pet Studio Tab (Unified Character & Action Viewer + Editor)
    if (!availablePacks.some((p) => p.id === studioPetId)) {
      studioPetId = settings.activePetId;
    }

    txtCustomTitle.textContent = t.customTitle;
    txtCustomIntro.textContent = t.customIntro;
    btnImportPack.textContent = t.btnImportPack;
    btnExportPack.textContent = t.btnExportPack;
    btnOpenPackDir.textContent = t.btnOpenPackDir;
    btnOpenPackDir.hidden = !isTauri();
    btnReloadPack.textContent = t.btnReloadPack;
    btnResetAllCustom.textContent = t.btnResetAllCustom;
    txtPackBarLabel.textContent = t.packBarLabel;
    btnCreatePetPack.textContent = t.btnCreatePet;
    btnRenamePetPack.textContent = t.btnRenamePet;
    btnUseAsPrimary.textContent = t.btnUseAsPrimary;
    btnUseAsPrimary.hidden = studioPetId === settings.activePetId;
    btnDeletePetPack.textContent = t.btnDeletePet;
    btnDeletePetPack.hidden = studioPetId === BUILTIN_PET_ID;
    inpNewPetName.placeholder = t.newPetPlaceholder;
    btnConfirmCreatePet.textContent = t.btnConfirmCreate;
    btnCancelCreatePet.textContent = t.btnCancel;
    inpRenamePetName.placeholder = t.renameNamePlaceholder;
    inpRenamePetSpecies.placeholder = t.renameSpeciesPlaceholder;
    btnConfirmRenamePet.textContent = t.btnSave;
    btnCancelRenamePet.textContent = t.btnCancel;
    txtPromptDescLabel.textContent = t.promptDescLabel;
    if (!inpPetPromptDesc.value.trim()) {
      inpPetPromptDesc.value = t.promptDescDefault;
    }

    // Sync Pet Pack selector options without losing selected value
    if (selPetPack.dataset.optionsKey !== packOptionsKey) {
      selPetPack.dataset.optionsKey = packOptionsKey;
      selPetPack.innerHTML = '';
      for (const p of availablePacks) {
        const opt = document.createElement('option');
        opt.value = p.id;
        opt.textContent = p.id === BUILTIN_PET_ID ? t.packDefaultName : p.name;
        selPetPack.appendChild(opt);
      }
    }
    selPetPack.value = studioPetId;

    // Stage Controls (2D | 3D, Xương 3D, 8-angle strip)
    btnStudio2d.textContent = t.studioRender2d;
    btnStudio3d.textContent = t.studioRender3d;
    btnStudio2d.classList.toggle('is-active', studioRenderMode === 'illustrated');
    btnStudio3d.classList.toggle('is-active', studioRenderMode === 'smooth3d');
    btnStudioBones.textContent = t.studioShowBones;
    btnStudioBones.hidden = studioRenderMode !== 'smooth3d';
    btnStudioBones.classList.toggle('is-active', studioShowBones);
    btnStudioBones.setAttribute('aria-pressed', String(studioShowBones));
    studio3dSlotsNote.textContent = t.studio3dSlotsNote;
    studio3dSlotsNote.hidden = studioRenderMode !== 'smooth3d';
    studioAngleButtons.forEach((b) => {
      b.classList.toggle('is-active', (b.dataset.studioDir as SpriteDirection) === studioDir);
    });

    customSearchInput.placeholder = t.studioSearchPlaceholder;
    studioGroupButtons.forEach((b) => {
      const grp = b.dataset.studioGroup as StudioGroup | undefined;
      if (grp) {
        b.textContent = t.studioGroups[grp];
        b.classList.toggle('is-active', grp === studioGroup);
      }
    });

    const filterKey = `${studioGroup}|${studioSearchQuery}`;
    if (filterKey !== lastStudioFilterKey) {
      lastStudioFilterKey = filterKey;
      customActionList.scrollTop = 0;
    }

    const filteredActions = getFilteredStudioActions();
    if (
      filteredActions.length > 0 &&
      !filteredActions.some((a) => a.id === studioSelectedAction)
    ) {
      studioSelectedAction = filteredActions[0].id;
    }

    const activeIndex = filteredActions.findIndex((a) => a.id === studioSelectedAction);
    const activeDef =
      (activeIndex >= 0 ? filteredActions[activeIndex] : undefined) ??
      STUDIO_ACTION_BY_ID.get(studioSelectedAction) ??
      STUDIO_ACTIONS[0];

    btnActionPrev.disabled = filteredActions.length <= 1;
    btnActionNext.disabled = filteredActions.length <= 1;
    btnActionPrev.title = t.studioPrevActionTitle;
    btnActionNext.title = t.studioNextActionTitle;
    customActionCounter.textContent =
      filteredActions.length > 0 && activeIndex >= 0
        ? `${activeIndex + 1} / ${filteredActions.length}`
        : `0 / ${STUDIO_ACTIONS.length}`;

    const actionCopy = t.studioActions[activeDef.id];
    const actionStatus = getStudioActionStatus(activeDef);
    studioActionTitle.textContent = actionCopy.title;
    studioActionGroupTag.textContent = t.studioGroups[activeDef.group];
    studioActionRecipe.textContent = actionCopy.recipe;
    studioStatusBadge.className = `studio-status-badge is-${actionStatus}`;
    studioStatusBadge.textContent =
      actionStatus === 'custom'
        ? t.studioStatusCustom
        : actionStatus === 'ready'
          ? t.studioStatusReady
          : t.studioStatusFallback;

    if (!copyFeedbackTimer) {
      btnCopyActionPrompt.textContent = t.btnCopyPrompt;
    }
    btnSliceActionSheet.textContent = `${t.btnSliceSheet} (1×${activeDef.frames.length})`;
    btnCustomStageSound.hidden = !activeDef.audioType;
    btnCustomStageSound.textContent = t.btnTestSound;

    // Frame Slots Row
    customFrameSlots.innerHTML = '';
    activeDef.frames.forEach((frame, idx) => {
      const isCustom = Boolean(studioPackAssets.sprites[frame.key]);
      const frameLabel = actionCopy.frameLabels[idx] ?? t.customPoseLabels[frame.key] ?? frame.key;

      const slot = document.createElement('div');
      slot.className = `frame-slot${isCustom ? ' is-customized' : ''}`;

      const thumbWrap = document.createElement('div');
      thumbWrap.className = 'frame-slot-thumb-wrap';
      const thumb = document.createElement('img');
      thumb.className = 'frame-slot-thumb';
      thumb.width = 52;
      thumb.height = 52;
      thumb.alt = frameLabel;
      thumb.src = getSpritePreviewUrl(frame.key, studioPetId);
      thumbWrap.appendChild(thumb);

      const meta = document.createElement('div');
      meta.className = 'frame-slot-meta';

      const labelEl = document.createElement('span');
      labelEl.className = 'frame-slot-label';
      labelEl.textContent = frameLabel;

      const btns = document.createElement('div');
      btns.className = 'frame-slot-btns';

      const chooseBtn = document.createElement('button');
      chooseBtn.type = 'button';
      chooseBtn.className = 'mini-btn pose-choose-btn';
      chooseBtn.textContent = t.btnChooseImage;
      chooseBtn.addEventListener('click', () => {
        customPackError.hidden = true;
        studioSliceFeedback.hidden = true;
        pendingPoseUploadKey = frame.key;
        customPoseFileInput.click();
      });

      const resetBtn = document.createElement('button');
      resetBtn.type = 'button';
      resetBtn.className = 'mini-btn pose-reset-btn';
      resetBtn.textContent = '✕';
      resetBtn.hidden = !isCustom;
      resetBtn.title = t.btnResetPoseTitle;
      resetBtn.setAttribute('aria-label', t.btnResetPoseTitle);
      resetBtn.addEventListener('click', () => {
        if (!(frame.key in studioPackAssets.sprites)) return;
        const nextSprites = { ...studioPackAssets.sprites };
        delete nextSprites[frame.key];
        studioPackAssets = { ...studioPackAssets, sprites: nextSprites };
        if (studioPetId === settings.activePetId) {
          activePackAssets = studioPackAssets;
        }
        setPetPackSprites(studioPetId, nextSprites);
        if (studioPetId === BUILTIN_PET_ID) {
          const nextSettingsSprites = { ...settings.customSprites };
          delete nextSettingsSprites[frame.key];
          settings.customSprites = nextSettingsSprites;
          setCustomSprites(settings.customSprites);
        }
        void deletePetSpriteFile(studioPetId, frame.key).then(() => {
          emitPetPackUpdated(studioPetId);
        });
        persistAndSync();
      });

      btns.appendChild(chooseBtn);
      btns.appendChild(resetBtn);
      meta.appendChild(labelEl);
      meta.appendChild(btns);
      slot.appendChild(thumbWrap);
      slot.appendChild(meta);
      customFrameSlots.appendChild(slot);
    });

    // Linked Sound Slot + Per-Action Audio Toggle
    if (activeDef.audioType) {
      customActionSound.hidden = false;
      txtActionSoundEnabled.textContent = t.actionSoundToggleLabel;
      const soundKey = activeDef.actionSoundKey ?? activeDef.id;
      chkActionSoundEnabled.checked = isActionSoundEnabled(settings, soundKey);

      btnActionAudioTest.textContent = t.btnTestSound;
      btnActionAudioChoose.textContent = t.btnChooseFile;
      btnActionAudioReset.textContent = t.customSoundDefault;

      if (activeDef.audioType === 'pant') {
        customSoundSlotLabel.textContent = t.customPantLabel;
        customSoundSlotPill.textContent = t.customSoundDefault;
        customSoundSlotPill.classList.add('is-default');
        btnActionAudioChoose.hidden = true;
        btnActionAudioReset.hidden = true;
      } else {
        btnActionAudioChoose.hidden = false;
        let hasAudio = false;
        let pillText = t.customSoundDefault;
        if (activeDef.audioType === 'bark') {
          customSoundSlotLabel.textContent = t.customBarkLabel;
          hasAudio = Boolean(studioPackAssets.barkDataUrl);
          pillText = hasAudio
            ? studioPackAssets.barkName || t.customAudioConfigured
            : t.customSoundDefault;
        } else if (activeDef.audioType === 'yip') {
          customSoundSlotLabel.textContent = t.customYipLabel;
          hasAudio = Boolean(studioPackAssets.yipDataUrl);
          pillText = hasAudio ? t.customAudioConfigured : t.customSoundDefault;
        } else {
          customSoundSlotLabel.textContent = t.customYawnLabel;
          hasAudio = Boolean(studioPackAssets.yawnDataUrl);
          pillText = hasAudio ? t.customAudioConfigured : t.customSoundDefault;
        }
        customSoundSlotPill.textContent = pillText;
        customSoundSlotPill.classList.toggle('is-default', !hasAudio);
        btnActionAudioReset.hidden = !hasAudio;
      }
    } else {
      customActionSound.hidden = true;
      customActionAudioError.hidden = true;
    }

    // Filtered Compact Action List (Fingerprint guard prevents list DOM thrashing)
    const customKeysHash = Object.keys(studioPackAssets.sprites).sort().join(',');
    const listFingerprint = [
      filterKey,
      studioSelectedAction,
      settings.lang,
      studioPetId,
      customKeysHash,
    ].join('::');

    if (listFingerprint !== lastStudioListFingerprint) {
      lastStudioListFingerprint = listFingerprint;
      customActionList.innerHTML = '';
      if (filteredActions.length === 0) {
        const emptyEl = document.createElement('div');
        emptyEl.className = 'action-list-empty';
        emptyEl.textContent = t.studioEmptyList;
        customActionList.appendChild(emptyEl);
      } else {
        for (const def of filteredActions) {
          const copy = t.studioActions[def.id];
          const status = getStudioActionStatus(def);
          const rowBtn = document.createElement('button');
          rowBtn.type = 'button';
          rowBtn.role = 'option';
          rowBtn.className = `action-list-row${def.id === studioSelectedAction ? ' is-selected' : ''}`;
          rowBtn.setAttribute('aria-selected', String(def.id === studioSelectedAction));

          const thumb = document.createElement('img');
          thumb.className = 'action-row-thumb';
          thumb.width = 30;
          thumb.height = 30;
          thumb.alt = copy.title;
          thumb.src = getSpritePreviewUrl(def.frames[0].key, studioPetId);

          const nameSpan = document.createElement('span');
          nameSpan.className = 'action-row-name';
          nameSpan.textContent = copy.title;

          const framesSpan = document.createElement('span');
          framesSpan.className = 'action-row-frames tabular-nums';
          framesSpan.textContent = t.studioFrameCount(def.frames.length);

          const statusSpan = document.createElement('span');
          statusSpan.className = `action-row-status is-${status}`;
          statusSpan.textContent =
            status === 'custom'
              ? t.studioStatusCustom
              : status === 'ready'
                ? t.studioStatusReady
                : t.studioStatusFallback;

          rowBtn.appendChild(thumb);
          rowBtn.appendChild(nameSpan);
          rowBtn.appendChild(framesSpan);
          rowBtn.appendChild(statusSpan);
          rowBtn.addEventListener('click', () => {
            customActionAudioError.hidden = true;
            studioSliceFeedback.hidden = true;
            studioSelectedAction = def.id;
            syncUi();
          });
          customActionList.appendChild(rowBtn);
        }
      }
    }

    ctxPetBtn.textContent = t.ctxPet;
    ctxBarkBtn.textContent = t.ctxBark;
    ctxCycleToolBtn.textContent = t.ctxCycleTool;
    ctxSwitchModeBtn.textContent = t.ctxSwitchMode;
    ctxSettingsBtn.textContent = t.ctxSettings;
    ctxHideBtn.textContent = t.ctxHide;

    lastPreviewRenderTs = 0;
  }

  let saveInFlight = false;
  let pendingSaveSettings: PomSettings | null = null;

  function cloneSettingsSnapshot(src: PomSettings): PomSettings {
    return {
      ...src,
      customSprites: { ...src.customSprites },
      actionSoundsEnabled: { ...src.actionSoundsEnabled },
      extraPets: src.extraPets.map((ep) => ({ ...ep })),
    };
  }

  function enqueueSaveSettings(snapshot: PomSettings): void {
    const cloned = cloneSettingsSnapshot(snapshot);
    if (saveInFlight) {
      pendingSaveSettings = cloned;
      return;
    }
    saveInFlight = true;
    void saveSettings(cloned).finally(() => {
      saveInFlight = false;
      if (pendingSaveSettings) {
        const next = pendingSaveSettings;
        pendingSaveSettings = null;
        enqueueSaveSettings(next);
      }
    });
  }

  function persistAndSync(): void {
    engine.petPackId = settings.activePetId;
    syncUi();
    enqueueSaveSettings(settings);
    if (isTauri()) {
      void emit('pom-extra-sync', {
        activePetId: settings.activePetId,
        soundFrequency: settings.soundFrequency,
        actionSoundsEnabled: settings.actionSoundsEnabled,
        extraPets: settings.extraPets,
      }).catch(() => {});
    }
  }

  if (isTauri()) {
    void listen<Partial<PomSettings>>('settings-updated', ({ payload }) => {
      if (payload && typeof payload === 'object') {
        settings = clampSettings({ ...settings, ...payload });
        if (settings.cursorMode === 'illustrated' || settings.cursorMode === 'smooth3d') {
          lastPetRenderMode = settings.cursorMode;
        }
        engine.petPackId = settings.activePetId;
        setCustomSound(settings.customSoundDataUrl);
        setCustomSprites(settings.customSprites);
        void loadPetPackAssets(settings.activePetId, settings).then((assets) => {
          activePackAssets = assets;
          if (studioPetId === settings.activePetId) {
            studioPackAssets = assets;
          }
          syncUi();
        });
        syncUi();
      }
    });
  }

  // Quick Presets Bar Events
  btnPresetFocus.addEventListener('click', () => {
    settings.cursorMode =
      settings.cursorMode === 'normal' ? lastPetRenderMode : settings.cursorMode;
    settings.companionMode = 'wander';
    settings.wanderTool = 'normal';
    settings.wanderCursorReaction = 'fade';
    settings.soundFrequency = 'low';
    settings.reminderEnabled = true;
    settings.reminderIntervalMin = 45;
    settings.idleBehavior = 'calm';
    persistAndSync();
  });

  btnPresetPlayful.addEventListener('click', () => {
    settings.cursorMode =
      settings.cursorMode === 'normal' ? lastPetRenderMode : settings.cursorMode;
    settings.companionMode = 'cursor';
    settings.pointerMode = 'bone';
    settings.idleBehavior = 'playful';
    settings.soundFrequency = 'normal';
    settings.extraPets = [];
    persistAndSync();
  });

  btnPresetSquad.addEventListener('click', () => {
    settings.cursorMode = 'illustrated';
    lastPetRenderMode = 'illustrated';
    settings.companionMode = 'cursor';
    if (settings.extraPets.length === 0) {
      settings.extraPets = [
        {
          id: 'extra-1',
          name: settings.lang === 'vi' ? 'Bé Mochi' : 'Mochi',
          petPackId: settings.activePetId,
          companionMode: 'wander',
          petSize: Math.max(48, Math.min(120, Math.round(settings.petSize * 0.88))),
          idleBehavior: 'playful',
        },
      ];
    }
    persistAndSync();
  });

  // Tab & Language Events
  tabBtnSettings.addEventListener('click', () => {
    activeTab = 'settings';
    syncUi();
  });
  tabBtnCustom.addEventListener('click', () => {
    activeTab = 'custom';
    syncUi();
  });
  langButtons.forEach((b) => {
    b.addEventListener('click', () => {
      const l = b.dataset.lang as Lang | undefined;
      if (l) {
        settings.lang = l;
        persistAndSync();
      }
    });
  });

  // Cursor Style Card Events
  cursorModeButtons.forEach((b) => {
    b.addEventListener('click', () => {
      const cm = b.dataset.cursorMode as CursorMode | undefined;
      if (cm) {
        if (cm === 'illustrated' || cm === 'smooth3d') {
          lastPetRenderMode = cm;
        }
        settings.cursorMode = cm;
        persistAndSync();
      }
    });
  });
  companionModeButtons.forEach((b) => {
    b.addEventListener('click', () => {
      const mode = b.dataset.companionMode as CompanionMode | undefined;
      if (mode) {
        settings.companionMode = mode;
        persistAndSync();
      }
    });
  });
  chkStartup.addEventListener('change', () => {
    settings.runAtStartup = chkStartup.checked;
    persistAndSync();
  });

  // Toy & Size Card Events
  pointerModeButtons.forEach((b) => {
    b.addEventListener('click', () => {
      const pm = b.dataset.pointerMode as PointerMode | undefined;
      if (pm) {
        settings.pointerMode = pm;
        persistAndSync();
      }
    });
  });
  wanderToolButtons.forEach((b) => {
    b.addEventListener('click', () => {
      const wt = b.dataset.wanderTool as WanderTool | undefined;
      if (wt) {
        settings.wanderTool = wt;
        persistAndSync();
      }
    });
  });
  wanderReactionButtons.forEach((b) => {
    b.addEventListener('click', () => {
      const wr = b.dataset.wanderReaction as WanderCursorReaction | undefined;
      if (wr) {
        settings.wanderCursorReaction = wr;
        persistAndSync();
      }
    });
  });
  rngWanderAvoid.addEventListener('input', () => {
    const val = Number(rngWanderAvoid.value);
    settings.wanderAvoidRadius = Number.isFinite(val)
      ? Math.min(200, Math.max(60, Math.round(val)))
      : DEFAULT_SETTINGS.wanderAvoidRadius;
    persistAndSync();
  });
  chkWindowPerch.addEventListener('change', () => {
    settings.windowPerchEnabled = chkWindowPerch.checked;
    persistAndSync();
  });
  rngPetSize.addEventListener('input', () => {
    settings.petSize = Number(rngPetSize.value) || DEFAULT_SETTINGS.petSize;
    persistAndSync();
  });
  rngToySize.addEventListener('input', () => {
    settings.toySize = Number(rngToySize.value) || DEFAULT_SETTINGS.toySize;
    persistAndSync();
  });
  rngToyDistance.addEventListener('input', () => {
    const val = Number(rngToyDistance.value);
    settings.toyFollowDistance = Number.isFinite(val) ? val : DEFAULT_SETTINGS.toyFollowDistance;
    engine.previewDistanceChange();
    persistAndSync();
  });
  chkApproachIdle.addEventListener('change', () => {
    settings.approachToyOnIdle = chkApproachIdle.checked;
    if (!settings.approachToyOnIdle) {
      engine.previewDistanceChange();
    }
    persistAndSync();
  });
  rngFollowSpeed.addEventListener('input', () => {
    settings.followSpeed = Number(rngFollowSpeed.value) || 1.1;
    persistAndSync();
  });
  rngOpacity.addEventListener('input', () => {
    settings.opacity = Number(rngOpacity.value) || 1.0;
    persistAndSync();
  });

  // Behavior & Sound Card Events
  selIdle.addEventListener('change', () => {
    settings.idleBehavior = selIdle.value as IdleBehavior;
    persistAndSync();
  });
  chkDust.addEventListener('change', () => {
    settings.dustPuffs = chkDust.checked;
    persistAndSync();
  });
  chkBubbles.addEventListener('change', () => {
    settings.showBubbles = chkBubbles.checked;
    persistAndSync();
  });
  chkReminder.addEventListener('change', () => {
    settings.reminderEnabled = chkReminder.checked;
    persistAndSync();
  });
  rngReminderMin.addEventListener('input', () => {
    const val = Number(rngReminderMin.value);
    settings.reminderIntervalMin = Number.isFinite(val)
      ? Math.min(120, Math.max(15, Math.round(val)))
      : DEFAULT_SETTINGS.reminderIntervalMin;
    persistAndSync();
  });
  chkSound.addEventListener('change', () => {
    settings.soundEnabled = chkSound.checked;
    if (settings.soundEnabled && settings.soundVolume > 0) {
      unlockAudio();
      playPuppyBark(
        settings.soundVolume,
        activePackAssets.barkDataUrl ?? settings.customSoundDataUrl,
        true,
      );
    }
    persistAndSync();
  });
  soundFreqButtons.forEach((b) => {
    b.addEventListener('click', () => {
      const freq = b.dataset.soundFreq as SoundFrequency | undefined;
      if (freq) {
        settings.soundFrequency = freq;
        persistAndSync();
      }
    });
  });
  selPrimaryPack.addEventListener('change', () => {
    const nextPackId = selPrimaryPack.value || BUILTIN_PET_ID;
    settings.activePetId = nextPackId;
    void loadPetPackAssets(nextPackId, settings).then((assets) => {
      activePackAssets = assets;
      if (studioPetId === nextPackId) {
        studioPackAssets = assets;
      }
      emitPetPackUpdated(nextPackId);
      persistAndSync();
    });
  });
  btnEditPrimaryPet.addEventListener('click', () => {
    void selectStudioPack(settings.activePetId, true).then(() => {
      window.scrollTo({ top: 0, behavior: 'smooth' });
    });
  });
  btnAddExtraPet.addEventListener('click', () => {
    if (settings.extraPets.length >= MAX_EXTRA_PETS) {
      return;
    }
    if (settings.cursorMode !== 'illustrated') {
      settings.cursorMode = 'illustrated';
      lastPetRenderMode = 'illustrated';
    }
    const existingIds = new Set(settings.extraPets.map((ep) => ep.id));
    let nextNum = settings.extraPets.length + 1;
    while (existingIds.has(`extra-${nextNum}`)) nextNum += 1;
    settings.extraPets = [
      ...settings.extraPets,
      {
        id: `extra-${nextNum}`,
        name: settings.lang === 'vi' ? `Bé ${nextNum + 1}` : `Pup ${nextNum + 1}`,
        petPackId: settings.activePetId,
        companionMode: 'wander',
        petSize: Math.max(48, Math.min(120, Math.round(settings.petSize * 0.88))),
        idleBehavior: 'playful',
      },
    ];
    persistAndSync();
  });
  let lastVolumePreviewBarkTs = 0;

  rngVolume.addEventListener('pointerdown', () => {
    unlockAudio();
  });
  rngVolume.addEventListener('input', () => {
    const rawPct = Number(rngVolume.value);
    settings.soundVolume = Number.isFinite(rawPct)
      ? Math.min(3.0, Math.max(0, rawPct / 100))
      : 0;
    persistAndSync();

    const now = performance.now();
    if (
      settings.soundEnabled &&
      settings.soundVolume > 0 &&
      now - lastVolumePreviewBarkTs >= 420
    ) {
      lastVolumePreviewBarkTs = now;
      playPuppyBark(
        settings.soundVolume,
        activePackAssets.barkDataUrl ?? settings.customSoundDataUrl,
        true,
      );
      engine.triggerBark(false);
    }
  });
  rngVolume.addEventListener('change', () => {
    const rawPct = Number(rngVolume.value);
    settings.soundVolume = Number.isFinite(rawPct)
      ? Math.min(3.0, Math.max(0, rawPct / 100))
      : 0;
    persistAndSync();

    const now = performance.now();
    if (
      settings.soundEnabled &&
      settings.soundVolume > 0 &&
      now - lastVolumePreviewBarkTs >= 120
    ) {
      lastVolumePreviewBarkTs = now;
      playPuppyBark(
        settings.soundVolume,
        activePackAssets.barkDataUrl ?? settings.customSoundDataUrl,
        true,
      );
      engine.triggerBark(false);
    }
  });
  btnTestSound.addEventListener('click', () => {
    unlockAudio();
    playPuppyBark(
      settings.soundVolume,
      activePackAssets.barkDataUrl ?? settings.customSoundDataUrl,
      true,
    );
    engine.triggerBark(false);
  });

  // Mock window drag & shake + Glove drag/pet state in Preview Arena
  let isDraggingMock = false;
  let mockDragOffsetX = 0;
  let mockDragOffsetY = 0;
  let shakeDir: -1 | 0 | 1 = 0;
  let shakeAnchorX = 0;
  let shakeReversals: number[] = [];

  let glovePointerId: number | null = null;
  let gloveDownX = 0;
  let gloveDownY = 0;
  let gloveMoved = false;

  mockWindow.addEventListener('pointerdown', (e) => {
    if (e.button !== 0 || settings.companionMode !== 'wander' || settings.cursorMode === 'normal') {
      return;
    }
    const arenaRect = previewArena.getBoundingClientRect();
    const x = e.clientX - arenaRect.left;
    const y = e.clientY - arenaRect.top;
    const previewCfg = getPreviewSettings(settings);
    if (settings.wanderTool === 'glove' && engine.isPointOnPet(x, y, previewCfg.petSize)) {
      return;
    }
    e.stopPropagation();
    isDraggingMock = true;
    mockDragOffsetX = x - mockX;
    mockDragOffsetY = y - mockY;
    shakeDir = 0;
    shakeAnchorX = mockX;
    shakeReversals = [];
    mockWindow.classList.add('is-dragging');
    mockWindow.setPointerCapture(e.pointerId);
  });

  mockWindow.addEventListener('pointermove', (e) => {
    if (!isDraggingMock) return;
    e.stopPropagation();
    const arenaRect = previewArena.getBoundingClientRect();
    const winW = mockWindow.offsetWidth || 210;
    const winH = mockWindow.offsetHeight || 106;
    const nextX = Math.max(12, Math.min(arenaRect.width - winW - 12, e.clientX - arenaRect.left - mockDragOffsetX));
    const nextY = Math.max(72, Math.min(arenaRect.height - winH - 48, e.clientY - arenaRect.top - mockDragOffsetY));

    const now = performance.now();
    let shaken = false;
    if (shakeDir === 0) {
      if (Math.abs(nextX - shakeAnchorX) >= 16) {
        shakeDir = nextX > shakeAnchorX ? 1 : -1;
        shakeAnchorX = nextX;
      }
    } else if (
      (shakeDir === 1 && nextX < shakeAnchorX - 16) ||
      (shakeDir === -1 && nextX > shakeAnchorX + 16)
    ) {
      shakeDir = (shakeDir === 1 ? -1 : 1);
      shakeAnchorX = nextX;
      shakeReversals.push(now);
      shakeReversals = shakeReversals.filter((ts) => now - ts <= 500);
      if (shakeReversals.length >= 3) {
        shaken = true;
        shakeReversals = [];
      }
    } else if (
      (shakeDir === 1 && nextX > shakeAnchorX) ||
      (shakeDir === -1 && nextX < shakeAnchorX)
    ) {
      shakeAnchorX = nextX;
    }

    mockX = nextX;
    mockY = nextY;
    syncMockWindowPlatform(shaken);
  });

  function stopMockWindowDrag(pointerId?: number): void {
    if (!isDraggingMock) return;
    isDraggingMock = false;
    mockWindow.classList.remove('is-dragging');
    if (pointerId !== undefined && mockWindow.hasPointerCapture(pointerId)) {
      mockWindow.releasePointerCapture(pointerId);
    }
  }

  mockWindow.addEventListener('pointerup', (e) => stopMockWindowDrag(e.pointerId));
  mockWindow.addEventListener('pointercancel', (e) => stopMockWindowDrag(e.pointerId));

  // Interactive Preview Arena Events
  previewArena.addEventListener('pointerenter', (e) => {
    const r = previewArena.getBoundingClientRect();
    const x = e.clientX - r.left;
    const y = e.clientY - r.top;
    engine.resize(r.width, r.height);
    engine.onPointerEnter(x, y, settings.pointerMode);
    for (const slot of previewExtraPool) {
      const cfg = settings.extraPets.find((ep) => ep.id === slot.configId);
      const extraPtr = cfg
        ? buildExtraPetSettings(settings, cfg).pointerMode
        : settings.pointerMode;
      slot.engine.resize(r.width, r.height);
      slot.engine.onPointerEnter(x, y, extraPtr);
    }
    syncMockWindowPlatform(false);
  });
  previewArena.addEventListener('pointermove', (e) => {
    const r = previewArena.getBoundingClientRect();
    const x = e.clientX - r.left;
    const y = e.clientY - r.top;
    engine.onPointerMove(x, y);
    for (const slot of previewExtraPool) {
      slot.engine.onPointerMove(x, y);
    }

    if (settings.companionMode === 'wander' && settings.wanderTool === 'glove' && settings.cursorMode !== 'normal') {
      if (glovePointerId !== null) {
        if (Math.hypot(x - gloveDownX, y - gloveDownY) > 5) {
          gloveMoved = true;
        }
        engine.moveGloveDrag(x, y);
      } else {
        const previewCfg = getPreviewSettings(settings);
        previewArena.classList.toggle('is-glove-hover', engine.isPointOnPet(x, y, previewCfg.petSize));
      }
    }
  });
  previewArena.addEventListener('pointerleave', () => {
    previewArena.classList.remove('is-glove-hover');
    engine.onPointerLeave(settings.pointerMode);
    for (const slot of previewExtraPool) {
      const cfg = settings.extraPets.find((ep) => ep.id === slot.configId);
      const extraPtr = cfg
        ? buildExtraPetSettings(settings, cfg).pointerMode
        : settings.pointerMode;
      slot.engine.onPointerLeave(extraPtr);
    }
  });
  function openArenaContextMenu(clientX: number, clientY: number): void {
    petContextMenu.hidden = false;
    const rect = petContextMenu.getBoundingClientRect();
    const menuW = rect.width || 214;
    const menuH = rect.height || 210;
    const left = Math.max(8, Math.min(window.innerWidth - menuW - 8, clientX));
    const top = Math.max(8, Math.min(window.innerHeight - menuH - 8, clientY));
    petContextMenu.style.left = `${left}px`;
    petContextMenu.style.top = `${top}px`;
  }

  function closeArenaContextMenu(): void {
    petContextMenu.hidden = true;
  }

  ctxPetBtn.addEventListener('click', () => {
    closeArenaContextMenu();
    unlockAudio();
    const previewCfg = getPreviewSettings(settings);
    engine.petWithGlove(engine.petX, engine.petY - previewCfg.petSize * 0.12, previewCfg);
  });

  ctxBarkBtn.addEventListener('click', () => {
    closeArenaContextMenu();
    unlockAudio();
    engine.triggerBark(true, settings);
  });

  ctxCycleToolBtn.addEventListener('click', () => {
    closeArenaContextMenu();
    const nextTool: WanderTool =
      settings.wanderTool === 'normal'
        ? 'toy'
        : settings.wanderTool === 'toy'
          ? 'glove'
          : 'normal';
    settings.companionMode = 'wander';
    settings.wanderTool = nextTool;
    const t = UI_STRINGS[settings.lang];
    engine.showToolToast(
      nextTool === 'toy' ? t.toastToy : nextTool === 'glove' ? t.toastGlove : t.toastNormal,
    );
    persistAndSync();
  });

  ctxSwitchModeBtn.addEventListener('click', () => {
    closeArenaContextMenu();
    settings.companionMode = settings.companionMode === 'wander' ? 'cursor' : 'wander';
    persistAndSync();
  });

  ctxSettingsBtn.addEventListener('click', () => {
    closeArenaContextMenu();
    activeTab = 'settings';
    syncUi();
    window.scrollTo({ top: 0, behavior: 'smooth' });
  });

  ctxHideBtn.addEventListener('click', () => {
    closeArenaContextMenu();
    settings.cursorMode = 'normal';
    persistAndSync();
  });

  window.addEventListener('pointerdown', (e) => {
    if (!petContextMenu.hidden && !petContextMenu.contains(e.target as Node)) {
      closeArenaContextMenu();
    }
  });
  window.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') closeArenaContextMenu();
  });
  window.addEventListener('blur', closeArenaContextMenu);

  previewArena.addEventListener('pointerdown', (e) => {
    const r = previewArena.getBoundingClientRect();
    const x = e.clientX - r.left;
    const y = e.clientY - r.top;
    const previewCfg = getPreviewSettings(settings);

    if (e.button === 2 && settings.cursorMode !== 'normal' && engine.isPointOnPet(x, y, previewCfg.petSize)) {
      return;
    }

    if (settings.companionMode === 'wander') {
      if (settings.wanderTool === 'glove' && e.button === 0 && settings.cursorMode !== 'normal') {
        if (engine.isPointOnPet(x, y, previewCfg.petSize)) {
          glovePointerId = e.pointerId;
          gloveDownX = x;
          gloveDownY = y;
          gloveMoved = false;
          previewArena.classList.add('is-glove-grabbing');
          previewArena.setPointerCapture(e.pointerId);
          engine.startGloveDrag(x, y);
        }
        return;
      }
      if (settings.wanderTool !== 'toy') {
        return;
      }
    }

    if (e.button === 0) {
      engine.onLeftClick();
      for (const slot of previewExtraPool) slot.engine.onLeftClick();
    } else if (e.button === 1) {
      e.preventDefault();
      engine.onMiddleClick();
      for (const slot of previewExtraPool) slot.engine.onMiddleClick();
    } else if (e.button === 2) {
      engine.onRightClick();
      for (const slot of previewExtraPool) slot.engine.onRightClick();
    }
  });
  function endArenaGlovePointer(e: PointerEvent): void {
    if (glovePointerId === null || e.pointerId !== glovePointerId) return;
    glovePointerId = null;
    previewArena.classList.remove('is-glove-grabbing');
    if (previewArena.hasPointerCapture(e.pointerId)) {
      previewArena.releasePointerCapture(e.pointerId);
    }
    engine.endGloveDrag();
    if (!gloveMoved) {
      const r = previewArena.getBoundingClientRect();
      unlockAudio();
      engine.petWithGlove(e.clientX - r.left, e.clientY - r.top, getPreviewSettings(settings));
    }
  }
  previewArena.addEventListener('pointerup', endArenaGlovePointer);
  previewArena.addEventListener('pointercancel', endArenaGlovePointer);
  previewArena.addEventListener('contextmenu', (e) => {
    e.preventDefault();
    if (settings.cursorMode === 'normal') return;
    const r = previewArena.getBoundingClientRect();
    const x = e.clientX - r.left;
    const y = e.clientY - r.top;
    const previewCfg = getPreviewSettings(settings);
    if (engine.isPointOnPet(x, y, previewCfg.petSize)) {
      openArenaContextMenu(e.clientX, e.clientY);
    }
  });
  previewArena.addEventListener('dblclick', () => {
    engine.onDoubleClick(settings);
    for (const slot of previewExtraPool) {
      const cfg = settings.extraPets.find((ep) => ep.id === slot.configId);
      slot.engine.onDoubleClick(cfg ? buildExtraPetSettings(settings, cfg) : settings);
    }
  });
  previewArena.addEventListener(
    'wheel',
    (e) => {
      e.preventDefault();
      engine.onWheel(e.deltaY);
      for (const slot of previewExtraPool) slot.engine.onWheel(e.deltaY);
    },
    { passive: false },
  );

  // Target test buttons inside Preview Arena
  btnTestA.addEventListener('click', () => {
    clickCount += 1;
    txtClickCount.textContent = UI_STRINGS[settings.lang].previewClicks(clickCount);
  });
  btnTestB.addEventListener('click', () => {
    clickCount += 1;
    txtClickCount.textContent = UI_STRINGS[settings.lang].previewClicks(clickCount);
  });
  btnTestReset.addEventListener('click', () => {
    clickCount = 0;
    txtClickCount.textContent = UI_STRINGS[settings.lang].previewClicks(clickCount);
  });

  // Pet Studio Controls (Unified Stage + Pack CRUD + .petpack Import/Export)
  btnStudio2d.addEventListener('click', () => {
    studioRenderMode = 'illustrated';
    syncUi();
  });
  btnStudio3d.addEventListener('click', () => {
    studioRenderMode = 'smooth3d';
    syncUi();
  });
  btnStudioBones.addEventListener('click', () => {
    studioShowBones = !studioShowBones;
    syncUi();
  });
  studioAngleButtons.forEach((b) => {
    b.addEventListener('click', () => {
      const d = b.dataset.studioDir as SpriteDirection | undefined;
      if (d) {
        studioDir = d;
        syncUi();
      }
    });
  });

  selPetPack.addEventListener('change', () => {
    const nextPackId = selPetPack.value || BUILTIN_PET_ID;
    void selectStudioPack(nextPackId, false);
  });

  btnUseAsPrimary.addEventListener('click', () => {
    settings.activePetId = studioPetId;
    activePackAssets = studioPackAssets;
    emitPetPackUpdated(studioPetId);
    persistAndSync();
  });

  btnCreatePetPack.addEventListener('click', () => {
    renamePetInline.hidden = true;
    createPetInline.hidden = !createPetInline.hidden;
    if (!createPetInline.hidden) {
      inpNewPetName.value = '';
      inpNewPetName.focus();
    }
  });

  btnCancelCreatePet.addEventListener('click', () => {
    createPetInline.hidden = true;
    inpNewPetName.value = '';
  });

  async function confirmCreateNewPack(): Promise<void> {
    const name = inpNewPetName.value.trim();
    if (!name) return;
    const species = inpPetPromptDesc.value.trim() || 'dog';
    const created = await createPetPack(name, species);
    availablePacks = await listPetPacks(UI_STRINGS[settings.lang].packDefaultName);
    studioPetId = created.id;
    createPetInline.hidden = true;
    inpNewPetName.value = '';
    syncPromptDescForPack(created.id);
    studioPackAssets = await loadPetPackAssets(created.id, settings);
    emitPetPackUpdated(created.id);
    persistAndSync();
  }

  btnConfirmCreatePet.addEventListener('click', () => {
    void confirmCreateNewPack();
  });

  inpNewPetName.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      void confirmCreateNewPack();
    } else if (e.key === 'Escape') {
      createPetInline.hidden = true;
    }
  });

  btnRenamePetPack.addEventListener('click', () => {
    createPetInline.hidden = true;
    renamePetInline.hidden = !renamePetInline.hidden;
    if (!renamePetInline.hidden) {
      inpRenamePetName.value = getPackDisplayName(studioPetId);
      inpRenamePetSpecies.value = inpPetPromptDesc.value.trim();
      inpRenamePetName.focus();
      inpRenamePetName.select();
    }
  });

  btnCancelRenamePet.addEventListener('click', () => {
    renamePetInline.hidden = true;
  });

  async function confirmRenamePack(): Promise<void> {
    const newName = inpRenamePetName.value.trim();
    if (!newName) return;
    const newSpecies = inpRenamePetSpecies.value.trim() || inpPetPromptDesc.value.trim() || 'custom';
    try {
      customPackError.hidden = true;
      const renamed = await renamePetPack(studioPetId, newName, newSpecies);
      availablePacks = await listPetPacks(UI_STRINGS[settings.lang].packDefaultName);
      if (renamed.species) {
        inpPetPromptDesc.value = renamed.species;
      } else {
        inpPetPromptDesc.value = newSpecies;
      }
      renamePetInline.hidden = true;
      emitPetPackUpdated(studioPetId);
      persistAndSync();
    } catch (err) {
      customPackError.textContent =
        err instanceof Error && err.message ? err.message : UI_STRINGS[settings.lang].customPackError;
      customPackError.hidden = false;
    }
  }

  btnConfirmRenamePet.addEventListener('click', () => {
    void confirmRenamePack();
  });

  [inpRenamePetName, inpRenamePetSpecies].forEach((inp) => {
    inp.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        void confirmRenamePack();
      } else if (e.key === 'Escape') {
        renamePetInline.hidden = true;
      }
    });
  });

  btnDeletePetPack.addEventListener('click', () => {
    const targetId = studioPetId;
    if (targetId === BUILTIN_PET_ID) return;
    void deletePetPack(targetId).then(async () => {
      availablePacks = await listPetPacks(UI_STRINGS[settings.lang].packDefaultName);
      if (settings.activePetId === targetId) {
        settings.activePetId = BUILTIN_PET_ID;
      }
      settings.extraPets = settings.extraPets.map((ep) =>
        ep.petPackId === targetId ? { ...ep, petPackId: BUILTIN_PET_ID } : ep,
      );
      studioPetId = settings.activePetId;
      studioPackAssets = await loadPetPackAssets(studioPetId, settings);
      activePackAssets =
        studioPetId === settings.activePetId
          ? studioPackAssets
          : await loadPetPackAssets(settings.activePetId, settings);
      syncPromptDescForPack(studioPetId);
      emitPetPackUpdated(BUILTIN_PET_ID);
      persistAndSync();
    });
  });

  btnCopyActionPrompt.addEventListener('click', () => {
    const def = STUDIO_ACTION_BY_ID.get(studioSelectedAction) ?? STUDIO_ACTIONS[0];
    const prompt = buildActionAiPrompt(def, inpPetPromptDesc.value);
    void copyTextToClipboard(prompt).then((ok) => {
      if (!ok) return;
      btnCopyActionPrompt.textContent = UI_STRINGS[settings.lang].btnCopiedPrompt;
      btnCopyActionPrompt.classList.add('is-active');
      if (copyFeedbackTimer !== null) {
        window.clearTimeout(copyFeedbackTimer);
      }
      copyFeedbackTimer = window.setTimeout(() => {
        copyFeedbackTimer = null;
        btnCopyActionPrompt.classList.remove('is-active');
        btnCopyActionPrompt.textContent = UI_STRINGS[settings.lang].btnCopyPrompt;
      }, 1500);
    });
  });

  btnSliceActionSheet.addEventListener('click', () => {
    customPackError.hidden = true;
    studioSliceFeedback.hidden = true;
    customSheetFileInput.click();
  });

  customSheetFileInput.addEventListener('change', () => {
    const file = customSheetFileInput.files?.[0];
    customSheetFileInput.value = '';
    if (!file) return;

    const def = STUDIO_ACTION_BY_ID.get(studioSelectedAction) ?? STUDIO_ACTIONS[0];
    const cols = def.frames.length;
    const rows = 1;

    void sliceAndCleanSpriteSheet(file, cols, rows, {
      centered: def.id === 'roll',
    })
      .then(async (slicedUrls) => {
        const nextSprites = { ...studioPackAssets.sprites };
        const nextSettingsSprites =
          studioPetId === BUILTIN_PET_ID ? { ...settings.customSprites } : null;

        for (let i = 0; i < def.frames.length && i < slicedUrls.length; i++) {
          const key = def.frames[i].key;
          const url = slicedUrls[i];
          nextSprites[key] = url;
          const { storedInBackend } = await savePetSpriteFile(studioPetId, key, url);
          if (nextSettingsSprites) {
            if (storedInBackend) {
              delete nextSettingsSprites[key];
            } else {
              nextSettingsSprites[key] = url;
            }
          }
        }

        studioPackAssets = { ...studioPackAssets, sprites: nextSprites };
        if (studioPetId === settings.activePetId) {
          activePackAssets = studioPackAssets;
        }
        setPetPackSprites(studioPetId, nextSprites);
        if (nextSettingsSprites) {
          settings.customSprites = clampSettings({
            ...settings,
            customSprites: nextSettingsSprites,
          }).customSprites;
        }
        studioSliceFeedback.textContent = UI_STRINGS[settings.lang].sliceSuccessMsg(
          Math.min(def.frames.length, slicedUrls.length),
        );
        studioSliceFeedback.classList.remove('is-error');
        studioSliceFeedback.hidden = false;
        emitPetPackUpdated(studioPetId);
        persistAndSync();
      })
      .catch(() => {
        studioSliceFeedback.textContent = UI_STRINGS[settings.lang].sliceErrorMsg;
        studioSliceFeedback.classList.add('is-error');
        studioSliceFeedback.hidden = false;
      });
  });

  chkActionSoundEnabled.addEventListener('change', () => {
    const def = STUDIO_ACTION_BY_ID.get(studioSelectedAction);
    if (!def) return;
    const soundKey = def.actionSoundKey ?? def.id;
    settings.actionSoundsEnabled = {
      ...settings.actionSoundsEnabled,
      [soundKey]: chkActionSoundEnabled.checked,
    };
    persistAndSync();
  });

  studioGroupButtons.forEach((b) => {
    b.addEventListener('click', () => {
      const grp = b.dataset.studioGroup as StudioGroup | undefined;
      if (grp) {
        studioGroup = grp;
        customActionAudioError.hidden = true;
        studioSliceFeedback.hidden = true;
        syncUi();
      }
    });
  });

  customSearchInput.addEventListener('input', () => {
    studioSearchQuery = customSearchInput.value;
    customActionAudioError.hidden = true;
    studioSliceFeedback.hidden = true;
    syncUi();
  });

  function stepStudioSelection(delta: -1 | 1): void {
    const list = getFilteredStudioActions();
    if (list.length <= 1) return;
    const idx = list.findIndex((a) => a.id === studioSelectedAction);
    const base = idx >= 0 ? idx : 0;
    const nextIdx = (base + delta + list.length) % list.length;
    studioSelectedAction = list[nextIdx].id;
    customActionAudioError.hidden = true;
    studioSliceFeedback.hidden = true;
    syncUi();
  }

  btnActionPrev.addEventListener('click', () => stepStudioSelection(-1));
  btnActionNext.addEventListener('click', () => stepStudioSelection(1));

  btnCustomStageSound.addEventListener('click', () => {
    const def = STUDIO_ACTION_BY_ID.get(studioSelectedAction);
    if (def?.audioType) playStudioActionAudio(def.audioType);
  });

  btnActionAudioTest.addEventListener('click', () => {
    const def = STUDIO_ACTION_BY_ID.get(studioSelectedAction);
    if (def?.audioType) playStudioActionAudio(def.audioType);
  });

  btnActionAudioChoose.addEventListener('click', () => {
    const def = STUDIO_ACTION_BY_ID.get(studioSelectedAction);
    if (!def?.audioType || def.audioType === 'pant') return;
    customActionAudioError.hidden = true;
    pendingAudioUploadType = def.audioType;
    customActionAudioInput.click();
  });

  customActionAudioInput.addEventListener('change', () => {
    const file = customActionAudioInput.files?.[0];
    const targetType = pendingAudioUploadType;
    customActionAudioInput.value = '';
    pendingAudioUploadType = null;
    if (!file || !targetType) return;

    readAudioFileAsDataUrl(
      file,
      (dataUrl) => {
        customActionAudioError.hidden = true;
        const cleanName = file.name.trim().slice(0, MAX_CUSTOM_SOUND_NAME_LEN) || null;
        void savePetSoundFile(studioPetId, targetType, dataUrl, cleanName).then(
          ({ storedInBackend }) => {
            if (targetType === 'bark') {
              studioPackAssets = {
                ...studioPackAssets,
                barkDataUrl: dataUrl,
                barkName: cleanName,
              };
              if (studioPetId === BUILTIN_PET_ID && !storedInBackend) {
                settings.customSoundDataUrl = dataUrl;
                settings.customSoundName = cleanName;
              }
            } else if (targetType === 'yip') {
              studioPackAssets = { ...studioPackAssets, yipDataUrl: dataUrl };
              if (studioPetId === BUILTIN_PET_ID && !storedInBackend) {
                settings.customYipDataUrl = dataUrl;
              }
            } else {
              studioPackAssets = { ...studioPackAssets, yawnDataUrl: dataUrl };
              if (studioPetId === BUILTIN_PET_ID && !storedInBackend) {
                settings.customYawnDataUrl = dataUrl;
              }
            }
            if (studioPetId === settings.activePetId) {
              activePackAssets = studioPackAssets;
            }
            applyPackAssetsToRuntime(studioPetId, studioPackAssets);
            emitPetPackUpdated(studioPetId);
            persistAndSync();
            playStudioActionAudio(targetType);
          },
        );
      },
      () => {
        customActionAudioError.textContent = UI_STRINGS[settings.lang].customSoundError;
        customActionAudioError.hidden = false;
      },
    );
  });

  btnActionAudioReset.addEventListener('click', () => {
    const def = STUDIO_ACTION_BY_ID.get(studioSelectedAction);
    if (!def?.audioType || def.audioType === 'pant') return;
    const targetType = def.audioType;
    customActionAudioError.hidden = true;
    void savePetSoundFile(studioPetId, targetType, null, null).then(() => {
      if (targetType === 'bark') {
        studioPackAssets = { ...studioPackAssets, barkDataUrl: null, barkName: null };
        if (studioPetId === BUILTIN_PET_ID) {
          settings.customSoundDataUrl = null;
          settings.customSoundName = null;
        }
      } else if (targetType === 'yip') {
        studioPackAssets = { ...studioPackAssets, yipDataUrl: null };
        if (studioPetId === BUILTIN_PET_ID) {
          settings.customYipDataUrl = null;
        }
      } else {
        studioPackAssets = { ...studioPackAssets, yawnDataUrl: null };
        if (studioPetId === BUILTIN_PET_ID) {
          settings.customYawnDataUrl = null;
        }
      }
      if (studioPetId === settings.activePetId) {
        activePackAssets = studioPackAssets;
      }
      applyPackAssetsToRuntime(studioPetId, studioPackAssets);
      emitPetPackUpdated(studioPetId);
      persistAndSync();
    });
  });

  customPoseFileInput.addEventListener('change', () => {
    const file = customPoseFileInput.files?.[0];
    const targetKey = pendingPoseUploadKey;
    customPoseFileInput.value = '';
    pendingPoseUploadKey = null;
    if (!file || !targetKey) return;

    void processUploadedSpriteImage(file)
      .then(async (dataUrl) => {
        customPackError.hidden = true;
        studioSliceFeedback.hidden = true;
        const nextSprites = { ...studioPackAssets.sprites, [targetKey]: dataUrl };
        studioPackAssets = { ...studioPackAssets, sprites: nextSprites };
        if (studioPetId === settings.activePetId) {
          activePackAssets = studioPackAssets;
        }
        setPetPackSprites(studioPetId, nextSprites);
        const { storedInBackend } = await savePetSpriteFile(
          studioPetId,
          targetKey,
          dataUrl,
        );
        if (studioPetId === BUILTIN_PET_ID) {
          const nextSettingsSprites = { ...settings.customSprites };
          if (storedInBackend) {
            delete nextSettingsSprites[targetKey];
          } else {
            nextSettingsSprites[targetKey] = dataUrl;
          }
          settings.customSprites = clampSettings({
            ...settings,
            customSprites: nextSettingsSprites,
          }).customSprites;
        }
        emitPetPackUpdated(studioPetId);
        persistAndSync();
      })
      .catch(() => {
        customPackError.textContent = UI_STRINGS[settings.lang].customImageError;
        customPackError.hidden = false;
      });
  });

  btnOpenPackDir.addEventListener('click', () => {
    customPackError.hidden = true;
    void openPetPackDir(studioPetId);
  });

  btnReloadPack.addEventListener('click', () => {
    customPackError.hidden = true;
    void (async () => {
      availablePacks = await listPetPacks(UI_STRINGS[settings.lang].packDefaultName);
      studioPackAssets = await loadPetPackAssets(studioPetId, settings);
      if (studioPetId === settings.activePetId) {
        activePackAssets = studioPackAssets;
      }
      syncPromptDescForPack(studioPetId);
      emitPetPackUpdated(studioPetId);
      studioSliceFeedback.textContent = UI_STRINGS[settings.lang].studioReloadSuccess;
      studioSliceFeedback.classList.remove('is-error');
      studioSliceFeedback.hidden = false;
      syncUi();
    })();
  });

  function triggerBlobDownload(blob: Blob, filename: string): void {
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  btnExportPack.addEventListener('click', () => {
    customPackError.hidden = true;
    void (async () => {
      const safeStem = makeSafeExportFileStem(studioPetId);
      const bytes = await exportPetPackBytes(studioPetId);
      if (bytes && bytes.length > 0) {
        const copy = new Uint8Array(bytes.length);
        copy.set(bytes);
        triggerBlobDownload(
          new Blob([copy.buffer], { type: 'application/octet-stream' }),
          `${safeStem}.petpack`,
        );
        return;
      }

      // Plain browser fallback -> legacy .json pack
      const pack: CustomPetPack = {
        version: 1,
        sprites: studioPackAssets.sprites,
        barkDataUrl: studioPackAssets.barkDataUrl,
        barkName: studioPackAssets.barkName,
        yipDataUrl: studioPackAssets.yipDataUrl,
        yawnDataUrl: studioPackAssets.yawnDataUrl,
      };
      triggerBlobDownload(
        new Blob([JSON.stringify(pack, null, 2)], { type: 'application/json' }),
        `${safeStem}.json`,
      );
    })();
  });

  btnImportPack.addEventListener('click', () => {
    customPackError.hidden = true;
    customPackInput.click();
  });

  customPackInput.addEventListener('change', () => {
    const file = customPackInput.files?.[0];
    customPackInput.value = '';
    if (!file) return;

    const maxPackBytes = 25 * 1024 * 1024;
    if (file.size > maxPackBytes) {
      customPackError.textContent = UI_STRINGS[settings.lang].customPackError;
      customPackError.hidden = false;
      return;
    }

    void file
      .arrayBuffer()
      .then(async (buffer) => {
        const bytes = new Uint8Array(buffer);
        const isZipBinary = bytes.length >= 2 && bytes[0] === 0x50 && bytes[1] === 0x4b;

        if (isZipBinary) {
          if (!isTauri()) {
            customPackError.textContent = UI_STRINGS[settings.lang].studioImportBrowserError;
            customPackError.hidden = false;
            return;
          }
          const imported = await importPetPackBytes(bytes);
          availablePacks = await listPetPacks(UI_STRINGS[settings.lang].packDefaultName);
          studioPetId = imported.id;
          syncPromptDescForPack(imported.id);
          studioPackAssets = await loadPetPackAssets(imported.id, settings);
          if (studioPetId === settings.activePetId) {
            activePackAssets = studioPackAssets;
          }
          customPackError.hidden = true;
          emitPetPackUpdated(imported.id);
          persistAndSync();
          return;
        }

        // Legacy JSON importer
        const rawText = new TextDecoder().decode(bytes);
        const parsed = JSON.parse(rawText) as Record<string, unknown>;
        if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
          throw new Error('Invalid JSON pack');
        }
        const rawSprites =
          parsed.sprites && typeof parsed.sprites === 'object' && !Array.isArray(parsed.sprites)
            ? (parsed.sprites as Record<string, string>)
            : (parsed as Record<string, string>);
        const nextBark =
          'barkDataUrl' in parsed
            ? (parsed.barkDataUrl as string | null)
            : studioPackAssets.barkDataUrl;
        const nextBarkName =
          'barkName' in parsed
            ? (parsed.barkName as string | null)
            : studioPackAssets.barkName;
        const nextYip =
          'yipDataUrl' in parsed
            ? (parsed.yipDataUrl as string | null)
            : studioPackAssets.yipDataUrl;
        const nextYawn =
          'yawnDataUrl' in parsed
            ? (parsed.yawnDataUrl as string | null)
            : studioPackAssets.yawnDataUrl;

        const cleaned = clampSettings({
          ...settings,
          customSprites: rawSprites,
          customSoundDataUrl: nextBark,
          customSoundName: nextBarkName,
          customYipDataUrl: nextYip,
          customYawnDataUrl: nextYawn,
        });

        const hasAnyInput =
          Object.keys(cleaned.customSprites).length > 0 ||
          cleaned.customSoundDataUrl !== null ||
          cleaned.customYipDataUrl !== null ||
          cleaned.customYawnDataUrl !== null;
        if (!hasAnyInput && Object.keys(rawSprites).length > 0) {
          throw new Error('No valid entries');
        }

        customPackError.hidden = true;
        const nextSettingsSprites: Record<string, string> = {};
        for (const [key, dataUrl] of Object.entries(cleaned.customSprites)) {
          const { storedInBackend } = await savePetSpriteFile(
            studioPetId,
            key,
            dataUrl,
          );
          if (!storedInBackend) {
            nextSettingsSprites[key] = dataUrl;
          }
        }
        const barkRes = await savePetSoundFile(
          studioPetId,
          'bark',
          cleaned.customSoundDataUrl,
          cleaned.customSoundName,
        );
        const yipRes = await savePetSoundFile(
          studioPetId,
          'yip',
          cleaned.customYipDataUrl,
          null,
        );
        const yawnRes = await savePetSoundFile(
          studioPetId,
          'yawn',
          cleaned.customYawnDataUrl,
          null,
        );

        studioPackAssets = {
          sprites: cleaned.customSprites,
          barkDataUrl: cleaned.customSoundDataUrl,
          barkName: cleaned.customSoundName,
          yipDataUrl: cleaned.customYipDataUrl,
          yawnDataUrl: cleaned.customYawnDataUrl,
        };
        if (studioPetId === settings.activePetId) {
          activePackAssets = studioPackAssets;
        }
        applyPackAssetsToRuntime(studioPetId, studioPackAssets);

        if (studioPetId === BUILTIN_PET_ID) {
          settings.customSprites = nextSettingsSprites;
          settings.customSoundDataUrl = barkRes.storedInBackend
            ? null
            : cleaned.customSoundDataUrl;
          settings.customSoundName = barkRes.storedInBackend
            ? null
            : cleaned.customSoundName;
          settings.customYipDataUrl = yipRes.storedInBackend
            ? null
            : cleaned.customYipDataUrl;
          settings.customYawnDataUrl = yawnRes.storedInBackend
            ? null
            : cleaned.customYawnDataUrl;
        }
        emitPetPackUpdated(studioPetId);
        persistAndSync();
      })
      .catch(() => {
        customPackError.textContent = UI_STRINGS[settings.lang].customPackError;
        customPackError.hidden = false;
      });
  });

  btnResetAllCustom.addEventListener('click', () => {
    customPackError.hidden = true;
    customActionAudioError.hidden = true;
    studioSliceFeedback.hidden = true;
    void resetPetPackOverrides(studioPetId).then(() => {
      studioPackAssets = {
        sprites: {},
        barkDataUrl: null,
        barkName: null,
        yipDataUrl: null,
        yawnDataUrl: null,
      };
      if (studioPetId === settings.activePetId) {
        activePackAssets = studioPackAssets;
      }
      applyPackAssetsToRuntime(studioPetId, studioPackAssets);
      if (studioPetId === BUILTIN_PET_ID) {
        settings.customSprites = {};
        settings.customSoundDataUrl = null;
        settings.customSoundName = null;
        settings.customYipDataUrl = null;
        settings.customYawnDataUrl = null;
      }
      emitPetPackUpdated(studioPetId);
      persistAndSync();
    });
  });

  window.addEventListener('resize', () => {
    if (activeTab === 'settings') {
      const w = previewArena.clientWidth || 380;
      const h = previewArena.clientHeight || 380;
      engine.resize(w, h);
      for (const slot of previewExtraPool) {
        slot.engine.resize(w, h);
        slot.lastRenderTs = 0;
      }
      syncMockWindowPlatform(false);
    }
  });

  syncUi();

  let lastTs = performance.now();
  let studioElapsedMs = 0;
  let lastStatusText = '';

  function tickSettingsWindow(now: number): void {
    const dtMs = Math.min(60, Math.max(1, now - lastTs));
    lastTs = now;

    if (activeTab === 'settings') {
      const t = UI_STRINGS[settings.lang];
      if (settings.cursorMode === 'normal') {
        for (const slot of previewExtraPool) {
          slot.canvas.hidden = true;
        }
        const fxCtx = prepareHiDpiCanvas(previewFx, engine.boxW, engine.boxH);
        fxCtx.clearRect(0, 0, engine.boxW, engine.boxH);
        if (lastStatusText !== t.modeNormal) {
          lastStatusText = t.modeNormal;
          previewStatus.textContent = t.modeNormal;
        }
      } else {
        const previewCfg = getPreviewSettings(settings);
        const arenaW = previewArena.clientWidth || 380;
        const arenaH = previewArena.clientHeight || 380;
        engine.resize(arenaW, arenaH);
        engine.step(dtMs / 1000, dtMs, now, previewCfg);

        const activeExtras: Array<{
          slot: PreviewExtraSlot;
          cfg: ExtraPetConfig;
          extraPreviewCfg: PomSettings;
        }> = [];
        if (settings.cursorMode === 'illustrated') {
          for (const slot of previewExtraPool) {
            const cfg = settings.extraPets.find((ep) => ep.id === slot.configId);
            if (!cfg) {
              slot.canvas.hidden = true;
              continue;
            }
            slot.canvas.hidden = false;
            const extraPreviewCfg = getPreviewSettings(buildExtraPetSettings(settings, cfg));
            slot.engine.resize(arenaW, arenaH);
            slot.engine.step(dtMs / 1000, dtMs, now, extraPreviewCfg);
            activeExtras.push({ slot, cfg, extraPreviewCfg });
          }

          const wanderParticipants: Array<{ eng: PomEngine; cfg: PomSettings }> = [];
          if (settings.companionMode === 'wander') {
            wanderParticipants.push({ eng: engine, cfg: previewCfg });
          }
          for (const item of activeExtras) {
            if (item.cfg.companionMode === 'wander') {
              wanderParticipants.push({ eng: item.slot.engine, cfg: item.extraPreviewCfg });
            }
          }
          for (let i = 0; i < wanderParticipants.length; i++) {
            for (let j = i + 1; j < wanderParticipants.length; j++) {
              const a = wanderParticipants[i];
              const b = wanderParticipants[j];
              if (a.eng.interactWithPeer(b.eng.petX, b.eng.petY, a.cfg, now)) {
                b.eng.interactWithPeer(a.eng.petX, a.eng.petY, b.cfg, now);
              }
            }
          }
        } else {
          for (const slot of previewExtraPool) {
            slot.canvas.hidden = true;
          }
        }

        const anyExtraActive = activeExtras.some((item) => !item.slot.engine.shouldThrottle4Fps());
        const minInterval = engine.shouldThrottle4Fps() && !anyExtraActive ? 240 : 0;
        if (now - lastPreviewRenderTs >= minInterval) {
          lastPreviewRenderTs = now;
          const fxCtx = prepareHiDpiCanvas(previewFx, engine.boxW, engine.boxH);
          engine.renderFx(fxCtx, previewCfg, () => false);

          previewPet.style.left = `${engine.petX}px`;
          previewPet.style.top = `${engine.petY}px`;
          previewPet.style.width = `${previewCfg.petSize}px`;
          previewPet.style.height = `${previewCfg.petSize}px`;
          previewPet.style.opacity = String(engine.getEffectiveOpacity(previewCfg.opacity));
          const petCtx = prepareHiDpiCanvas(previewPet, previewCfg.petSize);
          engine.renderPet(petCtx, previewCfg, false, settings.activePetId);

          for (const item of activeExtras) {
            const { slot, cfg, extraPreviewCfg } = item;
            slot.engine.renderFx(fxCtx, extraPreviewCfg, () => false, true);
            slot.canvas.style.left = `${slot.engine.petX}px`;
            slot.canvas.style.top = `${slot.engine.petY}px`;
            slot.canvas.style.width = `${extraPreviewCfg.petSize}px`;
            slot.canvas.style.height = `${extraPreviewCfg.petSize}px`;
            slot.canvas.style.opacity = String(
              slot.engine.getEffectiveOpacity(extraPreviewCfg.opacity),
            );
            const extraCtx = prepareHiDpiCanvas(slot.canvas, extraPreviewCfg.petSize);
            slot.engine.renderPet(extraCtx, extraPreviewCfg, false, cfg.petPackId);
          }
        }

        let statusStr = t.actions[engine.action];
        if (engine.isChewingToy) {
          const isBone =
            settings.companionMode === 'wander'
              ? settings.pointerMode !== 'ball'
              : settings.pointerMode === 'bone';
          statusStr = isBone ? t.statusChewing : t.statusPlayingToy;
        }
        if (statusStr !== lastStatusText) {
          lastStatusText = statusStr;
          previewStatus.textContent = statusStr;
        }
      }
    } else if (activeTab === 'custom') {
      // Tab 2: Pet Studio (Unified 2D/3D Stage + 8-Direction Angle Preview)
      studioElapsedMs += dtMs;
      const def = STUDIO_ACTION_BY_ID.get(studioSelectedAction) ?? STUDIO_ACTIONS[0];
      const stageCtx = prepareHiDpiCanvas(customStageCanvas, 136, 136);
      const dirMeta = DIR_BY_ID[studioDir];
      if (studioRenderMode === 'smooth3d') {
        const cyc = ACTION_CYCLE_MS[def.renderAction];
        const pose = sampleBonePose(def.renderAction, (studioElapsedMs % cyc) / cyc);
        renderBonePlusPomeranian(stageCtx, {
          pose,
          config: ENGINE_BONE_CONFIG,
          yawDeg: dirMeta.yawDeg,
          sizePx: 136,
          darkSurface: false,
          showBones: studioShowBones,
          showBubbles: settings.showBubbles,
        });
      } else {
        renderSpritePomeranian(stageCtx, {
          action: def.renderAction,
          direction: studioDir,
          yawRad: (dirMeta.yawDeg * Math.PI) / 180,
          timeMs: studioElapsedMs,
          sizePx: 136,
          darkSurface: false,
          showBubbles: settings.showBubbles,
          poseHint: def.poseHint,
          climbSide: def.climbSide,
          petPackId: studioPetId,
        });
      }
    }

    requestAnimationFrame(tickSettingsWindow);
  }

  requestAnimationFrame(tickSettingsWindow);
}

if (isOverlayMode) {
  void initOverlayMode();
} else {
  void initSettingsWindow();
}
