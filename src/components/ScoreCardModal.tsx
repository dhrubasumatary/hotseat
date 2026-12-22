import {
  Check,
  Download,
  ExternalLink,
  Link2,
  Share2,
  Smartphone,
  Sparkles,
  X,
} from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";

export type ShareCardFormat = "story" | "x";

export interface VerdictExportParams {
  slug: string;
  hostname: string;
  score: number;
  verdict: "funded" | "on_the_fence" | "cooked";
  persona?: string;
  fundVotes: number;
  passVotes: number;
  scoreTrajectory: number[];
  sharpestQuote?: string;
  contradictionCount: number;
  playerName?: string;
  challengedRun?: {
    slug: string;
    score: number;
    playerName?: string | null;
  } | null;
}

interface ScoreCardModalProps extends VerdictExportParams {
  isPlayer: boolean;
  authConfigured: boolean;
  authAuthenticated: boolean;
  onStampProfile: () => Promise<void>;
  onChallenge?: () => void;
  onClose: () => void;
}

const PALETTE: Record<
  "funded" | "on_the_fence" | "cooked",
  { bg: string; ink: string; secondary: string }
> = {
  funded: {
    bg: "#0F3D2E",
    ink: "#F4F4F0",
    secondary: "rgba(244, 244, 240, 0.58)",
  },
  on_the_fence: {
    bg: "#FAFAFA",
    ink: "#0A0A0A",
    secondary: "rgba(10, 10, 10, 0.50)",
  },
  cooked: {
    bg: "#0A0A0A",
    ink: "#FAFAFA",
    secondary: "rgba(250, 250, 250, 0.52)",
  },
};

function canShareFiles(): boolean {
  if (typeof navigator === "undefined" || typeof navigator.canShare !== "function") {
    return false;
  }
  try {
    const probe = new File([new Uint8Array([0])], "card.png", { type: "image/png" });
    return navigator.canShare({ files: [probe] });
  } catch {
    return false;
  }
}

async function ensureFontsLoaded(): Promise<void> {
  if (typeof document === "undefined" || !("fonts" in document)) return;
  try {
    const loads = Promise.allSettled([
      document.fonts.load('600 72px "Space Grotesk"'),
      document.fonts.load('700 140px "Space Grotesk"'),
      document.fonts.load('500 28px "JetBrains Mono"'),
      document.fonts.ready,
    ]);
    await Promise.race([loads, new Promise((r) => setTimeout(r, 2000))]);
  } catch {
    // Proceed with fallback fonts
  }
}

function truncateToWidth(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number
): string {
  if (ctx.measureText(text).width <= maxWidth) return text;
  let out = text;
  while (out.length > 1 && ctx.measureText(`${out}…`).width > maxWidth) {
    out = out.slice(0, -1);
  }
  return `${out.trimEnd()}…`;
}

function wrapLines(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number,
  maxLines: number
): { lines: string[]; truncated: boolean } {
  const words = text.replace(/\s+/g, " ").trim().split(" ").filter(Boolean);
  if (words.length === 0) return { lines: [], truncated: false };
  const lines: string[] = [];
  let current = "";
  let truncated = false;

  for (let i = 0; i < words.length; i++) {
    const word = words[i];
    const candidate = current ? `${current} ${word}` : word;
    if (ctx.measureText(candidate).width <= maxWidth) {
      current = candidate;
      continue;
    }
    if (current) {
      lines.push(current);
      if (lines.length === maxLines) {
        truncated = true;
        break;
      }
    }
    if (ctx.measureText(word).width > maxWidth) {
      lines.push(truncateToWidth(ctx, word, maxWidth));
      current = "";
      if (lines.length === maxLines) {
        truncated = i < words.length - 1;
        break;
      }
    } else {
      current = word;
    }
  }

  if (current && lines.length < maxLines) {
    lines.push(current);
  } else if (current && lines.length === maxLines) {
    truncated = true;
  }

  if (truncated && lines.length > 0) {
    lines[lines.length - 1] = truncateToWidth(
      ctx,
      lines[lines.length - 1].replace(/[.,;:!?…]+$/, ""),
      maxWidth
    );
  }

  return { lines, truncated };
}

