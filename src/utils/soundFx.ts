let sharedCtx: AudioContext | null = null;
let sharedLimiter: DynamicsCompressorNode | null = null;

function getAudioBus(): { ctx: AudioContext; out: AudioNode } | null {
  if (typeof window === "undefined") return null;
  try {
    const w = window as Window & { webkitAudioContext?: typeof AudioContext };
    const Ctx = window.AudioContext || w.webkitAudioContext;
    if (!Ctx) return null;
    if (!sharedCtx || sharedCtx.state === "closed") {
      sharedCtx = new Ctx();
      sharedLimiter = sharedCtx.createDynamicsCompressor();
      sharedLimiter.threshold.setValueAtTime(-14, sharedCtx.currentTime);
      sharedLimiter.knee.setValueAtTime(12, sharedCtx.currentTime);
      sharedLimiter.ratio.setValueAtTime(8, sharedCtx.currentTime);
      sharedLimiter.attack.setValueAtTime(0.003, sharedCtx.currentTime);
      sharedLimiter.release.setValueAtTime(0.15, sharedCtx.currentTime);
      sharedLimiter.connect(sharedCtx.destination);
    }
    if (sharedCtx.state === "suspended") {
      void sharedCtx.resume().catch(() => {});
    }
    return { ctx: sharedCtx, out: sharedLimiter ?? sharedCtx.destination };
  } catch {
    return null;
  }
}

export function getSharedAudioContext(): AudioContext | null {
  return getAudioBus()?.ctx ?? null;
}

export function warmAudioContext(): void {
  try {
    getAudioBus();
  } catch {
    // Ignore browsers blocking AudioContext initialization
  }
}

function playTone(
  ctx: AudioContext,
  out: AudioNode,
  freq: number,
  startOffsetSec: number,
  durationSec: number,
  gainPeak: number,
  type: OscillatorType = "triangle",
  endFreq?: number,
  lowpassHz?: number
): void {
  const now = ctx.currentTime + startOffsetSec;
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(freq, now);
  if (typeof endFreq === "number") {
    osc.frequency.exponentialRampToValueAtTime(
      Math.max(32, endFreq),
      now + durationSec
    );
  }
  gain.gain.setValueAtTime(0.0001, now);
  gain.gain.exponentialRampToValueAtTime(gainPeak, now + 0.012);
  gain.gain.exponentialRampToValueAtTime(0.0001, now + durationSec);

  if (lowpassHz) {
    const filter = ctx.createBiquadFilter();
    filter.type = "lowpass";
    filter.frequency.setValueAtTime(lowpassHz, now);
    filter.Q.setValueAtTime(0.8, now);
    osc.connect(filter);
    filter.connect(gain);
  } else {
    osc.connect(gain);
  }
  gain.connect(out);
  osc.start(now);
  osc.stop(now + durationSec + 0.03);
}

function playNoiseBurst(
  ctx: AudioContext,
  out: AudioNode,
  startOffsetSec: number,
  durationSec: number,
  gainPeak: number,
  filterHz: number,
  filterType: BiquadFilterType = "lowpass"
): void {
  const sampleCount = Math.max(128, Math.floor(ctx.sampleRate * durationSec));
  const buffer = ctx.createBuffer(1, sampleCount, ctx.sampleRate);
  const data = buffer.getChannelData(0);
  for (let i = 0; i < sampleCount; i++) {
    data[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / sampleCount, 1.8);
  }
  const src = ctx.createBufferSource();
  src.buffer = buffer;

  const filter = ctx.createBiquadFilter();
  filter.type = filterType;
  filter.frequency.setValueAtTime(filterHz, ctx.currentTime + startOffsetSec);
  filter.Q.setValueAtTime(1.1, ctx.currentTime + startOffsetSec);

  const gain = ctx.createGain();
  const now = ctx.currentTime + startOffsetSec;
  gain.gain.setValueAtTime(gainPeak, now);
  gain.gain.exponentialRampToValueAtTime(0.0001, now + durationSec);

  src.connect(filter);
  filter.connect(gain);
  gain.connect(out);
  src.start(now);
  src.stop(now + durationSec + 0.02);
}

export function playOnAirGong(muted?: boolean): void {
  if (muted) return;
  try {
    const bus = getAudioBus();
    if (!bus) return;
    // Studio ON AIR chime + tight sub pulse
    playTone(bus.ctx, bus.out, 110, 0, 0.42, 0.11, "sine", 78, 320);
    playTone(bus.ctx, bus.out, 523.25, 0, 0.34, 0.09, "triangle", undefined, 2200);
    playTone(bus.ctx, bus.out, 659.25, 0.09, 0.42, 0.09, "triangle", undefined, 2400);
    playTone(bus.ctx, bus.out, 1046.5, 0.09, 0.36, 0.045, "sine");
  } catch {
    // Ignore Web Audio errors
  }
}

