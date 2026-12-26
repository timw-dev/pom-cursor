import { getCameraFacing, projectBonePoint } from './boneRig';
import type { BoneRenderOptions } from './boneCelRenderer';
import type {
  ArticulatedLeg,
  EarBone,
  FaceAnchor,
  ProjectedPoint,
  Vec3,
} from './boneTypes';
import { BONE_PALETTES } from './boneTypes';

export interface BonePlusRenderOptions extends BoneRenderOptions {
  showBubbles?: boolean;
}

interface Pt {
  x: number;
  y: number;
}

interface Rgb {
  r: number;
  g: number;
  b: number;
}

interface SdfPlusBuffer {
  res: number;
  canvas: HTMLCanvasElement;
  ctx: CanvasRenderingContext2D;
  img: ImageData;
  u32: Uint32Array;
  dTotal: Float32Array;
  dShade: Float32Array;
  dBody: Float32Array;
  dHead: Float32Array;
  dTail: Float32Array;
  dFar: Float32Array;
  tFar: Float32Array;
  dNear: Float32Array;
  tNear: Float32Array;
}

interface CapSeg {
  ax: number;
  ay: number;
  ra: number;
  dx: number;
  dy: number;
  dr: number;
  invLenSq: number;
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
}

interface FrameCacheEntry {
  key: string;
  canvas: HTMLCanvasElement;
  ctx: CanvasRenderingContext2D;
  pxSize: number;
}

const plusCache = new Map<number, SdfPlusBuffer>();
const MAX_FRAME_CACHE = 24;
const frameCache = new Map<string, FrameCacheEntry>();

function makeCapSeg(
  ax: number,
  ay: number,
  ra: number,
  bx: number,
  by: number,
  rb: number,
  pad: number,
): CapSeg {
  const dx = bx - ax;
  const dy = by - ay;
  const lenSq = dx * dx + dy * dy;
  const rMax = ra > rb ? ra : rb;
  const m = rMax + pad;
  return {
    ax,
    ay,
    ra,
    dx,
    dy,
    dr: rb - ra,
    invLenSq: lenSq > 1e-6 ? 1 / lenSq : 0,
    minX: (ax < bx ? ax : bx) - m,
    minY: (ay < by ? ay : by) - m,
    maxX: (ax > bx ? ax : bx) + m,
    maxY: (ay > by ? ay : by) + m,
  };
}

function evalCapSeg(px: number, py: number, c: CapSeg): number {
  let t = 0;
  if (c.invLenSq > 0) {
    t = ((px - c.ax) * c.dx + (py - c.ay) * c.dy) * c.invLenSq;
    if (t < 0) t = 0;
    else if (t > 1) t = 1;
  }
  const cx = c.ax + c.dx * t;
  const cy = c.ay + c.dy * t;
  const r = c.ra + c.dr * t;
  const ex = px - cx;
  const ey = py - cy;
  return Math.sqrt(ex * ex + ey * ey) - r;
}

function getFrameCacheSlot(key: string, pxSize: number): { hit: FrameCacheEntry | null; target: FrameCacheEntry } {
  const hit = frameCache.get(key);
  if (hit && hit.pxSize === pxSize) {
    // Refresh LRU order
    frameCache.delete(key);
    frameCache.set(key, hit);
    return { hit, target: hit };
  }

  let recycled: FrameCacheEntry | undefined;
  if (frameCache.size >= MAX_FRAME_CACHE) {
    const oldestKey = frameCache.keys().next().value;
    if (oldestKey !== undefined) {
      recycled = frameCache.get(oldestKey);
      frameCache.delete(oldestKey);
    }
  }

  if (recycled) {
    if (recycled.canvas.width !== pxSize || recycled.canvas.height !== pxSize) {
      recycled.canvas.width = pxSize;
      recycled.canvas.height = pxSize;
      recycled.pxSize = pxSize;
    }
    recycled.key = key;
    frameCache.set(key, recycled);
    return { hit: null, target: recycled };
  }

  const canvas = document.createElement('canvas');
  canvas.width = pxSize;
  canvas.height = pxSize;
  const ctx = canvas.getContext('2d')!;
  const entry: FrameCacheEntry = { key, canvas, ctx, pxSize };
  frameCache.set(key, entry);
  return { hit: null, target: entry };
}

function getPlusBuffer(res: number): SdfPlusBuffer {
  const existing = plusCache.get(res);
  if (existing) return existing;
  const canvas = document.createElement('canvas');
  canvas.width = res;
  canvas.height = res;
  const ctx = canvas.getContext('2d')!;
  const img = ctx.createImageData(res, res);
  const u32 = new Uint32Array(img.data.buffer);
  const len = res * res;
  const buf: SdfPlusBuffer = {
    res,
    canvas,
    ctx,
    img,
    u32,
    dTotal: new Float32Array(len),
    dShade: new Float32Array(len),
    dBody: new Float32Array(len),
    dHead: new Float32Array(len),
    dTail: new Float32Array(len),
    dFar: new Float32Array(len),
    tFar: new Float32Array(len),
    dNear: new Float32Array(len),
    tNear: new Float32Array(len),
  };
  plusCache.set(res, buf);
  return buf;
}

function hexToRgb(hex: string): Rgb {
  const clean = hex.replace('#', '');
  const n = parseInt(clean, 16);
  return {
    r: (n >> 16) & 255,
    g: (n >> 8) & 255,
    b: n & 255,
  };
}

function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = clamp((x - edge0) / (edge1 - edge0), 0, 1);
  return t * t * (3 - 2 * t);
}

function mixRgb(a: Rgb, b: Rgb, t: number): Rgb {
  return {
    r: a.r + (b.r - a.r) * t,
    g: a.g + (b.g - a.g) * t,
    b: a.b + (b.b - a.b) * t,
  };
}

function sdSphere(px: number, py: number, cx: number, cy: number, r: number): number {
  const ex = px - cx;
  const ey = py - cy;
  return Math.sqrt(ex * ex + ey * ey) - r;
}

function smin(a: number, b: number, k: number): number {
  if (k <= 0) return a < b ? a : b;
  const h = Math.max(k - Math.abs(a - b), 0) / k;
  return (a < b ? a : b) - h * h * k * 0.25;
}

function drawCircle(ctx: CanvasRenderingContext2D, x: number, y: number, r: number, color: string): void {
  ctx.beginPath();
  ctx.arc(x, y, Math.max(0.5, r), 0, Math.PI * 2);
  ctx.fillStyle = color;
  ctx.fill();
}

function drawEllipse(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  rx: number,
  ry: number,
  rot: number,
  color: string,
): void {
  ctx.beginPath();
  ctx.ellipse(x, y, Math.max(0.5, rx), Math.max(0.5, ry), rot, 0, Math.PI * 2);
  ctx.fillStyle = color;
  ctx.fill();
}

function drawTaperedArc(
  ctx: CanvasRenderingContext2D,
  p0: Pt,
  p1: Pt,
  p2: Pt,
  maxWidth: number,
  color: string,
): void {
  const steps = 10;
  ctx.save();
  ctx.strokeStyle = color;
  ctx.lineCap = 'round';
  let prev = p0;
  for (let i = 1; i <= steps; i++) {
    const t = i / steps;
    const mt = 1 - t;
    const x = mt * mt * p0.x + 2 * mt * t * p1.x + t * t * p2.x;
    const y = mt * mt * p0.y + 2 * mt * t * p1.y + t * t * p2.y;
    const midT = (i - 0.5) / steps;
    const w = Math.max(0.35, Math.sin(midT * Math.PI) * maxWidth);
    ctx.beginPath();
    ctx.moveTo(prev.x, prev.y);
    ctx.lineTo(x, y);
    ctx.lineWidth = w;
    ctx.stroke();
    prev = { x, y };
  }
  ctx.restore();
}

