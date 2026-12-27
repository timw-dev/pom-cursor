import { BUILTIN_PET_ID, MAX_CUSTOM_SOUND_DATA_URL_LEN } from './settings';

export interface PetPackSounds {
  barkDataUrl?: string | null;
  yipDataUrl?: string | null;
  yawnDataUrl?: string | null;
}

let lastGlobalIdleSoundTs = -Infinity;

export function canPlayGlobalIdleSound(
  minIntervalMs: number,
  now = typeof performance !== 'undefined' ? performance.now() : Date.now(),
): boolean {
  return now - lastGlobalIdleSoundTs >= Math.max(0, minIntervalMs);
}

export function markGlobalIdleSoundPlayed(
  now = typeof performance !== 'undefined' ? performance.now() : Date.now(),
): void {
  lastGlobalIdleSoundTs = now;
}

const petPackSoundsMap = new Map<string, PetPackSounds>();

export function setPetPackSounds(petId: string, soundsMap: PetPackSounds): void {
  const id = petId.trim() || BUILTIN_PET_ID;
  const clean: PetPackSounds = {
    barkDataUrl: isValidCustomSoundDataUrl(soundsMap.barkDataUrl) ? soundsMap.barkDataUrl : null,
    yipDataUrl: isValidCustomSoundDataUrl(soundsMap.yipDataUrl) ? soundsMap.yipDataUrl : null,
    yawnDataUrl: isValidCustomSoundDataUrl(soundsMap.yawnDataUrl) ? soundsMap.yawnDataUrl : null,
  };
  petPackSoundsMap.set(id, clean);
  if (id === BUILTIN_PET_ID) {
    setCustomSound(clean.barkDataUrl ?? null);
  }
  if (sharedAudioCtx) {
    if (clean.barkDataUrl) void ensureUserCustomDecoded(sharedAudioCtx, clean.barkDataUrl);
    if (clean.yipDataUrl) void ensureUserCustomDecoded(sharedAudioCtx, clean.yipDataUrl);
    if (clean.yawnDataUrl) void ensureUserCustomDecoded(sharedAudioCtx, clean.yawnDataUrl);
  }
}

export function getPetPackSounds(petId?: string): PetPackSounds {
  return petPackSoundsMap.get(petId?.trim() || BUILTIN_PET_ID) ?? {};
}

let sharedAudioCtx: AudioContext | null = null;
let sharedSoftClipCurve: Float32Array<ArrayBuffer> | null = null;
let customBarkBuffer: AudioBuffer | null = null;
let customProbeDone = false;
let customProbeInFlight: Promise<void> | null = null;
let lastBarkTs = 0;

let pantBuffer: AudioBuffer | null = null;
let pantProbeDone = false;
let pantProbeInFlight: Promise<void> | null = null;
let lastPantTs = 0;
let lastYipTs = 0;
let lastYawnTs = 0;

let configuredCustomDataUrl: string | null = null;

interface UserAudioCacheEntry {
  buffer: AudioBuffer | null;
  failed: boolean;
  inFlight: Promise<AudioBuffer | null> | null;
}

const userAudioCache = new Map<string, UserAudioCacheEntry>();
const MAX_USER_AUDIO_CACHE = 8;

function getAudioContext(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  const Ctor =
    window.AudioContext ??
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!Ctor) return null;
  if (!sharedAudioCtx) {
    sharedAudioCtx = new Ctor();
  }
  return sharedAudioCtx;
}

function getSoftClipCurve(): Float32Array<ArrayBuffer> {
  if (sharedSoftClipCurve) return sharedSoftClipCurve;
  const n = 256;
  const buf = new ArrayBuffer(n * 4);
  const curve = new Float32Array(buf);
  for (let i = 0; i < n; i++) {
    const x = (i * 2) / (n - 1) - 1;
    curve[i] = Math.tanh(x * 1.65) / Math.tanh(1.65);
  }
  sharedSoftClipCurve = curve;
  return curve;
}

/**
 * Probes once for the bundled real dog bark recording in public/sounds/bark.{wav,mp3}.
 * Caches outcome on first check so there is zero repeated 404 network spam.
 */
async function ensureCustomBarkLoaded(ctx: AudioContext): Promise<AudioBuffer | null> {
  if (customProbeDone) return customBarkBuffer;
  if (!customProbeInFlight) {
    customProbeInFlight = (async () => {
      for (const path of ['./sounds/bark.wav', './sounds/bark.mp3']) {
        try {
          const resp = await fetch(path);
          if (resp.ok) {
            const arr = await resp.arrayBuffer();
            customBarkBuffer = await ctx.decodeAudioData(arr);
            break;
          }
        } catch {
          // Ignore missing optional file and continue
        }
      }
      customProbeDone = true;
    })();
  }
  await customProbeInFlight;
  return customBarkBuffer;
}