function fitQuote(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number,
  maxHeight: number,
  startSize: number,
  minSize: number,
  maxLines: number
): { fontSize: number; lineHeight: number; lines: string[] } {
  for (let size = startSize; size >= minSize; size -= 2) {
    const lineHeight = Math.round(size * 1.14);
    ctx.font = `600 ${size}px "Space Grotesk", sans-serif`;
    const res = wrapLines(ctx, text, maxWidth, maxLines);
    const totalH = res.lines.length * lineHeight;
    if (!res.truncated && totalH <= maxHeight) {
      return { fontSize: size, lineHeight, lines: res.lines };
    }
  }
  const lineHeight = Math.round(minSize * 1.14);
  ctx.font = `600 ${minSize}px "Space Grotesk", sans-serif`;
  const res = wrapLines(ctx, text, maxWidth, maxLines);
  return { fontSize: minSize, lineHeight, lines: res.lines };
}

function triggerBlobDownload(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.rel = "noopener";
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  window.setTimeout(() => URL.revokeObjectURL(url), 15_000);
}

export async function renderVerdictCardBlob(
  params: VerdictExportParams,
  format: ShareCardFormat = "x"
): Promise<Blob> {
  await ensureFontsLoaded();

  const isStory = format === "story";
  const width = isStory ? 1080 : 1200;
  const height = isStory ? 1920 : 675;
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Canvas 2D context unavailable.");

  const colors = PALETTE[params.verdict];
  const verdictLabel = params.verdict.replace(/_/g, " ").toUpperCase();
  const displayHost =
    typeof window !== "undefined" && window.location.host
      ? window.location.host
      : "hotseat-tan.vercel.app";
  const quoteText =
    params.sharpestQuote?.trim() ||
    `${params.hostname} completed three questions with a ${params.score}/100 verdict.`;

  // Solid color-blocked field
  ctx.fillStyle = colors.bg;
  ctx.fillRect(0, 0, width, height);
  ctx.textBaseline = "alphabetic";
  ctx.textAlign = "left";

  if (isStory) {
    const padX = 88;
    const maxW = width - padX * 2;

    // 1. Domain (top-left)
    ctx.fillStyle = colors.secondary;
    ctx.font = '500 28px "JetBrains Mono", monospace';
    ctx.fillText(truncateToWidth(ctx, params.hostname, maxW), padX, 280);

    // 2. Hero Quote (dominant, >50% negative space)
    const quoteBoxTop = 420;
    const quoteBoxH = 820;
    const fitted = fitQuote(ctx, quoteText, maxW, quoteBoxH, 84, 56, 6);
    ctx.fillStyle = colors.ink;
    ctx.font = `600 ${fitted.fontSize}px "Space Grotesk", sans-serif`;
    const blockH = fitted.lines.length * fitted.lineHeight;
    let qY = quoteBoxTop + Math.max(fitted.fontSize, (quoteBoxH - blockH) / 2 + fitted.fontSize * 0.72);
    for (const line of fitted.lines) {
      ctx.fillText(line, padX, qY);
      qY += fitted.lineHeight;
    }

    // 3. Score + Verdict (bottom-left)
    ctx.fillStyle = colors.ink;
    ctx.font = '700 180px "Space Grotesk", sans-serif';
    ctx.fillText(`${params.score}`, padX, 1490);
    ctx.fillStyle = colors.secondary;
    ctx.font = '500 32px "JetBrains Mono", monospace';
    ctx.fillText(verdictLabel, padX, 1554);

    // 4. Signature (bottom baseline — omit playerName if guest)
    ctx.fillStyle = colors.secondary;
    ctx.font = '500 24px "JetBrains Mono", monospace';
    if (params.playerName?.trim()) {
      ctx.fillText(truncateToWidth(ctx, params.playerName.trim(), 520), padX, 1636);
    }
    ctx.textAlign = "right";
    ctx.fillText(truncateToWidth(ctx, displayHost, 420), width - padX, 1636);
  } else {
    const padX = 72;
    const maxW = width - padX * 2;

    // 1. Domain (top-left)
    ctx.fillStyle = colors.secondary;
    ctx.font = '500 22px "JetBrains Mono", monospace';
    ctx.fillText(truncateToWidth(ctx, params.hostname, maxW), padX, 82);

    // 2. Hero Quote
    const fitted = fitQuote(ctx, quoteText, maxW, 315, 62, 42, 4);
    ctx.fillStyle = colors.ink;
    ctx.font = `600 ${fitted.fontSize}px "Space Grotesk", sans-serif`;
    let qY = 130 + fitted.fontSize * 0.92;
    for (const line of fitted.lines) {
      ctx.fillText(line, padX, qY);
      qY += fitted.lineHeight;
    }

    // 3. Score + Verdict (bottom-left)
    ctx.fillStyle = colors.ink;
    ctx.font = '700 112px "Space Grotesk", sans-serif';
    const scoreStr = `${params.score}`;
    ctx.fillText(scoreStr, padX, 558);
    const scoreW = ctx.measureText(scoreStr).width;
    ctx.fillStyle = colors.secondary;
    ctx.font = '500 24px "JetBrains Mono", monospace';
    ctx.fillText(verdictLabel, padX + scoreW + 24, 548);

    // 4. Signature (bottom baseline — omit playerName if guest)
    ctx.fillStyle = colors.secondary;
    ctx.font = '500 20px "JetBrains Mono", monospace';
    if (params.playerName?.trim()) {
      ctx.fillText(truncateToWidth(ctx, params.playerName.trim(), 520), padX, 622);
    }
    ctx.textAlign = "right";
    ctx.fillText(truncateToWidth(ctx, displayHost, 420), width - padX, 622);
  }

  return await new Promise<Blob>((resolve, reject) => {
    canvas.toBlob(
      (blob) => (blob ? resolve(blob) : reject(new Error("PNG export failed."))),
      "image/png"
    );
  });
}

