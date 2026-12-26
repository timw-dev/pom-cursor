import type { ActionId, ArticulatedLeg, BonePomPose, EarBone, FaceAnchor, ProjectedPoint, Vec3 } from './boneTypes';

const CAMERA_PITCH_RAD = (20 * Math.PI) / 180;
const SIN_ALPHA = Math.sin(CAMERA_PITCH_RAD);
const COS_ALPHA = Math.cos(CAMERA_PITCH_RAD);

/**
 * Projects a 3D point in dog-local space (+X forward, +Y dog's right, +Z up)
 * into 2D screen coordinates (+X right, +Y down) and camera depth (larger = closer).
 *
 * Yaw: 0° = East (Right), 45° = SE, 90° = South (Front), 180° = West, 270° = North (Back).
 */
export function projectBonePoint(p: Vec3, yawDeg: number): ProjectedPoint {
  const theta = (yawDeg * Math.PI) / 180;
  const cosT = Math.cos(theta);
  const sinT = Math.sin(theta);

  const gx = p.x * cosT - p.y * sinT;
  const gy = p.x * sinT + p.y * cosT;

  return {
    x: gx,
    y: gy * SIN_ALPHA - p.z * COS_ALPHA,
    zDepth: gy * COS_ALPHA + p.z * SIN_ALPHA,
  };
}

/**
 * Computes dot(worldNormal, toCamera).
 */
export function getCameraFacing(normal: Vec3, yawDeg: number): number {
  const theta = (yawDeg * Math.PI) / 180;
  const gy = normal.x * Math.sin(theta) + normal.y * Math.cos(theta);
  return gy * COS_ALPHA + normal.z * SIN_ALPHA;
}

function rotatePitchAround(p: Vec3, pivot: Vec3, angleRad: number): Vec3 {
  if (Math.abs(angleRad) < 1e-5) return p;
  const c = Math.cos(angleRad);
  const s = Math.sin(angleRad);
  const rx = p.x - pivot.x;
  const rz = p.z - pivot.z;
  return {
    x: pivot.x + rx * c + rz * s,
    y: p.y,
    z: pivot.z - rx * s + rz * c,
  };
}

function rotateVectorPitch(v: Vec3, angleRad: number): Vec3 {
  if (Math.abs(angleRad) < 1e-5) return v;
  const c = Math.cos(angleRad);
  const s = Math.sin(angleRad);
  return {
    x: v.x * c + v.z * s,
    y: v.y,
    z: -v.x * s + v.z * c,
  };
}

function norm3(v: Vec3): Vec3 {
  const len = Math.max(1e-5, Math.hypot(v.x, v.y, v.z));
  return { x: v.x / len, y: v.y / len, z: v.z / len };
}

/**
 * Smoothly samples a 10-point 3D spline from 4 control points using cubic Bezier evaluation.
 */
function sample10PointTailSpline(p0: Vec3, p1: Vec3, p2: Vec3, p3: Vec3): Vec3[] {
  const pts: Vec3[] = [];
  const count = 10;
  for (let i = 0; i < count; i++) {
    const t = i / (count - 1);
    const mt = 1 - t;
    const b0 = mt * mt * mt;
    const b1 = 3 * mt * mt * t;
    const b2 = 3 * mt * t * t;
    const b3 = t * t * t;
    pts.push({
      x: b0 * p0.x + b1 * p1.x + b2 * p2.x + b3 * p3.x,
      y: b0 * p0.y + b1 * p1.y + b2 * p2.y + b3 * p3.y,
      z: b0 * p0.z + b1 * p1.z + b2 * p2.z + b3 * p3.z,
    });
  }
  return pts;
}

function makeTrotLeg3Seg(
  id: ArticulatedLeg['id'],
  rootPos: Vec3,
  legPhase: number,
  strideHalf: number,
  liftHeight: number,
  isFront: boolean,
): ArticulatedLeg {
  const t = ((legPhase % 1) + 1) % 1;
  const isLeft = id.endsWith('L');
  const baseAnkleX = rootPos.x + (isFront ? -0.02 : -0.05);

  let ankleX = baseAnkleX;
  let ankleZ = 0.082;
  let toeOffsetX = 0.095;
  let toeZ = 0.062;
  let lift = 0;

  if (t < 0.5) {
    const u = t / 0.5;
    ankleX = baseAnkleX + strideHalf * (1 - 2 * u);
  } else {
    const u = (t - 0.5) / 0.5;
    const smoothU = u * u * (3 - 2 * u);
    ankleX = baseAnkleX + strideHalf * (-1 + 2 * smoothU);
    lift = Math.sin(u * Math.PI);
    ankleZ = 0.082 + lift * liftHeight;
    toeZ = 0.062 + lift * (liftHeight * 0.85);
    toeOffsetX = 0.090 + lift * 0.015;
  }

  const ankle: Vec3 = {
    x: ankleX,
    y: rootPos.y * 0.94,
    z: ankleZ,
  };

  const toe: Vec3 = {
    x: ankleX + toeOffsetX,
    y: ankle.y,
    z: toeZ,
  };

  const kneeBendX = isFront ? -0.045 + lift * 0.04 : 0.075 + lift * 0.035;
  const knee: Vec3 = {
    x: (rootPos.x + ankle.x) * 0.5 + kneeBendX,
    y: (rootPos.y + ankle.y) * 0.5,
    z: (rootPos.z + ankle.z) * 0.5 + 0.02 + lift * 0.045,
  };

  return { id, isLeft, isFront, root: rootPos, knee, ankle, toe };
}

function makeGallopLeg3Seg(
  id: ArticulatedLeg['id'],
  rootPos: Vec3,
  legPhase: number,
  isFront: boolean,
): ArticulatedLeg {
  const t = ((legPhase % 1) + 1) % 1;
  const isLeft = id.endsWith('L');
  const reach = Math.sin(t * Math.PI * 2);
  const lift = Math.max(0, Math.sin(t * Math.PI * 2 + (isFront ? 0.25 : -0.25)));

  const ankle: Vec3 = {
    x: rootPos.x + reach * 0.22 + (isFront ? 0.02 : -0.06),
    y: rootPos.y * 0.94,
    z: 0.082 + lift * 0.20,
  };

  const toe: Vec3 = {
    x: ankle.x + 0.092 + reach * 0.02,
    y: ankle.y,
    z: 0.062 + lift * 0.17,
  };

  const knee: Vec3 = {
    x: (rootPos.x + ankle.x) * 0.5 + (isFront ? -0.04 : 0.07),
    y: (rootPos.y + ankle.y) * 0.5,
    z: (rootPos.z + ankle.z) * 0.5 + 0.03 + lift * 0.04,
  };

  return { id, isLeft, isFront, root: rootPos, knee, ankle, toe };
}