/**
 * Probes once for the bundled puppy pant recording in public/sounds/pant.wav.
 * Caches outcome on first check so there is zero repeated 404 network spam.
 */
async function ensurePantLoaded(ctx: AudioContext): Promise<AudioBuffer | null> {
  if (pantProbeDone) return pantBuffer;
  if (!pantProbeInFlight) {
    pantProbeInFlight = (async () => {
      try {
        const resp = await fetch('./sounds/pant.wav');
        if (resp.ok) {
          const arr = await resp.arrayBuffer();
          pantBuffer = await ctx.decodeAudioData(arr);
        }
      } catch {
        // Ignore missing optional file
      }
      pantProbeDone = true;
    })();
  }
  await pantProbeInFlight;
  return pantBuffer;
}

function scheduleVocalBarkSyllable(
  ctx: AudioContext,
  masterGain: GainNode,
  startTime: number,
  syllableGain: number,
  pitchScale: number,
): void {
  // Arch pitch contour (380Hz -> rises fast in 18ms to 560Hz -> gently falls to 430Hz over 75ms)
  // Real puppy barks rise on attack — never a downward 8-bit laser sweep!
  const fStart = 380 * pitchScale;
  const fPeak = 560 * pitchScale;
  const fEnd = 430 * pitchScale;

  const saw = ctx.createOscillator();
  const tri = ctx.createOscillator();
  const sawGain = ctx.createGain();
  const triGain = ctx.createGain();

  saw.type = 'sawtooth';
  tri.type = 'triangle';
  sawGain.gain.setValueAtTime(0.32, startTime);
  triGain.gain.setValueAtTime(0.75, startTime);

  for (const osc of [saw, tri]) {
    osc.frequency.setValueAtTime(fStart, startTime);
    osc.frequency.exponentialRampToValueAtTime(fPeak, startTime + 0.018);
    osc.frequency.exponentialRampToValueAtTime(fEnd, startTime + 0.093);
  }

  // Short breathy noise burst at vocal onset
  const noiseLen = Math.max(1, Math.floor(ctx.sampleRate * 0.042));
  const noiseBuf = ctx.createBuffer(1, noiseLen, ctx.sampleRate);
  const data = noiseBuf.getChannelData(0);
  for (let i = 0; i < noiseLen; i++) {
    data[i] = (Math.random() * 2 - 1) * (1 - i / noiseLen);
  }
  const noiseSrc = ctx.createBufferSource();
  noiseSrc.buffer = noiseBuf;
  const noiseGain = ctx.createGain();
  noiseGain.gain.setValueAtTime(0.38, startTime);
  noiseGain.gain.exponentialRampToValueAtTime(0.01, startTime + 0.040);

  // Mix excitation into 3 parallel vocal-tract bandpass formants (520Hz, 1250Hz, 2400Hz)
  const excitationSum = ctx.createGain();
  saw.connect(sawGain);
  tri.connect(triGain);
  noiseSrc.connect(noiseGain);
  sawGain.connect(excitationSum);
  triGain.connect(excitationSum);
  noiseGain.connect(excitationSum);

  const formantSum = ctx.createGain();
  const formants: [number, number, number][] = [
    [520, 2.4, 0.72],
    [1250, 3.0, 0.55],
    [2400, 3.4, 0.28],
  ];
  for (const [freq, q, weight] of formants) {
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.setValueAtTime(freq, startTime);
    bp.Q.setValueAtTime(q, startTime);
    const fg = ctx.createGain();
    fg.gain.setValueAtTime(weight, startTime);
    excitationSum.connect(bp);
    bp.connect(fg);
    fg.connect(formantSum);
  }

  const warmLowpass = ctx.createBiquadFilter();
  warmLowpass.type = 'lowpass';
  warmLowpass.frequency.setValueAtTime(2800, startTime);

  const shaper = ctx.createWaveShaper();
  shaper.curve = getSoftClipCurve();
  shaper.oversample = '2x';

  const env = ctx.createGain();
  env.gain.setValueAtTime(0.0001, startTime);
  env.gain.linearRampToValueAtTime(syllableGain, startTime + 0.012);
  env.gain.exponentialRampToValueAtTime(syllableGain * 0.48, startTime + 0.048);
  env.gain.exponentialRampToValueAtTime(0.0001, startTime + 0.098);

  formantSum.connect(warmLowpass);
  warmLowpass.connect(shaper);
  shaper.connect(env);
  env.connect(masterGain);

  saw.start(startTime);
  tri.start(startTime);
  noiseSrc.start(startTime);
  saw.stop(startTime + 0.105);
  tri.stop(startTime + 0.105);
  noiseSrc.stop(startTime + 0.044);
}