// Option B+ cel-shaded illustration color stops
const INK_RGB: Rgb = { r: 10, g: 10, b: 14 }; // #0A0A0E crisp inner ink lineart
const COAT_DARK_RGB: Rgb = { r: 21, g: 21, b: 27 }; // #15151B velvet shaded coat
const COAT_LIT_RGB: Rgb = { r: 43, g: 43, b: 54 }; // #2B2B36 warm charcoal-slate lit highlight
const BIB_SHADE_RGB: Rgb = { r: 229, g: 206, b: 168 }; // #E5CEA8 lower rim bib
const BIB_LIT_RGB: Rgb = { r: 247, g: 235, b: 213 }; // #F7EBD5 top lit cream bib
const TAN_SHADE_RGB: Rgb = { r: 199, g: 143, b: 82 }; // #C78F52 shaded tan paw
const TAN_LIT_RGB: Rgb = { r: 229, g: 178, b: 117 }; // #E5B275 lit warm tan paw
const TIP_SHADE_RGB: Rgb = { r: 232, g: 214, b: 186 }; // #E8D6BA shaded cream toes
const TIP_LIT_RGB: Rgb = { r: 251, g: 241, b: 224 }; // #FBF1E0 lit cream toes

/**
 * Option B+ — Illustrated Ink Cel-SDF Renderer.
 * Matches Option A's visual footprint (~1.38x larger than Option B), adds crisp inner ink
 * lineart (#0A0A0E) inside the white die-cut outline, 2-tone cel-shading from SDF normal
 * gradients, and subtle fur-tuft wave modulation on tail & chest ruff.
 */
