import { renderBonePlusPomeranian } from './bonePlusRenderer';
import { sampleBonePose } from './boneRig';
import type { ActionId, BonePomConfig } from './boneTypes';
import { ACTION_CYCLE_MS } from './boneTypes';
import { UI_STRINGS } from './i18n';
import type { PomSettings, SoundFrequency } from './settings';
import { BUILTIN_PET_ID, isActionSoundEnabled } from './settings';
import {
  canPlayGlobalIdleSound,
  getPetPackSounds,
  markGlobalIdleSoundPlayed,
  playPant,
  playPuppyBark,
  playYawn,
  playYip,
} from './sound';
import {
  getDirCenterRad,
  renderSpritePomeranian,
  resolveDirectionWithHysteresis,
} from './spriteRenderer';
import type { SpriteDirection, SpritePoseHint } from './spriteRenderer';

function getSoundCooldowns(freq: SoundFrequency): {
  barkMs: number;
  pantMs: number;
  globalGapMs: number;
} {
  switch (freq) {
    case 'off':
      return { barkMs: Infinity, pantMs: Infinity, globalGapMs: Infinity };
    case 'low':
      return { barkMs: 45_000, pantMs: 60_000, globalGapMs: 8_000 };
    case 'high':
      return { barkMs: 10_000, pantMs: 18_000, globalGapMs: 2_500 };
    case 'normal':
    default:
      return { barkMs: 22_000, pantMs: 32_000, globalGapMs: 4_500 };
  }
}

export const ENGINE_BONE_CONFIG: BonePomConfig = {
  eyeStyle: 'dot',
  mouthStyle: 'full',
  detailLevel: 'signature',
  tailAccent: true,
  showBlush: false,
  fluffyRuff: true,
  palette: 'inkGold',
};

export interface WanderPlatform {
  x: number;
  y: number;
  width: number;
  height: number;
}

interface DustPuff {
  x: number;
  y: number;
  vx: number;
  vy: number;
  radius: number;
  age: number;
  life: number;
}

interface BurstState {
  action: ActionId;
  endTs: number;
  rollDir: 1 | -1;
  poseHint?: SpritePoseHint;
}

interface IdleMoodState {
  action: ActionId;
  chewing: boolean;
  untilTs: number;
}

function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

function shortestAngleDiff(from: number, to: number): number {
  let d = (to - from) % (Math.PI * 2);
  if (d > Math.PI) d -= Math.PI * 2;
  if (d < -Math.PI) d += Math.PI * 2;
  return d;
}

/**
 * Unified dt-based Pomeranian cursor physics, toy-chase, 16-action idle & click engine.
 * Drives both Smooth 3D Pup and Illustrated Pup identically.
 */
export class PomEngine {
  boxW: number;
  boxH: number;
  active = false;
  pointerX: number;
  pointerY: number;
  lastPointerX: number;
  lastPointerY: number;
  petX: number;
  petY: number;
  velX = 0;
  velY = 0;
  yawRad = (45 * Math.PI) / 180;
  direction: SpriteDirection = 'se';
  action: ActionId = 'sit';
  speedScale = 1;
  animTimeMs = 0;
  rollDir: 1 | -1 = 1;
  lastMoveTs: number;

  // Toy state
  toyX: number;
  toyY: number;
  toyVx = 0;
  toyVy = 0;
  toyZ = 0;
  toyVz = 0;
  toySpin = 0;
  toyAngleRad: number = (48 * Math.PI) / 180; // -42° OS-arrow angle
  toySparkle = 0;
  isChewingToy = false;
  private nextBatTs: number;
  private batCount = 0;

  // Interaction, anti-spin & idle state
  private isChasing = false;
  private burst: BurstState | null = null;
  private idleMood: IdleMoodState | null = null;
  private barkStartAnimMs = 0;
  private enableIdleAudio = false;
  private lastIdleBarkSoundTs = 0;
  private lastIdlePantSoundTs = 0;
  private awakeLookYaw = (45 * Math.PI) / 180;
  private lastDirChangeTs = 0;
  private shakeFlipCount = 0;
  private shakeLastSign = 0;
  private shakeWindowStart = 0;

  // Dust particles
  dust: DustPuff[] = [];
  private nextDustTs = 0;
  private allowAmbientIdlePlay: boolean;
  private nativeToyCursorActive = false;

  // Wander mode state (Phase 1)
  private floorInset = 0;
  private wanderPlatform: WanderPlatform | null = null;
  private isPerched = false;
  private perchBlockUntil = 0;
  private wanderPatrolTargetX: number | null = null;
  private wanderPatrolWantPerch = false;
  private wanderPauseUntil = 0;
  private wanderPauseAction: ActionId = 'sit';
  private wanderPausePoseHint: SpritePoseHint | undefined = undefined;
  private wanderCalmStreak = 0;
  private wanderBarkCooldownUntil = 0;
  private isGloveDragging = false;
  private isAirborneFall = false;
  poseHint: SpritePoseHint | undefined = undefined;
  isClimbingWindow = false;
  climbSide: -1 | 1 = -1;
  climbTargetY = 0;
  private climbFinalTargetX: number | null = null;
  isSideHiding: -1 | 0 | 1 = 0;
  private currentHoverFade = 1.0;
  private targetHoverFade = 1.0;
  private gloveDragOffsetX = 0;
  private gloveDragOffsetY = 0;
  private wasGloveAirborne = false;
  private tumbleOnLandingBark = false;
  private happyWoofUntilTs = 0;
  private happyWoofStartAnimMs = 0;
  private happyBubbleText = 'Woof!';
  private glovePetIndex = 0;
  private toolToastText = '';
  private toolToastStartTs = 0;
  private toolToastDurationMs = 1400;
  private toolToastUntilTs = 0;
  private nextReminderTs = 0;
  private prevReminderEnabled = false;
  private prevReminderIntervalMin = 45;
  private callTarget: { x: number; y: number; wantPerch: boolean; untilTs: number } | null = null;
  private lastPetSize = 72;
  private lastStepNow = 0;
  private prevCompanionMode: PomSettings['companionMode'] = 'cursor';
  private peerInteractCooldownUntil = 0;
  petPackId?: string;

  constructor(boxW: number, boxH: number, allowAmbientIdlePlay = true) {
    this.boxW = boxW;
    this.boxH = boxH;
    this.allowAmbientIdlePlay = allowAmbientIdlePlay;
    const cx = boxW * 0.5;
    const cy = boxH * 0.55;
    const now = performance.now();
    this.pointerX = cx;
    this.pointerY = cy;
    this.lastPointerX = cx;
    this.lastPointerY = cy;
    this.petX = cx - 36;
    this.petY = cy + 6;
    this.toyX = cx;
    this.toyY = cy;
    this.lastMoveTs = now;
    this.nextBatTs = now + 2200;
  }

  setIdleAudioEnabled(enabled: boolean): void {
    this.enableIdleAudio = enabled;
  }

  private getEffectiveSoundUrls(settings: PomSettings): {
    barkDataUrl: string | null;
    yipDataUrl: string | null;
    yawnDataUrl: string | null;
  } {
    const activeId = this.petPackId?.trim() || settings.activePetId || BUILTIN_PET_ID;
    const packSounds = getPetPackSounds(activeId);
    if (activeId === BUILTIN_PET_ID) {
      return {
        barkDataUrl: packSounds.barkDataUrl ?? settings.customSoundDataUrl,
        yipDataUrl: packSounds.yipDataUrl ?? settings.customYipDataUrl,
        yawnDataUrl: packSounds.yawnDataUrl ?? settings.customYawnDataUrl,
      };
    }
    return {
      barkDataUrl: packSounds.barkDataUrl ?? null,
      yipDataUrl: packSounds.yipDataUrl ?? null,
      yawnDataUrl: packSounds.yawnDataUrl ?? null,
    };
  }

  private canPlaySpontaneousIdleSound(settings: PomSettings): boolean {
    return (
      this.enableIdleAudio &&
      settings.soundFrequency !== 'off' &&
      settings.cursorMode !== 'normal' &&
      settings.soundEnabled &&
      settings.soundVolume > 0 &&
      (typeof document === 'undefined' || document.visibilityState === 'visible')
    );
  }

  private maybePlayIdleBarkSound(
    now: number,
    settings: PomSettings,
    actionKey: 'bark' | 'remind' = 'bark',
    volumeScale = 1.0,
  ): void {
    if (
      !this.canPlaySpontaneousIdleSound(settings) ||
      !isActionSoundEnabled(settings, actionKey)
    ) {
      return;
    }
    const { barkMs, globalGapMs } = getSoundCooldowns(settings.soundFrequency);
    if (
      now - this.lastIdleBarkSoundTs >= barkMs &&
      canPlayGlobalIdleSound(globalGapMs, now)
    ) {
      const { barkDataUrl } = this.getEffectiveSoundUrls(settings);
      playPuppyBark(settings.soundVolume * volumeScale, barkDataUrl);
      this.lastIdleBarkSoundTs = now;
      markGlobalIdleSoundPlayed(now);
    }
  }

  private maybePlayIdlePantSound(now: number, settings: PomSettings): void {
    if (
      !this.canPlaySpontaneousIdleSound(settings) ||
      !isActionSoundEnabled(settings, 'pant')
    ) {
      return;
    }
    const { pantMs, globalGapMs } = getSoundCooldowns(settings.soundFrequency);
    if (
      now - this.lastIdlePantSoundTs >= pantMs &&
      canPlayGlobalIdleSound(globalGapMs, now)
    ) {
      playPant(settings.soundVolume);
      this.lastIdlePantSoundTs = now;
      markGlobalIdleSoundPlayed(now);
    }
  }

  private onPostActionStep(
    prevAction: ActionId,
    prevChewing: boolean,
    now: number,
    settings: PomSettings,
  ): void {
    if ((prevAction !== 'pant' || prevChewing) && this.action === 'pant' && !this.isChewingToy) {
      this.maybePlayIdlePantSound(now, settings);
    }
    if (
      prevAction !== 'wakeUp' &&
      this.action === 'wakeUp' &&
      this.canPlaySpontaneousIdleSound(settings) &&
      isActionSoundEnabled(settings, 'wakeUp')
    ) {
      const { yawnDataUrl } = this.getEffectiveSoundUrls(settings);
      const { globalGapMs } = getSoundCooldowns(settings.soundFrequency);
      if (yawnDataUrl && canPlayGlobalIdleSound(globalGapMs, now)) {
        playYawn(settings.soundVolume, yawnDataUrl);
        markGlobalIdleSoundPlayed(now);
      }
    }
  }

  setNativeToyCursorActive(active: boolean): void {
    this.nativeToyCursorActive = active;
    if (active) {
      this.toyX = this.pointerX;
      this.toyY = this.pointerY;
      this.toyVx = 0;
      this.toyVy = 0;
      this.toyZ = 0;
      this.toyVz = 0;
      this.toySpin = 0;
      this.toySparkle = 0;
      this.isChewingToy = false;
    }
  }

  resize(w: number, h: number): void {
    this.boxW = Math.max(80, w);
    this.boxH = Math.max(80, h);
    this.pointerX = clamp(this.pointerX, 6, this.boxW - 6);
    this.pointerY = clamp(this.pointerY, 6, this.boxH - 6);
    this.toyX = clamp(this.toyX, 16, this.boxW - 16);
    this.toyY = clamp(this.toyY, 16, this.boxH - 16);
    this.petX = clamp(this.petX, 16, this.boxW - 16);
    this.petY = clamp(this.petY, 16, this.boxH - 16);
  }

  /**
   * Relocates the pet and toy near the pointer on monitor hand-off so the pet
   * does not sprint backwards across the entire new screen.
   */
  relocateNearPointer(x: number, y: number, toyFollowDistance = 52): void {
    const cx = clamp(x, 4, this.boxW - 4);
    const cy = clamp(y, 4, this.boxH - 4);
    const dirX = Math.cos(this.yawRad) >= 0 ? 1 : -1;

    this.active = true;
    this.pointerX = cx;
    this.pointerY = cy;
    this.lastPointerX = cx;
    this.lastPointerY = cy;
    this.toyX = cx;
    this.toyY = cy;
    this.toyVx = 0;
    this.toyVy = 0;
    this.toyZ = 0;
    this.toyVz = 0;
    this.toySpin = 0;

    this.petX = clamp(cx - dirX * toyFollowDistance, 16, this.boxW - 16);
    this.petY = clamp(cy, 16, this.boxH - 16);
    this.velX = 0;
    this.velY = 0;
    this.isChasing = false;
    this.dust.length = 0;
    this.shakeFlipCount = 0;
    this.wakeFromIdle(performance.now());
  }