function isValidCustomSoundDataUrl(dataUrl: string | null | undefined): dataUrl is string {
  return (
    typeof dataUrl === 'string' &&
    dataUrl.startsWith('data:audio/') &&
    dataUrl.length <= MAX_CUSTOM_SOUND_DATA_URL_LEN
  );
}

function dataUrlToArrayBuffer(dataUrl: string): ArrayBuffer | null {
  try {
    const commaIdx = dataUrl.indexOf(',');
    if (commaIdx < 0) return null;
    const header = dataUrl.slice(0, commaIdx);
    const payload = dataUrl.slice(commaIdx + 1);
    if (header.includes(';base64')) {
      const bin = atob(payload);
      const bytes = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) {
        bytes[i] = bin.charCodeAt(i);
      }
      return bytes.buffer;
    }
    const decoded = decodeURIComponent(payload);
    const bytes = new Uint8Array(decoded.length);
    for (let i = 0; i < decoded.length; i++) {
      bytes[i] = decoded.charCodeAt(i);
    }
    return bytes.buffer;
  } catch {
    return null;
  }
}

async function ensureUserCustomDecoded(
  ctx: AudioContext,
  dataUrl: string,
): Promise<AudioBuffer | null> {
  const existing = userAudioCache.get(dataUrl);
  if (existing) {
    if (existing.buffer) return existing.buffer;
    if (existing.failed) return null;
    if (existing.inFlight) return existing.inFlight;
  }

  if (userAudioCache.size >= MAX_USER_AUDIO_CACHE) {
    const oldestKey = userAudioCache.keys().next().value;
    if (oldestKey !== undefined) {
      userAudioCache.delete(oldestKey);
    }
  }

  const entry: UserAudioCacheEntry = {
    buffer: null,
    failed: false,
    inFlight: null,
  };
  userAudioCache.set(dataUrl, entry);

  entry.inFlight = (async () => {
    try {
      const arr = dataUrlToArrayBuffer(dataUrl);
      if (!arr) {
        entry.failed = true;
        return null;
      }
      const decoded = await ctx.decodeAudioData(arr);
      entry.buffer = decoded;
      return decoded;
    } catch {
      entry.failed = true;
      return null;
    } finally {
      entry.inFlight = null;
    }
  })();

  return entry.inFlight;
}

/**
 * Sets and pre-warms an optional user-provided custom bark audio data URL.
 */
export function setCustomSound(dataUrl: string | null): void {
  const next = isValidCustomSoundDataUrl(dataUrl) ? dataUrl : null;
  configuredCustomDataUrl = next;

  if (next && sharedAudioCtx) {
    void ensureUserCustomDecoded(sharedAudioCtx, next);
  }
}

/**
 * Unlocks and resumes the shared Web Audio context on user activation (e.g. pointerdown on macOS WKWebView).
 */
export function unlockAudio(): void {
  try {
    const ctx = getAudioContext();
    if (ctx && ctx.state === 'suspended') {
      void ctx.resume().catch(() => {});
    }
  } catch {
    // Ignore audio unlock errors
  }
}

let sharedLimiterCtx: AudioContext | null = null;
let sharedLimiter: WaveShaperNode | null = null;
let sharedOutputClipCurve: Float32Array<ArrayBuffer> | null = null;

function getOutputSoftClipCurve(): Float32Array<ArrayBuffer> {
  if (sharedOutputClipCurve) return sharedOutputClipCurve;
  const n = 2049;
  const buf = new ArrayBuffer(n * 4);
  const curve = new Float32Array(buf);
  for (let i = 0; i < n; i++) {
    const x = (i * 2) / (n - 1) - 1;
    const ax = Math.abs(x);
    if (ax <= 0.8) {
      curve[i] = x;
    } else {
      const sign = x < 0 ? -1 : 1;
      curve[i] = sign * (0.8 + 0.18 * Math.tanh((ax - 0.8) / 0.18));
    }
  }
  sharedOutputClipCurve = curve;
  return curve;
}

