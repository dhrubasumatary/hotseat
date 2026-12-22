import {
  Check,
  Copy,
  Download,
  ExternalLink,
  Share2,
  ShieldCheck,
  Smartphone,
  Sparkles,
  X,
} from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";

export type ShareCardFormat = "story" | "x";

export interface ChallengedRunSummary {
  slug: string;
  score: number;
  playerName: string | null;
}

export interface VerdictExportParams {
  slug: string;
  hostname: string;
  score: number;
  verdict: "funded" | "on_the_fence" | "cooked";
  persona?: "vc" | "hn" | "buyer";
  fundVotes: number;
  passVotes: number;
  scoreTrajectory: number[];
  sharpestQuote?: string;
  contradictionCount: number;
  playerName?: string;
  challengedRun?: ChallengedRunSummary | null;
}

interface ScoreCardModalProps extends VerdictExportParams {
  isPlayer: boolean;
  authConfigured: boolean;
  authAuthenticated: boolean;
  onStampProfile: () => Promise<void>;
  onChallenge?: () => void;
  onClose: () => void;
}

const PERSONA_DISPLAY: Record<"vc" | "hn" | "buyer", string> = {
  vc: "AI VC",
  hn: "HN Critic",
  buyer: "Enterprise Buyer",
};

function getArtifactHeader(verdict: "funded" | "on_the_fence" | "cooked"): string {
  if (verdict === "funded") return "Term Sheet";
  if (verdict === "on_the_fence") return "Diligence Memo";
  return "Hard Pass Memo";
}

function getVerdictLabel(verdict: "funded" | "on_the_fence" | "cooked"): string {
  if (verdict === "funded") return "Funded";
  if (verdict === "on_the_fence") return "On the Fence";
  return "Cooked";
}

function getStampText(score: number, verdict: "funded" | "on_the_fence" | "cooked"): string {
  if (verdict === "funded") {
    return score >= 85 ? "FUNDED · $10M" : "FUNDED · $5M";
  }
  if (verdict === "on_the_fence") return "ON THE FENCE · $2M";
  return "HARD PASS · COOKED";
}

function getVerdictAccent(verdict: "funded" | "on_the_fence" | "cooked") {
  if (verdict === "funded") {
    return {
      hex: "#10B981",
      glow: "rgba(16, 185, 129, 0.25)",
      soft: "rgba(16, 185, 129, 0.16)",
      wash: "rgba(16, 185, 129, 0.09)",
    };
  }
  if (verdict === "on_the_fence") {
    return {
      hex: "#F59E0B",
      glow: "rgba(245, 158, 11, 0.24)",
      soft: "rgba(245, 158, 11, 0.16)",
      wash: "rgba(245, 158, 11, 0.09)",
    };
  }
  return {
    hex: "#FF3B30",
    glow: "rgba(255, 59, 48, 0.28)",
    soft: "rgba(255, 59, 48, 0.16)",
    wash: "rgba(255, 59, 48, 0.09)",
  };
}

function truncateToWidth(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number
): string {
  if (ctx.measureText(text).width <= maxWidth) return text;
  let cut = text;
  while (cut.length > 1 && ctx.measureText(`${cut}…`).width > maxWidth) {
    cut = cut.slice(0, -1).replace(/[.,;:\s]+$/, "");
  }
  return `${cut}…`;
}

function wrapLines(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number,
  maxLines: number
): string[] {
  const words = text.trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) return [];
  const lines: string[] = [];
  let current = "";
  let consumed = 0;

  for (const rawWord of words) {
    // Hard-truncate unbroken overflowing words (e.g. long URLs)
    const word = truncateToWidth(ctx, rawWord, maxWidth);
    const candidate = current ? `${current} ${word}` : word;
    if (ctx.measureText(candidate).width <= maxWidth) {
      current = candidate;
      consumed += 1;
    } else if (current) {
      lines.push(current);
      if (lines.length >= maxLines) {
        current = "";
        break;
      }
      current = word;
      consumed += 1;
    } else {
      lines.push(word);
      consumed += 1;
      if (lines.length >= maxLines) {
        current = "";
        break;
      }
    }
  }

  if (current && lines.length < maxLines) {
    lines.push(current);
  }

  if (lines.length === maxLines && consumed < words.length) {
    lines[maxLines - 1] = truncateToWidth(ctx, `${lines[maxLines - 1]}…`, maxWidth);
  }

  return lines;
}