  onPointerEnter(x: number, y: number, pointerMode: PomSettings['pointerMode']): void {
    const cx = clamp(x, 4, this.boxW - 4);
    const cy = clamp(y, 4, this.boxH - 4);
    const now = performance.now();
    this.active = true;
    this.isChasing = false;
    this.pointerX = cx;
    this.pointerY = cy;
    this.lastPointerX = cx;
    this.lastPointerY = cy;
    this.toyX = cx;
    this.toyY = cy;
    this.toyVx = 0;
    this.toyVy = 0;
    this.toyZ = 0;
    this.toyVz = 0;
    this.isChewingToy = false;
    this.lastMoveTs = now;
    this.idleMood = null;
    this.nextBatTs = now + 2200;
    if (pointerMode === 'pet') {
      this.petX = cx;
      this.petY = cy;
    }
  }

  onPointerMove(x: number, y: number, now = performance.now()): void {
    const cx = clamp(x, 4, this.boxW - 4);
    const cy = clamp(y, 4, this.boxH - 4);
    this.active = true;
    const dx = cx - this.lastPointerX;
    const dy = cy - this.lastPointerY;
    const dist = Math.hypot(dx, dy);
    this.pointerX = cx;
    this.pointerY = cy;

    if (dist > 2.5) {
      this.lastPointerX = cx;
      this.lastPointerY = cy;
      this.lastMoveTs = now;
      this.idleMood = null;
      this.isChewingToy = false;
      this.nextBatTs = now + 2100;

      // Immediately snap toy back to cursor
      this.toyX = cx;
      this.toyY = cy;
      this.toyVx = 0;
      this.toyVy = 0;
      this.toyZ = 0;
      this.toyVz = 0;
      this.toySpin = 0;

      // Detect rapid back-and-forth mouse shake -> trigger Spin!
      if (!this.isGloveDragging && Math.abs(dx) > 12) {
        const sign = dx > 0 ? 1 : -1;
        if (now - this.shakeWindowStart > 550) {
          this.shakeWindowStart = now;
          this.shakeFlipCount = 0;
          this.shakeLastSign = sign;
        } else if (sign !== this.shakeLastSign) {
          this.shakeLastSign = sign;
          this.shakeFlipCount += 1;
          if (this.shakeFlipCount >= 4) {
            this.shakeFlipCount = 0;
            this.triggerBurst('spin', 680, now);
          }
        }
      }
    }
  }

  onPointerLeave(pointerMode: PomSettings['pointerMode']): void {
    this.active = false;
    this.lastMoveTs = performance.now();
    this.idleMood = null;
    this.isChewingToy = false;
    if (pointerMode === 'pet') {
      this.pointerX = this.boxW * 0.5;
      this.pointerY = this.boxH * 0.55;
      this.toyX = this.pointerX;
      this.toyY = this.pointerY;
    }
  }

  onLeftClick(now = performance.now()): void {
    this.wakeFromIdle(now);
    this.triggerBurst('leftPaw', 540, now);
  }

  onRightClick(now = performance.now()): void {
    this.wakeFromIdle(now);
    this.triggerBurst('rightPaw', 540, now);
  }

  onMiddleClick(now = performance.now()): void {
    this.wakeFromIdle(now);
    this.triggerBurst('bothPaws', 620, now);
  }

  onDoubleClick(settings: PomSettings, now = performance.now()): void {
    this.triggerBark(true, settings, now);
  }

  triggerBark(playSound = false, settings?: PomSettings, now = performance.now()): void {
    this.wakeFromIdle(now);
    this.triggerBurst('bark', 620, now);
    if (playSound && settings?.soundEnabled && isActionSoundEnabled(settings, 'bark')) {
      const { barkDataUrl } = this.getEffectiveSoundUrls(settings);
      playPuppyBark(settings.soundVolume, barkDataUrl);
    }
  }

  onWheel(deltaY: number, now = performance.now()): void {
    this.wakeFromIdle(now);
    this.rollDir = deltaY < 0 ? -1 : 1;
    this.triggerBurst('roll', 640, now);
  }

  previewDistanceChange(now = performance.now()): void {
    this.wakeFromIdle(now);
  }

  setFloorInset(px: number): void {
    const next = Number.isFinite(px) ? clamp(px, 0, 140) : 0;
    if (next === this.floorInset) return;
    this.floorInset = next;
    const newFloorY = this.getWanderFloorY(this.lastPetSize);
    if (
      !this.isPerched &&
      !this.isAirborneFall &&
      !this.isGloveDragging &&
      !this.isClimbingWindow
    ) {
      this.petY = Math.min(this.petY, newFloorY);
    }
  }

  private getWanderFloorY(petSize: number): number {
    return Math.max(32, this.boxH - this.floorInset - Math.max(22, petSize * 0.42));
  }

  private getPlatformTopY(platform: WanderPlatform, petSize: number, floorY: number): number {
    return clamp(platform.y - Math.max(18, petSize * 0.36), 24, floorY);
  }

  private isOverPlatform(x: number, platform: WanderPlatform): boolean {
    return x >= platform.x + 6 && x <= platform.x + platform.width - 6;
  }

  setWanderPlatform(platform: WanderPlatform | null, shaken = false): void {
    const prev = this.wanderPlatform;
    const now = performance.now();
    this.wanderPlatform = platform ? { ...platform } : null;

    if (!platform) {
      this.isPerched = false;
      if (this.isClimbingWindow) {
        this.isClimbingWindow = false;
        this.climbFinalTargetX = null;
        this.velY = 0;
      }
      return;
    }

    const floorY = this.getWanderFloorY(this.lastPetSize);
    const platTopY = this.getPlatformTopY(platform, this.lastPetSize, floorY);

    if (this.isClimbingWindow && !this.isGloveDragging) {
      if (shaken) {
        this.isClimbingWindow = false;
        this.climbFinalTargetX = null;
        this.perchBlockUntil = now + 1800;
        this.velY = -120;
        this.velX = this.climbSide * 85;
        this.rollDir = this.velX >= 0 ? 1 : -1;
        this.tumbleOnLandingBark = true;
        this.triggerBurst('roll', 650, now);
      } else if (prev) {
        const dx = platform.x - prev.x;
        const dy = platform.y - prev.y;
        this.petX = clamp(this.petX + dx, 12, this.boxW - 12);
        this.petY = clamp(this.petY + dy, 18, floorY);
        this.climbTargetY = platTopY;
      }
      return;
    }

    const nearTop =
      this.isPerched ||
      (this.isOverPlatform(this.petX, platform) &&
        Math.abs(this.petY - platTopY) <= 16 &&
        this.velY >= -10);

    if (nearTop && !this.isGloveDragging) {
      if (prev) {
        const dx = platform.x - prev.x;
        this.petX = clamp(this.petX + dx, 18, this.boxW - 18);
      }

      if (shaken) {
        this.isPerched = false;
        this.perchBlockUntil = now + 1800;
        this.velY = -200;
        this.velX = (this.petX <= platform.x + platform.width * 0.5 ? -1 : 1) * 85;
        this.rollDir = this.velX >= 0 ? 1 : -1;
        this.tumbleOnLandingBark = true;
        this.triggerBurst('roll', 650, now);
        this.wanderPatrolTargetX = null;
        this.wanderPatrolWantPerch = false;
        this.wanderPauseUntil = 0;
      } else if (this.isPerched) {
        const dy = prev ? platform.y - prev.y : 0;
        if (!this.isOverPlatform(this.petX, platform) || dy > 24) {
          this.isPerched = false;
        } else {
          this.petY = platTopY;
        }
      }
    }
  }

  isPointOnPet(x: number, y: number, petSize = this.lastPetSize): boolean {
    const hitRadius = Math.max(36, petSize * 0.68);
    return Math.hypot(x - this.petX, y - (this.petY + petSize * 0.10)) <= hitRadius;
  }

  startGloveDrag(x: number, y: number): void {
    const now = performance.now();
    this.wakeFromIdle(now);
    this.isGloveDragging = true;
    this.isPerched = false;
    this.isClimbingWindow = false;
    this.climbFinalTargetX = null;
    this.isSideHiding = 0;
    this.callTarget = null;
    this.tumbleOnLandingBark = false;
    this.burst = null;
    this.wanderPatrolTargetX = null;
    this.wanderPatrolWantPerch = false;
    this.wanderPauseUntil = 0;
    this.gloveDragOffsetX = this.petX - x;
    this.gloveDragOffsetY = this.petY - y;
    this.velX = 0;
    this.velY = 0;
    this.wasGloveAirborne = this.petY < this.getWanderFloorY(this.lastPetSize) - 10;
  }

  moveGloveDrag(x: number, y: number): void {
    if (!this.isGloveDragging) return;
    const nx = clamp(x + this.gloveDragOffsetX, 12, this.boxW - 12);
    const ny = clamp(y + this.gloveDragOffsetY, 18, this.boxH - 18);
    const dx = nx - this.petX;
    this.velX = clamp(dx * 10, -200, 200);
    this.velY = 0;
    this.petX = nx;
    this.petY = ny;
    if (Math.abs(dx) > 1.5) {
      this.rollDir = dx >= 0 ? 1 : -1;
      const targetYaw = dx >= 0 ? (35 * Math.PI) / 180 : (145 * Math.PI) / 180;
      this.updateDirectionAntiSpin(targetYaw, 0.016, performance.now(), 10);
    }
    if (this.petY < this.getWanderFloorY(this.lastPetSize) - 12) {
      this.wasGloveAirborne = true;
    }
  }

  endGloveDrag(): void {
    if (!this.isGloveDragging) return;
    this.isGloveDragging = false;
    const floorY = this.getWanderFloorY(this.lastPetSize);
    const onBottomFloor = this.petY >= floorY - 12;
    if (!onBottomFloor && (this.petX <= 26 || this.petX >= this.boxW - 26)) {
      const side: -1 | 1 = this.petX <= 26 ? -1 : 1;
      this.isSideHiding = side;
      this.wasGloveAirborne = false;
      this.velX = 0;
      this.velY = 0;
      this.petX =
        side === -1
          ? Math.max(8, this.lastPetSize * 0.16)
          : this.boxW - Math.max(8, this.lastPetSize * 0.16);
      this.petY = clamp(this.petY, Math.max(28, this.lastPetSize * 0.45), floorY - 14);
      this.yawRad = side === -1 ? (35 * Math.PI) / 180 : (145 * Math.PI) / 180;
      this.direction = side === -1 ? 'se' : 'sw';
      this.poseHint = 'peek';
      return;
    }

    const platform = this.wanderPlatform;
    const supportY =
      platform &&
      this.isOverPlatform(this.petX, platform) &&
      this.petY <= this.getPlatformTopY(platform, this.lastPetSize, floorY) + 8
        ? this.getPlatformTopY(platform, this.lastPetSize, floorY)
        : floorY;
    if (this.petY < supportY - 10) {
      this.wasGloveAirborne = true;
    } else {
      this.wasGloveAirborne = false;
    }
  }

  petWithGlove(x: number, y: number, settings?: PomSettings, now = performance.now()): void {
    this.wakeFromIdle(now);
    this.wasGloveAirborne = false;
    this.callTarget = null;
    const petSz = settings?.petSize ?? this.lastPetSize;
    const dx = x - this.petX;
    const dy = y - (this.petY + petSz * 0.14);
    if (Math.hypot(dx, dy) > 4) {
      this.updateDirectionAntiSpin(Math.atan2(dy, dx), 0.12, now, 18);
    }

    const strings = UI_STRINGS[settings?.lang ?? 'vi'];
    const isHeadZone = y <= this.petY + petSz * 0.05;

    if (isHeadZone) {
      const headCycle: readonly ActionId[] = ['pant', 'leftPaw', 'rightPaw'];
      const happyAction = headCycle[this.glovePetIndex % headCycle.length];
      this.glovePetIndex = (this.glovePetIndex + 1) % headCycle.length;

      this.happyBubbleText = strings.petHeart;
      this.happyWoofStartAnimMs = this.animTimeMs;
      this.happyWoofUntilTs = now + 760;
      this.triggerBurst(happyAction, 700, now, 'petHappy');

      if (
        settings?.soundEnabled &&
        settings.soundVolume > 0 &&
        isActionSoundEnabled(settings, 'petHappy')
      ) {
        const { yipDataUrl } = this.getEffectiveSoundUrls(settings);
        playYip(
          Math.min(1.5, settings.soundVolume * 0.85),
          yipDataUrl,
          true,
        );
      }
    } else {
      const bodyAction: ActionId = this.glovePetIndex % 2 === 0 ? 'leftPaw' : 'bark';
      this.glovePetIndex = (this.glovePetIndex + 1) % 6;

      this.happyBubbleText = strings.petWoof;
      this.happyWoofStartAnimMs = this.animTimeMs;
      this.happyWoofUntilTs = now + 760;
      this.triggerBurst(bodyAction, 660, now);

      if (
        settings?.soundEnabled &&
        settings.soundVolume > 0 &&
        isActionSoundEnabled(settings, 'bark')
      ) {
        const { barkDataUrl } = this.getEffectiveSoundUrls(settings);
        playPuppyBark(
          Math.min(1.2, settings.soundVolume * 0.72),
          barkDataUrl,
          true,
        );
      }
    }
  }