function getOutputLimiter(ctx: AudioContext): AudioNode {
  if (sharedLimiter && sharedLimiterCtx === ctx) {
    return sharedLimiter;
  }
  const shaper = ctx.createWaveShaper();
  shaper.curve = getOutputSoftClipCurve();
  shaper.oversample = '2x';
  shaper.connect(ctx.destination);
  sharedLimiterCtx = ctx;
  sharedLimiter = shaper;
  return shaper;
}

function volumeToGain(volume: number): number {
  const v = Math.max(0, Math.min(3.0, volume));
  return v <= 1 ? v : 1 + (v - 1) * 1.3;
}

function playDecodedBuffer(
  ctx: AudioContext,
  buffer: AudioBuffer,
  volume: number,
  playbackRate = 1,
  trim = 1.0,
): void {
  const src = ctx.createBufferSource();
  src.buffer = buffer;
  if (playbackRate !== 1) {
    src.playbackRate.setValueAtTime(playbackRate, ctx.currentTime);
  }
  const g = ctx.createGain();
  g.gain.setValueAtTime(volumeToGain(volume) * trim, ctx.currentTime);
  src.connect(g);
  g.connect(getOutputLimiter(ctx));
  src.start();
}

function playAudioElementFallback(dataUrl: string, volume: number, onFail: () => void): void {
  try {
    const audio = new Audio(dataUrl);
    audio.volume = Math.max(0, Math.min(1, volume));
    audio.addEventListener('error', onFail, { once: true });
    void audio.play().catch(onFail);
  } catch {
    onFail();
  }
}

function playSynthBark(ctx: AudioContext, v: number): void {
  const masterGain = ctx.createGain();
  masterGain.gain.setValueAtTime(0.85 * volumeToGain(v), ctx.currentTime);
  masterGain.connect(getOutputLimiter(ctx));

  const t0 = ctx.currentTime + 0.01;
  const pitchBase = 0.96 + Math.random() * 0.08;
  scheduleVocalBarkSyllable(ctx, masterGain, t0, 1.0, pitchBase);

  if (Math.random() < 0.78) {
    scheduleVocalBarkSyllable(ctx, masterGain, t0 + 0.125, 0.86, pitchBase * 1.06);
  }
}

function playBuiltInBark(ctx: AudioContext, v: number): void {
  // Subtle natural variation (±2%) without distorting the real dog's voice
  const naturalRate = 0.98 + Math.random() * 0.04;

  if (customProbeDone) {
    if (customBarkBuffer) {
      playDecodedBuffer(ctx, customBarkBuffer, v, naturalRate, 0.92);
    } else {
      playSynthBark(ctx, v);
    }
    return;
  }

  void ensureCustomBarkLoaded(ctx).then((buf) => {
    if (buf) {
      playDecodedBuffer(ctx, buf, v, naturalRate, 0.92);
    } else {
      playSynthBark(ctx, v);
    }
  });
}

/**
 * Plays user-provided custom bark audio if set (via AudioBuffer cache with HTMLAudio fallback),
 * or optional bundled recording (/sounds/bark.mp3 or .wav),
 * otherwise falls back to a warm 3-formant vocal-tract arch-pitch puppy bark synth.
 */
export function playBark(
  volume = 1.0,
  customDataUrl?: string | null,
  bypassCooldown = false,
): void {
  const nowMs = typeof performance !== 'undefined' ? performance.now() : Date.now();
  if (!bypassCooldown && nowMs - lastBarkTs < 240) return;
  lastBarkTs = nowMs;

  const v = Math.max(0, Math.min(3.0, volume));
  if (v <= 0.005) return;

  const rawCustom = customDataUrl !== undefined ? customDataUrl : configuredCustomDataUrl;
  const validCustomUrl = isValidCustomSoundDataUrl(rawCustom) ? rawCustom : null;

  try {
    const ctx = getAudioContext();
    if (!ctx) {
      if (validCustomUrl) {
        playAudioElementFallback(validCustomUrl, v, () => {});
      }
      return;
    }

    const startPlayback = () => {
      if (validCustomUrl) {
        const cached = userAudioCache.get(validCustomUrl);
        if (cached?.buffer) {
          playDecodedBuffer(ctx, cached.buffer, v);
          return;
        }
        if (cached?.failed) {
          playAudioElementFallback(validCustomUrl, v, () => playBuiltInBark(ctx, v));
          return;
        }
        void ensureUserCustomDecoded(ctx, validCustomUrl).then((buf) => {
          if (buf) {
            playDecodedBuffer(ctx, buf, v);
          } else {
            playAudioElementFallback(validCustomUrl, v, () => playBuiltInBark(ctx, v));
          }
        });
        return;
      }

      playBuiltInBark(ctx, v);
    };

    if (ctx.state === 'suspended') {
      void ctx
        .resume()
        .then(startPlayback)
        .catch(() => {
          if (validCustomUrl) {
            playAudioElementFallback(validCustomUrl, v, () => {});
          }
        });
      return;
    }

    startPlayback();
  } catch {
    // Gracefully ignore audio errors
  }
}

