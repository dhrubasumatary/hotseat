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
      sharedLimiter.threshold.setValueAtTime(-16, sharedCtx.currentTime);
      sharedLimiter.knee.setValueAtTime(12, sharedCtx.currentTime);
      sharedLimiter.ratio.setValueAtTime(6, sharedCtx.currentTime);
      sharedLimiter.attack.setValueAtTime(0.004, sharedCtx.currentTime);
      sharedLimiter.release.setValueAtTime(0.16, sharedCtx.currentTime);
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
  type: OscillatorType = "sine",
  endFreq?: number
): void {
  const now = ctx.currentTime + startOffsetSec;
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(freq, now);
  if (typeof endFreq === "number") {
    osc.frequency.exponentialRampToValueAtTime(
      Math.max(40, endFreq),
      now + durationSec
    );
  }
  gain.gain.setValueAtTime(0.0001, now);
  gain.gain.exponentialRampToValueAtTime(gainPeak, now + 0.015);
  gain.gain.exponentialRampToValueAtTime(0.0001, now + durationSec);
  osc.connect(gain);
  gain.connect(out);
  osc.start(now);
  osc.stop(now + durationSec + 0.03);
}

/** Soft studio chime fired once when Round 1 goes live. */
export function playOnAirGong(muted?: boolean): void {
  if (muted) return;
  try {
    const bus = getAudioBus();
    if (!bus) return;
    playTone(bus.ctx, bus.out, 392, 0, 0.36, 0.055, "sine");
    playTone(bus.ctx, bus.out, 587.33, 0.07, 0.42, 0.045, "sine");
  } catch {
    // Ignore Web Audio errors
  }
}

/** Subtle pip when the microphone is open and ready for speech. */
export function playMicOn(muted?: boolean): void {
  if (muted) return;
  try {
    const bus = getAudioBus();
    if (!bus) return;
    playTone(bus.ctx, bus.out, 660, 0, 0.065, 0.035, "sine", 820);
  } catch {
    // Ignore Web Audio errors
  }
}

/** Quiet resolution chord played once on Round 3 finish. */
export function playVerdict(
  verdict: "funded" | "on_the_fence" | "cooked",
  muted?: boolean
): void {
  if (muted) return;
  try {
    const bus = getAudioBus();
    if (!bus) return;
    if (verdict === "funded") {
      playTone(bus.ctx, bus.out, 440, 0, 0.45, 0.05, "sine");
      playTone(bus.ctx, bus.out, 554.37, 0.08, 0.48, 0.045, "sine");
      playTone(bus.ctx, bus.out, 659.25, 0.16, 0.56, 0.04, "sine");
    } else if (verdict === "on_the_fence") {
      playTone(bus.ctx, bus.out, 392, 0, 0.32, 0.045, "sine");
      playTone(bus.ctx, bus.out, 440, 0.1, 0.38, 0.04, "sine");
    } else {
      playTone(bus.ctx, bus.out, 261.63, 0, 0.38, 0.05, "sine", 196);
    }
  } catch {
    // Ignore Web Audio errors
  }
}