  showToolToast(label: string, durationMs = 1400, now = performance.now()): void {
    const text = label.trim();
    if (!text) return;
    this.toolToastText = text;
    this.toolToastStartTs = now;
    this.toolToastDurationMs = Math.max(400, durationMs);
    this.toolToastUntilTs = now + this.toolToastDurationMs;
  }

  getEffectiveOpacity(baseOpacity: number): number {
    return clamp(baseOpacity * this.currentHoverFade, 0, 1);
  }

  private stepHoverFade(dtSec: number, target: number): void {
    this.targetHoverFade = clamp(target, 0.05, 1);
    const diff = this.targetHoverFade - this.currentHoverFade;
    if (Math.abs(diff) < 0.002) {
      this.currentHoverFade = this.targetHoverFade;
    } else {
      this.currentHoverFade += diff * Math.min(1, dtSec * 10);
    }
  }

  private stepReminder(now: number, settings: PomSettings): void {
    if (
      settings.reminderEnabled !== this.prevReminderEnabled ||
      settings.reminderIntervalMin !== this.prevReminderIntervalMin
    ) {
      this.prevReminderEnabled = settings.reminderEnabled;
      this.prevReminderIntervalMin = settings.reminderIntervalMin;
      this.nextReminderTs = settings.reminderEnabled
        ? now + settings.reminderIntervalMin * 60_000
        : 0;
    }

    if (!settings.reminderEnabled) {
      this.nextReminderTs = 0;
      return;
    }

    if (this.nextReminderTs === 0) {
      this.nextReminderTs = now + settings.reminderIntervalMin * 60_000;
      return;
    }

    if (now >= this.nextReminderTs) {
      this.nextReminderTs = now + settings.reminderIntervalMin * 60_000;
      if (settings.cursorMode !== 'normal') {
        this.wakeFromIdle(now);
        this.wanderPauseUntil = 0;
        const wakeAction: ActionId =
          this.action === 'sleep' || this.action === 'lieDown' ? 'stretch' : 'bark';
        this.triggerBurst(wakeAction, 900, now, 'remind');
        this.showToolToast(UI_STRINGS[settings.lang].reminderBubble, 5500, now);
        this.maybePlayIdleBarkSound(now, settings, 'remind', 0.72);
      }
    }
  }

  private chooseClimbEdge(
    platform: WanderPlatform,
    petSize: number,
    minX: number,
    maxX: number,
  ): { side: -1 | 1; edgeX: number } {
    const edgePad = Math.max(8, petSize * 0.16);
    const leftEdgeX = clamp(platform.x - edgePad, minX, maxX);
    const rightEdgeX = clamp(platform.x + platform.width + edgePad, minX, maxX);
    const leftUsable = platform.x >= 26;
    const rightUsable = platform.x + platform.width <= this.boxW - 26;

    let side: -1 | 1;
    if (leftUsable && !rightUsable) {
      side = -1;
    } else if (!leftUsable && rightUsable) {
      side = 1;
    } else {
      side = Math.abs(this.petX - leftEdgeX) <= Math.abs(this.petX - rightEdgeX) ? -1 : 1;
    }
    return {
      side,
      edgeX: side === -1 ? leftEdgeX : rightEdgeX,
    };
  }

  callPetTo(x: number, y: number, settings: PomSettings, now = performance.now()): void {
    this.wakeFromIdle(now);
    this.isGloveDragging = false;
    this.isClimbingWindow = false;
    this.climbFinalTargetX = null;
    this.isSideHiding = 0;
    this.wasGloveAirborne = false;
    this.tumbleOnLandingBark = false;
    this.burst = null;
    this.wanderPauseUntil = 0;
    this.wanderPatrolTargetX = null;
    this.wanderPatrolWantPerch = false;

    const strings = UI_STRINGS[settings.lang];
    this.happyBubbleText = strings.petWoof;
    this.happyWoofStartAnimMs = this.animTimeMs;
    this.happyWoofUntilTs = now + 900;

    if (
      settings.soundEnabled &&
      settings.soundVolume > 0 &&
      isActionSoundEnabled(settings, 'bark')
    ) {
      const { barkDataUrl } = this.getEffectiveSoundUrls(settings);
      playPuppyBark(settings.soundVolume, barkDataUrl);
    }

    const margin = Math.min(this.boxW * 0.45, Math.max(18, settings.petSize * 0.45));
    const minX = margin;
    const maxX = Math.max(minX, this.boxW - margin);
    let tx = clamp(x, minX, maxX);
    const ty = clamp(y, 18, this.boxH - 18);

    if (settings.companionMode !== 'wander') {
      this.pointerX = tx;
      this.pointerY = ty;
      this.toyX = tx;
      this.toyY = ty;
      this.isChasing = true;
      return;
    }

    const plat = settings.windowPerchEnabled ? this.wanderPlatform : null;
    const floorY = this.getWanderFloorY(settings.petSize);
    const platTopY = plat ? this.getPlatformTopY(plat, settings.petSize, floorY) : floorY;
    const canReachPlat =
      plat !== null &&
      plat.width >= 48 &&
      platTopY >= 24 &&
      floorY - platTopY > 20 &&
      floorY - platTopY <= Math.max(270, this.boxH * 0.9);
    const nearPlatY =
      canReachPlat &&
      plat !== null &&
      Math.abs(y - plat.y) <= Math.max(48, settings.petSize * 0.75) &&
      x >= plat.x - 24 &&
      x <= plat.x + plat.width + 24;

    if (nearPlatY && plat !== null) {
      const innerPad = Math.min(18, plat.width * 0.25);
      const pMin = clamp(plat.x + innerPad, minX, maxX);
      const pMax = clamp(plat.x + plat.width - innerPad, minX, maxX);
      tx = clamp(x, Math.min(pMin, pMax), Math.max(pMin, pMax));
      this.callTarget = { x: tx, y: ty, wantPerch: true, untilTs: now + 6000 };
    } else {
      if (this.isPerched && ty > platTopY + 36) {
        this.isPerched = false;
        this.perchBlockUntil = now + 900;
        this.velY = -120;
      }
      this.callTarget = { x: tx, y: ty, wantPerch: false, untilTs: now + 6000 };
    }
  }

  private getEffectiveToyMode(settings: PomSettings): 'ball' | 'bone' | null {
    if (settings.companionMode === 'wander') {
      if (settings.wanderTool !== 'toy') return null;
      return settings.pointerMode === 'ball' ? 'ball' : 'bone';
    }
    if (settings.pointerMode === 'ball' || settings.pointerMode === 'bone') {
      return settings.pointerMode;
    }
    return null;
  }

  private wakeFromIdle(now: number): void {
    this.lastMoveTs = now;
    this.idleMood = null;
    this.isChewingToy = false;
  }

  private triggerBurst(
    action: ActionId,
    durationMs: number,
    now: number,
    poseHint?: SpritePoseHint,
  ): void {
    if (action === 'bark') {
      this.barkStartAnimMs = this.animTimeMs;
    }
    this.burst = { action, endTs: now + durationMs, rollDir: this.rollDir, poseHint };
  }

  private getVisualToyCenter(settings: PomSettings): { x: number; y: number } {
    const tSize = settings.toySize;
    const toyMode = this.getEffectiveToyMode(settings);
    if (toyMode === 'ball' || toyMode === 'bone') {
      if (this.nativeToyCursorActive) {
        return { x: this.toyX + tSize * 0.35, y: this.toyY + tSize * 0.35 };
      }
      if (toyMode === 'ball') {
        const r = tSize * 0.42;
        return {
          x: this.toyX + r * 0.707,
          y: this.toyY + r * 0.707 - this.toyZ * 0.35,
        };
      }
      const len = tSize * 1.05;
      return {
        x: this.toyX + Math.cos(this.toyAngleRad) * len * 0.5,
        y: this.toyY + Math.sin(this.toyAngleRad) * len * 0.5 - this.toyZ * 0.35,
      };
    }
    return { x: this.toyX, y: this.toyY };
  }

  shouldThrottle4Fps(): boolean {
    return (
      this.action === 'sleep' &&
      this.dust.length === 0 &&
      this.toyZ === 0 &&
      this.callTarget === null &&
      !this.isClimbingWindow &&
      this.isSideHiding === 0 &&
      Math.abs(this.currentHoverFade - this.targetHoverFade) < 0.01 &&
      this.lastStepNow >= this.toolToastUntilTs &&
      this.lastStepNow >= this.happyWoofUntilTs &&
      Math.hypot(this.velX, this.velY) < 4
    );
  }

  private updateDirectionAntiSpin(targetYaw: number, dtSec: number, now: number, turnRate: number): void {
    const diff = shortestAngleDiff(this.yawRad, targetYaw);
    this.yawRad += diff * Math.min(1, turnRate * dtSec);

    const candidate = resolveDirectionWithHysteresis(this.yawRad, this.direction);
    if (candidate === this.direction) return;

    const reversalDelta = Math.abs(shortestAngleDiff(this.yawRad, getDirCenterRad(this.direction)));
    const isSharpReversal = reversalDelta > (125 * Math.PI) / 180;
    if (isSharpReversal || now - this.lastDirChangeTs >= 115) {
      this.direction = candidate;
      this.lastDirChangeTs = now;
    }
  }

  private stepToyPhysics(
    dtSec: number,
    toyMode: 'ball' | 'bone' | null,
    hasOverlayToy: boolean,
  ): void {
    const w = this.boxW;
    const h = this.boxH;
    if (hasOverlayToy) {
      if (this.toyZ > 0 || Math.abs(this.toyVz) > 0.1 || Math.hypot(this.toyVx, this.toyVy) > 1) {
        this.toyX += this.toyVx * dtSec;
        this.toyY += this.toyVy * dtSec;
        this.toyVx *= Math.pow(0.06, dtSec);
        this.toyVy *= Math.pow(0.06, dtSec);
        this.toySpin += (this.toyVx + this.toyVy) * 0.012 * dtSec;

        this.toyZ += this.toyVz * dtSec;
        this.toyVz -= 260 * dtSec;
        if (this.toyZ <= 0) {
          this.toyZ = 0;
          if (Math.abs(this.toyVz) > 28) {
            this.toyVz = -this.toyVz * 0.42;
          } else {
            this.toyVz = 0;
          }
        }

        const pad = 22;
        if (this.toyX < pad) {
          this.toyX = pad;
          this.toyVx = Math.abs(this.toyVx) * 0.6;
        } else if (this.toyX > w - pad) {
          this.toyX = w - pad;
          this.toyVx = -Math.abs(this.toyVx) * 0.6;
        }
        if (this.toyY < pad + 26) {
          this.toyY = pad + 26;
          this.toyVy = Math.abs(this.toyVy) * 0.6;
        } else if (this.toyY > h - pad) {
          this.toyY = h - pad;
          this.toyVy = -Math.abs(this.toyVy) * 0.6;
        }
      } else {
        this.toySpin *= Math.pow(0.02, dtSec);
      }
      this.toySparkle = Math.max(0, this.toySparkle - dtSec * 2.1);
    } else {
      this.toyX = this.pointerX;
      this.toyY = this.pointerY;
      this.toyVx = 0;
      this.toyVy = 0;
      this.toyZ = 0;
      this.toyVz = 0;
      this.toySpin = 0;
      this.toySparkle = 0;
      this.isChewingToy = false;
    }

    const targetToyAngle =
      hasOverlayToy && toyMode === 'bone' && this.isChewingToy
        ? Math.sin(this.animTimeMs * 0.018) * 0.12
        : (48 * Math.PI) / 180;
    const angleDiff = shortestAngleDiff(this.toyAngleRad, targetToyAngle);
    const angleSpeed = this.isChewingToy ? 10 : 28;
    this.toyAngleRad += angleDiff * Math.min(1, angleSpeed * dtSec);
  }

  private stepDust(dtSec: number, now: number, settings: PomSettings): void {
    const dustScale = Math.max(0.65, Math.min(3.5, settings.petSize / 64));
    if (settings.dustPuffs && this.action === 'run' && now >= this.nextDustTs) {
      const backX = -Math.cos(this.yawRad);
      const backY = -Math.sin(this.yawRad);
      const spread = (Math.random() - 0.5) * 8 * dustScale;
      const pawY = this.petY + settings.petSize * 0.34;
      this.dust.push({
        x: this.petX + backX * (settings.petSize * 0.22) - backY * spread * 0.35,
        y: pawY + backY * (settings.petSize * 0.14) + backX * spread * 0.25,
        vx: backX * (22 + Math.random() * 14),
        vy: backY * 10 - (8 + Math.random() * 8),
        radius: (2.2 + Math.random() * 1.8) * dustScale,
        age: 0,
        life: 0.34,
      });
      this.nextDustTs = now + 72 / this.speedScale;
    }

    for (let i = this.dust.length - 1; i >= 0; i--) {
      const p = this.dust[i];
      p.age += dtSec;
      if (p.age >= p.life) {
        this.dust.splice(i, 1);
        continue;
      }
      p.x += p.vx * dtSec;
      p.y += p.vy * dtSec;
      p.radius += 2.6 * dustScale * dtSec;
    }
  }