export function playMicOn(muted?: boolean): void {
  if (muted) return;
  try {
    const bus = getAudioBus();
    if (!bus) return;
    playNoiseBurst(bus.ctx, bus.out, 0, 0.04, 0.06, 1800, "bandpass");
    playTone(bus.ctx, bus.out, 680, 0, 0.075, 0.065, "sine", 920);
  } catch {
    // Ignore Web Audio errors
  }
}

export function playCountdownTick(urgent: boolean, muted?: boolean): void {
  if (muted) return;
  try {
    const bus = getAudioBus();
    if (!bus) return;
    playNoiseBurst(bus.ctx, bus.out, 0, 0.025, urgent ? 0.09 : 0.045, urgent ? 2400 : 1200, "bandpass");
    playTone(
      bus.ctx,
      bus.out,
      urgent ? 1020 : 540,
      0,
      0.045,
      urgent ? 0.08 : 0.04,
      "triangle"
    );
  } catch {
    // Ignore Web Audio errors
  }
}

export function playStampSlam(muted?: boolean): void {
  if (muted) return;
  try {
    const bus = getAudioBus();
    if (!bus) return;
    playNoiseBurst(bus.ctx, bus.out, 0, 0.14, 0.13, 950, "lowpass");
    playTone(bus.ctx, bus.out, 145, 0, 0.22, 0.13, "sine", 42);
  } catch {
    // Ignore Web Audio errors
  }
}

export function playScoreUp(muted?: boolean): void {
  if (muted) return;
  try {
    const bus = getAudioBus();
    if (!bus) return;
    playTone(bus.ctx, bus.out, 523.25, 0, 0.16, 0.095, "triangle");
    playTone(bus.ctx, bus.out, 783.99, 0.06, 0.22, 0.09, "sine");
  } catch {
    // Ignore Web Audio errors
  }
}

export function playScoreDown(muted?: boolean): void {
  if (muted) return;
  try {
    const bus = getAudioBus();
    if (!bus) return;
    playTone(bus.ctx, bus.out, 210, 0, 0.24, 0.11, "triangle", 112, 720);
    playNoiseBurst(bus.ctx, bus.out, 0, 0.08, 0.06, 620, "lowpass");
  } catch {
    // Ignore Web Audio errors
  }
}

export function playContradiction(muted?: boolean): void {
  if (muted) return;
  try {
    const bus = getAudioBus();
    if (!bus) return;
    playStampSlam(false);
    playTone(bus.ctx, bus.out, 660, 0.04, 0.12, 0.095, "triangle", undefined, 1500);
    playTone(bus.ctx, bus.out, 480, 0.16, 0.18, 0.105, "triangle", undefined, 1200);
  } catch {
    // Ignore Web Audio errors
  }
}

export function playVerdict(
  verdict: "funded" | "on_the_fence" | "cooked",
  muted?: boolean
): void {
  if (muted) return;
  try {
    const bus = getAudioBus();
    if (!bus) return;
    if (verdict === "funded") {
      playTone(bus.ctx, bus.out, 523.25, 0, 0.42, 0.1, "triangle");
      playTone(bus.ctx, bus.out, 659.25, 0.06, 0.42, 0.09, "triangle");
      playTone(bus.ctx, bus.out, 783.99, 0.12, 0.48, 0.09, "sine");
      playTone(bus.ctx, bus.out, 1046.5, 0.18, 0.56, 0.075, "sine");
    } else if (verdict === "on_the_fence") {
      playTone(bus.ctx, bus.out, 392, 0, 0.28, 0.09, "triangle");
      playTone(bus.ctx, bus.out, 440, 0.11, 0.34, 0.085, "sine");
    } else {
      // Filtered white-noise gavel slam + deep sub-drop (no muffled sawtooth)
      playNoiseBurst(bus.ctx, bus.out, 0, 0.22, 0.13, 1250, "lowpass");
      playTone(bus.ctx, bus.out, 155, 0, 0.48, 0.13, "sine", 38);
      playNoiseBurst(bus.ctx, bus.out, 0.19, 0.16, 0.11, 900, "lowpass");
      playTone(bus.ctx, bus.out, 122, 0.19, 0.46, 0.12, "sine", 34);
    }
  } catch {
    // Ignore Web Audio errors
  }
}
