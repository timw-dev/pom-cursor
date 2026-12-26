import { getCameraFacing, projectBonePoint } from './boneRig';
import type {
  ArticulatedLeg,
  BonePomConfig,
  BonePomPose,
  EarBone,
  FaceAnchor,
  ProjectedPoint,
  Vec3,
} from './boneTypes';
import { BONE_PALETTES } from './boneTypes';

export interface BoneRenderOptions {
  pose: BonePomPose;
  config: BonePomConfig;
  yawDeg: number;
  sizePx: number;
  darkSurface?: boolean;
  showBones?: boolean;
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

interface SdfBuffer {
  res: number;
  canvas: HTMLCanvasElement;
  ctx: CanvasRenderingContext2D;
  img: ImageData;
  u32: Uint32Array;
}

const sdfCache = new Map<number, SdfBuffer>();

function getSdfBuffer(res: number): SdfBuffer {
  const existing = sdfCache.get(res);
  if (existing) return existing;
  const canvas = document.createElement('canvas');
  canvas.width = res;
  canvas.height = res;
  const ctx = canvas.getContext('2d')!;
  const img = ctx.createImageData(res, res);
  const u32 = new Uint32Array(img.data.buffer);
  const buf: SdfBuffer = { res, canvas, ctx, img, u32 };
  sdfCache.set(res, buf);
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

function sdTaperedCapsule(
  px: number,
  py: number,
  ax: number,
  ay: number,
  ra: number,
  bx: number,
  by: number,
  rb: number,
): number {
  const dx = bx - ax;
  const dy = by - ay;
  const lenSq = dx * dx + dy * dy;
  let t = 0;
  if (lenSq > 1e-6) {
    t = ((px - ax) * dx + (py - ay) * dy) / lenSq;
    if (t < 0) t = 0;
    else if (t > 1) t = 1;
  }
  const cx = ax + dx * t;
  const cy = ay + dy * t;
  const r = ra + (rb - ra) * t;
  return Math.hypot(px - cx, py - cy) - r;
}

function sdSphere(px: number, py: number, cx: number, cy: number, r: number): number {
  return Math.hypot(px - cx, py - cy) - r;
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

/**
 * Draws a tapered quadratic Bezier whisper-crease arc (width 0 -> maxW -> 0).
 */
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

export function renderBoneCelPomeranian(ctx: CanvasRenderingContext2D, opts: BoneRenderOptions): void {
  const { pose, config, yawDeg, sizePx, darkSurface = false, showBones = false } = opts;
  const palette = BONE_PALETTES[config.palette];

  // High-resolution offscreen SDF buffer for razor-sharp Retina edges (cached per sizePx tier)
  const res = Math.min(300, Math.max(96, Math.round(sizePx * 0.88)));
  const buf = getSdfBuffer(res);
  const scaleToCss = sizePx / res;
  const unit = res * 0.285;
  const cx = res * 0.5;
  const cy = res * 0.77;
  const outlineW = Math.max(1.4, res * 0.020);
  const aa = 0.72;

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

  // Project core bones into SDF coordinates
  const pelvisPt = toSdf(pose.pelvis);
  const midPt = toSdf(pose.midSpine);
  const chestPt = toSdf(pose.chest);
  const ruffPt = toSdf(pose.chestRuff);
  const neckPt = toSdf(pose.neck);
  const headPt = toSdf(pose.head);
  const muzzlePt = toSdf(pose.muzzle);
  const chinBibPt = toSdf(pose.chinBib);

  // Smooth unified round-chibi head fullness (pulled inward — zero cheek tumors!)
  const cheekLHeadPt = toSdf({
    x: pose.head.x,
    y: pose.head.y - 0.13,
    z: pose.head.z - 0.02,
  });
  const cheekRHeadPt = toSdf({
    x: pose.head.x,
    y: pose.head.y + 0.13,
    z: pose.head.z - 0.02,
  });
  const ruffLHeadPt = toSdf({
    x: pose.head.x + 0.05,
    y: pose.head.y - 0.18,
    z: pose.head.z - 0.14,
  });
  const ruffRHeadPt = toSdf({
    x: pose.head.x + 0.05,
    y: pose.head.y + 0.18,
    z: pose.head.z - 0.14,
  });

  // Plush cobby Pomeranian body fullness + evenly rounded chibi head
  const rPelvis = unit * 0.37 * pose.squishX;
  const rMid = unit * 0.35 * pose.squishX;
  const rChest = unit * 0.40 * pose.squishX;
  const rRuff = unit * 0.40 * pose.squishX;
  const rNeck = unit * 0.34;
  const rHead = unit * 0.43 * pose.squishX;
  const rCheekSphere = unit * 0.41;
  const rRuffPuff = unit * 0.28;
  const rMuzzle = unit * 0.132;

  // Tail 10-joint spline & plump Pomeranian plume radii profile
  const tailPts = pose.tail.map(toSdf);
  const tailRadiusProfile = [0.10, 0.15, 0.21, 0.25, 0.27, 0.26, 0.23, 0.19, 0.15, 0.105];
  const tailRadii = tailRadiusProfile.map((r) => r * unit);

  // Ears: straight single-taper cone with crisp crown protrusion
  const earsProj = pose.ears.map((ear: EarBone) => ({
    id: ear.id,
    base: toSdf(ear.base),
    mid: toSdf(ear.mid),
    tip: toSdf(ear.tip),
    rBase: unit * 0.148,
    rTip: unit * 0.048,
  }));

  // 3-Segment Legs + Drumstick ("Đùi Gà") tapered radii + strict far/near anatomical partition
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

  // Facial anchors in SDF space
  const headFacing = getCameraFacing(pose.headForward, yawDeg);
  const eyeLPt = toSdf(pose.eyeL.pos);
  const eyeRPt = toSdf(pose.eyeR.pos);
  const browLPt = toSdf(pose.browL.pos);
  const browRPt = toSdf(pose.browR.pos);
  const blushLPt = toSdf(pose.blushL.pos);
  const blushRPt = toSdf(pose.blushR.pos);
  const nosePt = toSdf(pose.nose.pos);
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
  // STEP 1: FOOT-AWARE MULTI-LAYER GROUND SHADOW (DRAWN BEFORE SDF COMPOSITE)
  // =========================================================================
  {
    const torsoShadow = toCss({
      x: (pelvisPt.x + chestPt.x) * 0.5,
      y: cy + unit * 0.015,
      zDepth: 0,
    });
    const unitCss = unit * scaleToCss;
    const rx = unitCss * (pose.action === 'sit' || pose.action === 'roll' ? 0.56 : 0.68);
    const ry = unitCss * 0.14;

    ctx.save();
    ctx.beginPath();
    ctx.ellipse(torsoShadow.x, torsoShadow.y, rx, ry, 0, 0, Math.PI * 2);
    ctx.fillStyle = darkSurface ? 'rgba(0, 0, 0, 0.30)' : 'rgba(18, 20, 26, 0.075)';
    ctx.fill();

    // 4 individual paw contact shadows that shrink & fade when paw lifts off floor
    if (pose.action !== 'roll') {
      for (const leg of legsProj) {
        const toeCss = toCss(leg.toePt);
        const groundYCss = cy * scaleToCss + unitCss * 0.01;
        const liftFactor = clamp(1 - leg.liftZ * 3.8, 0.2, 1);
        const prx = unitCss * 0.115 * liftFactor;
        const pry = unitCss * 0.045 * liftFactor;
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
  // STEP 2: BOUNDING BOX & SMOOTH-MIN SDF EVALUATION (Uint32Array)
  // =========================================================================
  let minX = res - 1;
  let minY = res - 1;
  let maxX = 0;
  let maxY = 0;
  const expandBox = (x: number, y: number, r: number) => {
    const pad = r + outlineW + aa + 3;
    if (x - pad < minX) minX = x - pad;
    if (y - pad < minY) minY = y - pad;
    if (x + pad > maxX) maxX = x + pad;
    if (y + pad > maxY) maxY = y + pad;
  };

  expandBox(pelvisPt.x, pelvisPt.y, rPelvis);
  expandBox(midPt.x, midPt.y, rMid);
  expandBox(chestPt.x, chestPt.y, rChest);
  expandBox(headPt.x, headPt.y, rHead);
  expandBox(cheekLHeadPt.x, cheekLHeadPt.y, rCheekSphere);
  expandBox(cheekRHeadPt.x, cheekRHeadPt.y, rCheekSphere);
  expandBox(ruffLHeadPt.x, ruffLHeadPt.y, rRuffPuff);
  expandBox(ruffRHeadPt.x, ruffRHeadPt.y, rRuffPuff);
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

  const coatRgb = hexToRgb(palette.coat);
  const tanRgb = hexToRgb(palette.tan);
  const pawTipRgb = hexToRgb(palette.pawTip);
  const bibRgb = hexToRgb(palette.bib);
  const tailSmokeRgb = hexToRgb(palette.tailSmoke);

  // Constant 100% solid cream bib across East 0° -> South 90° -> West 180° (only fades behind neck!)
  const bibFrontness = smoothstep(-0.35, -0.05, headFacing);
  // Eye-safe vertical boundary in chinBib local space (faceDown axis)
  const eyeMaxDown = Math.max(
    (eyeLPt.x - chinBibPt.x) * faceDownX + (eyeLPt.y - chinBibPt.y) * faceDownY,
    (eyeRPt.x - chinBibPt.x) * faceDownX + (eyeRPt.y - chinBibPt.y) * faceDownY,
  );
  const bibEyeCeilingY = eyeMaxDown + unit * 0.065;

  const kBody = unit * 0.075;
  const kHead = unit * 0.24;
  const kEar = unit * 0.025;
  const kTail = unit * 0.065;
  const kLeg = unit * 0.065;
  const tailBase = tailPts[0];
  const tailCrest = tailPts[4];

  const u32 = buf.u32;
  u32.fill(0);

  for (let py = y0; py <= y1; py++) {
    const rowOff = py * res;
    for (let px = x0; px <= x1; px++) {
      // 1. Body + Unified Smooth Round Head + Cheeks + Muzzle + Ears SDF
      let dBody = sdTaperedCapsule(px, py, pelvisPt.x, pelvisPt.y, rPelvis, midPt.x, midPt.y, rMid);
      dBody = smin(dBody, sdTaperedCapsule(px, py, midPt.x, midPt.y, rMid, chestPt.x, chestPt.y, rChest), kBody);
      dBody = smin(dBody, sdTaperedCapsule(px, py, chestPt.x, chestPt.y, rChest, ruffPt.x, ruffPt.y, rRuff), kBody);
      dBody = smin(dBody, sdTaperedCapsule(px, py, ruffPt.x, ruffPt.y, rRuff, neckPt.x, neckPt.y, rNeck), kBody);

      let dHead = sdTaperedCapsule(px, py, neckPt.x, neckPt.y, rNeck, headPt.x, headPt.y, rHead);
      dHead = smin(dHead, sdSphere(px, py, cheekLHeadPt.x, cheekLHeadPt.y, rCheekSphere), kHead);
      dHead = smin(dHead, sdSphere(px, py, cheekRHeadPt.x, cheekRHeadPt.y, rCheekSphere), kHead);
      if (config.fluffyRuff) {
        dHead = smin(dHead, sdSphere(px, py, ruffLHeadPt.x, ruffLHeadPt.y, rRuffPuff), kHead * 0.85);
        dHead = smin(dHead, sdSphere(px, py, ruffRHeadPt.x, ruffRHeadPt.y, rRuffPuff), kHead * 0.85);
      }
      dBody = smin(dBody, dHead, kBody);

      // Subtle protruding 3D muzzle mound
      dBody = smin(dBody, sdSphere(px, py, muzzlePt.x, muzzlePt.y, rMuzzle), unit * 0.055);

      // Ears (single smooth unbroken cone base -> tip)
      for (let i = 0; i < 2; i++) {
        const e = earsProj[i];
        const dEar = sdTaperedCapsule(px, py, e.base.x, e.base.y, e.rBase, e.tip.x, e.tip.y, e.rTip);
        dBody = smin(dBody, dEar, kEar);
      }

      // 2. Smooth 10-joint Tail Plume SDF
      let dTail = 1e6;
      for (let i = 0; i < tailPts.length - 1; i++) {
        const dt = sdTaperedCapsule(
          px,
          py,
          tailPts[i].x,
          tailPts[i].y,
          tailRadii[i],
          tailPts[i + 1].x,
          tailPts[i + 1].y,
          tailRadii[i + 1],
        );
        if (dt < dTail) dTail = dt;
      }

      // 3. Far & Near 3-segment Drumstick Legs SDF
      let dFarMin = 1e6;
      let tFarBest = 0;
      for (let i = 0; i < farLegs.length; i++) {
        const l = farLegs[i];
        const d1 = sdTaperedCapsule(px, py, l.rootPt.x, l.rootPt.y, l.rRoot, l.kneePt.x, l.kneePt.y, l.rKnee);
        const d2 = sdTaperedCapsule(px, py, l.kneePt.x, l.kneePt.y, l.rKnee, l.anklePt.x, l.anklePt.y, l.rAnkle);
        const d3 = sdTaperedCapsule(px, py, l.anklePt.x, l.anklePt.y, l.rAnkle, l.toePt.x, l.toePt.y, l.rToe);
        const dL = smin(smin(d1, d2, unit * 0.032), d3, unit * 0.032);
        if (dL < dFarMin) {
          dFarMin = dL;
          tFarBest = clamp(((px - l.rootPt.x) * l.vdx + (py - l.rootPt.y) * l.vdy) / l.vLenSq, 0, 1);
        }
      }

      let dNearMin = 1e6;
      let tNearBest = 0;
      for (let i = 0; i < nearLegs.length; i++) {
        const l = nearLegs[i];
        const d1 = sdTaperedCapsule(px, py, l.rootPt.x, l.rootPt.y, l.rRoot, l.kneePt.x, l.kneePt.y, l.rKnee);
        const d2 = sdTaperedCapsule(px, py, l.kneePt.x, l.kneePt.y, l.rKnee, l.anklePt.x, l.anklePt.y, l.rAnkle);
        const d3 = sdTaperedCapsule(px, py, l.anklePt.x, l.anklePt.y, l.rAnkle, l.toePt.x, l.toePt.y, l.rToe);
        const dL = smin(smin(d1, d2, unit * 0.032), d3, unit * 0.032);
        if (dL < dNearMin) {
          dNearMin = dL;
          tNearBest = clamp(((px - l.rootPt.x) * l.vdx + (py - l.rootPt.y) * l.vdy) / l.vLenSq, 0, 1);
        }
      }

      // 4. Unified Total SDF
      let dTotal = smin(dBody, dTail, kTail);
      dTotal = smin(dTotal, dNearMin, kLeg);
      dTotal = smin(dTotal, dFarMin, kLeg);

      if (dTotal > outlineW + aa) continue;

      const alphaSticker = clamp(0.5 - (dTotal - outlineW) / aa, 0, 1);
      if (alphaSticker <= 0.005) continue;

      const alphaCoat = clamp(0.5 - dTotal / aa, 0, 1);
      let outR = 255;
      let outG = 255;
      let outB = 255;

      if (alphaCoat > 0.005) {
        let col = coatRgb;

        // A. Subtle smoky ash accent on upper-outer dark tail plume (Image 3 & 4)
        if (config.tailAccent && dTail < 1.5 && (dBody > 0.5 || tailCrest.zDepth > midPt.zDepth)) {
          const distCrest = Math.hypot(px - tailCrest.x, py - tailCrest.y);
          const distBase = Math.hypot(px - tailBase.x, py - tailBase.y);
          const smokeMix = smoothstep(unit * 0.42, unit * 0.10, distCrest) * smoothstep(unit * 0.14, unit * 0.34, distBase) * 0.72;
          if (smokeMix > 0.01) {
            col = mixRgb(col, tailSmokeRgb, smokeMix);
          }
        }

        // B. Far-side legs (strictly occluded wherever dBody <= 0 => ZERO Z-pop!)
        if (dFarMin < 1.5 && dBody > -0.5) {
          const occ = smoothstep(-0.5, 1.8, dBody);
          let legCol = coatRgb;
          if (config.detailLevel === 'minimal') {
            legCol = mixRgb(coatRgb, tanRgb, smoothstep(0.50, 0.78, tFarBest));
          } else {
            // Keep upper 48% pure black inside fluffy rump/chest even at peak Run extension!
            const toTan = smoothstep(0.46, 0.68, tFarBest);
            const toTip = smoothstep(0.84, 0.97, tFarBest);
            legCol = mixRgb(coatRgb, tanRgb, toTan);
            legCol = mixRgb(legCol, pawTipRgb, toTip);
          }
          col = mixRgb(col, legCol, occ);
        }

        // C. Near-side legs (seamless linear blend from black root into torso!)
        if (dNearMin < 1.5 && dNearMin < dBody + 2.0) {
          const nearMask = smoothstep(1.8, -0.5, dNearMin - dBody);
          let legCol = coatRgb;
          if (config.detailLevel === 'minimal') {
            legCol = mixRgb(coatRgb, tanRgb, smoothstep(0.50, 0.78, tNearBest));
          } else {
            // Keep upper 48% pure black inside fluffy rump/chest even at peak Run extension!
            const toTan = smoothstep(0.46, 0.68, tNearBest);
            const toTip = smoothstep(0.84, 0.97, tNearBest);
            legCol = mixRgb(coatRgb, tanRgb, toTan);
            legCol = mixRgb(legCol, pawTipRgb, toTip);
          }
          col = mixRgb(col, legCol, nearMask);
        }

        // D. Single compact cream-white chin/throat bib (strictly below eyes, NO orange cheek wedge!)
        if (bibFrontness > 0.01 && dBody < 1.5) {
          const relX = px - chinBibPt.x;
          const relY = py - chinBibPt.y;
          const lx = relX * faceRightX + relY * faceRightY;
          const ly = relX * faceDownX + relY * faceDownY;

          // Wider, cleaner horizontal crescent chin/cheek bib in Front 90°, compact under chin in Side 0°
          const bibW = unit * (config.detailLevel === 'minimal' ? 0.21 : 0.235 + 0.08 * Math.abs(Math.sin(yawRad)));
          const bibH = unit * (config.detailLevel === 'minimal' ? 0.15 : 0.195);
          const dBib = (Math.hypot(lx / bibW, ly / bibH) - 1.0) * Math.min(bibW, bibH);

          // Optional small soft lower-muzzle cream bridge in signature mode (below eyes!)
          let dMuzzleBib = 1e6;
          if (config.detailLevel === 'signature') {
            dMuzzleBib = sdSphere(px, py, muzzlePt.x, muzzlePt.y + faceDownY * unit * 0.025, unit * 0.125);
          }
          const dCombinedBib = smin(dBib, dMuzzleBib, unit * 0.05);

          if (dCombinedBib < 2.0) {
            // Eye-Safety Cutout: zero bib anywhere at or above eyeCutY!
            const eyeGuard = smoothstep(bibEyeCeilingY - unit * 0.03, bibEyeCeilingY + unit * 0.05, ly);
            const bibEdge = smoothstep(1.6, -1.2, dCombinedBib);
            const bibMask = bibFrontness * eyeGuard * bibEdge;
            if (bibMask > 0.01) {
              col = mixRgb(col, bibRgb, bibMask);
            }
          }
        }

        outR = 255 + (col.r - 255) * alphaCoat;
        outG = 255 + (col.g - 255) * alphaCoat;
        outB = 255 + (col.b - 255) * alphaCoat;
      }

      const rByte = outR < 0 ? 0 : outR > 255 ? 255 : outR | 0;
      const gByte = outG < 0 ? 0 : outG > 255 ? 255 : outG | 0;
      const bByte = outB < 0 ? 0 : outB > 255 ? 255 : outB | 0;
      const aByte = (alphaSticker * 255 + 0.5) | 0;
      u32[rowOff + px] = (aByte << 24) | (bByte << 16) | (gByte << 8) | rByte;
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

  // 3A. Subtle warm-tan inner ear triangles ONLY when front of ears face camera (hidden in side profile 0°/180°!)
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

      // Anchored tightly inside upper ear cone (never floating on forehead!)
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

  // 3B. Optional subtle coral-pink blushes (safely below eye-mask)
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

  // 3C. Glossy Button Nose + Auto-Close Mouth in Side Profile (Option 1!)
  const mouthVisible = headFacing > -0.22;
  const mouthOpenAllowed = headFacing >= 0.38; // Auto-close mouth at East 0° / West 180°!

  if (mouthVisible) {
    const mScale = clamp(0.74 + headFacing * 0.26, 0.74, 1);
    const mCss = toCss(mouthAnchor);
    const nCss = toCss(nosePt);

    if (mouthOpenAllowed) {
      if (config.mouthStyle === 'full' || config.mouthStyle === 'tongue') {
        ctx.save();
        ctx.translate(mCss.x, mCss.y);
        ctx.rotate(faceAngle);

        // Strictly clipped below upper-lip baseline (y >= 0)
        ctx.beginPath();
        ctx.rect(-unitCss * 0.22, 0, unitCss * 0.44, unitCss * 0.26);
        ctx.clip();

        const tw = unitCss * 0.048 * mScale;
        const th = unitCss * 0.064 * mScale;
        drawEllipse(ctx, 0, unitCss * 0.012, tw * 1.1, th * 0.70, 0, '#281217');
        drawEllipse(ctx, 0, unitCss * 0.036, tw * 0.88, th * 0.84, 0, palette.tongue);
        ctx.restore();
      }

      if (config.mouthStyle !== 'tongue') {
        ctx.save();
        ctx.translate(mCss.x, mCss.y);
        ctx.rotate(faceAngle);
        const wHalf = unitCss * (config.mouthStyle === 'minimal' ? 0.054 : 0.068) * mScale;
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

    // Crisp shiny black button nose on snout tip (always visible in SE, S, East!)
    if (config.mouthStyle !== 'minimal') {
      const nr = unitCss * 0.062 * mScale;
      ctx.save();
      ctx.translate(nCss.x, nCss.y);
      ctx.rotate(faceAngle);
      drawEllipse(ctx, 0, 0, nr * 1.24, nr * 0.86, 0, '#09090D');
      drawCircle(ctx, -nr * 0.30, -nr * 0.25, nr * 0.28, 'rgba(255,255,255,0.88)');
      ctx.restore();
    }
  }

  // 3D. Compact Eyes ('dot' | 'happy') & 2 Caramel Eyebrow Beans (strictly on Black Eye-Mask!)
  const eyeLVis = getCameraFacing(pose.eyeL.normal, yawDeg) > 0.08;
  const eyeRVis = getCameraFacing(pose.eyeR.normal, yawDeg) > 0.08;

  const drawEyeAndBrow = (eyeSdf: ProjectedPoint, browSdf: ProjectedPoint, eyeAnchor: FaceAnchor) => {
    const facing = getCameraFacing(eyeAnchor.normal, yawDeg);
    const foreshorten = clamp(0.74 + facing * 0.28, 0.74, 1);
    const eCss = toCss(eyeSdf);
    const bCss = toCss(browSdf);
    const er = unitCss * 0.066 * foreshorten;

    // Eyebrow bean on black forehead
    ctx.save();
    ctx.translate(bCss.x, bCss.y);
    ctx.rotate(faceAngle);
    drawEllipse(ctx, 0, 0, unitCss * 0.060 * foreshorten, unitCss * 0.034, 0, palette.tan);
    ctx.restore();

    // Eye strictly inside black eye-mask
    ctx.save();
    ctx.translate(eCss.x, eCss.y);
    ctx.rotate(faceAngle);

    if (config.eyeStyle === 'happy' || pose.blinkAmount > 0.45) {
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

  // 3E. Subtle Tapered Grey Layer-Separation Creases (cat-cursor style, hidden in Roll, never on bib/paws!)
  const sideRatio = Math.abs(Math.cos(yawRad));
  if (pose.action !== 'roll' && sideRatio > 0.12) {
    const headCss = toCss(headPt);
    const muzCss = toCss(muzzlePt);
    const bdx = headCss.x - muzCss.x;
    const bdy = headCss.y - muzCss.y;
    const bLen = Math.max(1e-3, Math.hypot(bdx, bdy));
    const backX = bdx / bLen;

    // 1. Neck-to-shoulder whisper crease cleanly behind the head ruff (never on the cheek or bib)
    const neckCss = toCss(neckPt);
    const ruffCss = toCss(ruffPt);
    const chestCss = toCss(chestPt);
    const neckStrength = clamp((sideRatio - 0.12) / 0.45, 0, 1);
    drawTaperedArc(
      ctx,
      { x: neckCss.x * 0.4 + ruffCss.x * 0.6 + backX * (unitCss * 0.34), y: neckCss.y + unitCss * 0.04 },
      { x: ruffCss.x * 0.5 + chestCss.x * 0.5 + backX * (unitCss * 0.36), y: chestCss.y - unitCss * 0.05 },
      { x: chestCss.x + backX * (unitCss * 0.22), y: chestCss.y + unitCss * 0.14 },
      1.6 * (sizePx / 340) * neckStrength,
      'rgba(105, 105, 122, 0.46)',
    );

    // 2. Subtle near-thigh drumstick whisper crease on dark upper-back edge (45°/0°)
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
        1.3 * (sizePx / 340),
        'rgba(105, 105, 122, 0.36)',
      );
    }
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
      const eb = toCss(e.base);
      const em = toCss(e.mid);
      const et = toCss(e.tip);
      drawBone(eb, em, col);
      drawBone(em, et, col);
    }

    for (const leg of legsProj) {
      const col = leg.isLeft ? '#38BDF8' : '#FB7185';
      const lr = toCss(leg.rootPt);
      const lk = toCss(leg.kneePt);
      const la = toCss(leg.anklePt);
      const lt = toCss(leg.toePt);
      drawBone(lr, lk, col);
      drawBone(lk, la, col);
      drawBone(la, lt, col);
    }

    ctx.restore();
  }

  ctx.restore();
}