  step(dtSec: number, dtMs: number, now: number, settings: PomSettings): void {
    this.lastPetSize = settings.petSize;
    this.lastStepNow = now;
    this.stepReminder(now, settings);

    if (this.prevCompanionMode !== settings.companionMode) {
      this.prevCompanionMode = settings.companionMode;
      this.isChasing = false;
      this.isChewingToy = false;
      this.isPerched = false;
      this.isGloveDragging = false;
      this.isAirborneFall = false;
      this.isClimbingWindow = false;
      this.climbFinalTargetX = null;
      this.isSideHiding = 0;
      this.poseHint = undefined;
      this.wasGloveAirborne = false;
      this.tumbleOnLandingBark = false;
      this.wanderPatrolTargetX = null;
      this.wanderPatrolWantPerch = false;
      this.wanderPauseUntil = 0;
      this.wanderPausePoseHint = undefined;
      this.callTarget = null;
      this.velX = 0;
      this.velY = 0;
    }

    if (settings.companionMode === 'wander') {
      this.stepWander(dtSec, dtMs, now, settings);
      return;
    }

    this.stepHoverFade(dtSec, 1.0);

    const w = this.boxW;
    const h = this.boxH;
    const isChaseMode = settings.pointerMode !== 'pet';
    const toyMode = this.getEffectiveToyMode(settings);
    const isVisualToyMode = toyMode !== null;
    const hasOverlayToy = isVisualToyMode && !this.nativeToyCursorActive;
    const idleMs = now - this.lastMoveTs;

    if (this.burst && now >= this.burst.endTs) {
      this.burst = null;
    }

    // 1 & 2. Toy bounce physics & angle transition
    this.stepToyPhysics(dtSec, toyMode, hasOverlayToy);

    // 3. Pet steering toward target (configurable follow distance + optional idle approach/snuggle)
    const canIdlePlay = this.active || this.allowAmbientIdlePlay;
    const isIdleApproach =
      isChaseMode &&
      settings.approachToyOnIdle &&
      canIdlePlay &&
      idleMs >= 2200 &&
      !this.burst;
    const isSnugglingToSleep =
      settings.idleBehavior !== 'awake' && isIdleApproach && idleMs >= 13500;
    const dogCenterOffsetY = settings.petSize * 0.14;
    let targetX = this.pointerX;
    let targetY = this.pointerY;
    let txCenter = this.toyX;
    let tyCenter = this.toyY;
    let dxToy = 0;
    let dyToy = 0;
    let distToy = 0;
    let insideStopRing = false;

    if (isChaseMode) {
      const center = this.getVisualToyCenter(settings);
      txCenter = center.x;
      tyCenter = center.y;
      dxToy = txCenter - this.petX;
      dyToy = tyCenter - (this.petY + dogCenterOffsetY);
      distToy = Math.hypot(dxToy, dyToy);

      if (isSnugglingToSleep) {
        const sideSign = this.petX <= txCenter ? -1 : 1;
        const snuggleOffset = isVisualToyMode
          ? Math.min(
              settings.toyFollowDistance,
              settings.petSize * 0.34 + settings.toySize * 0.42,
            )
          : Math.min(settings.toyFollowDistance, settings.petSize * 0.34);
        const snuggleX = clamp(txCenter + sideSign * snuggleOffset, 18, w - 18);
        const snuggleY = clamp(
          tyCenter + (isVisualToyMode ? settings.toySize * 0.05 : 0) - dogCenterOffsetY,
          18,
          h - 18,
        );
        const snuggleDist = Math.hypot(snuggleX - this.petX, snuggleY - this.petY);
        if (!this.isChasing) {
          if (snuggleDist > 4) this.isChasing = true;
        } else if (snuggleDist <= 2) {
          this.isChasing = false;
        }

        if (this.isChasing) {
          targetX = snuggleX;
          targetY = snuggleY;
        } else {
          insideStopRing = true;
          targetX = this.petX;
          targetY = this.petY;
        }
      } else {
        const approachStopDist = isVisualToyMode
          ? Math.min(
              settings.toyFollowDistance,
              settings.petSize * 0.28 + settings.toySize * 0.35,
            )
          : Math.min(settings.toyFollowDistance, settings.petSize * 0.28);
        const stopDist = isIdleApproach ? approachStopDist : settings.toyFollowDistance;
        const wakeDist = stopDist + Math.max(20, stopDist * 0.22);

        if (!this.isChasing) {
          if (distToy > wakeDist || (isIdleApproach && distToy > stopDist + 6)) {
            this.isChasing = true;
          }
        } else if (distToy <= stopDist + 4) {
          this.isChasing = false;
        }

        if (this.isChasing && distToy > stopDist + 2) {
          targetX = txCenter - (dxToy / distToy) * stopDist;
          targetY = tyCenter - (dyToy / distToy) * stopDist - dogCenterOffsetY;
        } else {
          insideStopRing = true;
          targetX = this.petX;
          targetY = this.petY;
        }
      }
    } else if (!this.active) {
      this.isChasing = false;
      targetX = w * 0.5;
      targetY = h * 0.55;
    } else {
      this.isChasing = false;
    }

    const dx = targetX - this.petX;
    const dy = targetY - this.petY;
    const dist = Math.hypot(dx, dy);

    let vx = 0;
    let vy = 0;
    if (insideStopRing) {
      const decay = Math.exp(-16 * dtSec);
      this.velX *= decay;
      this.velY *= decay;
      if (Math.hypot(this.velX, this.velY) < 0.5) {
        this.velX = 0;
        this.velY = 0;
      }
    } else {
      if (isChaseMode) {
        const maxSpeed = isIdleApproach ? 92 : 320 * settings.followSpeed;
        const desiredSpeed = dist > 1.5 ? Math.min(maxSpeed, dist * (6.8 * settings.followSpeed)) : 0;
        if (dist > 1.0) {
          vx = (dx / dist) * desiredSpeed;
          vy = (dy / dist) * desiredSpeed;
        }
      } else {
        const stiffness = 18 * settings.followSpeed;
        const step = Math.min(1, stiffness * dtSec);
        vx = (dx * step) / Math.max(0.001, dtSec);
        vy = (dy * step) / Math.max(0.001, dtSec);
      }

      this.petX += vx * dtSec;
      this.petY += vy * dtSec;
      // Smooth low-pass velocity filtering to suppress tight micro-turn jitter
      this.velX = this.velX * 0.55 + vx * 0.45;
      this.velY = this.velY * 0.55 + vy * 0.45;
    }

    const speed = Math.hypot(this.velX, this.velY);

    const prevAction = this.action;
    const prevChewing = this.isChewingToy;

    // 4. Action selection: Interaction Burst -> Locomotion -> Weighted Idle State Machine
    if (this.burst) {
      this.action = this.burst.action;
      this.rollDir = this.burst.rollDir;
      this.speedScale = 1.05;
      this.isChewingToy = false;
    } else if (speed > 18) {
      this.idleMood = null;
      this.isChewingToy = false;
      if (insideStopRing) {
        // Cursor moved inside stop ring: brake without spinning away, keep facing toy
        if (distToy > 6) {
          const targetYaw = Math.atan2(dyToy, dxToy);
          this.updateDirectionAntiSpin(targetYaw, dtSec, now, 10 * settings.followSpeed);
        }
      } else if (dist > 6) {
        // Proximity yaw deadzone (dist > 6px) prevents spinning on tiny hand jitters near target
        const targetYaw = Math.atan2(this.velY, this.velX);
        this.updateDirectionAntiSpin(targetYaw, dtSec, now, 11.5 * settings.followSpeed);
      }

      if (speed > 175) {
        this.action = 'run';
        this.speedScale = clamp(speed / 285, 0.88, 1.48);
      } else {
        this.action = 'walk';
        this.speedScale = clamp(speed / 120, 0.78, 1.25);
      }
    } else {
      // Stationary: face pointer/toy cleanly in Chase mode (outside proximity jitter deadzone)
      const isAwakeIdle = settings.idleBehavior === 'awake' && canIdlePlay && idleMs > 1800;
      if (isChaseMode && distToy > 6 && !(isAwakeIdle && this.idleMood?.action === 'sit')) {
        const targetYaw = Math.atan2(dyToy, dxToy);
        this.updateDirectionAntiSpin(targetYaw, dtSec, now, 8);
      }

      if (!canIdlePlay || (settings.idleBehavior === 'awake' ? idleMs <= 1800 : idleMs < 2000)) {
        this.action = 'sit';
        this.speedScale = 1.0;
        this.isChewingToy = false;
      } else if (settings.idleBehavior === 'awake') {
        if (!this.idleMood || now >= this.idleMood.untilTs) {
          const duration = 3200 + Math.random() * 2600;
          const r = Math.random();
          if (r < 0.44) {
            this.idleMood = { action: 'sit', chewing: false, untilTs: now + duration };
            const lookAngles = [45, 90, 135] as const;
            this.awakeLookYaw = (lookAngles[Math.floor(Math.random() * lookAngles.length)] * Math.PI) / 180;
          } else if (r < 0.78) {
            this.idleMood = { action: 'pant', chewing: false, untilTs: now + duration };
          } else if (r < 0.88) {
            this.idleMood = { action: 'stretch', chewing: false, untilTs: now + duration };
          } else if (r < 0.94) {
            this.idleMood = { action: 'leftPaw', chewing: false, untilTs: now + duration };
          } else {
            this.idleMood = { action: 'rightPaw', chewing: false, untilTs: now + duration };
          }
        }
        if (this.idleMood.action === 'sit') {
          if (isChaseMode && distToy > 24) {
            this.updateDirectionAntiSpin(Math.atan2(dyToy, dxToy), dtSec, now, 6);
          } else {
            this.updateDirectionAntiSpin(this.awakeLookYaw, dtSec, now, 4.5);
          }
        }
        this.action = this.idleMood.action;
        this.isChewingToy = false;
        this.speedScale = 1.0;
      } else if (idleMs >= 18500) {
        this.action = 'sleep';
        this.speedScale = 1.0;
        this.isChewingToy = false;
      } else if (idleMs >= 15000) {
        this.action = 'lieDown';
        this.speedScale = 1.0;
        this.isChewingToy = false;
      } else if (isSnugglingToSleep) {
        this.action = 'sit';
        this.speedScale = 1.0;
        this.isChewingToy = false;
      } else if (settings.idleBehavior === 'calm') {
        this.action = idleMs > 9000 ? 'lieDown' : 'sit';
        this.speedScale = 1.0;
        this.isChewingToy = false;
      } else {
        // 2s - 15s Playful weighted random idle transitions
        if (!this.idleMood || now >= this.idleMood.untilTs) {
          const r = Math.random();
          if (hasOverlayToy && settings.approachToyOnIdle && r < 0.38) {
            // Chew/play with toy!
            this.idleMood = {
              action: 'pant',
              chewing: true,
              untilTs: now + 2200 + Math.random() * 1100,
            };
            // Gentle playful toy nudge at start if ball or resting
            if (settings.pointerMode === 'ball' && this.toyZ === 0 && now >= this.nextBatTs) {
              this.batToy(now, settings, Math.max(90, settings.petSize * 0.45 + settings.toySize * 0.5));
              this.idleMood.chewing = false;
            }
          } else if (r < 0.58) {
            this.idleMood = { action: 'stretch', chewing: false, untilTs: now + 2100 };
          } else if (r < 0.78) {
            this.idleMood = { action: 'pant', chewing: false, untilTs: now + 2400 };
          } else if (r < 0.88) {
            this.barkStartAnimMs = this.animTimeMs;
            this.idleMood = { action: 'bark', chewing: false, untilTs: now + 1150 };
            this.maybePlayIdleBarkSound(now, settings, 'bark', 1.0);
          } else {
            this.idleMood = { action: 'sit', chewing: false, untilTs: now + 2200 };
          }
        }

        // Occasional ball bat while playful (only when approaching overlay toy on idle)
        if (
          hasOverlayToy &&
          settings.approachToyOnIdle &&
          settings.pointerMode === 'ball' &&
          this.toyZ === 0 &&
          now >= this.nextBatTs &&
          this.idleMood.action !== 'stretch'
        ) {
          this.batToy(now, settings, Math.max(90, settings.petSize * 0.45 + settings.toySize * 0.5));
        }

        this.action = this.idleMood.action;
        this.isChewingToy = hasOverlayToy && settings.approachToyOnIdle && this.idleMood.chewing;
        this.speedScale = 1.0;
      }
    }

    this.isAirborneFall = false;
    if (prevAction === 'sleep' && this.action !== 'sleep' && !this.burst) {
      this.triggerBurst('wakeUp', 850, now);
      this.action = 'wakeUp';
      this.speedScale = 1.0;
      this.isChewingToy = false;
    }
    this.poseHint = this.burst?.poseHint;

    this.onPostActionStep(prevAction, prevChewing, now, settings);

    this.animTimeMs += dtMs * this.speedScale;

    // 5. Micro Dust Puffs when running fast
    this.stepDust(dtSec, now, settings);
  }

