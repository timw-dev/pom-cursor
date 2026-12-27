import { ACTION_CYCLE_MS } from './boneTypes';
import type { ActionId } from './boneTypes';

export type SpriteAction = ActionId;
export type SpriteDirection = 'n' | 'ne' | 'e' | 'se' | 's' | 'sw' | 'w' | 'nw';
export type SpritePoseHint = 'carried' | 'fall' | 'peek' | 'petHappy' | 'climb' | 'remind';

export interface SpriteRenderOptions {
  action: ActionId;
  direction: SpriteDirection;
  timeMs: number;
  sizePx: number;
  darkSurface?: boolean;
  /** Velocity-adaptive cadence multiplier (default 1.0) */
  speedScale?: number;
  /** Optional explicit continuous phase time (ms) to avoid jumps when speedScale changes */
  animTimeMs?: number;
  /** Roll spin direction (+1 forward, -1 backward) */
  rollDir?: 1 | -1;
  /** Draw Woof! / Zzz bubble on stage-sized previews */
  showBubbles?: boolean;
  /** Whether the pup is currently chewing its toy */
  isChewingToy?: boolean;
  /** Optional continuous yaw in radians for smooth left/right mirroring */
  yawRad?: number;
  /** Phase 4 pose override hint (carried / fall / peek / petHappy) */
  poseHint?: SpritePoseHint;
  /** Vertical window-edge climbing side (-1 left wall, 1 right wall) */
  climbSide?: -1 | 1;
  /** Optional Pet Pack ID for multi-pet / custom pack rendering */
  petPackId?: string;
}

export type SpriteRenderParams = SpriteRenderOptions;

type CanonicalDir = 'n' | 'ne' | 'e' | 'se' | 's';

const CANONICAL_DIRS: readonly CanonicalDir[] = ['n', 'ne', 'e', 'se', 's'];

const DIR_CENTER_DEG: Record<SpriteDirection, number> = {
  e: 0,
  se: 45,
  s: 90,
  sw: 135,
  w: 180,
  nw: 225,
  n: 270,
  ne: 315,
};

const DIR_ORDER: readonly SpriteDirection[] = ['e', 'se', 's', 'sw', 'w', 'nw', 'n', 'ne'];

const CANONICAL_MAP: Record<SpriteDirection, { canon: CanonicalDir; mirror: boolean }> = {
  e: { canon: 'e', mirror: false },
  se: { canon: 'se', mirror: false },
  s: { canon: 's', mirror: false },
  sw: { canon: 'se', mirror: true },
  w: { canon: 'e', mirror: true },
  nw: { canon: 'ne', mirror: true },
  n: { canon: 'n', mirror: false },
  ne: { canon: 'ne', mirror: false },
};

/**
 * Per-angle head-size compensation so Pomeranian head diameter reads consistently
 * across all 8 angles (front/back sprites sit taller vertically than horizontal run).
 */
const DIR_SCALE_COMPENSATION: Record<SpriteDirection, number> = {
  s: 0.86,
  n: 0.86,
  se: 0.94,
  sw: 0.94,
  ne: 0.94,
  nw: 0.94,
  e: 1.0,
  w: 1.0,
};

const PING_PONG_FRAMES = [1, 2, 3, 2] as const;

const BESPOKE_SPRITES = [
  'sleep',
  'stretch',
  'bark',
  'paw_left',
  'paw_right',
  'paw_both',
  'roll',
  'pant',
  'sit_neat',
  'wake_1',
  'wake_2',
] as const;

const DEFAULT_PACK_ID = 'builtin-pom';
const imageCache = new Map<string, HTMLImageElement>();
const petPackSpriteCaches = new Map<string, Map<string, { dataUrl: string; img: HTMLImageElement }>>();
let preloadStarted = false;

