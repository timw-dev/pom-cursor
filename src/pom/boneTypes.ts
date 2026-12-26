export type ActionId =
  | 'idle'
  | 'walk'
  | 'run'
  | 'sit'
  | 'loading'
  | 'lieDown'
  | 'sleep'
  | 'wakeUp'
  | 'leftPaw'
  | 'rightPaw'
  | 'bothPaws'
  | 'spin'
  | 'pant'
  | 'stretch'
  | 'bark'
  | 'roll';

export const ALL_ACTIONS: readonly ActionId[] = [
  'idle',
  'walk',
  'run',
  'sit',
  'loading',
  'lieDown',
  'sleep',
  'wakeUp',
  'leftPaw',
  'rightPaw',
  'bothPaws',
  'spin',
  'pant',
  'stretch',
  'bark',
  'roll',
] as const;

export type BoneEyeStyle = 'dot' | 'happy';
export type BoneMouthStyle = 'full' | 'smile' | 'tongue' | 'minimal';
export type BoneDetailLevel = 'signature' | 'minimal';
export type BonePaletteId = 'inkGold' | 'trueBlackTan' | 'warmEspresso';

export interface BonePomConfig {
  eyeStyle: BoneEyeStyle;
  mouthStyle: BoneMouthStyle;
  detailLevel: BoneDetailLevel;
  tailAccent: boolean;
  showBlush: boolean;
  fluffyRuff: boolean;
  palette: BonePaletteId;
}

export interface BonePalette {
  id: BonePaletteId;
  label: string;
  coat: string;
  crease: string;
  bib: string;
  tan: string;
  pawTip: string;
  tailSmoke: string;
  tongue: string;
  blush: string;
  earInner: string;
}

export const BONE_PALETTES: Record<BonePaletteId, BonePalette> = {
  inkGold: {
    id: 'inkGold',
    label: 'Ink & Gold',
    coat: '#131317',
    crease: '#2E2E36',
    bib: '#F3DFC1',
    tan: '#DDA25B',
    pawTip: '#F6EAD5',
    tailSmoke: '#3D3B44',
    tongue: '#F17994',
    blush: '#F49AA8',
    earInner: '#D99E6E',
  },
  trueBlackTan: {
    id: 'trueBlackTan',
    label: 'True Black & Tan',
    coat: '#15151A',
    crease: '#32313A',
    bib: '#EED5B0',
    tan: '#D69D5E',
    pawTip: '#EFE0C6',
    tailSmoke: '#42404A',
    tongue: '#F27D97',
    blush: '#F29CA8',
    earInner: '#D1996A',
  },
  warmEspresso: {
    id: 'warmEspresso',
    label: 'Warm Espresso',
    coat: '#221C1A',
    crease: '#433935',
    bib: '#F3DFC2',
    tan: '#DFA86C',
    pawTip: '#F5E8D2',
    tailSmoke: '#4E4440',
    tongue: '#F3839B',
    blush: '#F5A0AC',
    earInner: '#DBA274',
  },
};

export interface Vec3 {
  x: number;
  y: number;
  z: number;
}

export interface ProjectedPoint {
  x: number;
  y: number;
  zDepth: number;
}

/** 3-Segment Articulated Leg (4 joints): root -> knee -> ankle -> toe */
export interface ArticulatedLeg {
  id: 'FL' | 'FR' | 'BL' | 'BR';
  isLeft: boolean;
  isFront: boolean;
  root: Vec3;
  knee: Vec3;
  ankle: Vec3;
  toe: Vec3;
}

/** 3-Joint Ear: base -> mid -> tip */
export interface EarBone {
  id: 'L' | 'R';
  base: Vec3;
  mid: Vec3;
  tip: Vec3;
  halfWidth: number;
}

export interface FaceAnchor {
  pos: Vec3;
  normal: Vec3;
}

export interface BonePomPose {
  action: ActionId;
  phase: number;
  rollSpinRad: number;
  blinkAmount: number;
  squishX: number;
  squishZ: number;
  /** Optional closed curved sleeping eyes (U U) */
  sleepEyes?: boolean;
  /** Optional mouth override for pant/bark */
  mouthOverride?: 'full' | 'bark';
  /** Optional relative yaw spin offset (degrees) for loading/spin/sleep */
  yawOffsetDeg?: number;
  pelvis: Vec3;
  midSpine: Vec3;
  chest: Vec3;
  chestRuff: Vec3;
  neck: Vec3;
  head: Vec3;
  muzzle: Vec3;
  chinBib: Vec3;
  headForward: Vec3;
  ears: [EarBone, EarBone];
  /** 10-joint smooth curled plume tail spline */
  tail: Vec3[];
  legs: [ArticulatedLeg, ArticulatedLeg, ArticulatedLeg, ArticulatedLeg];
  eyeL: FaceAnchor;
  eyeR: FaceAnchor;
  browL: FaceAnchor;
  browR: FaceAnchor;
  blushL: FaceAnchor;
  blushR: FaceAnchor;
  nose: FaceAnchor;
  mouth: FaceAnchor;
}

export interface CompassSnap {
  id: string;
  arrow: string;
  yawDeg: number;
  label: string;
}

export const COMPASS_SNAPS: readonly CompassSnap[] = [
  { id: 'NW', arrow: '↖', yawDeg: 225, label: 'North-West' },
  { id: 'N', arrow: '↑', yawDeg: 270, label: 'North (Back)' },
  { id: 'NE', arrow: '↗', yawDeg: 315, label: 'North-East' },
  { id: 'W', arrow: '←', yawDeg: 180, label: 'West (Left)' },
  { id: 'E', arrow: '→', yawDeg: 0, label: 'East (Right)' },
  { id: 'SW', arrow: '↙', yawDeg: 135, label: 'South-West' },
  { id: 'S', arrow: '↓', yawDeg: 90, label: 'South (Front)' },
  { id: 'SE', arrow: '↘', yawDeg: 45, label: 'South-East' },
] as const;

export const ACTION_CYCLE_MS: Record<ActionId, number> = {
  idle: 2600,
  walk: 680,
  run: 368, // ~1.25x faster energetic gallop
  sit: 2400,
  loading: 1150,
  lieDown: 2200,
  sleep: 2850, // ~0.35 Hz gentle breathing
  wakeUp: 900,
  leftPaw: 650,
  rightPaw: 650,
  bothPaws: 720,
  spin: 620,
  pant: 480,
  stretch: 1800,
  bark: 560,
  roll: 640,
};

export function formatBoneRecipe(cfg: BonePomConfig): string {
  const mode = cfg.fluffyRuff ? '3A' : '3B';
  const extras = [
    cfg.tailAccent ? 'tailSmoke' : null,
    cfg.showBlush ? 'blush' : null,
  ]
    .filter(Boolean)
    .join('+');
  return `${mode} · ${cfg.eyeStyle} · ${cfg.mouthStyle} · ${cfg.detailLevel}${extras ? ` (${extras})` : ''} · ${cfg.palette}`;
}