  private stepCalmPatrol(
    dtSec: number,
    now: number,
    settings: PomSettings,
    platform: WanderPlatform | null,
    platTopY: number,
    floorY: number,
  ): void {
    const w = this.boxW;
    const minX = Math.min(w * 0.45, Math.max(18, settings.petSize * 0.45));
    const maxX = Math.max(minX, w - minX);

    if (now < this.wanderPauseUntil) {
      this.velX *= Math.exp(-16 * dtSec);
      if (Math.abs(this.velX) < 1) this.velX = 0;
      if (
        settings.idleBehavior === 'awake' &&
        (this.wanderPauseAction === 'sleep' || this.wanderPauseAction === 'lieDown')
      ) {
        this.wanderPauseAction = 'sit';
        this.wanderPausePoseHint = undefined;
      }
      this.action = this.wanderPauseAction;
      this.poseHint = this.wanderPausePoseHint;
      this.speedScale = 1.0;
      return;
    }

    this.wanderPausePoseHint = undefined;
    if (this.action === 'sleep' && !this.burst) {
      this.triggerBurst('wakeUp', 850, now);
      this.action = 'wakeUp';
      this.poseHint = undefined;
      this.speedScale = 1.0;
      return;
    }

    if (this.wanderPatrolTargetX === null) {
      const canPerch =
        settings.windowPerchEnabled &&
        platform !== null &&
        !this.isPerched &&
        now >= this.perchBlockUntil &&
        platform.width >= 60 &&
        platTopY >= 24 &&
        floorY - platTopY > 24 &&
        floorY - platTopY <= Math.max(270, this.boxH * 0.85);

      if (canPerch && Math.random() < 0.35) {
        const innerPad = Math.min(20, platform.width * 0.2);
        this.wanderPatrolTargetX = clamp(
          platform.x + innerPad + Math.random() * Math.max(8, platform.width - innerPad * 2),
          minX,
          maxX,
        );
        this.wanderPatrolWantPerch = true;
      } else if (this.isPerched && Math.random() < 0.45) {
        const goLeft =
          platform !== null &&
          platform.x > minX + 40 &&
          (platform.x + platform.width > maxX - 40 || Math.random() < 0.5);
        this.wanderPatrolTargetX = goLeft
          ? clamp((platform?.x ?? 0) - 36 - Math.random() * 48, minX, maxX)
          : clamp(
              (platform?.x ?? 0) + (platform?.width ?? 0) + 36 + Math.random() * 48,
              minX,
              maxX,
            );
        this.wanderPatrolWantPerch = false;
      } else if (this.isPerched && platform) {
        const innerPad = Math.min(22, platform.width * 0.22);
        this.wanderPatrolTargetX = clamp(
          platform.x + innerPad + Math.random() * Math.max(8, platform.width - innerPad * 2),
          minX,
          maxX,
        );
        this.wanderPatrolWantPerch = false;
      } else {
        const span = Math.max(0, maxX - minX);
        let nextX = minX + Math.random() * span;
        if (span > 160 && Math.abs(nextX - this.petX) < 80) {
          nextX =
            this.petX < w * 0.5
              ? clamp(this.petX + 100 + Math.random() * Math.max(0, maxX - this.petX - 100), minX, maxX)
              : clamp(minX + Math.random() * Math.max(0, this.petX - 100 - minX), minX, maxX);
        }
        this.wanderPatrolTargetX = nextX;
        this.wanderPatrolWantPerch = false;
      }
    }

    const dx = this.wanderPatrolTargetX - this.petX;
    if (
      this.wanderPatrolWantPerch &&
      platform &&
      !this.isPerched &&
      now >= this.perchBlockUntil &&
      Math.abs(this.velY) < 1
    ) {
      const jumpH = this.petY - platTopY;
      if (jumpH <= 260) {
        if (Math.abs(dx) < Math.min(90, platform.width * 0.45)) {
          const effectiveH = Math.max(28, jumpH + 24);
          this.velY = -clamp(Math.sqrt(2 * 1400 * effectiveH), 260, 1900);
          const tApex = Math.abs(this.velY) / 1400;
          this.velX = clamp(dx / Math.max(0.25, tApex), -220, 220);
          this.wanderPatrolWantPerch = false;
          this.action = 'run';
          this.speedScale = 1.05;
          return;
        }
      } else {
        const { side, edgeX } = this.chooseClimbEdge(platform, settings.petSize, minX, maxX);
        const dxEdge = edgeX - this.petX;
        if (Math.abs(dxEdge) <= 10) {
          this.petX = edgeX;
          this.isClimbingWindow = true;
          this.climbSide = side;
          this.climbTargetY = platTopY;
          this.climbFinalTargetX = this.wanderPatrolTargetX;
          this.wanderPatrolWantPerch = false;
          this.wanderPatrolTargetX = null;
          this.velX = 0;
          this.velY = 0;
          this.action = 'run';
          this.speedScale = 1.15;
          return;
        }
        const climbWalkSpeed = 120 * settings.followSpeed;
        const dirSign = dxEdge >= 0 ? 1 : -1;
        this.velX = dirSign * climbWalkSpeed;
        this.petX = clamp(this.petX + this.velX * dtSec, minX, maxX);
        const targetYaw = dirSign > 0 ? (25 * Math.PI) / 180 : (155 * Math.PI) / 180;
        this.updateDirectionAntiSpin(targetYaw, dtSec, now, 10);
        this.action = climbWalkSpeed > 175 ? 'run' : 'walk';
        this.speedScale = clamp(climbWalkSpeed / 120, 0.82, 1.25);
        return;
      }
    }

    if (Math.abs(dx) <= 6) {
      this.wanderPatrolTargetX = null;
      this.wanderPatrolWantPerch = false;
      this.velX = 0;
      this.wanderCalmStreak += 1;

      const r = Math.random();
      this.wanderPausePoseHint = undefined;
      if (settings.idleBehavior === 'awake') {
        if (r < 0.24) {
          this.wanderPauseAction = 'sit';
          this.wanderPausePoseHint = 'peek';
        } else {
          this.wanderPauseAction = r < 0.54 ? 'sit' : r < 0.84 ? 'pant' : 'stretch';
        }
      } else if (settings.idleBehavior === 'calm') {
        if (this.wanderCalmStreak >= 2 && r < 0.52) {
          this.wanderPauseAction = 'sleep';
        } else if (r < 0.72) {
          this.wanderPauseAction = 'sit';
          if (r >= 0.52) this.wanderPausePoseHint = 'peek';
        } else {
          this.wanderPauseAction = 'lieDown';
        }
      } else {
        if (this.wanderCalmStreak >= 3 && r < 0.42) {
          this.wanderPauseAction = 'sleep';
        } else if (r < 0.24) {
          this.wanderPauseAction = 'sit';
          this.wanderPausePoseHint = 'peek';
        } else if (r < 0.46) {
          this.wanderPauseAction = 'sit';
        } else if (r < 0.74) {
          this.wanderPauseAction = 'pant';
        } else {
          this.wanderPauseAction = 'stretch';
        }
      }

      this.wanderPauseUntil =
        now +
        (this.wanderPauseAction === 'sleep'
          ? 4800 + Math.random() * 2800
          : 2000 + Math.random() * 2400);
      this.action = this.wanderPauseAction;
      this.poseHint = this.wanderPausePoseHint;
      this.speedScale = 1.0;
      return;
    }

    const walkSpeed = 76 * settings.followSpeed;
    const dirSign = dx >= 0 ? 1 : -1;
    this.velX = dirSign * walkSpeed;
    this.petX = clamp(this.petX + this.velX * dtSec, minX, maxX);
    const targetYaw = dirSign > 0 ? (25 * Math.PI) / 180 : (155 * Math.PI) / 180;
    this.updateDirectionAntiSpin(targetYaw, dtSec, now, 9);
    this.action = 'walk';
    this.speedScale = clamp(walkSpeed / 95, 0.78, 1.15);
  }