function drawRoundedPill(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number
): void {
  const r = h / 2;
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.lineTo(x + w - r, y);
  ctx.arcTo(x + w, y, x + w, y + r, r);
  ctx.arcTo(x + w, y + h, x + w - r, y + h, r);
  ctx.lineTo(x + r, y + h);
  ctx.arcTo(x, y + h, x, y + h - r, r);
  ctx.arcTo(x, y, x + r, y, r);
  ctx.closePath();
}

function drawTiltedStamp(
  ctx: CanvasRenderingContext2D,
  text: string,
  cx: number,
  cy: number,
  colorHex: string,
  angleRad: number,
  fontSize: number
): void {
  ctx.save();
  ctx.translate(cx, cy);
  ctx.rotate(angleRad);
  ctx.font = `700 ${fontSize}px "JetBrains Mono", monospace`;
  const textW = ctx.measureText(text).width;
  const w = textW + fontSize * 1.4;
  const h = fontSize * 2.1;
  ctx.strokeStyle = colorHex;
  ctx.lineWidth = Math.max(3, Math.round(fontSize / 7));
  ctx.fillStyle = "rgba(9, 9, 11, 0.72)";
  ctx.beginPath();
  ctx.roundRect(-w / 2, -h / 2, w, h, 8);
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = colorHex;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(text, 0, 1);
  ctx.restore();
}

function drawSparkline(
  ctx: CanvasRenderingContext2D,
  trajectory: number[],
  x: number,
  y: number,
  w: number,
  h: number,
  accentHex: string
): void {
  const pts = trajectory.length >= 2 ? trajectory : [50, trajectory[0] ?? 50];
  ctx.save();

  // Dashed 70 threshold line
  const y70 = y + h * (1 - 70 / 100);
  ctx.setLineDash([6, 6]);
  ctx.strokeStyle = "rgba(16, 185, 129, 0.45)";
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(x, y70);
  ctx.lineTo(x + w, y70);
  ctx.stroke();
  ctx.setLineDash([]);

  ctx.fillStyle = "rgba(16, 185, 129, 0.65)";
  ctx.font = '600 13px "JetBrains Mono", monospace';
  ctx.textAlign = "left";
  ctx.textBaseline = "bottom";
  ctx.fillText("70 FUNDED", x + 2, y70 - 4);

  // Axis floor
  ctx.strokeStyle = "rgba(255, 255, 255, 0.1)";
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(x, y + h);
  ctx.lineTo(x + w, y + h);
  ctx.stroke();

  // Line path
  ctx.strokeStyle = accentHex;
  ctx.lineWidth = 4;
  ctx.lineJoin = "round";
  ctx.lineCap = "round";
  ctx.beginPath();
  pts.forEach((val, i) => {
    const px = x + (i / Math.max(1, pts.length - 1)) * w;
    const py = y + h * (1 - Math.max(0, Math.min(100, val)) / 100);
    if (i === 0) ctx.moveTo(px, py);
    else ctx.lineTo(px, py);
  });
  ctx.stroke();

  // Dots
  pts.forEach((val, i) => {
    const px = x + (i / Math.max(1, pts.length - 1)) * w;
    const py = y + h * (1 - Math.max(0, Math.min(100, val)) / 100);
    ctx.fillStyle = i === pts.length - 1 ? accentHex : "#FAFAFA";
    ctx.beginPath();
    ctx.arc(px, py, i === pts.length - 1 ? 6 : 4, 0, Math.PI * 2);
    ctx.fill();
  });

  ctx.restore();
}

function downloadBlob(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  link.rel = "noopener";
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  // Generous delay for slow mobile Safari downloads
  window.setTimeout(() => URL.revokeObjectURL(url), 15000);
}

async function ensureFontsLoaded(): Promise<void> {
  if (typeof document === "undefined" || !("fonts" in document)) return;
  const loader = Promise.allSettled([
    document.fonts.load('700 22px "Space Grotesk"'),
    document.fonts.load('600 54px "Space Grotesk"'),
    document.fonts.load('500 38px "Space Grotesk"'),
    document.fonts.load('700 180px "JetBrains Mono"'),
    document.fonts.load('600 26px "JetBrains Mono"'),
    document.fonts.load('500 24px "JetBrains Mono"'),
    document.fonts.ready,
  ]);
  await Promise.race([
    loader,
    new Promise((resolve) => window.setTimeout(resolve, 2000)),
  ]);
}