export function renderBonePlusPomeranian(ctx: CanvasRenderingContext2D, opts: BonePlusRenderOptions): void {
  const { pose, config, sizePx, darkSurface = false, showBones = false, showBubbles = false } = opts;
  const yawDeg = opts.yawDeg + (pose.yawOffsetDeg ?? 0);
  const palette = BONE_PALETTES[config.palette];

  // Idle / static frame bitmap cache (sleep @ 4 FPS, sit/idle/lieDown @ 20Hz -> 0.00ms CPU)
  const normYaw = ((yawDeg % 360) + 360) % 360;
  const yawBucket = sizePx <= 80 ? Math.round(normYaw) % 360 : Math.round(normYaw * 2) % 720;
  const phaseBucket =
    pose.action === 'sleep'
      ? Math.round(pose.phase * 11) % 11
      : pose.action === 'sit' || pose.action === 'idle' || pose.action === 'lieDown'
        ? Math.round(pose.phase * 48) % 48
        : Math.round(pose.phase * 60) % 60;
  const dpr = Math.min(typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1, 2);
  const cachePx = Math.max(1, Math.round(sizePx * dpr));
  const bubbleKey = showBubbles && sizePx >= 32 ? (pose.action === 'bark' ? 1 : pose.action === 'sleep' ? 2 : 0) : 0;
  const cacheKey = `${pose.action}|${phaseBucket}|${yawBucket}|${cachePx}|${darkSurface ? 1 : 0}|${showBones ? 1 : 0}|${bubbleKey}|${config.eyeStyle}|${config.mouthStyle}|${config.detailLevel}|${config.tailAccent ? 1 : 0}|${config.showBlush ? 1 : 0}|${config.fluffyRuff ? 1 : 0}|${config.palette}`;

  const { hit, target: cacheSlot } = getFrameCacheSlot(cacheKey, cachePx);
  if (hit) {
    ctx.save();
    ctx.clearRect(0, 0, sizePx, sizePx);
    ctx.drawImage(hit.canvas, 0, 0, sizePx, sizePx);
    ctx.restore();
    return;
  }

  // Render into pooled HiDPI cache bitmap, then blit to destination ctx
  const dstCtx = ctx;
  ctx = cacheSlot.ctx;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

  // Smart resolution scaling: <=72px uses 52..84px, larger stages capped at 168px
  const res =
    sizePx <= 72
      ? Math.min(84, Math.max(52, Math.round(sizePx * 1.15)))
      : Math.min(168, Math.max(88, Math.round(sizePx * 0.78)));
  const buf = getPlusBuffer(res);
  const scaleToCss = sizePx / res;

  // ~1.38x larger hero scale matching Option A's 256px sticker footprint
  const unit = res * 0.39;
  const cx = res * 0.5;
  const cy = res * 0.86;
  const outlineW = Math.max(1.3, res * 0.019);
  const inkW = Math.max(1.1, res * 0.0085);
  const aa = 0.70;

  const toSdf = (p: Vec3): ProjectedPoint => {
    const pr = projectBonePoint(p, yawDeg);
    return {
      x: cx + pr.x * unit,
      y: cy + pr.y * unit,
      zDepth: pr.zDepth,
    };
  };

  const toCss = (p: ProjectedPoint): Pt => ({
    x: p.x * scaleToCss,
    y: p.y * scaleToCss,
  });

  ctx.save();
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  ctx.miterLimit = 2;
  ctx.clearRect(0, 0, sizePx, sizePx);

  // Project core skeleton into SDF coordinates
  const pelvisPt = toSdf(pose.pelvis);
  const midPt = toSdf(pose.midSpine);
  const chestPt = toSdf(pose.chest);
  // Narrower & slightly lower V-shaped chest ruff for tapered Pom mane silhouette
  const ruffPt = toSdf({
    x: pose.chestRuff.x,
    y: pose.chestRuff.y,
    z: pose.chestRuff.z - (pose.action === 'roll' ? 0 : 0.04),
  });
  const vRuffPt = toSdf({
    x: pose.chestRuff.x + 0.07,
    y: pose.chestRuff.y,
    z: pose.chestRuff.z - (pose.action === 'roll' ? 0.04 : 0.16),
  });
  const neckPt = toSdf(pose.neck);
  const headPt = toSdf(pose.head);
  // Narrower/tapered upper forehead crown leading cleanly up into upright ears
  const crownPt = toSdf({
    x: pose.head.x - 0.015,
    y: pose.head.y,
    z: pose.head.z + (pose.action === 'roll' ? 0.04 : 0.105),
  });
  const muzzleBridgePt = toSdf({
    x: pose.head.x + 0.19,
    y: pose.head.y,
    z: pose.head.z - 0.075,
  });
  const muzzlePt = toSdf({
    x: pose.muzzle.x + (pose.action === 'roll' ? 0.01 : 0.045),
    y: pose.muzzle.y,
    z: pose.muzzle.z + (pose.action === 'roll' ? 0 : 0.008),
  });
  const chinBibPt = toSdf(pose.chinBib);

  // Wider plush lower cheek puffs tapering upward to narrower crown & downward to V-ruff
  const cheekLHeadPt = toSdf({
    x: pose.head.x + 0.02,
    y: pose.head.y - 0.21,
    z: pose.head.z - 0.085,
  });
  const cheekRHeadPt = toSdf({
    x: pose.head.x + 0.02,
    y: pose.head.y + 0.21,
    z: pose.head.z - 0.085,
  });
  const ruffLHeadPt = toSdf({
    x: pose.head.x + 0.055,
    y: pose.head.y - 0.16,
    z: pose.head.z - 0.19,
  });
  const ruffRHeadPt = toSdf({
    x: pose.head.x + 0.055,
    y: pose.head.y + 0.16,
    z: pose.head.z - 0.19,
  });

  const rPelvis = unit * 0.365 * pose.squishX;
  const rMid = unit * 0.345 * pose.squishX;
  const rChest = unit * 0.385 * pose.squishX;
  const rRuff = unit * 0.335 * pose.squishX;
  const rVRuff = unit * 0.215 * pose.squishX;
  const rNeck = unit * 0.32;
  const rHead = unit * 0.375 * pose.squishX;
  const rCrown = unit * 0.34 * pose.squishX;
  const rCheekSphere = unit * 0.275;
  const rRuffPuff = unit * 0.22;
  const rMuzzleBridge = unit * 0.175;
  const rMuzzle = unit * 0.135;

  // Lift & separate tail plume ~15% higher/further back from spine (except tucked 'roll')
  const tailVecs = pose.tail.map((pt, i) => {
    if (pose.action === 'roll') return pt;
    const u = i / Math.max(1, pose.tail.length - 1);
    const arcLift = Math.sin(u * Math.PI * 0.85);
    return {
      x: pt.x - 0.045 - 0.075 * Math.sin(u * Math.PI * 0.72),
      y: pt.y,
      z: pt.z + 0.04 + 0.145 * arcLift,
    };
  });
  const tailPts = tailVecs.map(toSdf);
  const tailRadiusProfile = [0.095, 0.145, 0.205, 0.245, 0.265, 0.255, 0.225, 0.185, 0.145, 0.10];
  const tailRadii = tailRadiusProfile.map((r) => r * unit);

  // Ears rooted snugly onto the tapered upper crown
  const earsProj = pose.ears.map((ear: EarBone) => {
    const signY = ear.id === 'L' ? -1 : 1;
    const baseVec =
      pose.action === 'roll'
        ? ear.base
        : { x: ear.base.x - 0.01, y: pose.head.y + signY * 0.205, z: pose.head.z + 0.24 };
    const tipVec =
      pose.action === 'roll'
        ? ear.tip
        : { x: ear.tip.x - 0.01, y: pose.head.y + signY * 0.275, z: ear.tip.z + 0.025 };
    return {
      id: ear.id,
      base: toSdf(baseVec),
      mid: toSdf(ear.mid),
      tip: toSdf(tipVec),
      rBase: unit * 0.142,
      rTip: unit * 0.044,
    };
  });

  const yawRad = (yawDeg * Math.PI) / 180;
  const legsProj = pose.legs.map((leg: ArticulatedLeg) => {
    const rootPt = toSdf(leg.root);
    const kneePt = toSdf(leg.knee);
    const anklePt = toSdf(leg.ankle);
    const toePt = toSdf(leg.toe);
    const sideScore =
      (leg.isLeft ? -1 : 1) * Math.cos(yawRad) +
      (leg.isFront ? 0.45 : -0.45) * Math.sin(yawRad);

    const vdx = toePt.x - rootPt.x;
    const vdy = toePt.y - rootPt.y;
    const vLenSq = Math.max(1, vdx * vdx + vdy * vdy);

    return {
      ...leg,
      rootPt,
      kneePt,
      anklePt,
      toePt,
      vdx,
      vdy,
      vLenSq,
      isFarSide: sideScore < 0,
      liftZ: Math.max(0, leg.toe.z - 0.065),
      rRoot: unit * (leg.isFront ? 0.215 : 0.245),
      rKnee: unit * (leg.isFront ? 0.148 : 0.165),
      rAnkle: unit * (leg.isFront ? 0.102 : 0.105),
      rToe: unit * (leg.isFront ? 0.115 : 0.118),
    };
  });

  const farLegs = legsProj.filter((l) => l.isFarSide);
  const nearLegs = legsProj.filter((l) => !l.isFarSide);

  const headFacing = getCameraFacing(pose.headForward, yawDeg);
  const eyeLPt = toSdf(pose.eyeL.pos);
  const eyeRPt = toSdf(pose.eyeR.pos);
  const browLPt = toSdf(pose.browL.pos);
  const browRPt = toSdf(pose.browR.pos);
  const blushLPt = toSdf(pose.blushL.pos);
  const blushRPt = toSdf(pose.blushR.pos);
  const nosePt = toSdf({
    x: pose.nose.pos.x + (pose.action === 'roll' ? 0.01 : 0.032),
    y: pose.nose.pos.y,
    z: pose.nose.pos.z + (pose.action === 'roll' ? 0 : 0.008),
  });
  const mouthAnchor = toSdf(pose.mouth.pos);

  const browCenterX = (browLPt.x + browRPt.x) * 0.5;
  const browCenterY = (browLPt.y + browRPt.y) * 0.5;
  const fux = browCenterX - mouthAnchor.x;
  const fuy = browCenterY - mouthAnchor.y;
  const fuLen = Math.hypot(fux, fuy);
  const faceDownX = fuLen > 1e-3 ? -fux / fuLen : 0;
  const faceDownY = fuLen > 1e-3 ? -fuy / fuLen : 1;
  const faceRightX = faceDownY;
  const faceRightY = -faceDownX;
  const faceAngle = Math.atan2(faceDownY, faceDownX) - Math.PI / 2;

  // =========================================================================
  // STEP 1: FOOT-AWARE MULTI-LAYER GROUND SHADOW
  // =========================================================================
  {
    const torsoShadow = toCss({
      x: (pelvisPt.x + chestPt.x) * 0.5,
      y: cy + unit * 0.015,
      zDepth: 0,
    });
    const unitCss = unit * scaleToCss;
    const rx = unitCss * (pose.action === 'sit' || pose.action === 'roll' ? 0.56 : 0.68);
    const ry = unitCss * 0.135;

    ctx.save();
    ctx.beginPath();
    ctx.ellipse(torsoShadow.x, torsoShadow.y, rx, ry, 0, 0, Math.PI * 2);
    ctx.fillStyle = darkSurface ? 'rgba(0, 0, 0, 0.30)' : 'rgba(18, 20, 26, 0.075)';
    ctx.fill();

    if (pose.action !== 'roll') {
      for (const leg of legsProj) {
        const toeCss = toCss(leg.toePt);
        const groundYCss = cy * scaleToCss + unitCss * 0.01;
        const liftFactor = clamp(1 - leg.liftZ * 3.8, 0.2, 1);
        const prx = unitCss * 0.112 * liftFactor;
        const pry = unitCss * 0.042 * liftFactor;
        ctx.beginPath();
        ctx.ellipse(toeCss.x, Math.max(toeCss.y, groundYCss - unitCss * 0.04), prx, pry, 0, 0, Math.PI * 2);
        const alpha = (darkSurface ? 0.28 : 0.11) * liftFactor;
        ctx.fillStyle = `rgba(12, 14, 18, ${alpha.toFixed(3)})`;
        ctx.fill();
      }
    }
    ctx.restore();
  }

  // =========================================================================
  // STEP 2A: TIGHT BOUNDING BOX & TWO-PASS SDF EVALUATION
  // =========================================================================
  let minX = res - 1;
  let minY = res - 1;
  let maxX = 0;
  let maxY = 0;
  const expandBox = (x: number, y: number, r: number) => {
    const pad = r + outlineW + aa + unit * 0.025 + 3;
    if (x - pad < minX) minX = x - pad;
    if (y - pad < minY) minY = y - pad;
    if (x + pad > maxX) maxX = x + pad;
    if (y + pad > maxY) maxY = y + pad;
  };

  expandBox(pelvisPt.x, pelvisPt.y, rPelvis);
  expandBox(midPt.x, midPt.y, rMid);
  expandBox(chestPt.x, chestPt.y, rChest);
  expandBox(ruffPt.x, ruffPt.y, rRuff);
  expandBox(vRuffPt.x, vRuffPt.y, rVRuff);
  expandBox(headPt.x, headPt.y, rHead);
  expandBox(crownPt.x, crownPt.y, rCrown);
  expandBox(cheekLHeadPt.x, cheekLHeadPt.y, rCheekSphere);
  expandBox(cheekRHeadPt.x, cheekRHeadPt.y, rCheekSphere);
  expandBox(ruffLHeadPt.x, ruffLHeadPt.y, rRuffPuff);
  expandBox(ruffRHeadPt.x, ruffRHeadPt.y, rRuffPuff);
  expandBox(muzzleBridgePt.x, muzzleBridgePt.y, rMuzzleBridge);
  expandBox(muzzlePt.x, muzzlePt.y, rMuzzle);
  for (let i = 0; i < tailPts.length; i++) expandBox(tailPts[i].x, tailPts[i].y, tailRadii[i]);
  for (const e of earsProj) {
    expandBox(e.base.x, e.base.y, e.rBase);
    expandBox(e.tip.x, e.tip.y, e.rTip + 2);
  }
  for (const l of legsProj) {
    expandBox(l.rootPt.x, l.rootPt.y, l.rRoot);
    expandBox(l.kneePt.x, l.kneePt.y, l.rKnee);
    expandBox(l.anklePt.x, l.anklePt.y, l.rAnkle);
    expandBox(l.toePt.x, l.toePt.y, l.rToe);
  }

  const x0 = Math.max(0, Math.floor(minX));
  const y0 = Math.max(0, Math.floor(minY));
  const x1 = Math.min(res - 1, Math.ceil(maxX));
  const y1 = Math.min(res - 1, Math.ceil(maxY));

  const bibFrontness = smoothstep(-0.35, -0.05, headFacing);
  const eyeMaxDown = Math.max(
    (eyeLPt.x - chinBibPt.x) * faceDownX + (eyeLPt.y - chinBibPt.y) * faceDownY,
    (eyeRPt.x - chinBibPt.x) * faceDownX + (eyeRPt.y - chinBibPt.y) * faceDownY,
  );
  const bibEyeCeilingY = eyeMaxDown + unit * 0.065;

  const kBody = unit * 0.072;
  const kHead = unit * 0.165;
  const kEar = unit * 0.022;
  const kTail = unit * 0.030;
  const kLeg = unit * 0.065;
  const tailBase = tailPts[0];
  const tailCrest = tailPts[4];
  const furWaveAmp = unit * 0.017;
  const segPad = outlineW + aa + kBody + 4;

  // Precompute capsule segments ONCE per frame + group AABBs for fast early-reject
  const capPelvisMid = makeCapSeg(pelvisPt.x, pelvisPt.y, rPelvis, midPt.x, midPt.y, rMid, segPad);
  const capMidChest = makeCapSeg(midPt.x, midPt.y, rMid, chestPt.x, chestPt.y, rChest, segPad);
  const capChestRuff = makeCapSeg(chestPt.x, chestPt.y, rChest, ruffPt.x, ruffPt.y, rRuff, segPad);
  const capRuffV = makeCapSeg(ruffPt.x, ruffPt.y, rRuff * 0.92, vRuffPt.x, vRuffPt.y, rVRuff, segPad);
  const capRuffNeck = makeCapSeg(ruffPt.x, ruffPt.y, rRuff, neckPt.x, neckPt.y, rNeck, segPad);

  const capNeckHead = makeCapSeg(neckPt.x, neckPt.y, rNeck, headPt.x, headPt.y, rHead, segPad);
  const capHeadCrown = makeCapSeg(headPt.x, headPt.y, rHead, crownPt.x, crownPt.y, rCrown, segPad);
  const capMuzzle = makeCapSeg(muzzleBridgePt.x, muzzleBridgePt.y, rMuzzleBridge, muzzlePt.x, muzzlePt.y, rMuzzle, segPad);
  const capEar0 = makeCapSeg(earsProj[0].base.x, earsProj[0].base.y, earsProj[0].rBase, earsProj[0].tip.x, earsProj[0].tip.y, earsProj[0].rTip, segPad);
  const capEar1 = makeCapSeg(earsProj[1].base.x, earsProj[1].base.y, earsProj[1].rBase, earsProj[1].tip.x, earsProj[1].tip.y, earsProj[1].rTip, segPad);

  const tailSegs: CapSeg[] = [];
  let tailMinX = 1e6;
  let tailMinY = 1e6;
  let tailMaxX = -1e6;
  let tailMaxY = -1e6;
  for (let i = 0; i < tailPts.length - 1; i++) {
    const s = makeCapSeg(
      tailPts[i].x,
      tailPts[i].y,
      tailRadii[i],
      tailPts[i + 1].x,
      tailPts[i + 1].y,
      tailRadii[i + 1],
      outlineW + aa + kTail + furWaveAmp + 3,
    );
    tailSegs.push(s);
    if (s.minX < tailMinX) tailMinX = s.minX;
    if (s.minY < tailMinY) tailMinY = s.minY;
    if (s.maxX > tailMaxX) tailMaxX = s.maxX;
    if (s.maxY > tailMaxY) tailMaxY = s.maxY;
  }

  interface LegCapGroup {
    s1: CapSeg;
    s2: CapSeg;
    s3: CapSeg;
    rootX: number;
    rootY: number;
    vdx: number;
    vdy: number;
    vLenSq: number;
  }

  const buildLegGroups = (list: typeof farLegs) => {
    const groups: LegCapGroup[] = [];
    let gMinX = 1e6;
    let gMinY = 1e6;
    let gMaxX = -1e6;
    let gMaxY = -1e6;
    const legPad = outlineW + aa + kLeg + 4;
    for (const l of list) {
      const s1 = makeCapSeg(l.rootPt.x, l.rootPt.y, l.rRoot, l.kneePt.x, l.kneePt.y, l.rKnee, legPad);
      const s2 = makeCapSeg(l.kneePt.x, l.kneePt.y, l.rKnee, l.anklePt.x, l.anklePt.y, l.rAnkle, legPad);
      const s3 = makeCapSeg(l.anklePt.x, l.anklePt.y, l.rAnkle, l.toePt.x, l.toePt.y, l.rToe, legPad);
      for (const s of [s1, s2, s3]) {
        if (s.minX < gMinX) gMinX = s.minX;
        if (s.minY < gMinY) gMinY = s.minY;
        if (s.maxX > gMaxX) gMaxX = s.maxX;
        if (s.maxY > gMaxY) gMaxY = s.maxY;
      }
      groups.push({
        s1,
        s2,
        s3,
        rootX: l.rootPt.x,
        rootY: l.rootPt.y,
        vdx: l.vdx,
        vdy: l.vdy,
        vLenSq: l.vLenSq,
      });
    }
    return { groups, minX: gMinX, minY: gMinY, maxX: gMaxX, maxY: gMaxY };
  };

  const farGroup = buildLegGroups(farLegs);
  const nearGroup = buildLegGroups(nearLegs);

  const bibW = unit * (config.detailLevel === 'minimal' ? 0.19 : 0.215 + 0.075 * Math.abs(Math.sin(yawRad)));
  const bibH = unit * (config.detailLevel === 'minimal' ? 0.15 : 0.205);
  const bibPad = Math.max(bibW, bibH) + unit * 0.16;
  const bibMinX = Math.min(chinBibPt.x, muzzlePt.x) - bibPad;
  const bibMinY = Math.min(chinBibPt.y, muzzlePt.y) - bibPad;
  const bibMaxX = Math.max(chinBibPt.x, muzzlePt.x) + bibPad;
  const bibMaxY = Math.max(chinBibPt.y, muzzlePt.y) + bibPad;

  const { u32, dTotal: dTotalBuf, dShade: dShadeBuf, dBody: dBodyBuf, dHead: dHeadBuf, dTail: dTailBuf, dFar: dFarBuf, tFar: tFarBuf, dNear: dNearBuf, tNear: tNearBuf } = buf;
  u32.fill(0);

  const kHead85 = kHead * 0.85;
  const kHead75 = kHead * 0.75;
  const kBody85 = kBody * 0.85;
  const kLegJoint = unit * 0.032;
  const kMuzzle = unit * 0.052;
  const furModCut = unit * 0.14;
  const ruffModCutY = ruffPt.y - unit * 0.06;

  // Pass 2A: Evaluate SDF fields with precomputed segments & AABB early-rejects
  for (let py = y0; py <= y1; py++) {
    const rowOff = py * res;
    const inTailY = py >= tailMinY && py <= tailMaxY;
    const inFarY = py >= farGroup.minY && py <= farGroup.maxY;
    const inNearY = py >= nearGroup.minY && py <= nearGroup.maxY;
    const ruffMaskY =
      config.fluffyRuff && pose.action !== 'roll' && py > ruffModCutY
        ? smoothstep(ruffModCutY, ruffPt.y + furModCut, py)
        : 0;

    for (let px = x0; px <= x1; px++) {
      let dBody = evalCapSeg(px, py, capPelvisMid);
      dBody = smin(dBody, evalCapSeg(px, py, capMidChest), kBody);
      dBody = smin(dBody, evalCapSeg(px, py, capChestRuff), kBody);
      dBody = smin(dBody, evalCapSeg(px, py, capRuffV), kBody85);
      dBody = smin(dBody, evalCapSeg(px, py, capRuffNeck), kBody);

      let dHead = evalCapSeg(px, py, capNeckHead);
      dHead = smin(dHead, evalCapSeg(px, py, capHeadCrown), kHead75);
      dHead = smin(dHead, sdSphere(px, py, cheekLHeadPt.x, cheekLHeadPt.y, rCheekSphere), kHead);
      dHead = smin(dHead, sdSphere(px, py, cheekRHeadPt.x, cheekRHeadPt.y, rCheekSphere), kHead);
      if (config.fluffyRuff) {
        dHead = smin(dHead, sdSphere(px, py, ruffLHeadPt.x, ruffLHeadPt.y, rRuffPuff), kHead85);
        dHead = smin(dHead, sdSphere(px, py, ruffRHeadPt.x, ruffRHeadPt.y, rRuffPuff), kHead85);
      }
      dHead = smin(dHead, evalCapSeg(px, py, capMuzzle), kMuzzle);
      dHead = smin(dHead, evalCapSeg(px, py, capEar0), kEar);
      dHead = smin(dHead, evalCapSeg(px, py, capEar1), kEar);
      dBody = smin(dBody, dHead, kBody);

      // Smooth 10-joint Tail SDF (with AABB early-reject)
      let dTailRaw = 1e4;
      if (inTailY && px >= tailMinX && px <= tailMaxX) {
        for (let i = 0; i < tailSegs.length; i++) {
          const dt = evalCapSeg(px, py, tailSegs[i]);
          if (dt < dTailRaw) dTailRaw = dt;
        }
      }

      // Subtle organic fur-tuft wave modulation on tail plume & lower chest ruff
      let dBodyMod = dBody;
      let dTailMod = dTailRaw;
      if (config.fluffyRuff && pose.action !== 'roll') {
        if (dTailRaw < furModCut) {
          const thetaT = Math.atan2(py - tailCrest.y, px - tailCrest.x);
          dTailMod -= furWaveAmp * Math.sin(thetaT * 7);
        }
        if (ruffMaskY > 0 && dBody < furModCut) {
          const thetaR = Math.atan2(py - ruffPt.y, px - ruffPt.x);
          dBodyMod -= furWaveAmp * 0.85 * ruffMaskY * Math.sin(thetaR * 7);
        }
      }

      // Far & Near 3-segment Drumstick Legs SDF (with group AABB early-reject)
      let dFarMin = 1e4;
      let tFarBest = 0;
      if (inFarY && px >= farGroup.minX && px <= farGroup.maxX) {
        const gs = farGroup.groups;
        for (let i = 0; i < gs.length; i++) {
          const g = gs[i];
          const dL = smin(
            smin(evalCapSeg(px, py, g.s1), evalCapSeg(px, py, g.s2), kLegJoint),
            evalCapSeg(px, py, g.s3),
            kLegJoint,
          );
          if (dL < dFarMin) {
            dFarMin = dL;
            tFarBest = clamp(((px - g.rootX) * g.vdx + (py - g.rootY) * g.vdy) / g.vLenSq, 0, 1);
          }
        }
      }

      let dNearMin = 1e4;
      let tNearBest = 0;
      if (inNearY && px >= nearGroup.minX && px <= nearGroup.maxX) {
        const gs = nearGroup.groups;
        for (let i = 0; i < gs.length; i++) {
          const g = gs[i];
          const dL = smin(
            smin(evalCapSeg(px, py, g.s1), evalCapSeg(px, py, g.s2), kLegJoint),
            evalCapSeg(px, py, g.s3),
            kLegJoint,
          );
          if (dL < dNearMin) {
            dNearMin = dL;
            tNearBest = clamp(((px - g.rootX) * g.vdx + (py - g.rootY) * g.vdy) / g.vLenSq, 0, 1);
          }
        }
      }

      let dShade = smin(dBody, dTailRaw, kTail);
      dShade = smin(dShade, dNearMin, kLeg);
      dShade = smin(dShade, dFarMin, kLeg);

      let dTotal = smin(dBodyMod, dTailMod, kTail);
      dTotal = smin(dTotal, dNearMin, kLeg);
      dTotal = smin(dTotal, dFarMin, kLeg);

      const idx = rowOff + px;
      dTotalBuf[idx] = dTotal;
      dShadeBuf[idx] = dShade;
      dBodyBuf[idx] = dBodyMod;
      dHeadBuf[idx] = dHead;
      dTailBuf[idx] = dTailMod;
      dFarBuf[idx] = dFarMin;
      tFarBuf[idx] = tFarBest;
      dNearBuf[idx] = dNearMin;
      tNearBuf[idx] = tNearBest;
    }
  }

  // Pass 2B: Compute SDF Normal Cel-Shading (strictly inside coat) + Inner Ink Lineart + White Sticker
  const smokeLitRgb: Rgb = { r: 74, g: 73, b: 85 };
  const smokeShadeRgb = hexToRgb(palette.tailSmoke);
  const rearMode = smoothstep(-0.45, -0.82, headFacing);
  const tailInFrontOfTorso = tailCrest.zDepth > midPt.zDepth - 0.18;
  const inkSolidThreshold = -inkW + aa * 0.45;
  const bibThreshold = 2.0;

  for (let py = y0; py <= y1; py++) {
    const rowOff = py * res;
    const inBibY = bibFrontness > 0.01 && py >= bibMinY && py <= bibMaxY;
    for (let px = x0; px <= x1; px++) {
      const idx = rowOff + px;
      const dTotal = dTotalBuf[idx];
      if (dTotal > outlineW + aa) continue;

      const alphaSticker = clamp(0.5 - (dTotal - outlineW) / aa, 0, 1);
      if (alphaSticker <= 0.005) continue;

      const alphaCoat = clamp(0.5 - dTotal / aa, 0, 1);
      let outR = 255;
      let outG = 255;
      let outB = 255;

      if (alphaCoat > 0.005) {
        // Fast path: outer ink border pixels do not need ∇d finite-difference shading
        if (dTotal >= inkSolidThreshold) {
          outR = 255 + (INK_RGB.r - 255) * alphaCoat;
          outG = 255 + (INK_RGB.g - 255) * alphaCoat;
          outB = 255 + (INK_RGB.b - 255) * alphaCoat;
        } else {
          // Interior coat: compute 2D normal ∇d from dShade field
          const xm = px > x0 ? idx - 1 : idx;
          const xp = px < x1 ? idx + 1 : idx;
          const ym = py > y0 ? idx - res : idx;
          const yp = py < y1 ? idx + res : idx;
          const nx = dShadeBuf[xp] - dShadeBuf[xm];
          const ny = dShadeBuf[yp] - dShadeBuf[ym];
          const nLen = Math.sqrt(nx * nx + ny * ny);
          const centerAtten = rearMode * smoothstep(unit * 0.42, 0, Math.abs(px - cx));
          const rawLx = -0.301 * (1 - 0.90 * centerAtten);
          const rawLy = -0.953;
          const lNorm = Math.sqrt(rawLx * rawLx + rawLy * rawLy);
          const nDotL = nLen > 1e-4 ? (nx * (rawLx / lNorm) + ny * (rawLy / lNorm)) / nLen : 0;
          const celStepLo = 0.10 - 0.04 * centerAtten;
          const celStepHi = 0.24 + 0.04 * centerAtten;
          const celLight = smoothstep(celStepLo, celStepHi, nDotL);

          const dBody = dBodyBuf[idx];
          const dHead = dHeadBuf[idx];
          const dTail = dTailBuf[idx];
          const dFarMin = dFarBuf[idx];
          const tFarBest = tFarBuf[idx];
          const dNearMin = dNearBuf[idx];
          const tNearBest = tNearBuf[idx];

          const baseCoatCol = mixRgb(COAT_DARK_RGB, COAT_LIT_RGB, celLight);
          const tanCol = mixRgb(TAN_SHADE_RGB, TAN_LIT_RGB, celLight);
          const tipCol = mixRgb(TIP_SHADE_RGB, TIP_LIT_RGB, celLight);
          const bibCol = mixRgb(BIB_SHADE_RGB, BIB_LIT_RGB, celLight);
          let col = baseCoatCol;

          // A. Subtle cel-shaded smoky ash accent on upper-outer dark tail plume
          if (config.tailAccent && dTail < 1.5 && (dBody > 0.5 || tailCrest.zDepth > midPt.zDepth)) {
            const dcx = px - tailCrest.x;
            const dcy = py - tailCrest.y;
            const dbx = px - tailBase.x;
            const dby = py - tailBase.y;
            const distCrest = Math.sqrt(dcx * dcx + dcy * dcy);
            const distBase = Math.sqrt(dbx * dbx + dby * dby);
            const smokeMix =
              smoothstep(unit * 0.42, unit * 0.10, distCrest) *
              smoothstep(unit * 0.14, unit * 0.34, distBase) *
              0.72;
            if (smokeMix > 0.01) {
              const smokeCol = mixRgb(smokeShadeRgb, smokeLitRgb, celLight);
              col = mixRgb(col, smokeCol, smokeMix);
            }
          }

          // B. Far-side legs: STRICT occlusion — ONLY shade where dFarMin < 0 && dBody > 0 && dNearMin > 0
          if (dFarMin < 0 && dBody > 0 && dNearMin > 0) {
            const occ = smoothstep(0, 0.75, Math.min(dBody, dNearMin));
            let legCol = baseCoatCol;
            if (config.detailLevel === 'minimal') {
              legCol = mixRgb(baseCoatCol, tanCol, smoothstep(0.50, 0.78, tFarBest));
            } else {
              const toTan = smoothstep(0.46, 0.68, tFarBest);
              const toTip = smoothstep(0.84, 0.97, tFarBest);
              legCol = mixRgb(baseCoatCol, tanCol, toTan);
              legCol = mixRgb(legCol, tipCol, toTip);
            }
            col = mixRgb(col, legCol, occ);
          }

          // C. Near-side legs (seamless linear coat -> tan -> cream blend)
          if (dNearMin < 1.5 && dNearMin < dBody + 2.0) {
            const nearMask = smoothstep(1.8, -0.5, dNearMin - dBody);
            let legCol = baseCoatCol;
            if (config.detailLevel === 'minimal') {
              legCol = mixRgb(baseCoatCol, tanCol, smoothstep(0.50, 0.78, tNearBest));
            } else {
              const toTan = smoothstep(0.46, 0.68, tNearBest);
              const toTip = smoothstep(0.84, 0.97, tNearBest);
              legCol = mixRgb(baseCoatCol, tanCol, toTan);
              legCol = mixRgb(legCol, tipCol, toTip);
            }
            col = mixRgb(col, legCol, nearMask);
          }

          // D. Single compact cel-shaded cream chin/throat bib (AABB early-reject)
          if (inBibY && px >= bibMinX && px <= bibMaxX && dBody < 1.5) {
            const relX = px - chinBibPt.x;
            const relY = py - chinBibPt.y;
            const lx = relX * faceRightX + relY * faceRightY;
            const ly = relX * faceDownX + relY * faceDownY;

            const ux = lx / bibW;
            const uy = ly / bibH;
            const dBib = (Math.sqrt(ux * ux + uy * uy) - 1.0) * Math.min(bibW, bibH);

            let dMuzzleBib = 1e4;
            if (config.detailLevel === 'signature') {
              dMuzzleBib = sdSphere(px, py, muzzlePt.x, muzzlePt.y + faceDownY * unit * 0.025, unit * 0.125);
            }
            const dCombinedBib = smin(dBib, dMuzzleBib, unit * 0.05);

            if (dCombinedBib < bibThreshold) {
              const eyeGuard = smoothstep(bibEyeCeilingY - unit * 0.03, bibEyeCeilingY + unit * 0.05, ly);
              const bibEdge = smoothstep(1.4, -1.0, dCombinedBib);
              const bibMask = bibFrontness * eyeGuard * bibEdge;
              if (bibMask > 0.01) {
                col = mixRgb(col, bibCol, bibMask);
              }
            }
          }

          // Crisp dark ink separation contour (#0A0A0E) along inner plume tail overlap over torso
          if (
            pose.action !== 'roll' &&
            tailInFrontOfTorso &&
            dBody < unit * 0.03 &&
            dHead > 0.8 &&
            dTail > -inkW * 1.25 &&
            dTail < inkW * 0.65
          ) {
            const dbx = px - tailBase.x;
            const dby = py - tailBase.y;
            const distBase = Math.sqrt(dbx * dbx + dby * dby);
            const baseFade = smoothstep(unit * 0.13, unit * 0.24, distBase);
            const bodyOverlapFade = smoothstep(unit * 0.03, -0.5, dBody);
            const tailContour =
              smoothstep(-inkW * 1.25 - aa, -inkW * 0.55, dTail) *
              smoothstep(inkW * 0.65 + aa, 0.0, dTail) *
              baseFade *
              bodyOverlapFade;
            if (tailContour > 0.01) {
              col = mixRgb(col, INK_RGB, tailContour);
            }
          }

          const inkMix = smoothstep(-inkW - aa * 0.7, -inkW + aa * 0.4, dTotal);
          if (inkMix > 0.005) {
            col = mixRgb(col, INK_RGB, inkMix);
          }

          outR = 255 + (col.r - 255) * alphaCoat;
          outG = 255 + (col.g - 255) * alphaCoat;
          outB = 255 + (col.b - 255) * alphaCoat;
        }
      }

      const rByte = outR < 0 ? 0 : outR > 255 ? 255 : outR | 0;
      const gByte = outG < 0 ? 0 : outG > 255 ? 255 : outG | 0;
      const bByte = outB < 0 ? 0 : outB > 255 ? 255 : outB | 0;
      const aByte = (alphaSticker * 255 + 0.5) | 0;
      u32[idx] = (aByte << 24) | (bByte << 16) | (gByte << 8) | rByte;
    }
  }

  buf.ctx.putImageData(buf.img, 0, 0);
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(buf.canvas, 0, 0, sizePx, sizePx);

  // =========================================================================
  // STEP 3: CRISP RETINA VECTOR FACIAL DETAILS & INNER EARS
  // =========================================================================
  const unitCss = unit * scaleToCss;

  // 3A. Inner ear triangles ONLY when front of ears face camera (headFacing > 0.42)
  if (config.detailLevel === 'signature' && headFacing > 0.42) {
    for (const e of earsProj) {
      const b = toCss(e.base);
      const t = toCss(e.tip);
      const dx = t.x - b.x;
      const dy = t.y - b.y;
      const len = Math.max(1, Math.hypot(dx, dy));
      const nx = -dy / len;
      const ny = dx / len;
      const hw = e.rBase * scaleToCss * 0.36;

      const bx = b.x + dx * 0.34;
      const by = b.y + dy * 0.34;
      const tx = b.x + dx * 0.76;
      const ty = b.y + dy * 0.76;

      ctx.beginPath();
      ctx.moveTo(bx + nx * hw, by + ny * hw);
      ctx.quadraticCurveTo(tx + nx * hw * 0.35, ty + ny * hw * 0.35, tx, ty);
      ctx.quadraticCurveTo(tx - nx * hw * 0.35, ty - ny * hw * 0.35, bx - nx * hw, by - ny * hw);
      ctx.closePath();
      ctx.fillStyle = palette.earInner;
      ctx.fill();
    }
  }

  // 3B. Optional subtle coral-pink blushes
  if (config.showBlush && config.detailLevel === 'signature') {
    const drawBlush = (pt: ProjectedPoint, anchor: FaceAnchor) => {
      if (getCameraFacing(anchor.normal, yawDeg) <= 0.14) return;
      const pCss = toCss(pt);
      ctx.save();
      ctx.globalAlpha = 0.62;
      drawEllipse(ctx, pCss.x, pCss.y, unitCss * 0.08, unitCss * 0.052, faceAngle, palette.blush);
      ctx.restore();
    };
    drawBlush(blushLPt, pose.blushL);
    drawBlush(blushRPt, pose.blushR);
  }

  // 3C. Glossy Button Nose + Auto-Close Mouth in Side Profile (with bark/pant overrides)
  const effectiveMouth = pose.mouthOverride ?? config.mouthStyle;
  const mouthVisible = headFacing > -0.22;
  const mouthOpenAllowed = pose.mouthOverride ? headFacing >= 0.22 : headFacing >= 0.38;

  if (mouthVisible) {
    const mScale = clamp(0.74 + headFacing * 0.26, 0.74, 1);
    const mCss = toCss(mouthAnchor);
    const nCss = toCss(nosePt);

    if (mouthOpenAllowed) {
      if (effectiveMouth === 'bark') {
        ctx.save();
        ctx.translate(mCss.x, mCss.y);
        ctx.rotate(faceAngle);
        const bw = unitCss * 0.072 * mScale;
        const bh = unitCss * 0.078 * mScale;
        drawEllipse(ctx, 0, unitCss * 0.018, bw, bh, 0, '#281217');
        drawEllipse(ctx, 0, unitCss * 0.050, bw * 0.70, bh * 0.56, 0, palette.tongue);
        ctx.restore();
      } else if (effectiveMouth === 'full' || effectiveMouth === 'tongue') {
        ctx.save();
        ctx.translate(mCss.x, mCss.y);
        ctx.rotate(faceAngle);

        ctx.beginPath();
        ctx.rect(-unitCss * 0.22, 0, unitCss * 0.44, unitCss * 0.26);
        ctx.clip();

        const tw = unitCss * 0.048 * mScale;
        const th = unitCss * 0.064 * mScale;
        drawEllipse(ctx, 0, unitCss * 0.012, tw * 1.1, th * 0.70, 0, '#281217');
        drawEllipse(ctx, 0, unitCss * 0.036, tw * 0.88, th * 0.84, 0, palette.tongue);
        ctx.restore();
      }

      if (effectiveMouth !== 'tongue' && effectiveMouth !== 'bark') {
        ctx.save();
        ctx.translate(mCss.x, mCss.y);
        ctx.rotate(faceAngle);
        const wHalf = unitCss * (effectiveMouth === 'minimal' ? 0.054 : 0.068) * mScale;
        const wDrop = unitCss * 0.038 * mScale;
        ctx.beginPath();
        ctx.moveTo(-wHalf, -wDrop * 0.14);
        ctx.quadraticCurveTo(-wHalf * 0.5, wDrop, 0, 0);
        ctx.quadraticCurveTo(wHalf * 0.5, wDrop, wHalf, -wDrop * 0.14);
        ctx.lineWidth = Math.max(1.2, sizePx * 0.008);
        ctx.strokeStyle = '#181412';
        ctx.stroke();
        ctx.restore();
      }
    }

    if (effectiveMouth !== 'minimal') {
      const nr = unitCss * 0.062 * mScale;
      ctx.save();
      ctx.translate(nCss.x, nCss.y);
      ctx.rotate(faceAngle);
      drawEllipse(ctx, 0, 0, nr * 1.24, nr * 0.86, 0, '#09090D');
      drawCircle(ctx, -nr * 0.30, -nr * 0.25, nr * 0.28, 'rgba(255,255,255,0.88)');
      ctx.restore();
    }
  }

  // 3D. Compact Eyes & 2 Caramel Eyebrow Beans on Black Eye-Mask
  const eyeLVis = getCameraFacing(pose.eyeL.normal, yawDeg) > 0.08;
  const eyeRVis = getCameraFacing(pose.eyeR.normal, yawDeg) > 0.08;

  const drawEyeAndBrow = (eyeSdf: ProjectedPoint, browSdf: ProjectedPoint, eyeAnchor: FaceAnchor) => {
    const facing = getCameraFacing(eyeAnchor.normal, yawDeg);
    const foreshorten = clamp(0.74 + facing * 0.28, 0.74, 1);
    const eCss = toCss(eyeSdf);
    const bCss = toCss(browSdf);
    const er = unitCss * 0.066 * foreshorten;

    ctx.save();
    ctx.translate(bCss.x, bCss.y);
    ctx.rotate(faceAngle);
    drawEllipse(ctx, 0, 0, unitCss * 0.060 * foreshorten, unitCss * 0.034, 0, palette.tan);
    ctx.restore();

    ctx.save();
    ctx.translate(eCss.x, eCss.y);
    ctx.rotate(faceAngle);

    if (pose.sleepEyes) {
      // Closed curved sleeping eye (∪)
      const sleepR = er * 0.90;
      ctx.beginPath();
      ctx.arc(0, -sleepR * 0.22, sleepR, Math.PI * 0.14, Math.PI * 0.86);
      ctx.lineWidth = Math.max(1.5, sizePx * 0.010);
      ctx.strokeStyle = palette.bib;
      ctx.stroke();
    } else if (config.eyeStyle === 'happy' || pose.blinkAmount > 0.45) {
      const happyR = er * 0.86;
      ctx.beginPath();
      ctx.arc(0, happyR * 0.34, happyR, Math.PI * 1.16, Math.PI * 1.84);
      ctx.lineWidth = Math.max(1.5, sizePx * 0.010);
      ctx.strokeStyle = config.eyeStyle === 'happy' ? '#F3C25A' : palette.bib;
      ctx.stroke();
    } else {
      drawCircle(ctx, 0, er * 0.10, er * 1.06, '#3B2B22');
      drawCircle(ctx, 0, 0, er, '#08080B');
      drawCircle(ctx, -er * 0.28, -er * 0.30, er * 0.34, '#FFFFFF');
    }
    ctx.restore();
  };

  if (eyeLVis) drawEyeAndBrow(eyeLPt, browLPt, pose.eyeL);
  if (eyeRVis) drawEyeAndBrow(eyeRPt, browRPt, pose.eyeR);

  // 3E. Subtle Tapered Grey Layer-Separation Creases (neck->shoulder & near thigh)
  const sideRatio = Math.abs(Math.cos(yawRad));
  if (pose.action !== 'roll' && sideRatio > 0.12) {
    const headCss = toCss(headPt);
    const muzCss = toCss(muzzlePt);
    const bdx = headCss.x - muzCss.x;
    const bdy = headCss.y - muzCss.y;
    const bLen = Math.max(1e-3, Math.hypot(bdx, bdy));
    const backX = bdx / bLen;

    const neckCss = toCss(neckPt);
    const ruffCss = toCss(ruffPt);
    const chestCss = toCss(chestPt);
    const neckStrength = clamp((sideRatio - 0.12) / 0.45, 0, 1);
    drawTaperedArc(
      ctx,
      { x: neckCss.x * 0.4 + ruffCss.x * 0.6 + backX * (unitCss * 0.34), y: neckCss.y + unitCss * 0.04 },
      { x: ruffCss.x * 0.5 + chestCss.x * 0.5 + backX * (unitCss * 0.36), y: chestCss.y - unitCss * 0.05 },
      { x: chestCss.x + backX * (unitCss * 0.22), y: chestCss.y + unitCss * 0.14 },
      1.7 * (sizePx / 340) * neckStrength,
      'rgba(120, 120, 140, 0.48)',
    );

    if (sideRatio > 0.20 && nearLegs.length > 0) {
      const targetLeg = nearLegs.find((l) => !l.isFront) ?? nearLegs[0];
      const lr = toCss(targetLeg.rootPt);
      const lk = toCss(targetLeg.kneePt);
      const thighStart = {
        x: lr.x + (lk.x - lr.x) * 0.15 + backX * (unitCss * 0.14),
        y: lr.y + (lk.y - lr.y) * 0.15,
      };
      const thighEnd = {
        x: lr.x + (lk.x - lr.x) * 0.56 + backX * (unitCss * 0.11),
        y: lr.y + (lk.y - lr.y) * 0.56,
      };
      const thighMid = {
        x: (thighStart.x + thighEnd.x) * 0.5 + backX * (unitCss * 0.045),
        y: (thighStart.y + thighEnd.y) * 0.5 + unitCss * 0.02,
      };
      drawTaperedArc(
        ctx,
        thighStart,
        thighMid,
        thighEnd,
        1.35 * (sizePx / 340),
        'rgba(120, 120, 140, 0.36)',
      );
    }
  }

  // =========================================================================
  // STEP 3F: PROPORTIONAL CLOSE-ANCHORED STATUS BUBBLE (Woof! / Zzz)
  // =========================================================================
  if (showBubbles && sizePx >= 32 && (pose.action === 'bark' || pose.action === 'sleep')) {
    const label = pose.action === 'bark' ? 'Woof!' : 'Zzz';
    const facingDir = Math.cos(yawRad) >= 0 ? 1 : -1;
    const fontSize =
      sizePx <= 80
        ? Math.max(9, Math.min(13, Math.round(sizePx * 0.20)))
        : Math.max(12, Math.round(sizePx * 0.06));
    const headCss = toCss(headPt);
    const offsetX = facingDir * sizePx * (sizePx <= 80 ? 0.22 : 0.16);
    const offsetY = sizePx <= 80 ? -sizePx * 0.28 : -unitCss * 0.44;
    const floatY = Math.sin(pose.phase * Math.PI * 2) * Math.max(1.5, sizePx * 0.012);

    ctx.save();
    ctx.font = `700 ${fontSize}px -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif`;
    const tw = ctx.measureText(label).width;
    const pw = tw + Math.max(7, Math.round(fontSize * 0.8));
    const ph = fontSize + Math.max(5, Math.round(fontSize * 0.5));
    const bx = clamp(headCss.x + offsetX, pw * 0.5 + 3, sizePx - pw * 0.5 - 3);
    const by = clamp(headCss.y + offsetY + floatY, ph * 0.5 + 3, sizePx - ph * 0.5 - 3);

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

  // =========================================================================
  // STEP 4: OPTIONAL 'SHOW BONES' 3D SKELETON OVERLAY
  // =========================================================================
  if (showBones) {
    ctx.save();
    const lw = Math.max(1.3, sizePx * 0.007);
    const jr = Math.max(2.1, sizePx * 0.012);

    const drawBone = (a: Pt, b: Pt, color: string) => {
      ctx.beginPath();
      ctx.moveTo(a.x, a.y);
      ctx.lineTo(b.x, b.y);
      ctx.lineWidth = lw;
      ctx.strokeStyle = color;
      ctx.stroke();
      drawCircle(ctx, a.x, a.y, jr, color);
      drawCircle(ctx, b.x, b.y, jr, color);
    };

    const pCss = toCss(pelvisPt);
    const mCss = toCss(midPt);
    const cCss = toCss(chestPt);
    const rCss = toCss(ruffPt);
    const nCss = toCss(neckPt);
    const hCss = toCss(headPt);
    const muzCss = toCss(muzzlePt);
    const noseCss = toCss(nosePt);

    drawBone(pCss, mCss, '#F59E0B');
    drawBone(mCss, cCss, '#F59E0B');
    drawBone(cCss, rCss, '#F59E0B');
    drawBone(rCss, nCss, '#F59E0B');
    drawBone(nCss, hCss, '#F59E0B');
    drawBone(hCss, muzCss, '#FBBF24');
    drawBone(muzCss, noseCss, '#FBBF24');

    const tailCss = tailPts.map(toCss);
    for (let i = 0; i < tailCss.length - 1; i++) {
      drawBone(tailCss[i], tailCss[i + 1], '#A78BFA');
    }

    for (const e of earsProj) {
      const col = e.id === 'L' ? '#38BDF8' : '#FB7185';
      drawBone(toCss(e.base), toCss(e.mid), col);
      drawBone(toCss(e.mid), toCss(e.tip), col);
    }

    for (const leg of legsProj) {
      const col = leg.isLeft ? '#38BDF8' : '#FB7185';
      drawBone(toCss(leg.rootPt), toCss(leg.kneePt), col);
      drawBone(toCss(leg.kneePt), toCss(leg.anklePt), col);
      drawBone(toCss(leg.anklePt), toCss(leg.toePt), col);
    }

    ctx.restore();
  }

  ctx.restore();

  // Blit cached bitmap to destination canvas
  dstCtx.save();
  dstCtx.clearRect(0, 0, sizePx, sizePx);
  dstCtx.drawImage(cacheSlot.canvas, 0, 0, sizePx, sizePx);
  dstCtx.restore();
}