  stepWander(dtSec: number, dtMs: number, now: number, settings: PomSettings): void {
    const w = this.boxW;
    const toyMode = this.getEffectiveToyMode(settings);
    const hasOverlayToy = toyMode !== null && !this.nativeToyCursorActive;

    if (this.burst && now >= this.burst.endTs) {
      this.burst = null;
    }

    this.stepToyPhysics(dtSec, toyMode, hasOverlayToy);

    const floorY = this.getWanderFloorY(settings.petSize);
    const platform = settings.windowPerchEnabled ? this.wanderPlatform : null;
    const platTopY = platform ? this.getPlatformTopY(platform, settings.petSize, floorY) : floorY;
    const overPlatform = platform !== null && this.isOverPlatform(this.petX, platform);

    if (this.isPerched && (!platform || !overPlatform)) {
      this.isPerched = false;
    }

    if (this.isGloveDragging) {
      this.stepHoverFade(dtSec, 1.0);
      const prevAction = this.action;
      const prevChewing = this.isChewingToy;
      this.isAirborneFall = false;
      this.action = 'bothPaws';
      this.poseHint = 'carried';
      this.speedScale = 1.0;
      this.isChewingToy = false;
      this.onPostActionStep(prevAction, prevChewing, now, settings);
      this.animTimeMs += dtMs;
      this.stepDust(dtSec, now, settings);
      return;
    }

    if (this.isSideHiding !== 0) {
      this.stepHoverFade(dtSec, 1.0);
      const prevAction = this.action;
      const prevChewing = this.isChewingToy;
      this.isAirborneFall = false;
      this.isChewingToy = false;
      this.velX = 0;
      this.velY = 0;
      this.petX =
        this.isSideHiding === -1
          ? Math.max(8, settings.petSize * 0.16)
          : w - Math.max(8, settings.petSize * 0.16);
      this.petY = clamp(this.petY, Math.max(28, settings.petSize * 0.45), floorY - 14);
      if (this.active) {
        const dyPtr = this.pointerY - (this.petY + settings.petSize * 0.14);
        const dxInward =
          this.isSideHiding === -1
            ? Math.max(24, this.pointerX - this.petX)
            : Math.min(-24, this.pointerX - this.petX);
        this.updateDirectionAntiSpin(Math.atan2(dyPtr, dxInward), dtSec, now, 7);
      }
      if (this.burst) {
        this.action = this.burst.action;
        this.rollDir = this.burst.rollDir;
        this.poseHint = this.burst.poseHint;
        this.speedScale = 1.05;
      } else {
        this.action = 'sit';
        this.poseHint = 'peek';
        this.speedScale = 1.0;
      }
      this.onPostActionStep(prevAction, prevChewing, now, settings);
      this.animTimeMs += dtMs * this.speedScale;
      this.stepDust(dtSec, now, settings);
      return;
    }

    if (this.isClimbingWindow) {
      this.stepHoverFade(dtSec, 1.0);
      if (!platform || now < this.perchBlockUntil || platform.width < 48) {
        this.isClimbingWindow = false;
        this.climbFinalTargetX = null;
        this.velY = 0;
      } else {
        const prevAction = this.action;
        const prevChewing = this.isChewingToy;
        const margin = Math.min(w * 0.45, Math.max(12, settings.petSize * 0.35));
        const edgePad = Math.max(8, settings.petSize * 0.16);
        this.petX =
          this.climbSide === -1
            ? clamp(platform.x - edgePad, margin, w - margin)
            : clamp(platform.x + platform.width + edgePad, margin, w - margin);
        this.climbTargetY = platTopY;
        this.petY -= 210 * dtSec;
        this.velX = 0;
        this.velY = -210;
        this.yawRad = this.climbSide === -1 ? 0 : Math.PI;
        this.direction = this.climbSide === -1 ? 'e' : 'w';
        this.isAirborneFall = false;
        this.isChewingToy = false;
        this.poseHint = undefined;
        this.action = 'run';
        this.speedScale = 1.15;

        if (this.petY <= this.climbTargetY) {
          this.petY = this.climbTargetY;
          this.velY = 0;
          this.isClimbingWindow = false;
          this.isPerched = true;
          const stepInX =
            this.climbSide === -1
              ? platform.x + Math.min(24, platform.width * 0.25)
              : platform.x + platform.width - Math.min(24, platform.width * 0.25);
          this.petX = clamp(stepInX, margin, w - margin);
          if (this.climbFinalTargetX !== null) {
            this.wanderPatrolTargetX = clamp(
              this.climbFinalTargetX,
              platform.x + 14,
              platform.x + platform.width - 14,
            );
            this.climbFinalTargetX = null;
          } else {
            this.wanderPauseAction = 'pant';
            this.wanderPauseUntil = now + 1800;
          }
        }

        this.onPostActionStep(prevAction, prevChewing, now, settings);
        this.animTimeMs += dtMs * this.speedScale;
        this.stepDust(dtSec, now, settings);
        return;
      }
    }

    const canLandOnPlat =
      platform !== null &&
      now >= this.perchBlockUntil &&
      overPlatform &&
      this.velY >= 0 &&
      this.petY <= platTopY + 10;
    const supportY = this.isPerched || canLandOnPlat ? platTopY : floorY;
    const isAirborne = this.petY < supportY - 0.5 || this.velY < -1;

    if (isAirborne) {
      this.stepHoverFade(dtSec, 1.0);
      const prevAction = this.action;
      const prevChewing = this.isChewingToy;
      this.isChewingToy = false;
      this.velY += 1400 * dtSec;
      this.petY += this.velY * dtSec;
      this.petX = clamp(this.petX + this.velX * dtSec, 18, w - 18);

      const overNow = platform !== null && this.isOverPlatform(this.petX, platform);
      const targetLandY =
        supportY === platTopY && platform !== null && overNow && now >= this.perchBlockUntil
          ? platTopY
          : floorY;

      let landed = false;
      if (this.petY >= targetLandY) {
        landed = true;
        this.petY = targetLandY;
        const impactVel = this.velY;
        this.velY = 0;
        this.velX *= 0.35;
        this.isPerched =
          targetLandY === platTopY && platform !== null && overNow && now >= this.perchBlockUntil;

        if (this.tumbleOnLandingBark) {
          this.tumbleOnLandingBark = false;
          this.triggerBurst('bark', 580, now);
          this.maybePlayIdleBarkSound(now, settings, 'bark', 1.0);
        } else if (this.wasGloveAirborne) {
          this.wasGloveAirborne = false;
          if (impactVel > 160) {
            this.rollDir = this.velX >= 0 ? 1 : -1;
            this.triggerBurst('roll', 520, now);
          }
        }
      }

      const isShakenRoll = this.burst?.action === 'roll';
      this.isAirborneFall = !landed && this.velY > 140 && !isShakenRoll;

      if (this.burst) {
        this.action = this.burst.action;
        this.rollDir = this.burst.rollDir;
        this.speedScale = 1.05;
        this.poseHint = this.isAirborneFall ? 'fall' : this.burst.poseHint;
      } else {
        this.action = this.velY < 0 ? 'run' : 'bothPaws';
        this.speedScale = 1.0;
        this.poseHint = this.isAirborneFall ? 'fall' : undefined;
      }
      this.onPostActionStep(prevAction, prevChewing, now, settings);
      this.animTimeMs += dtMs * this.speedScale;
      this.stepDust(dtSec, now, settings);
      return;
    }

    // Grounded on floor or platform
    this.isAirborneFall = false;
    this.poseHint = undefined;
    this.petY = supportY;
    this.velY = 0;
    const prevAction = this.action;
    const prevChewing = this.isChewingToy;
    this.isChewingToy = false;

    const torsoY = this.petY + settings.petSize * 0.14;
    const margin = Math.min(w * 0.45, Math.max(18, settings.petSize * 0.45));

    if (this.callTarget && now >= this.callTarget.untilTs) {
      this.callTarget = null;
    }

    if (this.callTarget) {
      this.stepHoverFade(dtSec, 1.0);
      const dxCall = this.callTarget.x - this.petX;
      const jumpH = this.petY - platTopY;
      if (
        this.callTarget.wantPerch &&
        platform !== null &&
        !this.isPerched &&
        now >= this.perchBlockUntil &&
        floorY - platTopY <= Math.max(270, this.boxH * 0.9)
      ) {
        if (jumpH <= 260) {
          if (Math.abs(dxCall) < Math.min(95, platform.width * 0.48)) {
            const effectiveH = Math.max(28, jumpH + 24);
            this.velY = -clamp(Math.sqrt(2 * 1400 * effectiveH), 260, 1900);
            const tApex = Math.abs(this.velY) / 1400;
            this.velX = clamp(dxCall / Math.max(0.25, tApex), -240, 240);
            this.callTarget = null;
            this.action = 'run';
            this.speedScale = 1.15;
          } else {
            const dirSign = dxCall >= 0 ? 1 : -1;
            const runSpeed = Math.max(260, 320 * settings.followSpeed);
            this.velX = dirSign * runSpeed;
            this.petX = clamp(this.petX + this.velX * dtSec, margin, w - margin);
            this.updateDirectionAntiSpin(dirSign > 0 ? (25 * Math.PI) / 180 : (155 * Math.PI) / 180, dtSec, now, 14);
            this.action = 'run';
            this.speedScale = clamp(runSpeed / 260, 1.0, 1.45);
          }
        } else {
          const { side, edgeX } = this.chooseClimbEdge(platform, settings.petSize, margin, w - margin);
          const dxEdge = edgeX - this.petX;
          if (Math.abs(dxEdge) <= 12) {
            this.petX = edgeX;
            this.isClimbingWindow = true;
            this.climbSide = side;
            this.climbTargetY = platTopY;
            this.climbFinalTargetX = this.callTarget.x;
            this.callTarget = null;
            this.velX = 0;
            this.velY = 0;
            this.action = 'run';
            this.speedScale = 1.15;
          } else {
            const dirSign = dxEdge >= 0 ? 1 : -1;
            const runSpeed = Math.max(260, 320 * settings.followSpeed);
            this.velX = dirSign * runSpeed;
            this.petX = clamp(this.petX + this.velX * dtSec, margin, w - margin);
            this.updateDirectionAntiSpin(dirSign > 0 ? (25 * Math.PI) / 180 : (155 * Math.PI) / 180, dtSec, now, 14);
            this.action = 'run';
            this.speedScale = clamp(runSpeed / 260, 1.0, 1.45);
          }
        }
      } else if (Math.abs(dxCall) > 8) {
        const dirSign = dxCall >= 0 ? 1 : -1;
        const runSpeed = Math.max(260, 320 * settings.followSpeed);
        this.velX = dirSign * runSpeed;
        this.petX = clamp(this.petX + this.velX * dtSec, margin, w - margin);
        this.updateDirectionAntiSpin(dirSign > 0 ? (25 * Math.PI) / 180 : (155 * Math.PI) / 180, dtSec, now, 14);
        this.action = 'run';
        this.speedScale = clamp(runSpeed / 260, 1.0, 1.45);
      } else {
        const target = this.callTarget;
        this.callTarget = null;
        this.velX = 0;
        this.wanderPauseAction = 'pant';
        this.wanderPauseUntil = now + 2200;
        const dyCall = target.y - torsoY;
        if (Math.hypot(dxCall, dyCall) > 6) {
          this.updateDirectionAntiSpin(Math.atan2(dyCall, dxCall), dtSec, now, 12);
        }
        this.action = 'pant';
        this.speedScale = 1.0;
      }
      this.onPostActionStep(prevAction, prevChewing, now, settings);
      this.animTimeMs += dtMs * this.speedScale;
      this.stepDust(dtSec, now, settings);
      return;
    }

    if (settings.wanderTool === 'toy') {
      this.stepHoverFade(dtSec, 1.0);
      const center = this.getVisualToyCenter(settings);
      const dxToy = center.x - this.petX;
      const dyToy = center.y - torsoY;
      const distToy = Math.hypot(dxToy, dyToy);
      const stopDist = settings.toyFollowDistance;
      const wakeDist = stopDist + Math.max(20, stopDist * 0.22);

      if (!this.isChasing) {
        if (distToy > wakeDist) this.isChasing = true;
      } else if (distToy <= stopDist + 4) {
        this.isChasing = false;
      }

      const toyJumpH = this.petY - platTopY;
      if (
        settings.windowPerchEnabled &&
        platform !== null &&
        !this.isPerched &&
        now >= this.perchBlockUntil &&
        center.y <= platform.y + 10 &&
        this.isOverPlatform(center.x, platform) &&
        floorY - platTopY <= Math.max(270, this.boxH * 0.85) &&
        (toyJumpH > 260 || Math.abs(this.petX - center.x) < 130)
      ) {
        if (toyJumpH <= 260) {
          const effectiveH = Math.max(28, toyJumpH + 24);
          this.velY = -clamp(Math.sqrt(2 * 1400 * effectiveH), 260, 1900);
          const tApex = Math.abs(this.velY) / 1400;
          this.velX = clamp(dxToy / Math.max(0.25, tApex), -220, 220);
          this.action = 'run';
          this.speedScale = 1.05;
        } else {
          const { side, edgeX } = this.chooseClimbEdge(platform, settings.petSize, margin, w - margin);
          const dxEdge = edgeX - this.petX;
          if (Math.abs(dxEdge) <= 12) {
            this.petX = edgeX;
            this.isClimbingWindow = true;
            this.climbSide = side;
            this.climbTargetY = platTopY;
            this.climbFinalTargetX = clamp(center.x, platform.x + 14, platform.x + platform.width - 14);
            this.velX = 0;
            this.velY = 0;
            this.action = 'run';
            this.speedScale = 1.15;
          } else {
            const dirSign = dxEdge >= 0 ? 1 : -1;
            const runSpeed = 280 * settings.followSpeed;
            this.velX = dirSign * runSpeed;
            this.petX = clamp(this.petX + this.velX * dtSec, margin, w - margin);
            this.updateDirectionAntiSpin(dirSign > 0 ? (25 * Math.PI) / 180 : (155 * Math.PI) / 180, dtSec, now, 12);
            this.action = 'run';
            this.speedScale = clamp(runSpeed / 260, 0.9, 1.45);
          }
        }
      } else if (this.isChasing && Math.abs(dxToy) > stopDist * 0.75) {
        const dirSign = dxToy >= 0 ? 1 : -1;
        const targetX = clamp(center.x - dirSign * stopDist * 0.7, margin, w - margin);
        const moveDx = targetX - this.petX;
        const maxSpeed = 300 * settings.followSpeed;
        const speed = Math.min(maxSpeed, Math.abs(moveDx) * (6.2 * settings.followSpeed));
        this.velX = (moveDx >= 0 ? 1 : -1) * speed;
        this.petX = clamp(this.petX + this.velX * dtSec, margin, w - margin);
        this.updateDirectionAntiSpin(Math.atan2(dyToy, dxToy), dtSec, now, 11 * settings.followSpeed);
        if (this.burst) {
          this.action = this.burst.action;
          this.rollDir = this.burst.rollDir;
          this.poseHint = this.burst.poseHint;
          this.speedScale = 1.05;
        } else if (speed > 175) {
          this.action = 'run';
          this.speedScale = clamp(speed / 285, 0.88, 1.48);
        } else if (speed > 18) {
          this.action = 'walk';
          this.speedScale = clamp(speed / 120, 0.78, 1.25);
        } else {
          this.action = 'sit';
          this.speedScale = 1.0;
        }
      } else {
        this.velX *= Math.exp(-16 * dtSec);
        if (Math.abs(this.velX) < 1) this.velX = 0;
        if (distToy > 6) {
          this.updateDirectionAntiSpin(Math.atan2(dyToy, dxToy), dtSec, now, 9);
        }
        if (this.burst) {
          this.action = this.burst.action;
          this.rollDir = this.burst.rollDir;
          this.poseHint = this.burst.poseHint;
          this.speedScale = 1.05;
        } else if (
          hasOverlayToy &&
          settings.approachToyOnIdle &&
          now - this.lastMoveTs > 2200 &&
          distToy <= stopDist + 24
        ) {
          this.action = 'pant';
          this.isChewingToy = true;
          this.speedScale = 1.0;
        } else {
          this.action = now - this.lastMoveTs > 2200 ? 'pant' : 'sit';
          this.speedScale = 1.0;
        }
      }
    } else if (settings.wanderTool === 'glove') {
      this.stepHoverFade(dtSec, 1.0);
      if (this.burst) {
        this.velX *= Math.exp(-16 * dtSec);
        this.action = this.burst.action;
        this.rollDir = this.burst.rollDir;
        this.poseHint = this.burst.poseHint;
        this.speedScale = 1.05;
      } else {
        this.stepCalmPatrol(dtSec, now, settings, platform, platTopY, floorY);
        if (this.active && now < this.wanderPauseUntil) {
          const dxPtr = this.pointerX - this.petX;
          const dyPtr = this.pointerY - torsoY;
          if (Math.hypot(dxPtr, dyPtr) < 150) {
            this.updateDirectionAntiSpin(Math.atan2(dyPtr, dxPtr), dtSec, now, 7);
          }
        }
      }
    } else {
      // wanderTool === 'normal': Ghost-Fade / Watch / 3-Ring Flee Radar
      const dxPtr = this.pointerX - this.petX;
      const dyPtr = this.pointerY - torsoY;
      const d = this.active ? Math.hypot(dxPtr, dyPtr) : Infinity;
      const reaction = settings.wanderCursorReaction;

      if (reaction === 'fade') {
        this.stepHoverFade(dtSec, d <= settings.wanderAvoidRadius ? 0.26 : 1.0);
        if (d <= settings.wanderAvoidRadius) {
          // Stay calmly resting or watching so the user can read/click straight through
          this.wanderPatrolTargetX = null;
          this.wanderPatrolWantPerch = false;
          this.velX *= Math.exp(-16 * dtSec);
          if (Math.abs(this.velX) < 1) this.velX = 0;
          if (this.burst) {
            this.action = this.burst.action;
            this.rollDir = this.burst.rollDir;
            this.poseHint = this.burst.poseHint;
            this.speedScale = 1.05;
          } else if (prevAction === 'sleep' || prevAction === 'lieDown') {
            this.action = prevAction;
            this.speedScale = 1.0;
          } else {
            this.updateDirectionAntiSpin(Math.atan2(dyPtr, dxPtr), dtSec, now, 7);
            this.action = 'sit';
            this.speedScale = 1.0;
          }
        } else if (this.burst) {
          this.velX *= Math.exp(-16 * dtSec);
          this.action = this.burst.action;
          this.rollDir = this.burst.rollDir;
          this.poseHint = this.burst.poseHint;
          this.speedScale = 1.05;
        } else {
          this.stepCalmPatrol(dtSec, now, settings, platform, platTopY, floorY);
        }
      } else if (reaction === 'watch') {
        this.stepHoverFade(dtSec, 1.0);
        if (d <= Math.max(220, settings.wanderAvoidRadius * 1.5)) {
          this.wanderPatrolTargetX = null;
          this.wanderPatrolWantPerch = false;
          this.wanderPauseUntil = 0;
          this.velX *= Math.exp(-16 * dtSec);
          if (Math.abs(this.velX) < 1) this.velX = 0;
          this.updateDirectionAntiSpin(Math.atan2(dyPtr, dxPtr), dtSec, now, 9);
          if (this.burst) {
            this.action = this.burst.action;
            this.rollDir = this.burst.rollDir;
            this.poseHint = this.burst.poseHint;
            this.speedScale = 1.05;
          } else {
            this.action = 'sit';
            this.speedScale = 1.0;
          }
        } else if (this.burst) {
          this.velX *= Math.exp(-16 * dtSec);
          this.action = this.burst.action;
          this.rollDir = this.burst.rollDir;
          this.poseHint = this.burst.poseHint;
          this.speedScale = 1.05;
        } else {
          this.stepCalmPatrol(dtSec, now, settings, platform, platTopY, floorY);
        }
      } else {
        // reaction === 'flee': 3-Ring Radar
        this.stepHoverFade(dtSec, 1.0);
        if (d <= settings.wanderAvoidRadius) {
          // Ring 1: Flee!
          this.wanderPatrolTargetX = null;
          this.wanderPatrolWantPerch = false;
          this.wanderPauseUntil = 0;
          this.wanderCalmStreak = 0;

          let escapeX = this.pointerX >= this.petX ? margin : w - margin;
          if (
            (escapeX === margin &&
              this.petX <= margin + 14 &&
              this.pointerX - margin < settings.wanderAvoidRadius * 0.6) ||
            (escapeX === w - margin &&
              this.petX >= w - margin - 14 &&
              w - margin - this.pointerX < settings.wanderAvoidRadius * 0.6)
          ) {
            escapeX = escapeX === margin ? w - margin : margin;
          }

          const dirSign = escapeX >= this.petX ? 1 : -1;
          const fleeSpeed = Math.max(230, 290 * settings.followSpeed);
          this.velX = dirSign * fleeSpeed;
          this.petX = clamp(this.petX + this.velX * dtSec, margin, w - margin);
          this.updateDirectionAntiSpin(dirSign > 0 ? 0 : Math.PI, dtSec, now, 16);

          if (now >= this.wanderBarkCooldownUntil) {
            this.wanderBarkCooldownUntil = now + 4500;
            this.triggerBurst('bark', 340, now);
            this.maybePlayIdleBarkSound(now, settings, 'bark', 1.0);
          }

          if (this.burst) {
            this.action = this.burst.action;
            this.rollDir = this.burst.rollDir;
            this.poseHint = this.burst.poseHint;
            this.speedScale = 1.05;
          } else {
            this.action = 'run';
            this.speedScale = clamp(fleeSpeed / 260, 1.0, 1.45);
          }
        } else if (d <= settings.wanderAvoidRadius * 1.45) {
          // Ring 2: Alert (perked pant/stretch facing pointer)
          this.wanderPatrolTargetX = null;
          this.wanderPatrolWantPerch = false;
          this.wanderPauseUntil = 0;
          this.velX *= Math.exp(-16 * dtSec);
          if (Math.abs(this.velX) < 1) this.velX = 0;
          this.updateDirectionAntiSpin(Math.atan2(dyPtr, dxPtr), dtSec, now, 12);
          if (this.burst) {
            this.action = this.burst.action;
            this.rollDir = this.burst.rollDir;
            this.poseHint = this.burst.poseHint;
            this.speedScale = 1.05;
          } else {
            this.action = 'pant';
            this.speedScale = 1.1;
          }
        } else if (d <= 280) {
          // Ring 3: Awareness (sit facing pointer)
          this.wanderPatrolTargetX = null;
          this.wanderPatrolWantPerch = false;
          this.wanderPauseUntil = 0;
          this.velX *= Math.exp(-16 * dtSec);
          if (Math.abs(this.velX) < 1) this.velX = 0;
          this.updateDirectionAntiSpin(Math.atan2(dyPtr, dxPtr), dtSec, now, 9);
          if (this.burst) {
            this.action = this.burst.action;
            this.rollDir = this.burst.rollDir;
            this.poseHint = this.burst.poseHint;
            this.speedScale = 1.05;
          } else {
            this.action = 'sit';
            this.speedScale = 1.0;
          }
        } else {
          // Ring 4: Calm Patrol & Perch
          if (this.burst) {
            this.velX *= Math.exp(-16 * dtSec);
            this.action = this.burst.action;
            this.rollDir = this.burst.rollDir;
            this.poseHint = this.burst.poseHint;
            this.speedScale = 1.05;
          } else {
            this.stepCalmPatrol(dtSec, now, settings, platform, platTopY, floorY);
          }
        }
      }
    }

    this.onPostActionStep(prevAction, prevChewing, now, settings);

    this.animTimeMs += dtMs * this.speedScale;
    this.stepDust(dtSec, now, settings);
  }

