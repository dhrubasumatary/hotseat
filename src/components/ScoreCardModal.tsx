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
import { getPersona, type PersonaId } from "../utils/personas";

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
  persona?: PersonaId;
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

const ARCHIVAL = {
  paper: "#F5F1E8",
  ledger: "#EAE4D6",
  ink: "#12100E",
  muted: "#575046",
  green: "#0F7A4A",
  amber: "#B86B00",
  vermilion: "#C8231C",
};

function getArtifactHeader(verdict: "funded" | "on_the_fence" | "cooked"): string {
  if (verdict === "funded") return "TERM SHEET";
  if (verdict === "on_the_fence") return "DILIGENCE MEMO";
  return "HARD PASS MEMO";
}

function getVerdictLabel(verdict: "funded" | "on_the_fence" | "cooked"): string {
  if (verdict === "funded") return "FUNDED";
  if (verdict === "on_the_fence") return "ON THE FENCE";
  return "COOKED";
}

function getStampText(score: number, verdict: "funded" | "on_the_fence" | "cooked"): string {
  if (verdict === "funded") {
    return score >= 85 ? "FUNDED · $10M" : "FUNDED · $5M";
  }
  if (verdict === "on_the_fence") return "ON THE FENCE · $2M";
  return "HARD PASS · COOKED";
}

function getStampColor(verdict: "funded" | "on_the_fence" | "cooked"): string {
  if (verdict === "funded") return ARCHIVAL.green;
  if (verdict === "on_the_fence") return ARCHIVAL.amber;
  return ARCHIVAL.vermilion;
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

  if (current && lines.length < maxLines) lines.push(current);
  if (lines.length === maxLines && consumed < words.length) {
    lines[maxLines - 1] = truncateToWidth(ctx, `${lines[maxLines - 1]}…`, maxWidth);
  }
  return lines;
}

function drawPaperTexture(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  seed: number
): void {
  ctx.fillStyle = ARCHIVAL.paper;
  ctx.fillRect(0, 0, width, height);

  // Deterministic archival fiber specks (zero Math.random flicker)
  let s = seed % 2147483647;
  const rand = () => {
    s = (s * 48271) % 2147483647;
    return (s - 1) / 2147483646;
  };
  const speckCount = Math.round((width * height) / 1100);
  for (let i = 0; i < speckCount; i++) {
    const x = Math.floor(rand() * width);
    const y = Math.floor(rand() * height);
    const w = rand() > 0.7 ? 2 : 1;
    const h = rand() > 0.8 ? 2 : 1;
    ctx.fillStyle =
      i % 3 === 0 ? "rgba(255, 252, 245, 0.06)" : "rgba(18, 16, 14, 0.035)";
    ctx.fillRect(x, y, w, h);
  }

  // Faint 1px registration margin at 20px inset
  ctx.strokeStyle = "rgba(18, 16, 14, 0.14)";
  ctx.lineWidth = 1;
  ctx.strokeRect(20.5, 20.5, width - 41, height - 41);
}