const PHASE4_PREVIEW_FALLBACK: Record<string, string> = {
  carried: './sprites/a3/paw_both.png',
  carried_1: './sprites/a3/paw_both.png',
  carried_2: './sprites/a3/paw_both.png',
  carried_3: './sprites/a3/paw_both.png',
  fall: './sprites/a3/stretch.png',
  fall_1: './sprites/a3/stretch.png',
  fall_2: './sprites/a3/stretch.png',
  peek: './sprites/a3/sit_neat.png',
  peek_1: './sprites/a3/sit_neat.png',
  peek_2: './sprites/a3/sit_neat.png',
  pet_happy: './sprites/a3/pant.png',
  pet_happy_1: './sprites/a3/pant.png',
  pet_happy_2: './sprites/a3/pant.png',
  pet_happy_3: './sprites/a3/pant.png',
  climb_1: './sprites/a3/run_e_1.png',
  climb_2: './sprites/a3/run_e_2.png',
  climb_3: './sprites/a3/run_e_3.png',
  remind: './sprites/a3/paw_both.png',
  remind_1: './sprites/a3/paw_both.png',
  remind_2: './sprites/a3/bark.png',
  sleep_2: './sprites/a3/sleep.png',
  bark_2: './sprites/a3/bark.png',
};

function isValidSpriteSrc(url: unknown): url is string {
  return (
    typeof url === 'string' &&
    (url.startsWith('data:image/') ||
      url.startsWith('blob:') ||
      url.startsWith('asset:') ||
      url.startsWith('http://asset.localhost') ||
      url.startsWith('https://asset.localhost'))
  );
}

function getPackCache(petId: string): Map<string, { dataUrl: string; img: HTMLImageElement }> {
  const id = petId.trim() || DEFAULT_PACK_ID;
  let cache = petPackSpriteCaches.get(id);
  if (!cache) {
    cache = new Map();
    petPackSpriteCaches.set(id, cache);
  }
  return cache;
}

export function setPetPackSprites(petId: string, map: Record<string, string>): void {
  const cache = getPackCache(petId);
  const nextKeys = new Set(Object.keys(map));
  for (const existingKey of cache.keys()) {
    if (!nextKeys.has(existingKey)) {
      cache.delete(existingKey);
    }
  }
  for (const [key, dataUrl] of Object.entries(map)) {
    if (!isValidSpriteSrc(dataUrl)) continue;
    const prev = cache.get(key);
    if (prev && prev.dataUrl === dataUrl) continue;
    const img = new Image();
    img.decoding = 'async';
    img.src = dataUrl;
    cache.set(key, { dataUrl, img });
  }
}

export function setCustomSprites(map: Record<string, string>): void {
  setPetPackSprites(DEFAULT_PACK_ID, map);
}

export function getSpritePreviewUrl(key: string, petPackId?: string): string {
  const cache = petPackSpriteCaches.get(petPackId?.trim() || DEFAULT_PACK_ID);
  const custom = cache?.get(key);
  if (custom?.dataUrl) {
    return custom.dataUrl;
  }
  return PHASE4_PREVIEW_FALLBACK[key] ?? `./sprites/a3/${key}.png`;
}

function isCustomSpriteReady(key: string, petPackId?: string): boolean {
  const cache = petPackSpriteCaches.get(petPackId?.trim() || DEFAULT_PACK_ID);
  const custom = cache?.get(key);
  return Boolean(custom && custom.img.complete && custom.img.naturalWidth > 0);
}

function resolveSpriteImage(key: string, petPackId?: string): HTMLImageElement | undefined {
  const cache = petPackSpriteCaches.get(petPackId?.trim() || DEFAULT_PACK_ID);
  const custom = cache?.get(key);
  if (custom && custom.img.complete && custom.img.naturalWidth > 0) {
    return custom.img;
  }
  return imageCache.get(key);
}