/**
 * Plays gentle cozy puppy panting from ./sounds/pant.wav with a 4500 ms cooldown.
 */
export function playPant(volume = 1.0, bypassCooldown = false): void {
  const nowMs = typeof performance !== 'undefined' ? performance.now() : Date.now();
  if (!bypassCooldown && nowMs - lastPantTs < 4500) return;

  const v = Math.max(0, Math.min(3.0, volume));
  if (v <= 0.005) return;
  lastPantTs = nowMs;

  try {
    const ctx = getAudioContext();
    if (!ctx) return;

    const startPlayback = () => {
      const rate = 0.97 + Math.random() * 0.06;
      if (pantProbeDone) {
        if (pantBuffer) {
          playDecodedBuffer(ctx, pantBuffer, v, rate, 0.55);
        }
        return;
      }
      void ensurePantLoaded(ctx).then((buf) => {
        if (buf) {
          playDecodedBuffer(ctx, buf, v, rate, 0.55);
        }
      });
    };

    if (ctx.state === 'suspended') {
      void ctx.resume().then(startPlayback).catch(() => {});
      return;
    }

    startPlayback();
  } catch {
    // Gracefully ignore audio errors
  }
}

function playCustomAudioUrl(validCustomUrl: string, v: number, onFallback?: () => void): void {
  const ctx = getAudioContext();
  if (!ctx) {
    playAudioElementFallback(validCustomUrl, v, onFallback ?? (() => {}));
    return;
  }

  const startPlayback = () => {
    const cached = userAudioCache.get(validCustomUrl);
    if (cached?.buffer) {
      playDecodedBuffer(ctx, cached.buffer, v);
      return;
    }
    if (cached?.failed) {
      playAudioElementFallback(validCustomUrl, v, onFallback ?? (() => {}));
      return;
    }
    void ensureUserCustomDecoded(ctx, validCustomUrl).then((buf) => {
      if (buf) {
        playDecodedBuffer(ctx, buf, v);
      } else {
        playAudioElementFallback(validCustomUrl, v, onFallback ?? (() => {}));
      }
    });
  };

  if (ctx.state === 'suspended') {
    void ctx
      .resume()
      .then(startPlayback)
      .catch(() => {
        playAudioElementFallback(validCustomUrl, v, onFallback ?? (() => {}));
      });
    return;
  }

  startPlayback();
}

/**
 * Plays custom happy yip audio if set, otherwise falls back gently to puppy panting.
 */
export function playYip(
  volume = 1.0,
  customDataUrl?: string | null,
  bypassCooldown = false,
): void {
  const nowMs = typeof performance !== 'undefined' ? performance.now() : Date.now();
  if (!bypassCooldown && nowMs - lastYipTs < 320) return;
  lastYipTs = nowMs;

  const v = Math.max(0, Math.min(3.0, volume));
  if (v <= 0.005) return;

  const validCustomUrl = isValidCustomSoundDataUrl(customDataUrl) ? customDataUrl : null;
  try {
    if (validCustomUrl) {
      playCustomAudioUrl(validCustomUrl, v, () => playPant(v * 0.85, bypassCooldown));
      return;
    }
    playPant(v * 0.85, bypassCooldown);
  } catch {
    // Gracefully ignore audio errors
  }
}

/**
 * Plays custom yawn audio on wake-up if set; otherwise silent so waking isn't jarring.
 */
export function playYawn(
  volume = 1.0,
  customDataUrl?: string | null,
  bypassCooldown = false,
): void {
  const validCustomUrl = isValidCustomSoundDataUrl(customDataUrl) ? customDataUrl : null;
  if (!validCustomUrl) return;

  const nowMs = typeof performance !== 'undefined' ? performance.now() : Date.now();
  if (!bypassCooldown && nowMs - lastYawnTs < 1500) return;
  lastYawnTs = nowMs;

  const v = Math.max(0, Math.min(3.0, volume));
  if (v <= 0.005) return;

  try {
    playCustomAudioUrl(validCustomUrl, v);
  } catch {
    // Gracefully ignore audio errors
  }
}

export const playPuppyBark = playBark;