function drawPersonaSigil(
  ctx: CanvasRenderingContext2D,
  persona: PersonaId,
  x: number,
  y: number,
  size: number,
  accent: string
): void {
  ctx.save();
  ctx.translate(x, y);
  const k = size / 64;
  ctx.scale(k, k);

  // Archival square badge
  ctx.fillStyle = ARCHIVAL.ink;
  ctx.beginPath();
  ctx.roundRect(0, 0, 64, 64, 12);
  ctx.fill();

  // Head silhouette on paper
  ctx.fillStyle = ARCHIVAL.paper;
  ctx.beginPath();
  ctx.arc(32, 33, 17, 0, Math.PI * 2);
  ctx.fill();

  // Shoulders bar
  ctx.fillStyle = accent;
  ctx.beginPath();
  ctx.roundRect(14, 48, 36, 12, 6);
  ctx.fill();

  // Signature eyewear
  if (persona === "vc") {
    ctx.fillStyle = ARCHIVAL.ink;
    ctx.beginPath();
    ctx.moveTo(17, 27);
    ctx.lineTo(30, 27);
    ctx.lineTo(28, 36);
    ctx.lineTo(19, 35);
    ctx.closePath();
    ctx.fill();
    ctx.beginPath();
    ctx.moveTo(34, 27);
    ctx.lineTo(47, 27);
    ctx.lineTo(45, 35);
    ctx.lineTo(36, 36);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = accent;
    ctx.lineWidth = 2.6;
    ctx.beginPath();
    ctx.moveTo(30, 30);
    ctx.lineTo(34, 30);
    ctx.stroke();
  } else if (persona === "hn") {
    ctx.fillStyle = ARCHIVAL.ink;
    ctx.strokeStyle = accent;
    ctx.lineWidth = 2.2;
    ctx.beginPath();
    ctx.roundRect(18, 26, 12, 10, 2);
    ctx.fill();
    ctx.stroke();
    ctx.beginPath();
    ctx.roundRect(34, 26, 12, 10, 2);
    ctx.fill();
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(30, 31);
    ctx.lineTo(34, 31);
    ctx.stroke();
  } else {
    ctx.strokeStyle = ARCHIVAL.ink;
    ctx.lineWidth = 2.6;
    ctx.beginPath();
    ctx.arc(24, 32, 6, 0, Math.PI * 2);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(40, 32, 6, 0, Math.PI * 2);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(30, 32);
    ctx.lineTo(34, 32);
    ctx.stroke();
    ctx.fillStyle = accent;
    ctx.beginPath();
    ctx.arc(24, 32, 2.2, 0, Math.PI * 2);
    ctx.arc(40, 32, 2.2, 0, Math.PI * 2);
    ctx.fill();
  }

  ctx.restore();
}

function drawPressroomStamp(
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
  ctx.font = `700 ${fontSize}px "Space Grotesk", sans-serif`;
  const textW = ctx.measureText(text).width;
  const w = textW + fontSize * 1.45;
  const h = fontSize * 1.95;

  // Unfilled double-border pressroom ink stamp
  ctx.strokeStyle = colorHex;
  ctx.lineWidth = Math.max(4, Math.round(fontSize / 7));
  ctx.strokeRect(-w / 2, -h / 2, w, h);

  ctx.lineWidth = Math.max(1.5, Math.round(fontSize / 16));
  ctx.strokeRect(-w / 2 + 7, -h / 2 + 7, w - 14, h - 14);

  ctx.fillStyle = colorHex;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(text, 0, 2);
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
  window.setTimeout(() => URL.revokeObjectURL(url), 15000);
}