function pickPingPongMultiFrame(
  keys: readonly string[],
  timeMs: number,
  cycleMs: number,
  petPackId?: string,
): string | null {
  const ready = keys.filter((k) => isCustomSpriteReady(k, petPackId));
  if (ready.length === 0) return null;
  if (ready.length === 1) return ready[0];
  const sequence =
    ready.length >= 3 ? [ready[0], ready[1], ready[2], ready[1]] : [ready[0], ready[1]];
  const phase = (((timeMs % cycleMs) + cycleMs) % cycleMs) / cycleMs;
  const idx = Math.min(sequence.length - 1, Math.floor(phase * sequence.length));
  return sequence[idx];
}

export function preloadSprites(): void {
  if (preloadStarted) return;
  preloadStarted = true;
  for (const dir of CANONICAL_DIRS) {
    const sitKey = `sit_${dir}`;
    const sitImg = new Image();
    sitImg.decoding = 'async';
    sitImg.src = `./sprites/a3/${sitKey}.png`;
    imageCache.set(sitKey, sitImg);

    for (let f = 1; f <= 3; f++) {
      const runKey = `run_${dir}_${f}`;
      const runImg = new Image();
      runImg.decoding = 'async';
      runImg.src = `./sprites/a3/${runKey}.png`;
      imageCache.set(runKey, runImg);
    }
  }
  for (const name of BESPOKE_SPRITES) {
    const img = new Image();
    img.decoding = 'async';
    img.src = `./sprites/a3/${name}.png`;
    imageCache.set(name, img);
  }
}

function shortestDegDiff(a: number, b: number): number {
  let d = (a - b) % 360;
  if (d > 180) d -= 360;
  if (d < -180) d += 360;
  return d;
}

export function getDirCenterRad(dir: SpriteDirection): number {
  return (DIR_CENTER_DEG[dir] * Math.PI) / 180;
}

/**
 * Maps yaw (radians) to one of 8 compass directions with a +-16 degree hysteresis deadband
 * around sector boundaries so curved turns never flicker between adjacent sprites.
 */
export function resolveDirectionWithHysteresis(
  yawRad: number,
  prevDir: SpriteDirection,
): SpriteDirection {
  const deg = (((yawRad * 180) / Math.PI) % 360 + 360) % 360;
  const prevCenter = DIR_CENTER_DEG[prevDir];
  if (Math.abs(shortestDegDiff(deg, prevCenter)) <= 22.5 + 16.0) {
    return prevDir;
  }
  const idx = Math.round(deg / 45) % 8;
  return DIR_ORDER[idx];
}