function canvasToPngBlob(canvas: HTMLCanvasElement): Promise<Blob> {
  return new Promise((resolve, reject) => {
    canvas.toBlob((blob) => {
      if (blob) resolve(blob);
      else reject(new Error("Could not encode PNG image."));
    }, "image/png");
  });
}

function getDisplayHost(): string {
  if (typeof window !== "undefined" && window.location?.host) {
    return window.location.host;
  }
  return "hotseat-tan.vercel.app";
}

export async function renderVerdictCardBlob(
  params: VerdictExportParams,
  format: ShareCardFormat
): Promise<Blob> {
  await ensureFontsLoaded();

  const personaLabel = PERSONA_DISPLAY[params.persona ?? "vc"].toUpperCase();
  const artifactHeader = getArtifactHeader(params.verdict).toUpperCase();
  const verdictLabel = getVerdictLabel(params.verdict);
  const stampLabel = getStampText(params.score, params.verdict);
  const accent = getVerdictAccent(params.verdict);
  const displayHost = getDisplayHost();
  const footerAuthor = params.playerName
    ? `Pitched by ${params.playerName} ✓`
    : "Guest Pitcher";
  const challengeText = params.challengedRun
    ? params.score > params.challengedRun.score
      ? `BEAT ${params.challengedRun.score}/100 (+${
          params.score - params.challengedRun.score
        })`
      : params.score === params.challengedRun.score
      ? `TIED ${params.challengedRun.score}/100`
      : `VS ${params.challengedRun.score}/100`
    : null;

  const canvas = document.createElement("canvas");

  if (format === "story") {
    const width = 1080;
    const height = 1920;
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("Canvas context unavailable.");

    const baseGrad = ctx.createLinearGradient(0, 0, width, height);
    baseGrad.addColorStop(0, "#09090B");
    baseGrad.addColorStop(0.45, "#0D0D12");
    baseGrad.addColorStop(1, "#111116");
    ctx.fillStyle = baseGrad;
    ctx.fillRect(0, 0, width, height);

    const tintGrad = ctx.createLinearGradient(0, 260, width, height);
    tintGrad.addColorStop(0, "rgba(9, 9, 11, 0)");
    tintGrad.addColorStop(1, accent.wash);
    ctx.fillStyle = tintGrad;
    ctx.fillRect(0, 0, width, height);

    const radial = ctx.createRadialGradient(width / 2, 760, 40, width / 2, 760, 560);
    radial.addColorStop(0, accent.glow);
    radial.addColorStop(1, "rgba(9, 9, 11, 0)");
    ctx.fillStyle = radial;
    ctx.fillRect(0, 0, width, height);

    // Top pill below IG 220px safe zone
    ctx.textAlign = "center";
    ctx.font = '700 26px "JetBrains Mono", monospace';
    const topLabel = `HOTSEAT · ${personaLabel}`;
    const topPillW = Math.max(300, ctx.measureText(topLabel).width + 64);
    const topPillH = 60;
    const topPillX = (width - topPillW) / 2;
    const topPillY = 250;
    ctx.fillStyle = "rgba(255, 255, 255, 0.08)";
    drawRoundedPill(ctx, topPillX, topPillY, topPillW, topPillH);
    ctx.fill();
    ctx.fillStyle = "#E4E4E7";
    ctx.textBaseline = "middle";
    ctx.fillText(topLabel, width / 2, topPillY + topPillH / 2 + 1);
    ctx.textBaseline = "alphabetic";

    // Site pitched + clamped hostname
    ctx.fillStyle = "#8C8C96";
    ctx.font = '500 24px "JetBrains Mono", monospace';
    ctx.fillText("SITE PITCHED", width / 2, 396);

    let domainSize = 68;
    ctx.font = `700 ${domainSize}px "Space Grotesk", sans-serif`;
    while (domainSize > 38 && ctx.measureText(params.hostname).width > 900) {
      domainSize -= 2;
      ctx.font = `700 ${domainSize}px "Space Grotesk", sans-serif`;
    }
    ctx.fillStyle = "#FAFAFA";
    ctx.fillText(truncateToWidth(ctx, params.hostname, 900), width / 2, 474);

    // Giant numeric score /100
    ctx.font = '700 184px "JetBrains Mono", monospace';
    const mainScoreText = String(params.score);
    const mainScoreW = ctx.measureText(mainScoreText).width;
    ctx.font = '500 62px "JetBrains Mono", monospace';
    const suffixText = "/100";
    const suffixW = ctx.measureText(suffixText).width;
    const totalScoreW = mainScoreW + suffixW + 8;
    const scoreX = (width - totalScoreW) / 2;

    ctx.textAlign = "left";
    ctx.fillStyle = "#FAFAFA";
    ctx.font = '700 184px "JetBrains Mono", monospace';
    ctx.fillText(mainScoreText, scoreX, 712);
    ctx.fillStyle = "#71717A";
    ctx.font = '500 62px "JetBrains Mono", monospace';
    ctx.fillText(suffixText, scoreX + mainScoreW + 8, 712);
    ctx.textAlign = "center";

    // Tilted rubber stamp
    drawTiltedStamp(ctx, stampLabel, width / 2, 818, accent.hex, -0.07, 30);

    // Challenge callout pill
    if (challengeText) {
      const beaten = params.score > (params.challengedRun?.score ?? 0);
      ctx.font = '700 24px "JetBrains Mono", monospace';
      const cw = Math.max(220, ctx.measureText(challengeText).width + 52);
      const ch = 48;
      ctx.fillStyle = beaten
        ? "rgba(16, 185, 129, 0.16)"
        : "rgba(255, 255, 255, 0.08)";
      drawRoundedPill(ctx, (width - cw) / 2, 892, cw, ch);
      ctx.fill();
      ctx.fillStyle = beaten ? "#10B981" : "#D4D4D8";
      ctx.textBaseline = "middle";
      ctx.fillText(challengeText, width / 2, 916);
      ctx.textBaseline = "alphabetic";
    }

    // Rollercoaster 3-round sparkline with 70 line
    drawSparkline(ctx, params.scoreTrajectory, 180, 978, 720, 122, accent.hex);

    // Sharpest AI roast quote (max 3 lines)
    if (params.sharpestQuote && params.sharpestQuote.trim()) {
      ctx.fillStyle = "#E4E4E7";
      ctx.font = '500 36px "Space Grotesk", sans-serif';
      const lines = wrapLines(ctx, `“${params.sharpestQuote.trim()}”`, 840, 3);
      const startY = lines.length === 1 ? 1254 : lines.length === 2 ? 1226 : 1198;
      lines.forEach((line, idx) => {
        ctx.fillText(line, width / 2, startY + idx * 52);
      });
    }

    // Audience count
    ctx.fillStyle = "#8C8C96";
    ctx.font = '500 25px "JetBrains Mono", monospace';
    const metaItems = [`${params.fundVotes} Fund · ${params.passVotes} Pass`];
    if (params.contradictionCount > 0) {
      metaItems.push(
        `${params.contradictionCount} caught claim${
          params.contradictionCount === 1 ? "" : "s"
        }`
      );
    }
    ctx.fillText(metaItems.join("  ·  "), width / 2, 1458);

    // Footer strictly above IG bottom 260px safe zone
    ctx.fillStyle = "rgba(255, 255, 255, 0.08)";
    ctx.fillRect(140, 1508, width - 280, 2);

    ctx.fillStyle = params.playerName ? "#FAFAFA" : "#A1A1AA";
    ctx.font = '600 30px "Space Grotesk", sans-serif';
    ctx.fillText(truncateToWidth(ctx, footerAuthor, 840), width / 2, 1564);

    ctx.fillStyle = "#71717A";
    ctx.font = '500 24px "JetBrains Mono", monospace';
    ctx.fillText(truncateToWidth(ctx, displayHost, 840), width / 2, 1612);
  } else {
    // 1200 × 675 (16:9) X & LinkedIn Card
    const width = 1200;
    const height = 675;
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("Canvas context unavailable.");

    const baseGrad = ctx.createLinearGradient(0, 0, width, height);
    baseGrad.addColorStop(0, "#09090B");
    baseGrad.addColorStop(0.55, "#0D0D12");
    baseGrad.addColorStop(1, "#111116");
    ctx.fillStyle = baseGrad;
    ctx.fillRect(0, 0, width, height);

    const tintGrad = ctx.createLinearGradient(0, height * 0.2, width, height);
    tintGrad.addColorStop(0, "rgba(9, 9, 11, 0)");
    tintGrad.addColorStop(1, accent.wash);
    ctx.fillStyle = tintGrad;
    ctx.fillRect(0, 0, width, height);

    const radial = ctx.createRadialGradient(390, 270, 24, 390, 270, 420);
    radial.addColorStop(0, accent.glow);
    radial.addColorStop(1, "rgba(9, 9, 11, 0)");
    ctx.fillStyle = radial;
    ctx.fillRect(0, 0, width, height);

    // Top row
    ctx.textBaseline = "alphabetic";
    ctx.textAlign = "left";
    ctx.fillStyle = "#A1A1AA";
    ctx.font = '700 16px "Space Grotesk", sans-serif';
    ctx.fillText(`HOTSEAT · ${personaLabel}`, 64, 62);

    ctx.textAlign = "right";
    ctx.fillStyle = "#8C8C96";
    ctx.font = '600 15px "JetBrains Mono", monospace';
    ctx.fillText(artifactHeader, width - 64, 62);

    // Left column: Hostname + Giant Score + Stamp
    ctx.textAlign = "left";
    let domainFontSize = 44;
    ctx.font = `700 ${domainFontSize}px "Space Grotesk", sans-serif`;
    while (domainFontSize > 26 && ctx.measureText(params.hostname).width > 640) {
      domainFontSize -= 2;
      ctx.font = `700 ${domainFontSize}px "Space Grotesk", sans-serif`;
    }
    ctx.fillStyle = "#FAFAFA";
    ctx.fillText(truncateToWidth(ctx, params.hostname, 640), 64, 154);

    ctx.font = '700 128px "JetBrains Mono", monospace';
    const mainScoreText = String(params.score);
    const mainScoreW = ctx.measureText(mainScoreText).width;
    ctx.fillText(mainScoreText, 64, 294);
    ctx.fillStyle = "#71717A";
    ctx.font = '500 44px "JetBrains Mono", monospace';
    ctx.fillText("/100", 64 + mainScoreW + 6, 294);

    // Verdict label + challenge pill
    ctx.font = '600 18px "Space Grotesk", sans-serif';
    const vW = Math.max(118, ctx.measureText(verdictLabel).width + 38);
    ctx.fillStyle = accent.soft;
    drawRoundedPill(ctx, 64, 326, vW, 38);
    ctx.fill();
    ctx.fillStyle = accent.hex;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(verdictLabel, 64 + vW / 2, 346);
    if (challengeText) {
      const beaten = params.score > (params.challengedRun?.score ?? 0);
      ctx.font = '600 15px "JetBrains Mono", monospace';
      const cw = ctx.measureText(challengeText).width + 28;
      ctx.fillStyle = beaten
        ? "rgba(16, 185, 129, 0.16)"
        : "rgba(255, 255, 255, 0.08)";
      drawRoundedPill(ctx, 64 + vW + 10, 326, cw, 38);
      ctx.fill();
      ctx.fillStyle = beaten ? "#10B981" : "#D4D4D8";
      ctx.fillText(challengeText, 64 + vW + 10 + cw / 2, 346);
    }
    ctx.textBaseline = "alphabetic";

    // Right column: tilted stamp + 3-round sparkline
    drawTiltedStamp(ctx, stampLabel, 935, 166, accent.hex, -0.09, 20);
    drawSparkline(ctx, params.scoreTrajectory, 756, 250, 378, 114, accent.hex);

    // Roast quote
    if (params.sharpestQuote && params.sharpestQuote.trim()) {
      ctx.textAlign = "left";
      ctx.fillStyle = "#D4D4D8";
      ctx.font = '500 24px "Space Grotesk", sans-serif';
      const lines = wrapLines(ctx, `“${params.sharpestQuote.trim()}”`, 1072, 2);
      lines.forEach((line, idx) => {
        ctx.fillText(line, 64, 444 + idx * 36);
      });
    }

    // Meta line
    ctx.textAlign = "left";
    const metaParts = [
      `${params.fundVotes} Fund · ${params.passVotes} Pass`,
    ];
    if (params.contradictionCount > 0) {
      metaParts.push(
        `${params.contradictionCount} caught claim${
          params.contradictionCount === 1 ? "" : "s"
        }`
      );
    }
    ctx.fillStyle = "#8C8C96";
    ctx.font = '500 15px "JetBrains Mono", monospace';
    ctx.fillText(metaParts.join("  ·  "), 64, 548);

    // Hairline divider
    ctx.fillStyle = "rgba(255, 255, 255, 0.08)";
    ctx.fillRect(64, 578, width - 128, 1);

    // Footer author left + dynamic host right (both clamped)
    ctx.fillStyle = params.playerName ? "#FAFAFA" : "#A1A1AA";
    ctx.font = '600 17px "Space Grotesk", sans-serif';
    ctx.fillText(truncateToWidth(ctx, footerAuthor, 600), 64, 626);

    ctx.textAlign = "right";
    ctx.fillStyle = "#71717A";
    ctx.font = '500 15px "JetBrains Mono", monospace';
    ctx.fillText(truncateToWidth(ctx, displayHost, 380), width - 64, 626);
  }

  return canvasToPngBlob(canvas);
}

