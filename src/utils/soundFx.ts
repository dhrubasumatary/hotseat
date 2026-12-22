let sharedCtx: AudioContext | null = null;

function getAudioContext(): AudioContext | null {
  if (typeof window === "undefined") return null;
  try {
    const w = window as Window & { webkitAudioContext?: typeof AudioContext };
    const Ctx = window.AudioContext || w.webkitAudioContext;
    if (!Ctx) return null;
    if (!sharedCtx || sharedCtx.state === "closed") {
      sharedCtx = new Ctx();
    }
    if (sharedCtx.state === "suspended") {
      void sharedCtx.resume().catch(() => {});
    }
    return sharedCtx;
  } catch {
    return null;
  }
}

function playTone(
  ctx: AudioContext,
  freq: number,
  startOffsetSec: number,
  durationSec: number,
  gainPeak: number,
  type: OscillatorType = "triangle",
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
  gain.connect(ctx.destination);
  osc.start(now);
  osc.stop(now + durationSec + 0.02);
}

export function playScoreUp(muted?: boolean): void {
  if (muted) return;
  try {
    const ctx = getAudioContext();
    if (!ctx) return;
    playTone(ctx, 523.25, 0, 0.14, 0.05, "triangle");
    playTone(ctx, 783.99, 0.06, 0.16, 0.045, "sine");
  } catch {
    // Ignore Web Audio errors
  }
}

export function playScoreDown(muted?: boolean): void {
  if (muted) return;
  try {
    const ctx = getAudioContext();
    if (!ctx) return;
    playTone(ctx, 210, 0, 0.18, 0.055, "triangle", 138);
  } catch {
    // Ignore Web Audio errors
  }
}

export function playContradiction(muted?: boolean): void {
  if (muted) return;
  try {
    const ctx = getAudioContext();
    if (!ctx) return;
    playTone(ctx, 660, 0, 0.09, 0.055, "square");
    playTone(ctx, 520, 0.11, 0.13, 0.055, "square");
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
    const ctx = getAudioContext();
    if (!ctx) return;
    if (verdict === "funded") {
      playTone(ctx, 523.25, 0, 0.28, 0.045, "triangle");
      playTone(ctx, 659.25, 0.05, 0.28, 0.04, "triangle");
      playTone(ctx, 783.99, 0.1, 0.34, 0.04, "sine");
    } else if (verdict === "on_the_fence") {
      playTone(ctx, 392, 0, 0.2, 0.04, "triangle");
      playTone(ctx, 440, 0.09, 0.22, 0.04, "sine");
    } else {
      playTone(ctx, 196, 0, 0.24, 0.055, "sawtooth", 142);
      playTone(ctx, 155.56, 0.12, 0.26, 0.045, "triangle", 118);
    }
  } catch {
    // Ignore Web Audio errors
  }
}
