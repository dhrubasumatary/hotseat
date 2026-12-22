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
import { useEffect, useMemo, useState } from "react";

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

  for (const word of words) {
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
    let last = lines[maxLines - 1].replace(/[.,;:\s]+$/, "");
    while (last.length > 1 && ctx.measureText(`${last}…`).width > maxWidth) {
      last = last.slice(0, -1).replace(/[.,;:\s]+$/, "");
    }
    lines[maxLines - 1] = `${last}…`;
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

function downloadBlob(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  link.rel = "noopener";
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

async function ensureFontsLoaded(): Promise<void> {
  if (typeof document === "undefined" || !("fonts" in document)) return;
  await Promise.allSettled([
    document.fonts.load('700 22px "Space Grotesk"'),
    document.fonts.load('600 54px "Space Grotesk"'),
    document.fonts.load('500 38px "Space Grotesk"'),
    document.fonts.load('700 180px "JetBrains Mono"'),
    document.fonts.load('500 24px "JetBrains Mono"'),
  ]);
  await document.fonts.ready;
}

function canvasToPngBlob(canvas: HTMLCanvasElement): Promise<Blob> {
  return new Promise((resolve, reject) => {
    canvas.toBlob((blob) => {
      if (blob) {
        resolve(blob);
      } else {
        reject(new Error("Could not encode PNG image."));
      }
    }, "image/png");
  });
}

export async function renderVerdictCardBlob(
  params: VerdictExportParams,
  format: ShareCardFormat
): Promise<Blob> {
  await ensureFontsLoaded();

  const personaLabel = PERSONA_DISPLAY[params.persona ?? "vc"].toUpperCase();
  const artifactHeader = getArtifactHeader(params.verdict).toUpperCase();
  const verdictLabel = getVerdictLabel(params.verdict);
  const accent = getVerdictAccent(params.verdict);
  const scorePathText =
    params.scoreTrajectory.length > 0
      ? params.scoreTrajectory.join(" → ")
      : String(params.score);
  const footerAuthor = params.playerName
    ? `Pitched by ${params.playerName} ✓`
    : "Guest Pitcher";
  const challengeText = params.challengedRun
    ? params.score > params.challengedRun.score
      ? `BEAT ${params.challengedRun.score}/100 (+${
          params.score - params.challengedRun.score
        })`
      : `VS ${params.challengedRun.score}/100`
    : null;

  const canvas = document.createElement("canvas");

  if (format === "story") {
    // 1080 × 1920 (9:16) with top 220px & bottom 260px Instagram Story safe zones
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

    // Top pill strictly below y=220 safe zone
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

    // Site pitched label + hostname
    ctx.fillStyle = "#8C8C96";
    ctx.font = '500 24px "JetBrains Mono", monospace';
    ctx.fillText("SITE PITCHED", width / 2, 416);

    let domainSize = 68;
    ctx.font = `700 ${domainSize}px "Space Grotesk", sans-serif`;
    while (domainSize > 38 && ctx.measureText(params.hostname).width > 920) {
      domainSize -= 2;
      ctx.font = `700 ${domainSize}px "Space Grotesk", sans-serif`;
    }
    ctx.fillStyle = "#FAFAFA";
    ctx.fillText(params.hostname, width / 2, 496);

    // Giant Verdict Stamp
    ctx.font = '700 44px "Space Grotesk", sans-serif';
    const stampText = verdictLabel.toUpperCase();
    const stampW = Math.max(320, ctx.measureText(stampText).width + 96);
    const stampH = 84;
    const stampX = (width - stampW) / 2;
    const stampY = 610;
    ctx.fillStyle = accent.soft;
    drawRoundedPill(ctx, stampX, stampY, stampW, stampH);
    ctx.fill();
    ctx.fillStyle = accent.hex;
    ctx.textBaseline = "middle";
    ctx.fillText(stampText, width / 2, stampY + stampH / 2 + 2);
    ctx.textBaseline = "alphabetic";

    // Giant numeric score /100
    ctx.font = '700 192px "JetBrains Mono", monospace';
    const mainScoreText = String(params.score);
    const mainScoreW = ctx.measureText(mainScoreText).width;
    ctx.font = '500 66px "JetBrains Mono", monospace';
    const suffixText = "/100";
    const suffixW = ctx.measureText(suffixText).width;
    const totalScoreW = mainScoreW + suffixW + 8;
    const scoreX = (width - totalScoreW) / 2;

    ctx.textAlign = "left";
    ctx.fillStyle = "#FAFAFA";
    ctx.font = '700 192px "JetBrains Mono", monospace';
    ctx.fillText(mainScoreText, scoreX, 895);
    ctx.fillStyle = "#71717A";
    ctx.font = '500 66px "JetBrains Mono", monospace';
    ctx.fillText(suffixText, scoreX + mainScoreW + 8, 895);
    ctx.textAlign = "center";

    // Artifact + round scores / optional challenge pill
    ctx.fillStyle = "#A1A1AA";
    ctx.font = '500 26px "JetBrains Mono", monospace';
    ctx.fillText(
      `${artifactHeader}  ·  ${scorePathText}`,
      width / 2,
      966
    );

    if (challengeText) {
      const beaten = params.score > (params.challengedRun?.score ?? 0);
      ctx.font = '700 26px "JetBrains Mono", monospace';
      const cw = Math.max(240, ctx.measureText(challengeText).width + 54);
      const ch = 52;
      ctx.fillStyle = beaten
        ? "rgba(16, 185, 129, 0.16)"
        : "rgba(255, 255, 255, 0.08)";
      drawRoundedPill(ctx, (width - cw) / 2, 1004, cw, ch);
      ctx.fill();
      ctx.fillStyle = beaten ? "#10B981" : "#D4D4D8";
      ctx.textBaseline = "middle";
      ctx.fillText(challengeText, width / 2, 1031);
      ctx.textBaseline = "alphabetic";
    }

    // Subtle divider
    ctx.fillStyle = "rgba(255, 255, 255, 0.09)";
    ctx.fillRect(140, 1118, width - 280, 2);

    // Sharpest VC quote (max 3 lines)
    if (params.sharpestQuote && params.sharpestQuote.trim()) {
      ctx.fillStyle = "#E4E4E7";
      ctx.font = '500 38px "Space Grotesk", sans-serif';
      const lines = wrapLines(ctx, `“${params.sharpestQuote.trim()}”`, 840, 3);
      const startY = lines.length === 1 ? 1270 : lines.length === 2 ? 1244 : 1216;
      lines.forEach((line, idx) => {
        ctx.fillText(line, width / 2, startY + idx * 54);
      });
    }

    // Audience votes summary
    ctx.fillStyle = "#8C8C96";
    ctx.font = '500 26px "JetBrains Mono", monospace';
    const metaItems = [`${params.fundVotes} Fund · ${params.passVotes} Pass`];
    if (params.contradictionCount > 0) {
      metaItems.push(
        `${params.contradictionCount} caught claim${
          params.contradictionCount === 1 ? "" : "s"
        }`
      );
    }
    ctx.fillText(metaItems.join("  ·  "), width / 2, 1468);

    // Verified footer strictly above y=1660 (bottom 260px safe zone)
    ctx.fillStyle = "rgba(255, 255, 255, 0.08)";
    ctx.fillRect(140, 1518, width - 280, 2);

    ctx.fillStyle = params.playerName ? "#FAFAFA" : "#A1A1AA";
    ctx.font = '600 30px "Space Grotesk", sans-serif';
    ctx.fillText(footerAuthor, width / 2, 1574);

    ctx.fillStyle = "#71717A";
    ctx.font = '500 24px "JetBrains Mono", monospace';
    ctx.fillText("hotseat-tan.vercel.app", width / 2, 1618);
  } else {
    // 1200 × 675 (16:9) landscape X & LinkedIn Card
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

    const radial = ctx.createRadialGradient(width / 2, 290, 24, width / 2, 290, 440);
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

    // Centered hostname
    ctx.textAlign = "center";
    let domainFontSize = 46;
    ctx.font = `700 ${domainFontSize}px "Space Grotesk", sans-serif`;
    while (domainFontSize > 28 && ctx.measureText(params.hostname).width > 980) {
      domainFontSize -= 2;
      ctx.font = `700 ${domainFontSize}px "Space Grotesk", sans-serif`;
    }
    ctx.fillStyle = "#FAFAFA";
    ctx.fillText(params.hostname, width / 2, 146);

    // Giant centered score /100
    ctx.font = '700 128px "JetBrains Mono", monospace';
    const mainScoreText = String(params.score);
    const mainScoreW = ctx.measureText(mainScoreText).width;
    ctx.font = '500 46px "JetBrains Mono", monospace';
    const suffixText = "/100";
    const suffixW = ctx.measureText(suffixText).width;
    const totalW = mainScoreW + suffixW + 6;
    const scoreStartX = (width - totalW) / 2;

    ctx.textAlign = "left";
    ctx.fillStyle = "#FAFAFA";
    ctx.font = '700 128px "JetBrains Mono", monospace';
    ctx.fillText(mainScoreText, scoreStartX, 294);

    ctx.fillStyle = "#71717A";
    ctx.font = '500 46px "JetBrains Mono", monospace';
    ctx.fillText(suffixText, scoreStartX + mainScoreW + 6, 294);
    ctx.textAlign = "center";

    // Verdict pill (+ optional challenge badge side-by-side)
    ctx.font = '600 19px "Space Grotesk", sans-serif';
    const pillLabelWidth = ctx.measureText(verdictLabel).width;
    const pillW = Math.max(134, pillLabelWidth + 48);
    const pillH = 42;
    const gap = 12;
    let challengeW = 0;
    if (challengeText) {
      ctx.font = '600 16px "JetBrains Mono", monospace';
      challengeW = ctx.measureText(challengeText).width + 34;
    }
    const groupW = challengeText ? pillW + gap + challengeW : pillW;
    const groupX = (width - groupW) / 2;
    const pillY = 324;

    ctx.fillStyle = accent.soft;
    drawRoundedPill(ctx, groupX, pillY, pillW, pillH);
    ctx.fill();
    ctx.fillStyle = accent.hex;
    ctx.font = '600 19px "Space Grotesk", sans-serif';
    ctx.textBaseline = "middle";
    ctx.fillText(verdictLabel, groupX + pillW / 2, pillY + pillH / 2 + 1);

    if (challengeText) {
      const beaten = params.score > (params.challengedRun?.score ?? 0);
      const cx = groupX + pillW + gap;
      ctx.fillStyle = beaten
        ? "rgba(16, 185, 129, 0.16)"
        : "rgba(255, 255, 255, 0.08)";
      drawRoundedPill(ctx, cx, pillY, challengeW, pillH);
      ctx.fill();
      ctx.fillStyle = beaten ? "#10B981" : "#D4D4D8";
      ctx.font = '600 16px "JetBrains Mono", monospace';
      ctx.fillText(challengeText, cx + challengeW / 2, pillY + pillH / 2 + 1);
    }
    ctx.textBaseline = "alphabetic";

    // Sharpest VC quote
    if (params.sharpestQuote && params.sharpestQuote.trim()) {
      ctx.fillStyle = "#D4D4D8";
      ctx.font = '500 23px "Space Grotesk", sans-serif';
      const lines = wrapLines(ctx, `“${params.sharpestQuote.trim()}”`, 940, 2);
      const startY = lines.length === 1 ? 454 : 436;
      lines.forEach((line, idx) => {
        ctx.fillText(line, width / 2, startY + idx * 34);
      });
    }

    // Meta line above footer divider
    const metaParts = [
      `Round scores: ${scorePathText}`,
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
    ctx.fillText(metaParts.join("  ·  "), width / 2, 548);

    // Hairline divider
    ctx.fillStyle = "rgba(255, 255, 255, 0.08)";
    ctx.fillRect(64, 578, width - 128, 1);

    // Footer author left + URL right
    ctx.textAlign = "left";
    ctx.fillStyle = params.playerName ? "#FAFAFA" : "#A1A1AA";
    ctx.font = '600 17px "Space Grotesk", sans-serif';
    ctx.fillText(footerAuthor, 64, 626);

    ctx.textAlign = "right";
    ctx.fillStyle = "#71717A";
    ctx.font = '500 15px "JetBrains Mono", monospace';
    ctx.fillText("hotseat-tan.vercel.app", width - 64, 626);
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
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [busy, setBusy] = useState<null | "share" | "story" | "x" | "stamp">(null);
  const [copiedLink, setCopiedLink] = useState(false);
  const [toast, setToast] = useState<string | null>(null);

  useEffect(() => {
    const onKeyDown = (ev: KeyboardEvent) => {
      if (ev.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [onClose]);

  const cardParams = useMemo<VerdictExportParams>(
    () => ({
      slug,
      hostname,
      score,
      verdict,
      persona,
      fundVotes,
      passVotes,
      scoreTrajectory,
      sharpestQuote,
      contradictionCount,
      playerName,
      challengedRun,
    }),
    [
      slug,
      hostname,
      score,
      verdict,
      persona,
      fundVotes,
      passVotes,
      scoreTrajectory,
      sharpestQuote,
      contradictionCount,
      playerName,
      challengedRun,
    ]
  );

  useEffect(() => {
    let cancelled = false;
    let localObjectUrl: string | null = null;
    void renderVerdictCardBlob(cardParams, format)
      .then((blob) => {
        if (cancelled) return;
        localObjectUrl = URL.createObjectURL(blob);
        setPreviewUrl(localObjectUrl);
      })
      .catch(() => {
        if (!cancelled) setPreviewUrl(null);
      });
    return () => {
      cancelled = true;
      if (localObjectUrl) {
        URL.revokeObjectURL(localObjectUrl);
      }
    };
  }, [cardParams, format]);

  const shareUrl = `${window.location.origin}/arena/${slug}`;
  const verdictUpper = getVerdictLabel(verdict).toUpperCase();
  const personaText = PERSONA_DISPLAY[persona];
  const shareText = `I pitched ${hostname} to an ${personaText} and got ${verdictUpper} (${score}/100). Think you can beat me? ${shareUrl}`;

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
    setBusy("share");
    try {
      const blob = await renderVerdictCardBlob(cardParams, format);
      const safeHost = hostname.replace(/[^a-zA-Z0-9.-]/g, "-");
      const file = new File(
        [blob],
        `hotseat-${safeHost}-${slug}-${format}.png`,
        { type: "image/png" }
      );

      if (canNativeShareFiles && navigator.canShare?.({ files: [file] })) {
        try {
          await navigator.share({
            files: [file],
            title: "HOTSEAT Verdict",
            text: shareText,
            url: shareUrl,
          });
          return;
        } catch (err) {
          if ((err as { name?: string })?.name === "AbortError") return;
        }
      }

      // Desktop fallback: copy PNG to clipboard + open pre-filled X intent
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
        await exportVerdictPng(cardParams, "x");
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
            <span>Instagram Story (9:16)</span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={format === "x"}
            className={`share-format-btn ${format === "x" ? "active" : ""}`}
            onClick={() => setFormat("x")}
          >
            <ExternalLink size={13} aria-hidden="true" />
            <span>X / Feed Card (16:9)</span>
          </button>
        </div>

        <div className={`share-preview-wrap ${format}`}>
          {previewUrl ? (
            <img
              src={previewUrl}
              alt={`${hostname} ${score}/100 ${getVerdictLabel(verdict)} card`}
              className={`share-preview-img ${format}`}
            />
          ) : (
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