export async function exportVerdictPng(
  params: VerdictExportParams,
  format: ShareCardFormat = "x"
): Promise<void> {
  const blob = await renderVerdictCardBlob(params, format);
  const safeHost = params.hostname.replace(/[^a-zA-Z0-9.-]/g, "-");
  const safeSlug = params.slug.replace(/[^a-zA-Z0-9_-]/g, "-");
  const suffix = format === "story" ? "story" : "card";
  downloadBlob(blob, `hotseat-${safeHost}-${safeSlug}-${suffix}.png`);
}

function checkNativeFileShareSupport(): boolean {
  if (typeof navigator === "undefined" || typeof File === "undefined") {
    return false;
  }
  if (typeof navigator.share !== "function" || typeof navigator.canShare !== "function") {
    return false;
  }
  try {
    const probe = new File([new Uint8Array([137, 80, 78, 71])], "probe.png", {
      type: "image/png",
    });
    return navigator.canShare({ files: [probe] });
  } catch {
    return false;
  }
}

export function ScoreCardModal({
  slug,
  hostname,
  score,
  verdict,
  persona = "vc",
  fundVotes,
  passVotes,
  scoreTrajectory,
  sharpestQuote,
  contradictionCount,
  playerName,
  challengedRun,
  isPlayer,
  authConfigured,
  authAuthenticated,
  onStampProfile,
  onChallenge,
  onClose,
}: ScoreCardModalProps) {
  const canNativeShareFiles = useMemo(() => checkNativeFileShareSupport(), []);
  const [format, setFormat] = useState<ShareCardFormat>(() =>
    canNativeShareFiles ? "story" : "x"
  );
  const [previewUrls, setPreviewUrls] = useState<{
    story: string | null;
    x: string | null;
  }>({ story: null, x: null });
  const [busy, setBusy] = useState<null | "share" | "story" | "x" | "stamp">(null);
  const [copiedLink, setCopiedLink] = useState(false);
  const [toast, setToast] = useState<string | null>(null);

  const blobsRef = useRef<{ story: Blob | null; x: Blob | null }>({
    story: null,
    x: null,
  });

  useEffect(() => {
    const onKeyDown = (ev: KeyboardEvent) => {
      if (ev.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [onClose]);

  const scoreTrajectoryKey = scoreTrajectory.join(",");
  const challengeKey = challengedRun
    ? `${challengedRun.slug}:${challengedRun.score}:${challengedRun.playerName ?? ""}`
    : "";

  const cardParams = useMemo<VerdictExportParams>(
    () => ({
      slug,
      hostname,
      score,
      verdict,
      persona,
      fundVotes,
      passVotes,
      scoreTrajectory: scoreTrajectoryKey
        ? scoreTrajectoryKey.split(",").map(Number)
        : [score],
      sharpestQuote,
      contradictionCount,
      playerName,
      challengedRun,
    }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [
      slug,
      hostname,
      score,
      verdict,
      persona,
      fundVotes,
      passVotes,
      scoreTrajectoryKey,
      sharpestQuote,
      contradictionCount,
      playerName,
      challengeKey,
    ]
  );

  // Pre-render & cache BOTH formats with stable dependencies so toggle & re-renders never flash
  useEffect(() => {
    let cancelled = false;

    Promise.all([
      renderVerdictCardBlob(cardParams, "story"),
      renderVerdictCardBlob(cardParams, "x"),
    ])
      .then(([storyBlob, xBlob]) => {
        if (cancelled) return;
        blobsRef.current = { story: storyBlob, x: xBlob };
        const sUrl = URL.createObjectURL(storyBlob);
        const xUrl = URL.createObjectURL(xBlob);
        setPreviewUrls((prev) => {
          if (prev.story) window.setTimeout(() => URL.revokeObjectURL(prev.story!), 1000);
          if (prev.x) window.setTimeout(() => URL.revokeObjectURL(prev.x!), 1000);
          return { story: sUrl, x: xUrl };
        });
      })
      .catch(() => {
        // Keep previous preview visible on transient error
      });

    return () => {
      cancelled = true;
    };
  }, [cardParams]);

  // Revoke final preview URLs on unmount only
  const latestPreviewUrlsRef = useRef<{ story: string | null; x: string | null }>({
    story: null,
    x: null,
  });
  useEffect(() => {
    latestPreviewUrlsRef.current = previewUrls;
  }, [previewUrls]);
  useEffect(() => {
    return () => {
      if (latestPreviewUrlsRef.current.story) {
        URL.revokeObjectURL(latestPreviewUrlsRef.current.story);
      }
      if (latestPreviewUrlsRef.current.x) {
        URL.revokeObjectURL(latestPreviewUrlsRef.current.x);
      }
    };
  }, []);

  const shareUrl = `${window.location.origin}/arena/${slug}`;
  const verdictUpper = getVerdictLabel(verdict).toUpperCase();
  const personaText = PERSONA_DISPLAY[persona];
  const quoteSnippet = sharpestQuote?.trim()
    ? ` “${sharpestQuote.trim().slice(0, 120)}${
        sharpestQuote.trim().length > 120 ? "…" : ""
      }”`
    : "";
  const shareText = `I pitched ${hostname} to an ${personaText} and got ${verdictUpper} (${score}/100).${quoteSnippet} Beat me: ${shareUrl}`;

  const flashToast = (msg: string) => {
    setToast(msg);
    window.setTimeout(() => setToast((prev) => (prev === msg ? null : prev)), 4000);
  };

  const handleCopyLink = async () => {
    try {
      await navigator.clipboard.writeText(shareUrl);
      setCopiedLink(true);
      window.setTimeout(() => setCopiedLink(false), 2000);
    } catch {
      flashToast("Copy failed — grab the URL from your address bar.");
    }
  };

  const handlePrimaryShare = async () => {
    if (busy) return;
    const cachedBlob = blobsRef.current[format];
    const safeHost = hostname.replace(/[^a-zA-Z0-9.-]/g, "-");

    // Synchronous mobile native file-share path (preserves Safari user activation!)
    if (cachedBlob && canNativeShareFiles) {
      const file = new File(
        [cachedBlob],
        `hotseat-${safeHost}-${slug}-${format}.png`,
        { type: "image/png" }
      );
      if (navigator.canShare?.({ files: [file] })) {
        try {
          // Omit `url` so iOS/Android keeps the PNG attachment (URL is already in shareText)
          await navigator.share({
            files: [file],
            title: "HOTSEAT Verdict",
            text: shareText,
          });
          return;
        } catch (err) {
          if ((err as { name?: string })?.name === "AbortError") return;
        }
      }
    }

    setBusy("share");
    try {
      const blob =
        cachedBlob ?? (await renderVerdictCardBlob(cardParams, format));
      let copiedImage = false;
      if (
        typeof ClipboardItem !== "undefined" &&
        navigator.clipboard &&
        typeof navigator.clipboard.write === "function"
      ) {
        try {
          await navigator.clipboard.write([
            new ClipboardItem({ "image/png": blob }),
          ]);
          copiedImage = true;
        } catch {
          copiedImage = false;
        }
      }

      if (copiedImage) {
        flashToast("Card copied — press Ctrl+V / ⌘V in X!");
      } else {
        downloadBlob(
          blob,
          `hotseat-${safeHost}-${slug}-${format === "story" ? "story" : "card"}.png`
        );
        flashToast("PNG downloaded — attach it in X!");
      }

      const intentUrl = `https://x.com/intent/tweet?text=${encodeURIComponent(
        shareText
      )}`;
      window.open(intentUrl, "_blank", "noopener,noreferrer");
    } finally {
      setBusy(null);
    }
  };

  const handleDownloadFormat = async (targetFormat: ShareCardFormat) => {
    if (busy) return;
    const cached = blobsRef.current[targetFormat];
    const safeHost = hostname.replace(/[^a-zA-Z0-9.-]/g, "-");
    if (cached) {
      downloadBlob(
        cached,
        `hotseat-${safeHost}-${slug}-${
          targetFormat === "story" ? "story" : "card"
        }.png`
      );
      return;
    }
    setBusy(targetFormat);
    try {
      await exportVerdictPng(cardParams, targetFormat);
    } finally {
      setBusy(null);
    }
  };

  const handleStampClick = async () => {
    if (busy) return;
    setBusy("stamp");
    try {
      await onStampProfile();
    } finally {
      setBusy(null);
    }
  };

  const activePreviewUrl = previewUrls[format];

  return (
    <div
      className="modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-labelledby="scorecard-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="modal-sheet scorecard-sheet scorecard-modal-wide">
        <div className="scorecard-topbar">
          <span className="scorecard-brand" id="scorecard-title" translate="no">
            HOTSEAT · {getArtifactHeader(verdict)}
          </span>
          <button
            type="button"
            className="btn-icon"
            onClick={onClose}
            aria-label="Close verdict card"
          >
            <X size={16} aria-hidden="true" />
          </button>
        </div>

        <div
          className="share-format-toggle"
          role="tablist"
          aria-label="Card format"
        >
          <button
            type="button"
            role="tab"
            aria-selected={format === "story"}
            className={`share-format-btn ${format === "story" ? "active" : ""}`}
            onClick={() => setFormat("story")}
          >
            <Smartphone size={13} aria-hidden="true" />
            <span className="hide-mobile">Instagram Story (9:16)</span>
            <span className="hide-desktop">Story (9:16)</span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={format === "x"}
            className={`share-format-btn ${format === "x" ? "active" : ""}`}
            onClick={() => setFormat("x")}
          >
            <ExternalLink size={13} aria-hidden="true" />
            <span className="hide-mobile">X / Feed Card (16:9)</span>
            <span className="hide-desktop">X Card (16:9)</span>
          </button>
        </div>

        <div className={`share-preview-wrap ${format}`}>
          {previewUrls.story && (
            <img
              src={previewUrls.story}
              alt={`${hostname} ${score}/100 ${getVerdictLabel(verdict)} Instagram Story card`}
              className="share-preview-img story"
              style={{ display: format === "story" ? "block" : "none" }}
            />
          )}
          {previewUrls.x && (
            <img
              src={previewUrls.x}
              alt={`${hostname} ${score}/100 ${getVerdictLabel(verdict)} X card`}
              className="share-preview-img x"
              style={{ display: format === "x" ? "block" : "none" }}
            />
          )}
          {!activePreviewUrl && (
            <div className="share-preview-loading">Rendering card…</div>
          )}
        </div>

        {!playerName && isPlayer && authConfigured && (
          <div className="stamp-profile-bar">
            <span className="stamp-profile-text">
              {authAuthenticated
                ? "Attach your verified handle before sharing"
                : "Playing as Guest Pitcher"}
            </span>
            <button
              type="button"
              className="stamp-profile-btn"
              onClick={() => void handleStampClick()}
              disabled={busy === "stamp"}
            >
              <Sparkles size={13} aria-hidden="true" />
              <span>
                {busy === "stamp"
                  ? "Stamping…"
                  : authAuthenticated
                  ? "Stamp my name ✓"
                  : "Sign in to stamp your name ✓"}
              </span>
            </button>
          </div>
        )}

        {playerName && (
          <div className="stamp-profile-verified">
            <ShieldCheck size={14} aria-hidden="true" />
            <span>Pitched by {playerName} ✓</span>
          </div>
        )}

        {toast && (
          <div role="status" aria-live="polite" className="share-toast">
            {toast}
          </div>
        )}

        <div className="scorecard-actions-stack">
          <button
            type="button"
            className="btn-primary"
            style={{ width: "100%", height: 44 }}
            onClick={() => void handlePrimaryShare()}
            disabled={busy !== null}
          >
            <Share2 size={15} aria-hidden="true" />
            <span>
              {busy === "share"
                ? "Preparing…"
                : canNativeShareFiles
                ? "Share Card to IG Story / X"
                : "Copy Card & Open X"}
            </span>
          </button>

          <div className="scorecard-secondary-row">
            <button
              type="button"
              className="btn-pill"
              onClick={() => void handleDownloadFormat("story")}
              disabled={busy !== null}
            >
              <Download size={14} aria-hidden="true" />
              <span>{busy === "story" ? "Saving…" : "Download Story PNG"}</span>
            </button>
            <button
              type="button"
              className="btn-pill"
              onClick={() => void handleDownloadFormat("x")}
              disabled={busy !== null}
            >
              <Download size={14} aria-hidden="true" />
              <span>{busy === "x" ? "Saving…" : "Download X Card PNG"}</span>
            </button>
          </div>

          <div className="scorecard-tertiary-row">
            <button
              type="button"
              className="type-toggle-link"
              onClick={() => void handleCopyLink()}
            >
              {copiedLink ? (
                <>
                  <Check size={12} aria-hidden="true" /> Copied link
                </>
              ) : (
                <>
                  <Copy size={12} aria-hidden="true" /> Copy link
                </>
              )}
            </button>

            {!isPlayer && onChallenge && (
              <button
                type="button"
                className="type-toggle-link"
                onClick={onChallenge}
              >
                Try to Beat {score}/100 →
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