export function sampleBonePose(action: ActionId, phaseInput: number): BonePomPose {
  const phase = ((phaseInput % 1) + 1) % 1;
  const twoPi = Math.PI * 2;
  const ang = phase * twoPi;

  let bodyBob = 0;
  let headBob = 0;
  let bodySwayY = 0;
  let spinePitch = 0;
  let squishX = 1;
  let squishZ = 1;
  let blinkAmount = 0;
  let rollSpinRad = 0;
  let sleepEyes = false;
  let mouthOverride: BonePomPose['mouthOverride'];
  let yawOffsetDeg = 0;
  let headYawOffsetY = 0;
  let headForwardOverride: Vec3 | null = null;
  let tailCurlExtraX = 0;
  let tailLiftExtraZ = 0;

  let pelvis: Vec3 = { x: -0.40, y: 0, z: 0.56 };
  let midSpine: Vec3 = { x: -0.06, y: 0, z: 0.56 };
  let chest: Vec3 = { x: 0.30, y: 0, z: 0.61 };
  let chestRuff: Vec3 = { x: 0.35, y: 0, z: 0.72 };
  let neck: Vec3 = { x: 0.33, y: 0, z: 0.85 };
  let head: Vec3 = { x: 0.35, y: 0, z: 1.07 };

  let tailWagY = Math.sin(ang) * 0.09;
  let tailBobZ = Math.cos(ang * 2) * 0.022;
  let earBounceZ = 0;
  let earSweepBack = 0;

  let legs: [ArticulatedLeg, ArticulatedLeg, ArticulatedLeg, ArticulatedLeg];

  if (action === 'idle') {
    const breath = Math.sin(ang);
    squishX = 1 + breath * 0.018;
    squishZ = 1 - breath * 0.018;
    bodyBob = breath * 0.014;
    headBob = Math.sin(ang - 0.35) * 0.020;
    tailWagY = Math.sin(ang) * 0.11;
    tailBobZ = Math.cos(ang * 2) * 0.018;
    earBounceZ = breath * 0.014;
    if (phase > 0.84 && phase < 0.94) {
      blinkAmount = Math.sin(((phase - 0.84) / 0.10) * Math.PI);
    }

    pelvis.z += bodyBob;
    midSpine.z += bodyBob;
    chest.z += bodyBob;
    chestRuff.z += bodyBob * 0.8 + headBob * 0.2;
    neck.z += bodyBob * 0.5 + headBob * 0.5;
    head.z += headBob;

    legs = [
      { id: 'FL', isLeft: true, isFront: true, root: { x: 0.25, y: -0.18, z: 0.49 + bodyBob }, knee: { x: 0.24, y: -0.18, z: 0.28 }, ankle: { x: 0.26, y: -0.17, z: 0.082 }, toe: { x: 0.355, y: -0.17, z: 0.062 } },
      { id: 'FR', isLeft: false, isFront: true, root: { x: 0.25, y: 0.18, z: 0.49 + bodyBob }, knee: { x: 0.24, y: 0.18, z: 0.28 }, ankle: { x: 0.26, y: 0.17, z: 0.082 }, toe: { x: 0.355, y: 0.17, z: 0.062 } },
      { id: 'BL', isLeft: true, isFront: false, root: { x: -0.35, y: -0.18, z: 0.49 + bodyBob }, knee: { x: -0.29, y: -0.18, z: 0.28 }, ankle: { x: -0.38, y: -0.17, z: 0.082 }, toe: { x: -0.285, y: -0.17, z: 0.062 } },
      { id: 'BR', isLeft: false, isFront: false, root: { x: -0.35, y: 0.18, z: 0.49 + bodyBob }, knee: { x: -0.29, y: 0.18, z: 0.28 }, ankle: { x: -0.38, y: 0.17, z: 0.082 }, toe: { x: -0.285, y: 0.17, z: 0.062 } },
    ];
  } else if (action === 'walk') {
    const stepHop = Math.abs(Math.sin(ang));
    bodyBob = -0.016 + stepHop * 0.055;
    headBob = -0.012 + Math.abs(Math.sin(ang - 0.35)) * 0.065;
    bodySwayY = Math.sin(ang) * 0.022;
    tailWagY = Math.sin(ang) * 0.12;
    tailBobZ = Math.cos(ang * 2) * 0.028;
    earBounceZ = Math.sin(ang * 2 - 0.4) * 0.016;

    pelvis = { x: -0.40, y: bodySwayY * 0.85, z: 0.56 + bodyBob };
    midSpine = { x: -0.06, y: bodySwayY * 0.65, z: 0.56 + bodyBob };
    chest = { x: 0.30, y: bodySwayY * 0.45, z: 0.61 + bodyBob };
    chestRuff = { x: 0.35, y: bodySwayY * 0.4, z: 0.72 + bodyBob * 0.7 + headBob * 0.3 };
    neck = { x: 0.33, y: bodySwayY * 0.35, z: 0.85 + headBob * 0.6 };
    head = { x: 0.35, y: bodySwayY * 0.3, z: 1.07 + headBob };

    const strideHalf = 0.17;
    const liftHeight = 0.14;
    legs = [
      makeTrotLeg3Seg('FL', { x: 0.25, y: -0.18 + bodySwayY * 0.5, z: 0.49 + bodyBob }, phase, strideHalf, liftHeight, true),
      makeTrotLeg3Seg('FR', { x: 0.25, y: 0.18 + bodySwayY * 0.5, z: 0.49 + bodyBob }, phase + 0.5, strideHalf, liftHeight, true),
      makeTrotLeg3Seg('BL', { x: -0.35, y: -0.18 + bodySwayY * 0.7, z: 0.49 + bodyBob }, phase + 0.5, strideHalf, liftHeight, false),
      makeTrotLeg3Seg('BR', { x: -0.35, y: 0.18 + bodySwayY * 0.7, z: 0.49 + bodyBob }, phase, strideHalf, liftHeight, false),
    ];
  } else if (action === 'run') {
    const gallopBounce = Math.sin(ang);
    const stretch = Math.cos(ang);
    bodyBob = 0.03 + Math.max(0, gallopBounce) * 0.13;
    headBob = 0.02 + Math.max(0, Math.sin(ang - 0.3)) * 0.14;
    spinePitch = -stretch * 0.11;
    earSweepBack = -0.065;
    earBounceZ = Math.sin(ang - 0.5) * 0.028;
    tailWagY = Math.sin(ang) * 0.09;
    tailBobZ = Math.cos(ang) * 0.055;

    pelvis = { x: -0.42 - stretch * 0.035, y: 0, z: 0.57 + bodyBob - spinePitch * 0.3 };
    midSpine = { x: -0.06, y: 0, z: 0.58 + bodyBob };
    chest = { x: 0.31 + stretch * 0.035, y: 0, z: 0.62 + bodyBob + spinePitch * 0.3 };
    chestRuff = { x: 0.36 + stretch * 0.035, y: 0, z: 0.73 + headBob };
    neck = { x: 0.34 + stretch * 0.02, y: 0, z: 0.85 + headBob };
    head = { x: 0.37 + stretch * 0.02, y: 0, z: 1.07 + headBob };

    legs = [
      makeGallopLeg3Seg('FL', { x: 0.26, y: -0.18, z: 0.50 + bodyBob }, phase + 0.06, true),
      makeGallopLeg3Seg('FR', { x: 0.26, y: 0.18, z: 0.50 + bodyBob }, phase, true),
      makeGallopLeg3Seg('BL', { x: -0.36, y: -0.18, z: 0.50 + bodyBob }, phase + 0.54, false),
      makeGallopLeg3Seg('BR', { x: -0.36, y: 0.18, z: 0.50 + bodyBob }, phase + 0.48, false),
    ];
  } else if (action === 'sit') {
    const breath = Math.sin(ang);
    headBob = breath * 0.015;
    tailWagY = Math.sin(ang * 2) * 0.14;
    earBounceZ = breath * 0.012;
    if (phase > 0.82 && phase < 0.92) {
      blinkAmount = Math.sin(((phase - 0.82) / 0.10) * Math.PI);
    }

    pelvis = { x: -0.24, y: 0, z: 0.33 };
    midSpine = { x: -0.02, y: 0, z: 0.52 };
    chest = { x: 0.16, y: 0, z: 0.70 + breath * 0.01 };
    chestRuff = { x: 0.24, y: 0, z: 0.83 + headBob * 0.5 };
    neck = { x: 0.20, y: 0, z: 0.96 + headBob * 0.7 };
    head = { x: 0.22, y: 0, z: 1.20 + headBob };

    legs = [
      { id: 'FL', isLeft: true, isFront: true, root: { x: 0.17, y: -0.16, z: 0.52 }, knee: { x: 0.21, y: -0.15, z: 0.30 }, ankle: { x: 0.22, y: -0.14, z: 0.082 }, toe: { x: 0.315, y: -0.14, z: 0.062 } },
      { id: 'FR', isLeft: false, isFront: true, root: { x: 0.17, y: 0.16, z: 0.52 }, knee: { x: 0.21, y: 0.15, z: 0.30 }, ankle: { x: 0.22, y: 0.14, z: 0.082 }, toe: { x: 0.315, y: 0.14, z: 0.062 } },
      { id: 'BL', isLeft: true, isFront: false, root: { x: -0.20, y: -0.21, z: 0.30 }, knee: { x: -0.07, y: -0.23, z: 0.17 }, ankle: { x: -0.01, y: -0.22, z: 0.082 }, toe: { x: 0.09, y: -0.21, z: 0.062 } },
      { id: 'BR', isLeft: false, isFront: false, root: { x: -0.20, y: 0.21, z: 0.30 }, knee: { x: -0.07, y: 0.23, z: 0.17 }, ankle: { x: -0.01, y: 0.22, z: 0.082 }, toe: { x: 0.09, y: 0.21, z: 0.062 } },
    ];
  } else if (action === 'loading') {
    // Playful continuous tail-chase spinning loop!
    yawOffsetDeg = phase * 360;
    const trotPhase = (phase * 2) % 1;
    const hop = Math.abs(Math.sin(trotPhase * twoPi));
    bodyBob = hop * 0.045;
    headBob = hop * 0.05;
    tailWagY = 0.16 + Math.sin(ang * 3) * 0.08;
    tailBobZ = Math.cos(ang * 3) * 0.03;
    headYawOffsetY = 0.07;

    pelvis = { x: -0.37, y: 0.06, z: 0.54 + bodyBob };
    midSpine = { x: -0.05, y: -0.02, z: 0.55 + bodyBob };
    chest = { x: 0.28, y: 0.03, z: 0.60 + bodyBob };
    chestRuff = { x: 0.33, y: 0.05, z: 0.71 + headBob };
    neck = { x: 0.30, y: 0.06, z: 0.84 + headBob };
    head = { x: 0.30, y: 0.09, z: 1.05 + headBob };

    legs = [
      makeTrotLeg3Seg('FL', { x: 0.24, y: -0.15, z: 0.48 + bodyBob }, trotPhase, 0.15, 0.14, true),
      makeTrotLeg3Seg('FR', { x: 0.24, y: 0.20, z: 0.48 + bodyBob }, trotPhase + 0.5, 0.15, 0.14, true),
      makeTrotLeg3Seg('BL', { x: -0.33, y: -0.13, z: 0.47 + bodyBob }, trotPhase + 0.5, 0.15, 0.14, false),
      makeTrotLeg3Seg('BR', { x: -0.33, y: 0.22, z: 0.47 + bodyBob }, trotPhase, 0.15, 0.14, false),
    ];
  } else if (action === 'lieDown') {
    // Sphinx-like drop onto belly with front paws stretched forward & hind paws tucked
    const breath = Math.sin(ang);
    squishX = 1.05 + breath * 0.018;
    squishZ = 0.94 - breath * 0.018;
    headBob = breath * 0.012;
    tailWagY = Math.sin(ang) * 0.07;
    if (phase > 0.80 && phase < 0.90) {
      blinkAmount = Math.sin(((phase - 0.80) / 0.10) * Math.PI);
    }

    pelvis = { x: -0.36, y: 0, z: 0.30 + breath * 0.008 };
    midSpine = { x: -0.04, y: 0, z: 0.32 + breath * 0.01 };
    chest = { x: 0.28, y: 0, z: 0.38 + breath * 0.012 };
    chestRuff = { x: 0.34, y: 0, z: 0.51 + headBob };
    neck = { x: 0.32, y: 0, z: 0.65 + headBob };
    head = { x: 0.35, y: 0, z: 0.88 + headBob };

    legs = [
      { id: 'FL', isLeft: true, isFront: true, root: { x: 0.25, y: -0.17, z: 0.31 }, knee: { x: 0.36, y: -0.17, z: 0.14 }, ankle: { x: 0.45, y: -0.16, z: 0.075 }, toe: { x: 0.55, y: -0.16, z: 0.058 } },
      { id: 'FR', isLeft: false, isFront: true, root: { x: 0.25, y: 0.17, z: 0.31 }, knee: { x: 0.36, y: 0.17, z: 0.14 }, ankle: { x: 0.45, y: 0.16, z: 0.075 }, toe: { x: 0.55, y: 0.16, z: 0.058 } },
      { id: 'BL', isLeft: true, isFront: false, root: { x: -0.34, y: -0.20, z: 0.27 }, knee: { x: -0.26, y: -0.24, z: 0.13 }, ankle: { x: -0.28, y: -0.22, z: 0.075 }, toe: { x: -0.18, y: -0.22, z: 0.058 } },
      { id: 'BR', isLeft: false, isFront: false, root: { x: -0.34, y: 0.20, z: 0.27 }, knee: { x: -0.26, y: 0.24, z: 0.13 }, ankle: { x: -0.28, y: 0.22, z: 0.075 }, toe: { x: -0.18, y: 0.22, z: 0.058 } },
    ];
  } else if (action === 'sleep') {
    // Cozy curled-up resting ball, slow gentle breathing (0.35 Hz), closed sleeping eyes
    const breath = Math.sin(ang);
    squishX = 1.07 + breath * 0.022;
    squishZ = 0.90 - breath * 0.022;
    sleepEyes = true;
    blinkAmount = 1;
    yawOffsetDeg = 16;
    tailWagY = 0.15 + breath * 0.025;
    tailCurlExtraX = 0.12;
    tailLiftExtraZ = -0.16;

    pelvis = { x: -0.24, y: -0.05, z: 0.28 + breath * 0.01 };
    midSpine = { x: 0.0, y: 0.03, z: 0.31 + breath * 0.014 };
    chest = { x: 0.20, y: 0.08, z: 0.34 + breath * 0.015 };
    chestRuff = { x: 0.24, y: 0.10, z: 0.43 + breath * 0.012 };
    neck = { x: 0.19, y: 0.12, z: 0.50 + breath * 0.012 };
    head = { x: 0.16, y: 0.14, z: 0.64 + breath * 0.012 };
    headForwardOverride = norm3({ x: 0.88, y: 0.44, z: -0.15 });

    legs = [
      { id: 'FL', isLeft: true, isFront: true, root: { x: 0.18, y: -0.12, z: 0.26 }, knee: { x: 0.25, y: -0.12, z: 0.14 }, ankle: { x: 0.30, y: -0.11, z: 0.075 }, toe: { x: 0.38, y: -0.09, z: 0.058 } },
      { id: 'FR', isLeft: false, isFront: true, root: { x: 0.18, y: 0.18, z: 0.26 }, knee: { x: 0.25, y: 0.19, z: 0.14 }, ankle: { x: 0.30, y: 0.18, z: 0.075 }, toe: { x: 0.38, y: 0.16, z: 0.058 } },
      { id: 'BL', isLeft: true, isFront: false, root: { x: -0.22, y: -0.18, z: 0.25 }, knee: { x: -0.12, y: -0.22, z: 0.14 }, ankle: { x: -0.08, y: -0.21, z: 0.075 }, toe: { x: 0.02, y: -0.20, z: 0.058 } },
      { id: 'BR', isLeft: false, isFront: false, root: { x: -0.22, y: 0.16, z: 0.25 }, knee: { x: -0.12, y: 0.19, z: 0.14 }, ankle: { x: -0.08, y: 0.19, z: 0.075 }, toe: { x: 0.02, y: 0.18, z: 0.058 } },
    ];
  } else if (action === 'wakeUp') {
    // Joyful upward stretch & ear perk pop from resting
    const rise = phase < 0.5 ? phase * 2 : 1 - (phase - 0.5) * 0.25;
    const perk = Math.sin(Math.min(1, phase * 1.3) * Math.PI);
    bodyBob = -0.12 * (1 - rise) + perk * 0.05;
    headBob = -0.14 * (1 - rise) + perk * 0.10;
    earBounceZ = perk * 0.065;
    tailWagY = Math.sin(ang * 2) * 0.14;
    squishX = 1 - perk * 0.03;
    squishZ = 1 + perk * 0.04;

    pelvis = { x: -0.36, y: 0, z: 0.50 + bodyBob };
    midSpine = { x: -0.04, y: 0, z: 0.54 + bodyBob };
    chest = { x: 0.28, y: 0, z: 0.64 + bodyBob };
    chestRuff = { x: 0.34, y: 0, z: 0.76 + headBob * 0.6 };
    neck = { x: 0.31, y: 0, z: 0.89 + headBob * 0.8 };
    head = { x: 0.33, y: 0, z: 1.13 + headBob };

    legs = [
      { id: 'FL', isLeft: true, isFront: true, root: { x: 0.24, y: -0.18, z: 0.50 + bodyBob }, knee: { x: 0.25, y: -0.18, z: 0.28 }, ankle: { x: 0.26, y: -0.17, z: 0.082 }, toe: { x: 0.355, y: -0.17, z: 0.062 } },
      { id: 'FR', isLeft: false, isFront: true, root: { x: 0.24, y: 0.18, z: 0.50 + bodyBob }, knee: { x: 0.25, y: 0.18, z: 0.28 }, ankle: { x: 0.26, y: 0.17, z: 0.082 }, toe: { x: 0.355, y: 0.17, z: 0.062 } },
      { id: 'BL', isLeft: true, isFront: false, root: { x: -0.33, y: -0.18, z: 0.48 + bodyBob }, knee: { x: -0.27, y: -0.18, z: 0.27 }, ankle: { x: -0.36, y: -0.17, z: 0.082 }, toe: { x: -0.265, y: -0.17, z: 0.062 } },
      { id: 'BR', isLeft: false, isFront: false, root: { x: -0.33, y: 0.18, z: 0.48 + bodyBob }, knee: { x: -0.27, y: 0.18, z: 0.27 }, ankle: { x: -0.36, y: 0.17, z: 0.082 }, toe: { x: -0.265, y: 0.17, z: 0.062 } },
    ];
  } else if (action === 'leftPaw' || action === 'rightPaw') {
    const isLeftRaise = action === 'leftPaw';
    const wave = Math.sin(ang);
    const lift = 0.5 + 0.5 * Math.sin(phase * Math.PI);
    const pawWaveZ = lift * (0.34 + wave * 0.07);
    const leanY = isLeftRaise ? 0.04 : -0.04;
    tailWagY = Math.sin(ang * 2) * 0.14;
    earBounceZ = lift * 0.025;

    pelvis = { x: -0.26, y: leanY * 0.4, z: 0.36 };
    midSpine = { x: -0.03, y: leanY * 0.6, z: 0.54 };
    chest = { x: 0.18, y: leanY * 0.8, z: 0.72 + lift * 0.03 };
    chestRuff = { x: 0.25, y: leanY, z: 0.85 + lift * 0.03 };
    neck = { x: 0.22, y: leanY, z: 0.98 + lift * 0.03 };
    head = { x: 0.24, y: leanY, z: 1.22 + lift * 0.035 };

    const flRaised: ArticulatedLeg = {
      id: 'FL',
      isLeft: true,
      isFront: true,
      root: { x: 0.18, y: -0.17 + leanY, z: 0.60 },
      knee: { x: 0.32, y: -0.18 + leanY, z: 0.52 + pawWaveZ * 0.4 },
      ankle: { x: 0.44, y: -0.17 + leanY, z: 0.26 + pawWaveZ },
      toe: { x: 0.53, y: -0.17 + leanY, z: 0.23 + pawWaveZ },
    };
    const frRaised: ArticulatedLeg = {
      id: 'FR',
      isLeft: false,
      isFront: true,
      root: { x: 0.18, y: 0.17 + leanY, z: 0.60 },
      knee: { x: 0.32, y: 0.18 + leanY, z: 0.52 + pawWaveZ * 0.4 },
      ankle: { x: 0.44, y: 0.17 + leanY, z: 0.26 + pawWaveZ },
      toe: { x: 0.53, y: 0.17 + leanY, z: 0.23 + pawWaveZ },
    };

    legs = [
      isLeftRaise
        ? flRaised
        : { id: 'FL', isLeft: true, isFront: true, root: { x: 0.18, y: -0.16 + leanY, z: 0.54 }, knee: { x: 0.21, y: -0.15 + leanY, z: 0.31 }, ankle: { x: 0.22, y: -0.14 + leanY, z: 0.082 }, toe: { x: 0.315, y: -0.14 + leanY, z: 0.062 } },
      !isLeftRaise
        ? frRaised
        : { id: 'FR', isLeft: false, isFront: true, root: { x: 0.18, y: 0.16 + leanY, z: 0.54 }, knee: { x: 0.21, y: 0.15 + leanY, z: 0.31 }, ankle: { x: 0.22, y: 0.14 + leanY, z: 0.082 }, toe: { x: 0.315, y: 0.14 + leanY, z: 0.062 } },
      { id: 'BL', isLeft: true, isFront: false, root: { x: -0.22, y: -0.21, z: 0.33 }, knee: { x: -0.09, y: -0.23, z: 0.18 }, ankle: { x: -0.02, y: -0.22, z: 0.082 }, toe: { x: 0.08, y: -0.21, z: 0.062 } },
      { id: 'BR', isLeft: false, isFront: false, root: { x: -0.22, y: 0.21, z: 0.33 }, knee: { x: -0.09, y: 0.23, z: 0.18 }, ankle: { x: -0.02, y: 0.22, z: 0.082 }, toe: { x: 0.08, y: 0.21, z: 0.062 } },
    ];
  } else if (action === 'bothPaws') {
    // Double front-paw mini-pounce / happy beg bounce!
    const bounce = Math.abs(Math.sin(ang));
    const pawZ = 0.28 + bounce * 0.22;
    tailWagY = Math.sin(ang * 2) * 0.17;
    earBounceZ = bounce * 0.04;
    squishX = 1 - bounce * 0.03;
    squishZ = 1 + bounce * 0.04;

    pelvis = { x: -0.25, y: 0, z: 0.36 + bounce * 0.04 };
    midSpine = { x: -0.03, y: 0, z: 0.56 + bounce * 0.06 };
    chest = { x: 0.15, y: 0, z: 0.76 + bounce * 0.09 };
    chestRuff = { x: 0.21, y: 0, z: 0.89 + bounce * 0.09 };
    neck = { x: 0.18, y: 0, z: 1.02 + bounce * 0.09 };
    head = { x: 0.20, y: 0, z: 1.26 + bounce * 0.10 };

    legs = [
      { id: 'FL', isLeft: true, isFront: true, root: { x: 0.16, y: -0.17, z: 0.64 + bounce * 0.08 }, knee: { x: 0.29, y: -0.18, z: 0.52 + pawZ * 0.4 }, ankle: { x: 0.40, y: -0.16, z: 0.25 + pawZ }, toe: { x: 0.49, y: -0.16, z: 0.21 + pawZ } },
      { id: 'FR', isLeft: false, isFront: true, root: { x: 0.16, y: 0.17, z: 0.64 + bounce * 0.08 }, knee: { x: 0.29, y: 0.18, z: 0.52 + pawZ * 0.4 }, ankle: { x: 0.40, y: 0.16, z: 0.25 + pawZ }, toe: { x: 0.49, y: 0.16, z: 0.21 + pawZ } },
      { id: 'BL', isLeft: true, isFront: false, root: { x: -0.21, y: -0.21, z: 0.34 + bounce * 0.03 }, knee: { x: -0.08, y: -0.23, z: 0.18 }, ankle: { x: -0.02, y: -0.22, z: 0.082 }, toe: { x: 0.08, y: -0.21, z: 0.062 } },
      { id: 'BR', isLeft: false, isFront: false, root: { x: -0.21, y: 0.21, z: 0.34 + bounce * 0.03 }, knee: { x: -0.08, y: 0.23, z: 0.18 }, ankle: { x: -0.02, y: 0.22, z: 0.082 }, toe: { x: 0.08, y: 0.21, z: 0.062 } },
    ];
  } else if (action === 'spin') {
    // Rapid dizzy spin + quick coat shake
    yawOffsetDeg = phase * 360;
    const hop = Math.abs(Math.sin(ang * 2));
    bodyBob = hop * 0.065;
    headBob = hop * 0.075;
    bodySwayY = Math.sin(ang * 3) * 0.055;
    earBounceZ = Math.sin(ang * 4) * 0.03;
    tailWagY = Math.sin(ang * 4) * 0.16;
    squishX = 1 + Math.sin(ang * 2) * 0.04;
    squishZ = 1 - Math.sin(ang * 2) * 0.03;

    pelvis = { x: -0.36, y: -bodySwayY * 0.4, z: 0.56 + bodyBob };
    midSpine = { x: -0.04, y: 0, z: 0.57 + bodyBob };
    chest = { x: 0.28, y: bodySwayY * 0.5, z: 0.62 + bodyBob };
    chestRuff = { x: 0.33, y: bodySwayY * 0.6, z: 0.73 + headBob };
    neck = { x: 0.31, y: bodySwayY * 0.7, z: 0.86 + headBob };
    head = { x: 0.33, y: bodySwayY, z: 1.08 + headBob };

    const spinStep = (phase * 3) % 1;
    legs = [
      makeTrotLeg3Seg('FL', { x: 0.24, y: -0.18, z: 0.50 + bodyBob }, spinStep, 0.14, 0.16, true),
      makeTrotLeg3Seg('FR', { x: 0.24, y: 0.18, z: 0.50 + bodyBob }, spinStep + 0.5, 0.14, 0.16, true),
      makeTrotLeg3Seg('BL', { x: -0.33, y: -0.18, z: 0.50 + bodyBob }, spinStep + 0.5, 0.14, 0.16, false),
      makeTrotLeg3Seg('BR', { x: -0.33, y: 0.18, z: 0.50 + bodyBob }, spinStep, 0.14, 0.16, false),
    ];
  } else if (action === 'pant') {
    // Happy bounce with lively tail wag & open tongue pant
    const pantBounce = Math.abs(Math.sin(ang));
    squishX = 1 + pantBounce * 0.025;
    squishZ = 1 - pantBounce * 0.025;
    headBob = pantBounce * 0.032;
    tailWagY = Math.sin(ang) * 0.20;
    tailBobZ = Math.cos(ang * 2) * 0.03;
    earBounceZ = pantBounce * 0.02;
    mouthOverride = 'full';

    pelvis = { x: -0.25, y: 0, z: 0.34 };
    midSpine = { x: -0.02, y: 0, z: 0.53 + pantBounce * 0.015 };
    chest = { x: 0.17, y: 0, z: 0.71 + pantBounce * 0.025 };
    chestRuff = { x: 0.24, y: 0, z: 0.84 + headBob };
    neck = { x: 0.21, y: 0, z: 0.97 + headBob };
    head = { x: 0.23, y: 0, z: 1.21 + headBob };

    legs = [
      { id: 'FL', isLeft: true, isFront: true, root: { x: 0.17, y: -0.16, z: 0.53 }, knee: { x: 0.21, y: -0.15, z: 0.30 }, ankle: { x: 0.22, y: -0.14, z: 0.082 }, toe: { x: 0.315, y: -0.14, z: 0.062 } },
      { id: 'FR', isLeft: false, isFront: true, root: { x: 0.17, y: 0.16, z: 0.53 }, knee: { x: 0.21, y: 0.15, z: 0.30 }, ankle: { x: 0.22, y: 0.14, z: 0.082 }, toe: { x: 0.315, y: 0.14, z: 0.062 } },
      { id: 'BL', isLeft: true, isFront: false, root: { x: -0.20, y: -0.21, z: 0.31 }, knee: { x: -0.07, y: -0.23, z: 0.17 }, ankle: { x: -0.01, y: -0.22, z: 0.082 }, toe: { x: 0.09, y: -0.21, z: 0.062 } },
      { id: 'BR', isLeft: false, isFront: false, root: { x: -0.20, y: 0.21, z: 0.31 }, knee: { x: -0.07, y: 0.23, z: 0.17 }, ankle: { x: -0.01, y: 0.22, z: 0.082 }, toe: { x: 0.09, y: 0.21, z: 0.062 } },
    ];
  } else if (action === 'stretch') {
    // Adorable Pomeranian play-bow stretch: front chest/paws low & forward, rump & tail held high!
    const bow = 0.55 + 0.45 * Math.sin(phase * Math.PI);
    tailWagY = Math.sin(ang * 2) * 0.14;
    tailLiftExtraZ = bow * 0.14;
    earBounceZ = bow * 0.025;

    pelvis = { x: -0.35, y: 0, z: 0.56 + bow * 0.15 };
    midSpine = { x: -0.03, y: 0, z: 0.48 + bow * 0.03 };
    chest = { x: 0.30, y: 0, z: 0.54 - bow * 0.18 };
    chestRuff = { x: 0.38, y: 0, z: 0.64 - bow * 0.20 };
    neck = { x: 0.39, y: 0, z: 0.77 - bow * 0.18 };
    head = { x: 0.44, y: 0, z: 0.96 - bow * 0.17 };

    legs = [
      { id: 'FL', isLeft: true, isFront: true, root: { x: 0.26, y: -0.17, z: 0.42 - bow * 0.14 }, knee: { x: 0.38, y: -0.17, z: 0.18 - bow * 0.05 }, ankle: { x: 0.46 + bow * 0.08, y: -0.16, z: 0.075 }, toe: { x: 0.56 + bow * 0.08, y: -0.16, z: 0.058 } },
      { id: 'FR', isLeft: false, isFront: true, root: { x: 0.26, y: 0.17, z: 0.42 - bow * 0.14 }, knee: { x: 0.38, y: 0.17, z: 0.18 - bow * 0.05 }, ankle: { x: 0.46 + bow * 0.08, y: 0.16, z: 0.075 }, toe: { x: 0.56 + bow * 0.08, y: 0.16, z: 0.058 } },
      { id: 'BL', isLeft: true, isFront: false, root: { x: -0.32, y: -0.18, z: 0.50 + bow * 0.13 }, knee: { x: -0.28, y: -0.18, z: 0.31 + bow * 0.06 }, ankle: { x: -0.38, y: -0.17, z: 0.082 }, toe: { x: -0.285, y: -0.17, z: 0.062 } },
      { id: 'BR', isLeft: false, isFront: false, root: { x: -0.32, y: 0.18, z: 0.50 + bow * 0.13 }, knee: { x: -0.28, y: 0.18, z: 0.31 + bow * 0.06 }, ankle: { x: -0.38, y: 0.17, z: 0.082 }, toe: { x: -0.285, y: 0.17, z: 0.062 } },
    ];
  } else if (action === 'bark') {
    // Crisp joyful bark hop with head tilted up, ears perked, open bark mouth
    const hop = Math.max(0, Math.sin(ang));
    bodyBob = hop * 0.11;
    headBob = hop * 0.14;
    earBounceZ = hop * 0.055;
    tailWagY = Math.sin(ang * 2) * 0.16;
    squishX = 1 - hop * 0.03;
    squishZ = 1 + hop * 0.045;
    mouthOverride = 'bark';

    pelvis = { x: -0.34, y: 0, z: 0.50 + bodyBob * 0.7 };
    midSpine = { x: -0.04, y: 0, z: 0.55 + bodyBob * 0.9 };
    chest = { x: 0.25, y: 0, z: 0.65 + bodyBob * 1.1 };
    chestRuff = { x: 0.30, y: 0, z: 0.78 + headBob };
    neck = { x: 0.27, y: 0, z: 0.91 + headBob };
    head = { x: 0.29, y: 0, z: 1.16 + headBob };
    headForwardOverride = norm3({ x: 0.97, y: 0, z: 0.22 * hop });

    legs = [
      { id: 'FL', isLeft: true, isFront: true, root: { x: 0.22, y: -0.17, z: 0.54 + bodyBob }, knee: { x: 0.25, y: -0.17, z: 0.32 + bodyBob * 1.1 }, ankle: { x: 0.29, y: -0.16, z: 0.082 + hop * 0.16 }, toe: { x: 0.385, y: -0.16, z: 0.062 + hop * 0.14 } },
      { id: 'FR', isLeft: false, isFront: true, root: { x: 0.22, y: 0.17, z: 0.54 + bodyBob }, knee: { x: 0.25, y: 0.17, z: 0.32 + bodyBob * 1.1 }, ankle: { x: 0.29, y: 0.16, z: 0.082 + hop * 0.16 }, toe: { x: 0.385, y: 0.16, z: 0.062 + hop * 0.14 } },
      { id: 'BL', isLeft: true, isFront: false, root: { x: -0.31, y: -0.18, z: 0.46 + bodyBob * 0.6 }, knee: { x: -0.25, y: -0.18, z: 0.26 + bodyBob * 0.4 }, ankle: { x: -0.34, y: -0.17, z: 0.082 + hop * 0.06 }, toe: { x: -0.245, y: -0.17, z: 0.062 + hop * 0.05 } },
      { id: 'BR', isLeft: false, isFront: false, root: { x: -0.31, y: 0.18, z: 0.46 + bodyBob * 0.6 }, knee: { x: -0.25, y: 0.18, z: 0.26 + bodyBob * 0.4 }, ankle: { x: -0.34, y: 0.17, z: 0.082 + hop * 0.06 }, toe: { x: -0.245, y: 0.17, z: 0.062 + hop * 0.05 } },
    ];
  } else {
    // 'roll': Compact snug plush Pom ball doing a clean 360° somersault forward
    rollSpinRad = ang;
    const bounceZ = Math.abs(Math.sin(ang * 2)) * 0.065;
    const pivot: Vec3 = { x: 0.02, y: 0, z: 0.68 + bounceZ };
    squishX = 1 + Math.cos(ang * 2) * 0.028;
    squishZ = 1 - Math.cos(ang * 2) * 0.028;

    pelvis = rotatePitchAround({ x: -0.20, y: 0, z: 0.56 + bounceZ }, pivot, rollSpinRad);
    midSpine = rotatePitchAround({ x: 0.0, y: 0, z: 0.64 + bounceZ }, pivot, rollSpinRad);
    chest = rotatePitchAround({ x: 0.16, y: 0, z: 0.68 + bounceZ }, pivot, rollSpinRad);
    chestRuff = rotatePitchAround({ x: 0.22, y: 0, z: 0.76 + bounceZ }, pivot, rollSpinRad);
    neck = rotatePitchAround({ x: 0.18, y: 0, z: 0.86 + bounceZ }, pivot, rollSpinRad);
    head = rotatePitchAround({ x: 0.18, y: 0, z: 0.96 + bounceZ }, pivot, rollSpinRad);

    const makeTuckedLeg = (
      id: ArticulatedLeg['id'],
      rL: Vec3,
      kL: Vec3,
      aL: Vec3,
      tL: Vec3,
    ): ArticulatedLeg => ({
      id,
      isLeft: id.endsWith('L'),
      isFront: id.startsWith('F'),
      root: rotatePitchAround({ ...rL, z: rL.z + bounceZ }, pivot, rollSpinRad),
      knee: rotatePitchAround({ ...kL, z: kL.z + bounceZ }, pivot, rollSpinRad),
      ankle: rotatePitchAround({ ...aL, z: aL.z + bounceZ }, pivot, rollSpinRad),
      toe: rotatePitchAround({ ...tL, z: tL.z + bounceZ }, pivot, rollSpinRad),
    });

    legs = [
      makeTuckedLeg('FL', { x: 0.15, y: -0.18, z: 0.56 }, { x: 0.21, y: -0.18, z: 0.43 }, { x: 0.14, y: -0.17, z: 0.34 }, { x: 0.09, y: -0.17, z: 0.32 }),
      makeTuckedLeg('FR', { x: 0.15, y: 0.18, z: 0.56 }, { x: 0.21, y: 0.18, z: 0.43 }, { x: 0.14, y: 0.17, z: 0.34 }, { x: 0.09, y: 0.17, z: 0.32 }),
      makeTuckedLeg('BL', { x: -0.18, y: -0.17, z: 0.54 }, { x: -0.13, y: -0.17, z: 0.41 }, { x: -0.04, y: -0.17, z: 0.33 }, { x: 0.02, y: -0.17, z: 0.32 }),
      makeTuckedLeg('BR', { x: -0.18, y: 0.17, z: 0.54 }, { x: -0.13, y: 0.17, z: 0.41 }, { x: -0.04, y: 0.17, z: 0.33 }, { x: 0.02, y: 0.17, z: 0.32 }),
    ];

    const tail = sample10PointTailSpline(
      rotatePitchAround({ x: -0.22, y: 0, z: 0.62 + bounceZ }, pivot, rollSpinRad),
      rotatePitchAround({ x: -0.35, y: 0, z: 0.78 + bounceZ }, pivot, rollSpinRad),
      rotatePitchAround({ x: -0.24, y: 0, z: 1.04 + bounceZ }, pivot, rollSpinRad),
      rotatePitchAround({ x: 0.02, y: 0, z: 0.98 + bounceZ }, pivot, rollSpinRad),
    );

    const earL: EarBone = {
      id: 'L',
      base: rotatePitchAround({ x: 0.14, y: -0.28, z: 1.24 + bounceZ }, pivot, rollSpinRad),
      mid: rotatePitchAround({ x: 0.11, y: -0.34, z: 1.35 + bounceZ }, pivot, rollSpinRad),
      tip: rotatePitchAround({ x: 0.08, y: -0.37, z: 1.44 + bounceZ }, pivot, rollSpinRad),
      halfWidth: 0.13,
    };
    const earR: EarBone = {
      id: 'R',
      base: rotatePitchAround({ x: 0.14, y: 0.28, z: 1.24 + bounceZ }, pivot, rollSpinRad),
      mid: rotatePitchAround({ x: 0.11, y: 0.34, z: 1.35 + bounceZ }, pivot, rollSpinRad),
      tip: rotatePitchAround({ x: 0.08, y: 0.37, z: 1.44 + bounceZ }, pivot, rollSpinRad),
      halfWidth: 0.13,
    };

    const mkFace = (dx: number, dy: number, dz: number): FaceAnchor => {
      const localOffset = rotateVectorPitch({ x: dx, y: dy, z: dz }, rollSpinRad);
      return {
        pos: { x: head.x + localOffset.x, y: head.y + localOffset.y, z: head.z + localOffset.z },
        normal: norm3(localOffset),
      };
    };

    return {
      action,
      phase,
      rollSpinRad,
      blinkAmount: 0,
      squishX,
      squishZ,
      pelvis,
      midSpine,
      chest,
      chestRuff,
      neck,
      head,
      muzzle: mkFace(0.38, 0, -0.12).pos,
      chinBib: mkFace(0.30, 0, -0.32).pos,
      headForward: rotateVectorPitch({ x: 1, y: 0, z: 0 }, rollSpinRad),
      ears: [earL, earR],
      tail,
      legs,
      eyeL: mkFace(0.34, -0.19, 0.04),
      eyeR: mkFace(0.34, 0.19, 0.04),
      browL: mkFace(0.33, -0.17, 0.18),
      browR: mkFace(0.33, 0.17, 0.18),
      blushL: mkFace(0.28, -0.29, -0.10),
      blushR: mkFace(0.28, 0.29, -0.10),
      nose: mkFace(0.49, 0, -0.07),
      mouth: mkFace(0.44, 0, -0.15),
    };
  }

  // Smooth 10-joint plume tail spline arching gracefully from rump up and over the back
  const tStart = { x: pelvis.x - 0.06, y: pelvis.y, z: pelvis.z + 0.11 };
  const tail = sample10PointTailSpline(
    tStart,
    { x: tStart.x - 0.24 + tailCurlExtraX * 0.4, y: tailWagY * 0.35, z: tStart.z + 0.18 + tailBobZ * 0.3 + tailLiftExtraZ * 0.4 },
    { x: tStart.x - 0.20 + tailCurlExtraX * 0.8, y: tailWagY * 0.75, z: tStart.z + 0.48 + tailBobZ * 0.8 + tailLiftExtraZ * 0.85 },
    { x: tStart.x + 0.14 + tailCurlExtraX, y: tailWagY * 1.05, z: tStart.z + 0.38 + tailBobZ + tailLiftExtraZ },
  );

  // Distinct, cute rounded-triangular Pom ears protruding cleanly above the round crown
  const earL: EarBone = {
    id: 'L',
    base: { x: head.x - 0.05 + earSweepBack * 0.3, y: head.y - 0.25 + headYawOffsetY * 0.3, z: head.z + 0.22 },
    mid: { x: head.x - 0.05 + earSweepBack * 0.65, y: head.y - 0.28 + headYawOffsetY * 0.5, z: head.z + 0.38 + earBounceZ * 0.5 },
    tip: { x: head.x - 0.05 + earSweepBack, y: head.y - 0.31 + headYawOffsetY * 0.7, z: head.z + 0.54 + earBounceZ },
    halfWidth: 0.148,
  };
  const earR: EarBone = {
    id: 'R',
    base: { x: head.x - 0.05 + earSweepBack * 0.3, y: head.y + 0.25 + headYawOffsetY * 0.3, z: head.z + 0.22 },
    mid: { x: head.x - 0.05 + earSweepBack * 0.65, y: head.y + 0.28 + headYawOffsetY * 0.5, z: head.z + 0.38 + earBounceZ * 0.5 },
    tip: { x: head.x - 0.05 + earSweepBack, y: head.y + 0.31 + headYawOffsetY * 0.7, z: head.z + 0.54 + earBounceZ },
    halfWidth: 0.148,
  };

  const mkFace = (dx: number, dy: number, dz: number): FaceAnchor => {
    const offset = { x: dx, y: dy + headYawOffsetY * 0.5, z: dz };
    return {
      pos: { x: head.x + offset.x, y: head.y + offset.y, z: head.z + offset.z },
      normal: norm3(offset),
    };
  };

  return {
    action,
    phase,
    rollSpinRad,
    blinkAmount,
    squishX,
    squishZ,
    sleepEyes,
    mouthOverride,
    yawOffsetDeg,
    pelvis,
    midSpine,
    chest,
    chestRuff,
    neck,
    head,
    muzzle: mkFace(0.39, 0, -0.12).pos,
    chinBib: mkFace(0.28, 0, -0.35).pos,
    headForward: headForwardOverride ?? { x: 1, y: 0, z: 0 },
    ears: [earL, earR],
    tail,
    legs,
    eyeL: mkFace(0.35, -0.19, 0.04),
    eyeR: mkFace(0.35, 0.19, 0.04),
    browL: mkFace(0.34, -0.17, 0.17),
    browR: mkFace(0.34, 0.17, 0.17),
    blushL: mkFace(0.29, -0.30, -0.10),
    blushR: mkFace(0.29, 0.30, -0.10),
    nose: mkFace(0.51, 0, -0.07),
    mouth: mkFace(0.45, 0, -0.15),
  };
}