export async function exportVerdictPng(
  params: VerdictExportParams,
  format: ShareCardFormat = "x"
): Promise<void> {
  const blob = await renderVerdictCardBlob(params, format);
  triggerBlobDownload(blob, `hotseat-${params.hostname}-${params.slug}-${format}.png`);
}

export function ScoreCardModal({
  slug,
  hostname,
  score,
  verdict,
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
  onClose,
}: ScoreCardModalProps) {
  const canNativeShare = useMemo(() => canShareFiles(), []);
  const [format, setFormat] = useState<ShareCardFormat>(() =>
    canNativeShare ? "story" : "x"
  );
  const [previewUrls, setPreviewUrls] = useState<{ story: string | null; x: string | null }>({
    story: null,
    x: null,
  });
  const [busy, setBusy] = useState<null | "share" | "story" | "x" | "stamp">(null);
  const [copiedLink, setCopiedLink] = useState(false);
  const [toast, setToast] = useState<string | null>(null);

  const blobsRef = useRef<{ story: Blob | null; x: Blob | null }>({ story: null, x: null });
  const latestUrlsRef = useRef<{ story: string | null; x: string | null }>({
    story: null,
    x: null,
  });

  useEffect(() => {
    latestUrlsRef.current = previewUrls;
  }, [previewUrls]);

  useEffect(() => {
    return () => {
      if (latestUrlsRef.current.story) URL.revokeObjectURL(latestUrlsRef.current.story);
      if (latestUrlsRef.current.x) URL.revokeObjectURL(latestUrlsRef.current.x);
    };
  }, []);

  useEffect(() => {
    const onKeyDown = (ev: KeyboardEvent) => {
      if (ev.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [onClose]);

  const trajectoryKey = scoreTrajectory.join(",");
  const challengeKey = challengedRun
    ? `${challengedRun.slug}:${challengedRun.score}:${challengedRun.playerName ?? ""}`
    : "";

  const cardParams = useMemo<VerdictExportParams>(
    () => ({
      slug,
      hostname,
      score,
      verdict,
      fundVotes,
      passVotes,
      scoreTrajectory: trajectoryKey ? trajectoryKey.split(",").map(Number) : [score],
      sharpestQuote,
      contradictionCount,
      playerName,
      challengedRun,
    }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [slug, hostname, score, verdict, fundVotes, passVotes, trajectoryKey, sharpestQuote, contradictionCount, playerName, challengeKey]
  );

  useEffect(() => {
    let cancelled = false;
    void Promise.all([
      renderVerdictCardBlob(cardParams, "story"),
      renderVerdictCardBlob(cardParams, "x"),
    ])
      .then(([storyBlob, xBlob]) => {
        if (cancelled) return;
        const prev = latestUrlsRef.current;
        blobsRef.current = { story: storyBlob, x: xBlob };
        const storyUrl = URL.createObjectURL(storyBlob);
        const xUrl = URL.createObjectURL(xBlob);
        setPreviewUrls({ story: storyUrl, x: xUrl });
        if (prev.story) URL.revokeObjectURL(prev.story);
        if (prev.x) URL.revokeObjectURL(prev.x);
      })
      .catch(() => {
        if (!cancelled) setToast("Could not render card preview.");
      });
    return () => {
      cancelled = true;
    };
  }, [cardParams]);

  const verdictUpper = verdict.replace(/_/g, " ").toUpperCase();
  const shareUrl = `${window.location.origin}/arena/${slug}`;
  const shareText = `${hostname} scored ${score}/100 (${verdictUpper}) on HOTSEAT. ${shareUrl}`;
  const activePreviewUrl = previewUrls[format];

  const handlePrimaryShare = async () => {
    setToast(null);
    const cachedBlob = blobsRef.current[format];

    if (canNativeShare && cachedBlob) {
      try {
        const file = new File([cachedBlob], `hotseat-${hostname}-${slug}-${format}.png`, {
          type: "image/png",
        });
        await navigator.share({ files: [file], title: "HOTSEAT", text: shareText });
        return;
      } catch (err) {
        if ((err as { name?: string })?.name === "AbortError") return;
      }
    }

    setBusy("share");
    try {
      const blob = cachedBlob ?? (await renderVerdictCardBlob(cardParams, format));
      let copiedImage = false;
      if (typeof ClipboardItem !== "undefined" && navigator.clipboard?.write) {
        try {
          await navigator.clipboard.write([new ClipboardItem({ "image/png": blob })]);
          copiedImage = true;
        } catch {
          copiedImage = false;
        }
      }
      const intentUrl = `https://x.com/intent/tweet?text=${encodeURIComponent(shareText)}`;
      window.open(intentUrl, "_blank", "noopener,noreferrer");
      setToast(copiedImage ? "Card copied — paste in X." : "Download the PNG below to attach.");
    } catch {
      triggerBlobDownload(
        cachedBlob ?? (await renderVerdictCardBlob(cardParams, format)),
        `hotseat-${hostname}-${slug}-${format}.png`
      );
      setToast("Saved card PNG.");
    } finally {
      setBusy(null);
    }
  };

  const handleDownload = async (target: ShareCardFormat) => {
    setBusy(target);
    try {
      const cached = blobsRef.current[target];
      if (cached) {
        triggerBlobDownload(cached, `hotseat-${hostname}-${slug}-${target}.png`);
      } else {
        await exportVerdictPng(cardParams, target);
      }
    } finally {
      setBusy(null);
    }
  };

  const handleCopyLink = async () => {
    try {
      await navigator.clipboard.writeText(shareUrl);
      setCopiedLink(true);
      window.setTimeout(() => setCopiedLink(false), 1800);
    } catch {
      setToast("Could not copy link.");
    }
  };

  const handleStamp = async () => {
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
      aria-label="Share card"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="modal-sheet scorecard-sheet scorecard-modal-wide">
        <div className="scorecard-topbar">
          <span className="scorecard-brand">HOTSEAT</span>
          <button type="button" className="btn-icon" onClick={onClose} aria-label="Close">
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
            <span className="hide-mobile">Story (9:16)</span>
            <span className="hide-desktop">9:16</span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={format === "x"}
            className={`share-format-btn ${format === "x" ? "active" : ""}`}
            onClick={() => setFormat("x")}
          >
            <ExternalLink size={13} aria-hidden="true" />
            <span className="hide-mobile">Feed (16:9)</span>
            <span className="hide-desktop">16:9</span>
          </button>
        </div>

        <div className={`share-preview-wrap ${format}`}>
          {previewUrls.story && (
            <img
              src={previewUrls.story}
              alt={`${hostname} ${score}/100 ${verdictUpper}`}
              className="share-preview-img story"
              style={{ display: format === "story" ? "block" : "none" }}
            />
          )}
          {previewUrls.x && (
            <img
              src={previewUrls.x}
              alt={`${hostname} ${score}/100 ${verdictUpper}`}
              className="share-preview-img x"
              style={{ display: format === "x" ? "block" : "none" }}
            />
          )}
          {!activePreviewUrl && <div className="share-preview-loading">Rendering…</div>}
        </div>

        {!playerName && isPlayer && authConfigured && (
          <div className="stamp-profile-bar">
            <span className="stamp-profile-text">
              {authAuthenticated ? "Attach your name to this card" : "Sign in to sign this card"}
            </span>
            <button
              type="button"
              className="stamp-profile-btn"
              disabled={busy === "stamp"}
              onClick={() => void handleStamp()}
            >
              <Sparkles size={13} aria-hidden="true" />
              <span>{busy === "stamp" ? "Saving…" : "Add name"}</span>
            </button>
          </div>
        )}

        {toast && (
          <div className="share-toast" role="status" aria-live="polite">
            {toast}
          </div>
        )}

        <div className="scorecard-actions-stack">
          <button
            type="button"
            className="btn-primary"
            disabled={busy === "share"}
            onClick={() => void handlePrimaryShare()}
          >
            <Share2 size={14} aria-hidden="true" />
            <span>
              {canNativeShare
                ? "Share Card"
                : busy === "share"
                ? "Copying…"
                : "Copy Card & Open X"}
            </span>
          </button>

          <div className="scorecard-secondary-row">
            <button
              type="button"
              className="btn-pill"
              disabled={busy === "story"}
              onClick={() => void handleDownload("story")}
            >
              <Download size={14} aria-hidden="true" />
              <span>Story PNG</span>
            </button>
            <button
              type="button"
              className="btn-pill"
              disabled={busy === "x"}
              onClick={() => void handleDownload("x")}
            >
              <Download size={14} aria-hidden="true" />
              <span>Feed PNG</span>
            </button>
          </div>

          <div className="scorecard-tertiary-row">
            <button type="button" className="type-toggle-link" onClick={() => void handleCopyLink()}>
              {copiedLink ? (
                <span style={{ display: "inline-flex", alignItems: "center", gap: 5 }}>
                  <Check size={12} aria-hidden="true" />
                  Link copied
                </span>
              ) : (
                <span style={{ display: "inline-flex", alignItems: "center", gap: 5 }}>
                  <Link2 size={12} aria-hidden="true" />
                  Copy link
                </span>
              )}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