  private batToy(now: number, settings: PomSettings, reachPx = 90): void {
    const center = this.getVisualToyCenter(settings);
    const dx = center.x - this.petX;
    const dy = center.y - (this.petY + settings.petSize * 0.14);
    const distToToy = Math.hypot(dx, dy);
    if (distToToy <= reachPx) {
      const baseAngle = Math.atan2(dy, dx);
      const nudgeAngle = baseAngle + (this.batCount % 2 === 0 ? 0.55 : -0.55);
      const impulse = 54 + (this.batCount % 3) * 14;
      this.toyVx = Math.cos(nudgeAngle) * impulse;
      this.toyVy = Math.sin(nudgeAngle) * impulse;
      this.toyVz = 64;
      this.toySparkle = 1.0;
      this.batCount += 1;
      this.nextBatTs = now + (this.batCount % 2 === 0 ? 3200 : 2100);
    }
  }

  /**
   * Lets two Wander pets passing within 95 px pause briefly (~1.6s, 15s cooldown)
   * and greet each other with "♥" / pant / leftPaw.
   */
  interactWithPeer(
    otherX: number,
    otherY: number,
    settings: PomSettings,
    now = performance.now(),
  ): boolean {
    if (
      settings.cursorMode === 'normal' ||
      settings.companionMode !== 'wander' ||
      this.isGloveDragging ||
      this.isClimbingWindow ||
      this.isSideHiding !== 0 ||
      this.isAirborneFall ||
      this.burst !== null ||
      now < this.peerInteractCooldownUntil
    ) {
      return false;
    }

    const dx = otherX - this.petX;
    const dy = otherY - this.petY;
    const dist = Math.hypot(dx, dy);
    if (dist > 95 || dist < 1) {
      return false;
    }

    this.peerInteractCooldownUntil = now + 15_000;
    this.wanderPatrolTargetX = null;
    this.wanderPatrolWantPerch = false;
    this.velX = 0;

    const targetYaw = Math.atan2(dy, dx);
    this.yawRad = targetYaw;
    this.direction = resolveDirectionWithHysteresis(targetYaw, this.direction);

    const greetAction: ActionId = Math.random() < 0.5 ? 'pant' : 'leftPaw';
    this.wanderPauseAction = greetAction;
    this.wanderPausePoseHint = undefined;
    this.wanderPauseUntil = now + 1600;

    this.happyBubbleText = UI_STRINGS[settings.lang].petHeart;
    this.happyWoofStartAnimMs = this.animTimeMs;
    this.happyWoofUntilTs = now + 1450;
    this.triggerBurst(greetAction, 1550, now);
    return true;
  }