async function ensureFontsLoaded(): Promise<void> {
  if (typeof document === "undefined" || !("fonts" in document)) return;
  const loader = Promise.allSettled([
    document.fonts.load('italic 400 74px "Instrument Serif"'),
    document.fonts.load('italic 400 52px "Instrument Serif"'),
    document.fonts.load('700 48px "Space Grotesk"'),
    document.fonts.load('700 32px "Space Grotesk"'),
    document.fonts.load('700 142px "JetBrains Mono"'),
    document.fonts.load('600 28px "JetBrains Mono"'),
    document.fonts.load('500 20px "JetBrains Mono"'),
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

  const personaCfg = getPersona(params.persona);
  const artifactHeader = getArtifactHeader(params.verdict);
  const stampLabel = getStampText(params.score, params.verdict);
  const stampColor = getStampColor(params.verdict);
  const displayHost = getDisplayHost();
  const scorePathText = (
    params.scoreTrajectory.length >= 2 ? params.scoreTrajectory : [50, params.score]
  ).join(" → ");
  const pitcherText = params.playerName
    ? `PITCHED BY ${params.playerName.toUpperCase()} ✓`
    : "GUEST PITCHER";
  const quoteRaw =
    params.sharpestQuote?.trim() ||
    "Three rounds on the hotseat. Zero mercy. The receipts speak for themselves.";
  const challengeText = params.challengedRun
    ? params.score > params.challengedRun.score
      ? `BEAT PREV ${params.challengedRun.score}/100 (+${
          params.score - params.challengedRun.score
        })`
      : params.score === params.challengedRun.score
      ? `TIED PREV ${params.challengedRun.score}/100`
      : `CHALLENGED ${params.challengedRun.score}/100`
    : null;

  const seed = params.slug
    .split("")
    .reduce((acc, ch) => acc * 31 + ch.charCodeAt(0), 17);

  const canvas = document.createElement("canvas");

  if (format === "story") {
    // 1080 × 1920 Archival Print Editorial Poster (safe zones: 0-220 top, 1660-1920 bottom)
    const width = 1080;
    const height = 1920;
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("Canvas context unavailable.");

    drawPaperTexture(ctx, width, height, seed);

    const mx = 64;
    const innerW = width - mx * 2;

    // y=236: Heavy top masthead rules
    ctx.fillStyle = ARCHIVAL.ink;
    ctx.fillRect(mx, 236, innerW, 6);
    ctx.fillRect(mx, 304, innerW, 2);

    ctx.textBaseline = "alphabetic";
    ctx.textAlign = "left";
    ctx.fillStyle = ARCHIVAL.ink;
    ctx.font = '700 32px "Space Grotesk", sans-serif';
    ctx.fillText("HOTSEAT", mx, 286);

    ctx.textAlign = "right";
    ctx.fillStyle = ARCHIVAL.muted;
    ctx.font = '600 20px "JetBrains Mono", monospace';
    ctx.fillText(
      `ISSUE #${params.slug.toUpperCase()} · ${artifactHeader}`,
      width - mx,
      283
    );

    // y=324: Persona geometric sigil + Name + Role
    drawPersonaSigil(ctx, personaCfg.id, mx, 326, 56, personaCfg.accent);
    ctx.textAlign = "left";
    ctx.fillStyle = ARCHIVAL.ink;
    ctx.font = '700 28px "Space Grotesk", sans-serif';
    ctx.fillText(personaCfg.name, mx + 72, 353);
    ctx.fillStyle = ARCHIVAL.muted;
    ctx.font = '500 18px "JetBrains Mono", monospace';
    ctx.fillText(personaCfg.fullRole.toUpperCase(), mx + 72, 378);

    // y=444: TARGET eyebrow + giant hostname + 4px rule at y=588
    ctx.fillStyle = ARCHIVAL.muted;
    ctx.font = '600 18px "JetBrains Mono", monospace';
    ctx.fillText("TARGET:", mx, 444);

    let hostSize = 84;
    ctx.font = `700 ${hostSize}px "Space Grotesk", sans-serif`;
    while (hostSize > 48 && ctx.measureText(params.hostname).width > innerW) {
      hostSize -= 4;
      ctx.font = `700 ${hostSize}px "Space Grotesk", sans-serif`;
    }
    ctx.fillStyle = ARCHIVAL.ink;
    ctx.fillText(truncateToWidth(ctx, params.hostname, innerW), mx, 538);

    ctx.fillStyle = ARCHIVAL.ink;
    ctx.fillRect(mx, 588, innerW, 4);

    // y=628-1188 HERO: Massive Instrument Serif italic roast quote (~75% visual mass)
    ctx.save();
    ctx.fillStyle = personaCfg.accent;
    ctx.globalAlpha = 0.22;
    ctx.font = 'italic 400 160px "Instrument Serif", Georgia, serif';
    ctx.fillText("“", mx - 10, 742);
    ctx.restore();

    let qSize = 74;
    ctx.font = `italic 400 ${qSize}px "Instrument Serif", Georgia, serif`;
    let qLines = wrapLines(ctx, quoteRaw, innerW - 12, 5);
    while (qSize > 54 && qLines.length >= 5 && quoteRaw.length > 90) {
      qSize -= 4;
      ctx.font = `italic 400 ${qSize}px "Instrument Serif", Georgia, serif`;
      qLines = wrapLines(ctx, quoteRaw, innerW - 12, 5);
    }
    const lineH = Math.round(qSize * 1.18);
    const blockH = qLines.length * lineH;
    const startY = 670 + Math.max(0, (500 - blockH) / 2) + Math.round(qSize * 0.72);
    ctx.fillStyle = ARCHIVAL.ink;
    ctx.textAlign = "left";
    qLines.forEach((line, idx) => {
      ctx.fillText(line, mx + 6, startY + idx * lineH);
    });

    // y=1260: Tilted unfilled double-border pressroom verdict stamp
    drawPressroomStamp(ctx, stampLabel, width / 2, 1260, stampColor, -0.06, 48);

    // y=1358-1506: #EAE4D6 ledger band (3px top/bottom rules, vertical divider x=420)
    ctx.fillStyle = ARCHIVAL.ledger;
    ctx.fillRect(mx, 1358, innerW, 148);
    ctx.fillStyle = ARCHIVAL.ink;
    ctx.fillRect(mx, 1358, innerW, 3);
    ctx.fillRect(mx, 1503, innerW, 3);
    ctx.fillRect(420, 1358, 2, 148);

    // Left ledger cell: 112px Mono score + /100
    ctx.textAlign = "left";
    ctx.fillStyle = ARCHIVAL.ink;
    ctx.font = '700 108px "JetBrains Mono", monospace';
    const scoreStr = String(params.score);
    const scoreW = ctx.measureText(scoreStr).width;
    ctx.fillText(scoreStr, mx + 24, 1466);
    ctx.fillStyle = ARCHIVAL.muted;
    ctx.font = '600 32px "JetBrains Mono", monospace';
    ctx.fillText("/100", mx + 28 + scoreW, 1464);

    // Right ledger cell: round trajectory + votes
    ctx.fillStyle = ARCHIVAL.ink;
    ctx.font = '700 28px "JetBrains Mono", monospace';
    ctx.fillText(truncateToWidth(ctx, scorePathText, 560), 448, 1420);
    ctx.fillStyle = ARCHIVAL.muted;
    ctx.font = '600 22px "JetBrains Mono", monospace';
    ctx.fillText(
      `${params.fundVotes} FUND · ${params.passVotes} PASS`,
      448,
      1468
    );

    // y=1518: Optional inverted challenge bar
    if (challengeText) {
      ctx.fillStyle = ARCHIVAL.ink;
      ctx.fillRect(mx, 1518, innerW, 46);
      ctx.fillStyle = ARCHIVAL.paper;
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.font = '700 20px "JetBrains Mono", monospace';
      ctx.fillText(challengeText, width / 2, 1542);
      ctx.textBaseline = "alphabetic";
    }

    // y=1586-1636: Footer inside bottom safe zone
    ctx.textAlign = "left";
    ctx.fillStyle = ARCHIVAL.ink;
    ctx.font = '700 22px "JetBrains Mono", monospace';
    ctx.fillText(truncateToWidth(ctx, pitcherText, 540), mx, 1618);

    ctx.textAlign = "right";
    ctx.fillStyle = ARCHIVAL.muted;
    ctx.font = '600 20px "JetBrains Mono", monospace';
    ctx.fillText(truncateToWidth(ctx, displayHost, 380), width - mx, 1618);
  } else {
    // 1200 × 675 Archival Print X / LinkedIn Card
    const width = 1200;
    const height = 675;
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("Canvas context unavailable.");

    drawPaperTexture(ctx, width, height, seed + 99);

    const leftX = 40;
    const rightX = 1160;
    const fullW = rightX - leftX;
    const splitX = 792;

    // Outer top/bottom heavy pressroom rules
    ctx.fillStyle = ARCHIVAL.ink;
    ctx.fillRect(leftX, 32, fullW, 6);
    ctx.fillRect(leftX, 636, fullW, 4);

    // Masthead y=50-96
    drawPersonaSigil(ctx, personaCfg.id, leftX + 2, 50, 38, personaCfg.accent);
    ctx.textBaseline = "alphabetic";
    ctx.textAlign = "left";
    ctx.fillStyle = ARCHIVAL.ink;
    ctx.font = '700 24px "Space Grotesk", sans-serif';
    ctx.fillText("HOTSEAT", leftX + 52, 78);

    ctx.fillStyle = ARCHIVAL.muted;
    ctx.font = '600 16px "JetBrains Mono", monospace';
    ctx.fillText(`· ${personaCfg.name.toUpperCase()}`, leftX + 168, 76);

    ctx.textAlign = "right";
    ctx.fillStyle = ARCHIVAL.muted;
    ctx.font = '600 16px "JetBrains Mono", monospace';
    ctx.fillText(
      `ISSUE #${params.slug.toUpperCase()} · ${artifactHeader}`,
      rightX,
      76
    );

    ctx.fillStyle = ARCHIVAL.ink;
    ctx.fillRect(leftX, 100, fullW, 2);

    // Vertical split rule at x=792
    ctx.fillRect(splitX, 100, 2, 472);

    // Left column (w=730)
    const leftW = 730;
    let domainSize = 44;
    ctx.font = `700 ${domainSize}px "Space Grotesk", sans-serif`;
    while (domainSize > 28 && ctx.measureText(params.hostname).width > leftW) {
      domainSize -= 2;
      ctx.font = `700 ${domainSize}px "Space Grotesk", sans-serif`;
    }
    ctx.textAlign = "left";
    ctx.fillStyle = ARCHIVAL.ink;
    ctx.fillText(truncateToWidth(ctx, params.hostname, leftW), leftX, 162);

    ctx.fillStyle = ARCHIVAL.ink;
    ctx.fillRect(leftX, 184, leftW, 2);

    // Oversized faint opening quote
    ctx.save();
    ctx.fillStyle = personaCfg.accent;
    ctx.globalAlpha = 0.2;
    ctx.font = 'italic 400 120px "Instrument Serif", Georgia, serif';
    ctx.fillText("“", leftX - 8, 280);
    ctx.restore();

    let qSize = 52;
    ctx.font = `italic 400 ${qSize}px "Instrument Serif", Georgia, serif`;
    let qLines = wrapLines(ctx, quoteRaw, leftW - 14, 4);
    while (qSize > 40 && qLines.length >= 4 && quoteRaw.length > 105) {
      qSize -= 3;
      ctx.font = `italic 400 ${qSize}px "Instrument Serif", Georgia, serif`;
      qLines = wrapLines(ctx, quoteRaw, leftW - 14, 4);
    }
    const lineH = Math.round(qSize * 1.18);
    const totalQuoteH = qLines.length * lineH;
    const startY = 230 + Math.max(0, (296 - totalQuoteH) / 2) + Math.round(qSize * 0.72);
    ctx.fillStyle = ARCHIVAL.ink;
    qLines.forEach((line, idx) => {
      ctx.fillText(line, leftX + 6, startY + idx * lineH);
    });

    // Right column (x=814..1158, w=344)
    const rx = splitX + 24;
    const rw = rightX - rx;

    ctx.textAlign = "center";
    ctx.fillStyle = ARCHIVAL.muted;
    ctx.font = '600 14px "JetBrains Mono", monospace';
    ctx.fillText("VERDICT SCORE", rx + rw / 2, 146);

    ctx.fillStyle = ARCHIVAL.ink;
    ctx.font = '700 126px "JetBrains Mono", monospace';
    const scoreStr = String(params.score);
    const scoreW = ctx.measureText(scoreStr).width;
    ctx.font = '600 32px "JetBrains Mono", monospace';
    const denomW = ctx.measureText("/100").width;
    const sStart = rx + (rw - (scoreW + denomW + 4)) / 2;

    ctx.textAlign = "left";
    ctx.font = '700 126px "JetBrains Mono", monospace';
    ctx.fillText(scoreStr, sStart, 282);
    ctx.fillStyle = ARCHIVAL.muted;
    ctx.font = '600 32px "JetBrains Mono", monospace';
    ctx.fillText("/100", sStart + scoreW + 4, 280);

    // Tilted pressroom ink stamp
    drawPressroomStamp(ctx, stampLabel, rx + rw / 2, 356, stampColor, -0.07, 22);

    // Archival ledger box
    ctx.fillStyle = ARCHIVAL.ledger;
    ctx.fillRect(rx, 434, rw, 108);
    ctx.fillStyle = ARCHIVAL.ink;
    ctx.fillRect(rx, 434, rw, 3);
    ctx.fillRect(rx, 539, rw, 3);

    ctx.textAlign = "center";
    ctx.fillStyle = ARCHIVAL.ink;
    ctx.font = '700 20px "JetBrains Mono", monospace';
    ctx.fillText(truncateToWidth(ctx, scorePathText, rw - 20), rx + rw / 2, 476);

    ctx.fillStyle = ARCHIVAL.muted;
    ctx.font = '600 16px "JetBrains Mono", monospace';
    ctx.fillText(
      `${params.fundVotes} FUND · ${params.passVotes} PASS`,
      rx + rw / 2,
      514
    );

    // Footer divider y=572-636
    ctx.fillStyle = ARCHIVAL.ink;
    ctx.fillRect(leftX, 572, fullW, 2);

    ctx.textAlign = "left";
    ctx.fillStyle = ARCHIVAL.ink;
    ctx.font = '700 17px "JetBrains Mono", monospace';
    const footLeft = challengeText ? `${pitcherText}  ·  ${challengeText}` : pitcherText;
    ctx.fillText(truncateToWidth(ctx, footLeft, 760), leftX, 612);

    ctx.textAlign = "right";
    ctx.fillStyle = ARCHIVAL.muted;
    ctx.font = '600 16px "JetBrains Mono", monospace';
    ctx.fillText(truncateToWidth(ctx, displayHost, 320), rightX, 612);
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
  if (typeof navigator === "undefined" || typeof File === "undefined") return false;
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
  const personaCfg = getPersona(persona);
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

  const shareUrl = `${window.location.origin}/arena/${slug}`;
  const verdictUpper = getVerdictLabel(verdict);
  const quoteSnippet = sharpestQuote?.trim()
    ? ` “${sharpestQuote.trim().slice(0, 120)}${
        sharpestQuote.trim().length > 120 ? "…" : ""
      }”`
    : "";
  // Grammar fixed: no hardcoded "an"
  const shareText = `I pitched ${hostname} to ${personaCfg.name} and got ${verdictUpper} (${score}/100).${quoteSnippet} Beat me: ${shareUrl}`;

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

    if (cachedBlob && canNativeShareFiles) {
      const file = new File(
        [cachedBlob],
        `hotseat-${safeHost}-${slug}-${format}.png`,
        { type: "image/png" }
      );
      if (navigator.canShare?.({ files: [file] })) {
        try {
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

      window.open(
        `https://x.com/intent/tweet?text=${encodeURIComponent(shareText)}`,
        "_blank",
        "noopener,noreferrer"
      );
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

        <div className="share-format-toggle" role="tablist" aria-label="Card format">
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
              alt={`${hostname} ${score}/100 ${verdictUpper} Instagram Story poster`}
              className="share-preview-img story"
              style={{ display: format === "story" ? "block" : "none" }}
            />
          )}
          {previewUrls.x && (
            <img
              src={previewUrls.x}
              alt={`${hostname} ${score}/100 ${verdictUpper} X card`}
              className="share-preview-img x"
              style={{ display: format === "x" ? "block" : "none" }}
            />
          )}
          {!activePreviewUrl && (
            <div className="share-preview-loading">Typesetting poster…</div>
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