export function renderSpritePomeranian(
  ctx: CanvasRenderingContext2D,
  opts: SpriteRenderOptions,
): void {
  preloadSprites();

  const {
    action,
    direction,
    timeMs,
    sizePx,
    darkSurface = false,
    speedScale = 1,
    animTimeMs,
    rollDir = 1,
    showBubbles = false,
    isChewingToy = false,
    yawRad,
    poseHint,
    climbSide,
    petPackId,
  } = opts;

  ctx.save();
  ctx.clearRect(0, 0, sizePx, sizePx);

  const baselineY = sizePx * (115 / 128);
  const tEff = animTimeMs !== undefined ? animTimeMs : timeMs * speedScale;
  const effectiveYawRad = yawRad ?? getDirCenterRad(direction);
  const cosY = Math.cos(effectiveYawRad);

  let activeDir: SpriteDirection = direction;
  let spriteKey = '';
  let mirror = CANONICAL_MAP[activeDir].mirror;
  let bounceY = 0;
  let scaleX = 1;
  let scaleY = 1;
  let tiltRad = 0;
  let rollAngleRad = 0;
  let shadowScale = 1;
  let useCenteredRollPivot = false;
  let applyDirCompensation = false;

  const isChewPose =
    isChewingToy &&
    (action === 'pant' || action === 'sit' || action === 'idle' || action === 'lieDown');

  if (poseHint === 'carried') {
    const cycle = 900;
    const phase = (((timeMs % cycle) + cycle) % cycle) / cycle;
    const multiKey = pickPingPongMultiFrame(
      ['carried_1', 'carried_2', 'carried_3'],
      timeMs,
      780,
      petPackId,
    );
    spriteKey =
      multiKey ?? (isCustomSpriteReady('carried', petPackId) ? 'carried' : 'paw_both');
    mirror = cosY < 0;
    tiltRad = Math.sin(phase * Math.PI * 2) * 0.085;
    bounceY = Math.sin(phase * Math.PI * 4) * 0.015 * sizePx;
    scaleX = 0.86;
    scaleY = 0.86;
    shadowScale = 0.35;
  } else if (poseHint === 'fall') {
    const multiKey = pickPingPongMultiFrame(['fall_1', 'fall_2'], timeMs, 520, petPackId);
    spriteKey = multiKey ?? (isCustomSpriteReady('fall', petPackId) ? 'fall' : 'stretch');
    mirror = cosY < 0;
    tiltRad = (mirror ? -1 : 1) * 0.16 + Math.sin(timeMs * 0.018) * 0.075;
    scaleX = 0.84;
    scaleY = 0.84;
    shadowScale = 0.4;
  } else if (poseHint === 'peek') {
    const cycle = 1800;
    const phase = (((timeMs % cycle) + cycle) % cycle) / cycle;
    const sway = Math.sin(phase * Math.PI * 2);
    const multiKey = pickPingPongMultiFrame(['peek_1', 'peek_2'], timeMs, 1400, petPackId);
    spriteKey = multiKey ?? (isCustomSpriteReady('peek', petPackId) ? 'peek' : 'sit_neat');
    mirror = cosY < 0;
    const uniform = 0.84 * (1 + sway * 0.012);
    scaleX = uniform;
    scaleY = uniform;
    tiltRad = sway * 0.045;
    shadowScale = uniform;
  } else if (poseHint === 'petHappy') {
    const cycle = 480;
    const phase = (((timeMs % cycle) + cycle) % cycle) / cycle;
    const hop = Math.abs(Math.sin(phase * Math.PI * 2));
    const multiKey = pickPingPongMultiFrame(
      ['pet_happy_1', 'pet_happy_2', 'pet_happy_3'],
      timeMs,
      540,
      petPackId,
    );
    spriteKey =
      multiKey ?? (isCustomSpriteReady('pet_happy', petPackId) ? 'pet_happy' : 'pant');
    mirror = cosY > 0.25;
    bounceY = -hop * 0.03 * sizePx;
    const uniform = 0.85 * (1 + hop * 0.016);
    scaleX = uniform;
    scaleY = uniform;
    tiltRad = Math.sin(phase * Math.PI * 4) * 0.04;
    shadowScale = 0.85 * (1 - hop * 0.1);
  } else if (poseHint === 'remind') {
    const cycle = 760;
    const phase = (((timeMs % cycle) + cycle) % cycle) / cycle;
    const hop = Math.max(0, Math.sin(phase * Math.PI * 2));
    const multiKey = pickPingPongMultiFrame(['remind_1', 'remind_2'], timeMs, 640, petPackId);
    spriteKey =
      multiKey ??
      (isCustomSpriteReady('remind', petPackId)
        ? 'remind'
        : action === 'bark'
          ? 'bark'
          : 'paw_both');
    mirror = cosY < 0;
    bounceY = -hop * 0.04 * sizePx;
    const uniform = 0.86 * (1 + hop * 0.016);
    scaleX = uniform;
    scaleY = uniform;
    tiltRad = Math.sin(phase * Math.PI * 2) * 0.04;
    shadowScale = 0.86 * (1 - hop * 0.12);
  } else if (poseHint === 'climb' || climbSide !== undefined) {
    const effSide: -1 | 1 = climbSide ?? (cosY < 0 ? 1 : -1);
    const climbKey = pickPingPongMultiFrame(
      ['climb_1', 'climb_2', 'climb_3'],
      tEff,
      440,
      petPackId,
    );

    if (climbKey) {
      const cycleMs = 440;
      const phase = (((tEff % cycleMs) + cycleMs) % cycleMs) / cycleMs;
      spriteKey = climbKey;
      mirror = effSide === 1;
      const ang = phase * Math.PI * 2;
      bounceY = Math.sin(ang) * 0.018 * sizePx;
      const pulse = 0.88 * (1 + Math.cos(ang * 2) * 0.012);
      scaleX = pulse;
      scaleY = pulse;
      tiltRad = 0;
      shadowScale = 0;
    } else {
      const cycleMs = 381;
      const phase = (((tEff % cycleMs) + cycleMs) % cycleMs) / cycleMs;
      const stepIdx = Math.min(3, Math.floor(phase * 4));
      const frameNum = PING_PONG_FRAMES[stepIdx];
      spriteKey = `run_e_${frameNum}`;
      mirror = effSide === 1;

      const ang = phase * Math.PI * 2;
      bounceY = 0;
      const pulse = 1 + Math.cos(ang * 2) * 0.015;
      scaleX = pulse;
      scaleY = pulse;
      shadowScale = 0;
      const baseTilt = (effSide === -1 ? -1 : 1) * Math.PI * 0.40;
      tiltRad = baseTilt + Math.sin(ang * 2) * 0.055;
    }
  } else if (isChewPose) {
    const cyc = ACTION_CYCLE_MS[action];
    const phase = (((tEff % cyc) + cyc) % cyc) / cyc;
    spriteKey = 'stretch';
    mirror = cosY < 0;
    scaleX = 0.88;
    scaleY = 0.88;
    bounceY = -Math.abs(Math.sin(phase * Math.PI * 4)) * 0.025 * sizePx;
    tiltRad = (mirror ? -1 : 1) * Math.sin(phase * Math.PI * 4) * 0.03;
    shadowScale = 0.88;
  } else if (action === 'run' || action === 'walk') {
    const isWalk = action === 'walk';
    const cycleMs = isWalk ? 727 : 381;
    const phase = (((tEff % cycleMs) + cycleMs) % cycleMs) / cycleMs;
    const stepIdx = Math.min(3, Math.floor(phase * 4));
    const frameNum = PING_PONG_FRAMES[stepIdx];
    const { canon, mirror: dirMirror } = CANONICAL_MAP[activeDir];
    spriteKey = `run_${canon}_${frameNum}`;
    mirror = dirMirror;
    applyDirCompensation = true;

    const ang = phase * Math.PI * 2;
    const hop = Math.abs(Math.sin(ang));
    bounceY = -hop * sizePx * (isWalk ? 0.020 : 0.045);
    // Strict uniform scale (no horizontal flattening)
    const pulse = 1 + Math.cos(ang * 2) * (isWalk ? 0.008 : 0.015);
    scaleX = pulse;
    scaleY = pulse;
    shadowScale = 1 - hop * (isWalk ? 0.10 : 0.22);

    let tiltSign = 0;
    if (activeDir === 'e' || activeDir === 'se' || activeDir === 'ne') tiltSign = 1;
    else if (activeDir === 'w' || activeDir === 'sw' || activeDir === 'nw') tiltSign = -1;
    tiltRad = tiltSign * Math.sin(ang * 2) * ((isWalk ? 1.4 : 2.8) * Math.PI) / 180;
  } else if (action === 'loading' || action === 'spin') {
    const isSpin = action === 'spin';
    const spinCycle = isSpin ? 620 : 1150;
    const spinPhase = (((timeMs % spinCycle) + spinCycle) % spinCycle) / spinCycle;
    const baseIdx = DIR_ORDER.indexOf(direction);
    const spinIdx = (baseIdx + Math.floor(spinPhase * 8)) % 8;
    activeDir = DIR_ORDER[spinIdx];

    const stepCycle = isSpin ? 320 : 420;
    const stepPhase = (((tEff % stepCycle) + stepCycle) % stepCycle) / stepCycle;
    const { canon, mirror: dirMirror } = CANONICAL_MAP[activeDir];
    mirror = dirMirror;
    applyDirCompensation = true;

    const ang = stepPhase * Math.PI * 2;
    const hop = Math.abs(Math.sin(ang));
    bounceY = -hop * sizePx * (isSpin ? 0.045 : 0.025);

    if (isSpin) {
      const stepIdx = Math.min(3, Math.floor(stepPhase * 4));
      const frameNum = PING_PONG_FRAMES[stepIdx];
      spriteKey = `run_${canon}_${frameNum}`;
      const pulse = 1 + Math.cos(ang * 2) * 0.015;
      scaleX = pulse;
      scaleY = pulse;
      shadowScale = 1 - hop * 0.22;
    } else {
      spriteKey = `sit_${canon}`;
      scaleX = 0.80;
      scaleY = 0.80;
      shadowScale = 0.80 * (1 - hop * 0.16);
    }
  } else if (action === 'roll') {
    const rollCycle = ACTION_CYCLE_MS.roll;
    const phase = (((tEff % rollCycle) + rollCycle) % rollCycle) / rollCycle;
    spriteKey = 'roll';
    mirror = false;
    useCenteredRollPivot = true;

    const faceSign = cosY < 0 ? -1 : 1;
    rollAngleRad = phase * Math.PI * 2 * rollDir * faceSign;
    scaleX = 0.78;
    scaleY = 0.78;
    shadowScale = 0.78;
  } else if (action === 'lieDown') {
    const cycle = ACTION_CYCLE_MS.lieDown;
    const phase = (((timeMs % cycle) + cycle) % cycle) / cycle;
    spriteKey = 'stretch';
    mirror = cosY < 0;
    const uniform = 0.88 * (1 + Math.sin(phase * Math.PI * 2) * 0.012);
    scaleX = uniform;
    scaleY = uniform;
    shadowScale = uniform;
  } else if (action === 'sleep') {
    const cycle = ACTION_CYCLE_MS.sleep;
    const phase = (((timeMs % cycle) + cycle) % cycle) / cycle;
    spriteKey = isCustomSpriteReady('sleep_2', petPackId) && phase >= 0.5 ? 'sleep_2' : 'sleep';
    mirror = cosY < 0;
    const uniform = 0.86 * (1 + Math.sin(phase * Math.PI * 2) * 0.014);
    scaleX = uniform;
    scaleY = uniform;
    shadowScale = uniform;
  } else if (action === 'wakeUp') {
    const cycle = ACTION_CYCLE_MS.wakeUp;
    const phase = (((timeMs % cycle) + cycle) % cycle) / cycle;
    mirror = false;
    if (phase < 0.52) {
      spriteKey = 'wake_1';
      const yawnT = phase / 0.52;
      const uniform = 0.86 * (1 + Math.sin(yawnT * Math.PI) * 0.016);
      scaleX = uniform;
      scaleY = uniform;
      shadowScale = uniform;
    } else {
      spriteKey = 'wake_2';
      const wakeT = (phase - 0.52) / 0.48;
      const hop = Math.sin(wakeT * Math.PI);
      bounceY = -hop * sizePx * 0.032;
      const uniform = 0.86 * (1 + hop * 0.014);
      scaleX = uniform;
      scaleY = uniform;
      shadowScale = 0.86 * (1 - hop * 0.08);
    }
  } else if (action === 'stretch') {
    const cycle = ACTION_CYCLE_MS.stretch;
    const phase = (((timeMs % cycle) + cycle) % cycle) / cycle;
    const reach = 0.5 - 0.5 * Math.cos(phase * Math.PI * 2);
    spriteKey = 'paw_both';
    mirror = false;
    bounceY = -reach * 0.035 * sizePx;
    const uniform = 0.88 * (1 + reach * 0.018);
    scaleX = uniform;
    scaleY = uniform;
    shadowScale = 0.88 * (1 - reach * 0.10);
  } else if (action === 'bark') {
    const cycle = ACTION_CYCLE_MS.bark;
    const phase = (((timeMs % cycle) + cycle) % cycle) / cycle;
    const hop = Math.max(0, Math.sin(phase * Math.PI * 2));
    spriteKey = isCustomSpriteReady('bark_2', petPackId) && phase >= 0.48 ? 'bark_2' : 'bark';
    mirror = cosY < 0;
    bounceY = -hop * 0.06 * sizePx;
    scaleX = 0.84;
    scaleY = 0.84;
    shadowScale = 0.84 * (1 - hop * 0.14);
  } else if (action === 'leftPaw') {
    const cycle = ACTION_CYCLE_MS.leftPaw;
    const phase = (((timeMs % cycle) + cycle) % cycle) / cycle;
    spriteKey = 'paw_left';
    mirror = false;
    scaleX = 0.84;
    scaleY = 0.84;
    tiltRad = Math.sin(phase * Math.PI * 4) * 0.055;
    shadowScale = 0.84;
  } else if (action === 'rightPaw') {
    const cycle = ACTION_CYCLE_MS.rightPaw;
    const phase = (((timeMs % cycle) + cycle) % cycle) / cycle;
    spriteKey = 'paw_right';
    mirror = false;
    scaleX = 0.84;
    scaleY = 0.84;
    tiltRad = -Math.sin(phase * Math.PI * 4) * 0.055;
    shadowScale = 0.84;
  } else if (action === 'bothPaws') {
    const cycle = ACTION_CYCLE_MS.bothPaws;
    const phase = (((timeMs % cycle) + cycle) % cycle) / cycle;
    const bob = Math.abs(Math.sin(phase * Math.PI * 2));
    spriteKey = 'sit_neat';
    mirror = false;
    bounceY = -bob * 0.024 * sizePx;
    const uniform = 0.84 * (1 + bob * 0.012);
    scaleX = uniform;
    scaleY = uniform;
    shadowScale = 0.84 * (1 - bob * 0.08);
  } else if (action === 'idle' || action === 'pant') {
    const cycle = action === 'idle' ? ACTION_CYCLE_MS.idle : ACTION_CYCLE_MS.pant * 3;
    const phase = (((timeMs % cycle) + cycle) % cycle) / cycle;
    const breath = 1 + Math.sin(phase * Math.PI * 6) * 0.018;
    spriteKey = 'pant';
    mirror = cosY > 0.25;
    bounceY = -Math.abs(Math.sin(phase * Math.PI * 6)) * 0.010 * sizePx;
    scaleX = 0.84 * breath;
    scaleY = 0.84 * breath;
    shadowScale = 0.84 * breath;
  } else {
    // 'sit'
    const { canon, mirror: dirMirror } = CANONICAL_MAP[activeDir];
    spriteKey = `sit_${canon}`;
    mirror = dirMirror;
    applyDirCompensation = true;
    const sitBase = 0.80;
    const cycle = ACTION_CYCLE_MS.sit;
    const s = 0.5 + 0.5 * Math.sin((((timeMs % cycle) + cycle) % cycle) / cycle * Math.PI * 2);
    const uniform = (1 + 0.015 * s) * sitBase;
    scaleX = uniform;
    scaleY = uniform;
    tiltRad = (s - 0.5) * (1.2 * Math.PI) / 180;
    shadowScale = uniform;
  }

  // Per-angle head-size normalization across N/S/SE/SW/NE/NW/E/W for multi-dir sit/run sprites
  if (applyDirCompensation) {
    const dirComp = DIR_SCALE_COMPENSATION[activeDir];
    scaleX *= dirComp;
    scaleY *= dirComp;
    shadowScale *= dirComp;
  }

  // Soft dynamic elliptical ground shadow under paws
  {
    const rx = sizePx * 0.24 * shadowScale;
    const ry = sizePx * 0.048 * shadowScale;
    ctx.beginPath();
    ctx.ellipse(sizePx * 0.5, baselineY + sizePx * 0.012, rx, ry, 0, 0, Math.PI * 2);
    const alpha = (darkSurface ? 0.42 : 0.14) * shadowScale;
    ctx.fillStyle = `rgba(12, 14, 18, ${alpha.toFixed(3)})`;
    ctx.fill();
  }

  const primaryImg = resolveSpriteImage(spriteKey, petPackId);
  const primaryReady = Boolean(primaryImg && primaryImg.complete && primaryImg.naturalWidth > 0);
  const fallbackMeta = CANONICAL_MAP[activeDir];
  const fallbackImg = !primaryReady ? resolveSpriteImage(`sit_${fallbackMeta.canon}`, petPackId) : undefined;
  const fallbackReady = Boolean(fallbackImg && fallbackImg.complete && fallbackImg.naturalWidth > 0);

  if (primaryReady && primaryImg) {
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';

    if (useCenteredRollPivot) {
      ctx.translate(sizePx * 0.5, sizePx * 0.54);
      ctx.rotate(rollAngleRad);
      ctx.scale(mirror ? -scaleX : scaleX, scaleY);
      ctx.drawImage(primaryImg, -sizePx * 0.5, -sizePx * 0.5, sizePx, sizePx);
    } else {
      ctx.translate(sizePx * 0.5, baselineY + bounceY);
      ctx.rotate(tiltRad);
      ctx.scale(mirror ? -scaleX : scaleX, scaleY);
      ctx.drawImage(primaryImg, -sizePx * 0.5, -baselineY, sizePx, sizePx);
    }
  } else if (fallbackReady && fallbackImg) {
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    const fbScale = 0.80 * DIR_SCALE_COMPENSATION[activeDir];
    ctx.translate(sizePx * 0.5, baselineY + bounceY);
    ctx.scale(fallbackMeta.mirror ? -fbScale : fbScale, fbScale);
    ctx.drawImage(fallbackImg, -sizePx * 0.5, -baselineY, sizePx, sizePx);
  }

  ctx.restore();

  if (showBubbles && sizePx >= 32 && (action === 'bark' || action === 'sleep')) {
    const label = action === 'bark' ? 'Woof!' : 'Zzz';
    const facingDir = activeDir === 'w' || activeDir === 'sw' || activeDir === 'nw' ? -1 : 1;
    const fontSize =
      sizePx <= 80
        ? Math.max(9, Math.min(13, Math.round(sizePx * 0.20)))
        : Math.max(12, Math.round(sizePx * 0.06));
    const offsetX = facingDir * sizePx * (sizePx <= 80 ? 0.22 : 0.16);
    const offsetY = sizePx <= 80 ? -sizePx * 0.44 : -sizePx * 0.28;
    const floatY = Math.sin((((timeMs % 1400) + 1400) % 1400) / 1400 * Math.PI * 2) * Math.max(1.5, sizePx * 0.012);
    ctx.save();
    ctx.font = `700 ${fontSize}px -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif`;
    const tw = ctx.measureText(label).width;
    const pw = tw + Math.max(7, Math.round(fontSize * 0.8));
    const ph = fontSize + Math.max(5, Math.round(fontSize * 0.5));
    const bx = Math.max(pw * 0.5 + 3, Math.min(sizePx - pw * 0.5 - 3, sizePx * 0.5 + offsetX));
    const by = Math.max(ph * 0.5 + 3, Math.min(sizePx - ph * 0.5 - 3, sizePx * 0.5 + offsetY + floatY));
    ctx.fillStyle = '#FFFFFF';
    ctx.strokeStyle = '#18181D';
    ctx.lineWidth = Math.max(1.1, fontSize * 0.12);
    ctx.beginPath();
    ctx.roundRect(bx - pw * 0.5, by - ph * 0.5, pw, ph, ph * 0.5);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#18181D';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(label, bx, by + 0.5);
    ctx.restore();
  }
}

export const renderSpriteDog = renderSpritePomeranian;
