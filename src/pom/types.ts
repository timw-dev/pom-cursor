export type DirectionId = 'W' | 'NW' | 'N' | 'NE' | 'E' | 'SE' | 'S' | 'SW';

export type PomStyle = 'gradient' | 'minimal';

export interface DirectionMeta {
  id: DirectionId;
  label: string;
  arrow: string;
  /** Facing angle in degrees on screen: 0 = East (right), 90 = South (down/front), 180 = West (left), 270 = North (up/away). */
  yawDeg: number;
}

export const DIRECTIONS: readonly DirectionMeta[] = [
  { id: 'NW', label: 'North-West', arrow: '↖', yawDeg: 225 },
  { id: 'N', label: 'North (Away)', arrow: '↑', yawDeg: 270 },
  { id: 'NE', label: 'North-East', arrow: '↗', yawDeg: 315 },
  { id: 'W', label: 'West (Left)', arrow: '←', yawDeg: 180 },
  { id: 'E', label: 'East (Right)', arrow: '→', yawDeg: 0 },
  { id: 'SW', label: 'South-West', arrow: '↙', yawDeg: 135 },
  { id: 'S', label: 'South (Front)', arrow: '↓', yawDeg: 90 },
  { id: 'SE', label: 'South-East', arrow: '↘', yawDeg: 45 },
] as const;

export const DIRECTION_MAP: Record<DirectionId, DirectionMeta> = {
  NW: DIRECTIONS[0],
  N: DIRECTIONS[1],
  NE: DIRECTIONS[2],
  W: DIRECTIONS[3],
  E: DIRECTIONS[4],
  SW: DIRECTIONS[5],
  S: DIRECTIONS[6],
  SE: DIRECTIONS[7],
};

export interface Vec3 {
  x: number;
  y: number;
  z: number;
}

export interface Vec2 {
  x: number;
  y: number;
}

export interface ProjectedPoint {
  x: number;
  y: number;
  depth: number;
}

export interface LegPose {
  id: 'FL' | 'FR' | 'BL' | 'BR';
  hip: Vec3;
  knee: Vec3;
  paw: Vec3;
  lift: number;
}

export interface EarPose {
  id: 'L' | 'R';
  base: Vec3;
  tip: Vec3;
  width: number;
}

export interface PomPose {
  frameIndex: number;
  totalFrames: number;
  phase: number;
  pelvis: Vec3;
  midBody: Vec3;
  chest: Vec3;
  head: Vec3;
  headPitch: number;
  headRoll: number;
  muzzle: Vec3;
  nose: Vec3;
  tongue: Vec3;
  tongueDrop: number;
  leftEye: Vec3;
  rightEye: Vec3;
  leftBrow: Vec3;
  rightBrow: Vec3;
  leftCheek: Vec3;
  rightCheek: Vec3;
  ears: [EarPose, EarPose];
  tail: [Vec3, Vec3, Vec3, Vec3];
  legs: [LegPose, LegPose, LegPose, LegPose];
  bobOffset: number;
}

export interface ActionClipMeta {
  id: 'walk';
  name: string;
  frameCount: number;
  durationMs: number;
  description: string;
}

export const WALK_CLIP: ActionClipMeta = {
  id: 'walk',
  name: 'Walk',
  frameCount: 16,
  durationMs: 720,
  description: '16-frame diagonal trot gait across 8 compass directions',
};