  /**
   * Renders toy pointer, micro dust puffs, and crisp unclipped speech bubbles (Woof! / Zzz) onto fxCtx.
   */
  renderFx(
    fxCtx: CanvasRenderingContext2D,
    settings: PomSettings,
    isDarkAtPoint?: (x: number, y: number) => boolean,
    skipClearAndToy = false,
  ): void {
    if (!skipClearAndToy) {
      fxCtx.clearRect(0, 0, this.boxW, this.boxH);
    }
    const checkDark = isDarkAtPoint ?? ((x: number) => x > this.boxW * 0.5);

    const effectiveOpacity = this.getEffectiveOpacity(settings.opacity);

    // 1. Micro Dust Puffs
    for (const p of this.dust) {
      const t = p.age / p.life;
      const alpha = (1 - t) * (1 - t) * 0.55 * effectiveOpacity;
      const onDark = checkDark(p.x, p.y);
      fxCtx.beginPath();
      fxCtx.arc(p.x, p.y, p.radius, 0, Math.PI * 2);
      fxCtx.fillStyle = onDark
        ? `rgba(225, 228, 238, ${alpha.toFixed(3)})`
        : `rgba(148, 142, 130, ${alpha.toFixed(3)})`;
      fxCtx.fill();
    }

    if (settings.cursorMode === 'normal') return;

    // 2. Toy Pointer (Tennis Ball or Diagonal Mini Bone — hidden when Windows native toy cursor is active or in OS Cursor mode)
    const toyMode = this.getEffectiveToyMode(settings);
    if (!skipClearAndToy && (toyMode === 'ball' || toyMode === 'bone')) {
      if (!this.nativeToyCursorActive) {
        const tx = this.toyX;
        const ty = this.toyY - this.toyZ * 0.35;
        const tSize = settings.toySize;
        const onDark = checkDark(tx, ty);

        if (this.toySparkle > 0.02) {
          const sp = 1 - this.toySparkle;
          fxCtx.save();
          fxCtx.beginPath();
          fxCtx.arc(this.toyX + tSize * 0.35, this.toyY + tSize * 0.35, tSize * 0.5 + sp * 12, 0, Math.PI * 2);
          fxCtx.strokeStyle = `rgba(224, 166, 58, ${(this.toySparkle * 0.72).toFixed(3)})`;
          fxCtx.lineWidth = 1.6;
          fxCtx.stroke();
          fxCtx.restore();
        }

        if (toyMode === 'ball') {
          const r = tSize * 0.42;
          const cx = tx + r * 0.707;
          const cy = ty + r * 0.707;

          const shScale = clamp(1 - this.toyZ / 60, 0.55, 1);
          fxCtx.beginPath();
          fxCtx.ellipse(
            this.toyX + r * 0.707,
            this.toyY + r * 0.707 + r * 0.92,
            r * 0.92 * shScale,
            r * 0.34 * shScale,
            0,
            0,
            Math.PI * 2,
          );
          fxCtx.fillStyle = onDark ? 'rgba(0,0,0,0.42)' : 'rgba(18,20,26,0.16)';
          fxCtx.fill();

          fxCtx.save();
          fxCtx.globalAlpha = settings.opacity;
          fxCtx.translate(cx, cy);
          fxCtx.rotate(this.toySpin);

          fxCtx.beginPath();
          fxCtx.arc(0, 0, r, 0, Math.PI * 2);
          fxCtx.fillStyle = settings.ballColor;
          fxCtx.fill();
          fxCtx.lineWidth = Math.max(1.2, tSize * 0.065);
          fxCtx.strokeStyle = '#2A2622';
          fxCtx.stroke();

          fxCtx.beginPath();
          fxCtx.arc(-r * 0.52, 0, r * 0.62, -Math.PI * 0.42, Math.PI * 0.42);
          fxCtx.strokeStyle = '#FFFFFF';
          fxCtx.lineWidth = Math.max(1.1, tSize * 0.065);
          fxCtx.stroke();

          fxCtx.beginPath();
          fxCtx.arc(r * 0.52, 0, r * 0.62, Math.PI * 0.58, Math.PI * 1.42);
          fxCtx.stroke();

          fxCtx.beginPath();
          fxCtx.arc(-r * 0.34, -r * 0.34, Math.max(1.2, r * 0.20), 0, Math.PI * 2);
          fxCtx.fillStyle = 'rgba(255,255,255,0.78)';
          fxCtx.fill();
          fxCtx.restore();
        } else {
          // Diagonal Mini Bone (-42° OS-arrow angle while cursor, smoothly horizontal while chewing!)
          const len = tSize * 1.05;
          const kr = tSize * 0.145;
          const sw = tSize * 0.095;
          const rotRad = this.toyAngleRad + this.toySpin;

          const shScale = clamp(1 - this.toyZ / 60, 0.55, 1);
          fxCtx.beginPath();
          fxCtx.ellipse(
            this.toyX + len * 0.34,
            this.toyY + len * 0.44,
            len * 0.42 * shScale,
            tSize * 0.14 * shScale,
            0.55,
            0,
            Math.PI * 2,
          );
          fxCtx.fillStyle = onDark ? 'rgba(0,0,0,0.40)' : 'rgba(18,20,26,0.15)';
          fxCtx.fill();

          fxCtx.save();
          fxCtx.globalAlpha = settings.opacity;
          fxCtx.translate(tx, ty);
          fxCtx.rotate(rotRad);

          const x0 = kr * 0.95;
          const x1 = len - kr * 0.95;
          const ky = kr * 0.72;

          fxCtx.fillStyle = settings.boneColor;
          fxCtx.strokeStyle = '#2A2622';
          fxCtx.lineWidth = Math.max(1.2, tSize * 0.062);

          fxCtx.beginPath();
          fxCtx.roundRect(x0, -sw, x1 - x0, sw * 2, sw * 0.6);
          fxCtx.fill();
          fxCtx.stroke();

          const knobs: [number, number][] = [
            [x0, -ky],
            [x0, ky],
            [x1, -ky],
            [x1, ky],
          ];
          for (const [kx, kyy] of knobs) {
            fxCtx.beginPath();
            fxCtx.arc(kx, kyy, kr, 0, Math.PI * 2);
            fxCtx.fill();
            fxCtx.stroke();
          }

          fxCtx.beginPath();
          fxCtx.roundRect(x0 - kr * 0.15, -sw * 0.78, x1 - x0 + kr * 0.30, sw * 1.56, sw * 0.5);
          fxCtx.fill();
          for (const [kx, kyy] of knobs) {
            fxCtx.beginPath();
            fxCtx.arc(kx, kyy, Math.max(0.5, kr - fxCtx.lineWidth * 0.5), 0, Math.PI * 2);
            fxCtx.fill();
          }

          fxCtx.beginPath();
          fxCtx.moveTo(x0 + kr * 0.3, -sw * 0.45);
          fxCtx.lineTo(x1 - kr * 0.3, -sw * 0.45);
          fxCtx.strokeStyle = 'rgba(255,255,255,0.75)';
          fxCtx.lineWidth = Math.max(0.9, tSize * 0.045);
          fxCtx.lineCap = 'round';
          fxCtx.stroke();
          fxCtx.restore();
        }
      }
    } else if (settings.companionMode === 'cursor' && settings.pointerMode === 'pet' && this.active) {
      // Pet as Cursor mode: crisp 2px pixel-accurate aim dot
      const px = this.pointerX;
      const py = this.pointerY;
      const onDark = checkDark(px, py);
      fxCtx.beginPath();
      fxCtx.arc(px, py, 2.5, 0, Math.PI * 2);
      fxCtx.fillStyle = onDark ? 'rgba(24,24,29,0.78)' : 'rgba(255,255,255,0.88)';
      fxCtx.fill();
      fxCtx.beginPath();
      fxCtx.arc(px, py, 1.35, 0, Math.PI * 2);
      fxCtx.fillStyle = onDark ? '#FFFFFF' : '#18181D';
      fxCtx.fill();
    }

    // 3. Staggered Zzz & snug Woof! positioned beside mouth/head on the facing side
    if (settings.showBubbles) {
      const side = Math.cos(this.yawRad) >= 0 ? 1 : -1;
      const baseFont = Math.max(9, Math.min(34, Math.round(settings.petSize * 0.16)));

      if (this.action === 'sleep') {
        const bx0 = this.petX + side * settings.petSize * 0.28;
        const by0 = this.petY - settings.petSize * 0.30;
        const glyphs = ['Z', 'z', 'z'] as const;
        const scales = [1.0, 0.82, 0.66] as const;

        fxCtx.save();
        fxCtx.textAlign = 'center';
        fxCtx.textBaseline = 'middle';
        for (let i = 0; i < 3; i++) {
          const t = ((this.animTimeMs * 0.00055 + i * 0.33) % 1 + 1) % 1;
          const alpha = Math.sin(t * Math.PI) * effectiveOpacity;
          if (alpha <= 0.03) continue;
          const fSize = Math.max(8, Math.round(baseFont * scales[i]));
          const margin = Math.max(10, Math.round(fSize * 0.65));
          const gx = clamp(bx0 + side * t * settings.petSize * 0.24, margin, this.boxW - margin);
          const gy = clamp(by0 - t * settings.petSize * 0.28, margin, this.boxH - margin);

          fxCtx.globalAlpha = alpha;
          fxCtx.font = `800 ${fSize}px -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif`;
          fxCtx.lineWidth = Math.max(2.2, Math.min(6.5, fSize * 0.22));
          fxCtx.strokeStyle = '#FFFFFF';
          fxCtx.lineJoin = 'round';
          fxCtx.strokeText(glyphs[i], gx, gy);
          fxCtx.fillStyle = '#18181D';
          fxCtx.fillText(glyphs[i], gx, gy);
        }
        fxCtx.restore();
      } else if (this.action === 'bark' || this.lastStepNow < this.happyWoofUntilTs) {
        const cosY = Math.cos(this.yawRad);
        const sinY = Math.sin(this.yawRad);

        let origX: number;
        let origY: number;
        let driftX: number;
        let driftY: number;
        if (sinY < -0.55) {
          origX = this.petX;
          origY = this.petY - settings.petSize * 0.48;
          driftX = 0;
          driftY = -settings.petSize * 0.22;
        } else if (cosY >= 0.25) {
          origX = this.petX + settings.petSize * 0.44;
          origY = this.petY - settings.petSize * 0.14;
          driftX = settings.petSize * 0.18;
          driftY = -settings.petSize * 0.22;
        } else if (cosY <= -0.25) {
          origX = this.petX - settings.petSize * 0.44;
          origY = this.petY - settings.petSize * 0.14;
          driftX = -settings.petSize * 0.18;
          driftY = -settings.petSize * 0.22;
        } else {
          origX = this.petX + settings.petSize * 0.34;
          origY = this.petY - settings.petSize * 0.14;
          driftX = settings.petSize * 0.16;
          driftY = -settings.petSize * 0.20;
        }

        const startMs = this.action === 'bark' ? this.barkStartAnimMs : this.happyWoofStartAnimMs;
        const elapsed = Math.max(0, this.animTimeMs - startMs);
        const t = (elapsed % 660) / 660;
        const alpha =
          (t < 0.14 ? t / 0.14 : t > 0.7 ? (1 - t) / 0.3 : 1) * effectiveOpacity;

        if (alpha > 0.03) {
          const text =
            this.lastStepNow < this.happyWoofUntilTs
              ? this.happyBubbleText
              : UI_STRINGS[settings.lang].petWoof;
          const isHeart = text === UI_STRINGS[settings.lang].petHeart;
          const pop = t < 0.2 ? 0.72 + (t / 0.2) * 0.34 : 1.06 - ((t - 0.2) / 0.8) * 0.12;
          const fSize = Math.max(9, Math.round(baseFont * pop * (isHeart ? 1.15 : 1)));

          fxCtx.save();
          fxCtx.textAlign = 'center';
          fxCtx.textBaseline = 'middle';
          fxCtx.lineJoin = 'round';
          fxCtx.font = `800 ${fSize}px -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif`;

          const tw = fxCtx.measureText(text).width;
          const marginX = Math.max(10, Math.round(tw * 0.5 + 5));
          const marginY = Math.max(10, Math.round(fSize * 0.65));
          const gx = clamp(origX + driftX * t, marginX, this.boxW - marginX);
          const gy = clamp(origY + driftY * t, marginY, this.boxH - marginY);

          fxCtx.globalAlpha = alpha;
          fxCtx.lineWidth = Math.max(2.4, Math.min(6.5, fSize * 0.24));
          fxCtx.strokeStyle = isHeart ? '#FFFFFF' : '#18181D';
          fxCtx.strokeText(text, gx, gy);
          fxCtx.fillStyle = isHeart ? '#FF5E8A' : '#FFF7D6';
          fxCtx.fillText(text, gx, gy);
          fxCtx.restore();
        }
      }
    }

    // 4. Crisp floating tool-switch / reminder toast badge above the dog
    const toastNow = this.lastStepNow || performance.now();
    if (toastNow < this.toolToastUntilTs && this.toolToastText) {
      const totalMs = Math.max(400, this.toolToastDurationMs);
      const elapsed = Math.max(0, toastNow - this.toolToastStartTs);
      const remaining = Math.max(0, this.toolToastUntilTs - toastNow);
      const fadeIn = elapsed < 160 ? elapsed / 160 : 1;
      const fadeOut = remaining < 320 ? remaining / 320 : 1;
      const alpha = clamp(fadeIn * fadeOut, 0, 1) * settings.opacity;
      if (alpha > 0.03) {
        const rise = Math.min(1, elapsed / Math.min(220, totalMs)) * 6;
        fxCtx.save();
        fxCtx.globalAlpha = alpha;
        fxCtx.font = `700 12px -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif`;
        const tw = fxCtx.measureText(this.toolToastText).width;
        const pillW = Math.ceil(tw + 20);
        const pillH = 24;
        const gx = clamp(this.petX, pillW * 0.5 + 8, this.boxW - pillW * 0.5 - 8);
        const gy = clamp(
          this.petY - settings.petSize * 0.58 - 10 - rise,
          pillH * 0.5 + 8,
          this.boxH - pillH * 0.5 - 8,
        );

        fxCtx.beginPath();
        fxCtx.roundRect(gx - pillW * 0.5, gy - pillH * 0.5, pillW, pillH, pillH * 0.5);
        fxCtx.fillStyle = 'rgba(24, 24, 29, 0.9)';
        fxCtx.fill();
        fxCtx.lineWidth = 1;
        fxCtx.strokeStyle = 'rgba(255, 247, 214, 0.28)';
        fxCtx.stroke();

        fxCtx.textAlign = 'center';
        fxCtx.textBaseline = 'middle';
        fxCtx.fillStyle = '#FFF7D6';
        fxCtx.fillText(this.toolToastText, gx, gy + 0.5);
        fxCtx.restore();
      }
    }
  }

  /**
   * Renders the Pomeranian itself onto petCtx at settings.petSize.
   */
  renderPet(
    petCtx: CanvasRenderingContext2D,
    settings: PomSettings,
    darkSurface: boolean,
    petPackId?: string,
  ): void {
    if (settings.cursorMode === 'normal') {
      petCtx.clearRect(0, 0, settings.petSize, settings.petSize);
      return;
    }

    const sz = settings.petSize;
    const effectivePackId = petPackId ?? this.petPackId ?? settings.activePetId;
    petCtx.save();

    if (settings.cursorMode === 'smooth3d') {
      const cyc = ACTION_CYCLE_MS[this.action];
      let phase = (((this.animTimeMs % cyc) + cyc) % cyc) / cyc;
      if (this.action === 'roll' && this.rollDir < 0) {
        phase = (1 - phase) % 1;
      }
      const pose = sampleBonePose(this.action, phase);
      if (this.isClimbingWindow) {
        petCtx.translate(sz * 0.5, sz * 0.5);
        petCtx.rotate((this.climbSide === -1 ? -1 : 1) * Math.PI * 0.40);
        petCtx.translate(-sz * 0.5, -sz * 0.5);
      }
      renderBonePlusPomeranian(petCtx, {
        pose,
        config: ENGINE_BONE_CONFIG,
        yawDeg: (this.yawRad * 180) / Math.PI,
        sizePx: sz,
        darkSurface,
        showBones: false,
        showBubbles: false,
      });
    } else {
      renderSpritePomeranian(petCtx, {
        action: this.action,
        direction: this.direction,
        timeMs: this.animTimeMs,
        animTimeMs: this.animTimeMs,
        sizePx: sz,
        darkSurface,
        rollDir: this.rollDir,
        showBubbles: false,
        isChewingToy: this.isChewingToy,
        yawRad: this.yawRad,
        poseHint: this.poseHint,
        climbSide: this.isClimbingWindow ? this.climbSide : undefined,
        petPackId: effectivePackId,
      });
    }

    petCtx.restore();
  }
}
