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

export function warmAudioContext(): void {
  try {
    getAudioContext();
  } catch {
    // Ignore browsers blocking AudioContext initialization
  }
}

function playTone(
  ctx: AudioContext,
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
      Math.max(40, endFreq),
      now + durationSec
    );
  }
  gain.gain.setValueAtTime(0.0001, now);
  gain.gain.exponentialRampToValueAtTime(gainPeak, now + 0.015);
  gain.gain.exponentialRampToValueAtTime(0.0001, now + durationSec);

  if (lowpassHz) {
    const filter = ctx.createBiquadFilter();
    filter.type = "lowpass";
    filter.frequency.setValueAtTime(lowpassHz, now);
    filter.Q.setValueAtTime(0.7, now);
    osc.connect(filter);
    filter.connect(gain);
  } else {
    osc.connect(gain);
  }
  gain.connect(ctx.destination);
  osc.start(now);
  osc.stop(now + durationSec + 0.02);
}

export function playScoreUp(muted?: boolean): void {
  if (muted) return;
  try {
    const ctx = getAudioContext();
    if (!ctx) return;
    playTone(ctx, 523.25, 0, 0.14, 0.048, "triangle");
    playTone(ctx, 783.99, 0.06, 0.16, 0.042, "sine");
  } catch {
    // Ignore Web Audio errors
  }
}

export function playScoreDown(muted?: boolean): void {
  if (muted) return;
  try {
    const ctx = getAudioContext();
    if (!ctx) return;
    playTone(ctx, 210, 0, 0.18, 0.055, "triangle", 138, 800);
  } catch {
    // Ignore Web Audio errors
  }
}

export function playContradiction(muted?: boolean): void {
  if (muted) return;
  try {
    const ctx = getAudioContext();
    if (!ctx) return;
    // Softened low-pass alert ping — crisp without harsh square buzzing
    playTone(ctx, 640, 0, 0.095, 0.045, "triangle", undefined, 1300);
    playTone(ctx, 640, 0, 0.095, 0.022, "sine", undefined, 1300);
    playTone(ctx, 495, 0.11, 0.135, 0.048, "triangle", undefined, 1100);
    playTone(ctx, 495, 0.11, 0.135, 0.024, "sine", undefined, 1100);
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
      playTone(ctx, 196, 0, 0.26, 0.042, "sawtooth", 142, 620);
      playTone(ctx, 155.56, 0.11, 0.28, 0.048, "triangle", 118, 520);
    }
  } catch {
    // Ignore Web Audio errors
  }
}
