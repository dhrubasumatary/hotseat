import { Check, Copy, Download, ShieldCheck, X } from "lucide-react";
import { useEffect, useState } from "react";

interface ScoreCardModalProps {
  slug: string;
  hostname: string;
  score: number;
  verdict: "funded" | "on_the_fence" | "cooked";
  fundVotes: number;
  passVotes: number;
  scoreTrajectory: number[];
  sharpestQuote?: string;
  contradictionCount: number;
  ownerName?: string;
  onClose: () => void;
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
  ownerName,
  onClose,
}: ScoreCardModalProps) {
  const [copied, setCopied] = useState(false);
  const [exporting, setExporting] = useState(false);

  useEffect(() => {
    const onKeyDown = (ev: KeyboardEvent) => {
      if (ev.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [onClose]);

  const verdictLabel =
    verdict === "funded"
      ? "Funded"
      : verdict === "on_the_fence"
      ? "On the Fence"
      : "Cooked";

  const scorePathText =
    scoreTrajectory.length > 0 ? scoreTrajectory.join(" → ") : String(score);

  const shareUrl = `${window.location.origin}/arena/${slug}`;

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(shareUrl);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      // Ignore clipboard failures
    }
  };

  const handleExportPng = async () => {
    if (exporting) return;
    setExporting(true);
    try {
      if ("fonts" in document) {
        await Promise.allSettled([
          document.fonts.load('700 18px "Space Grotesk"'),
          document.fonts.load('600 44px "Space Grotesk"'),
          document.fonts.load('500 22px "Space Grotesk"'),
          document.fonts.load('700 132px "JetBrains Mono"'),
          document.fonts.load('500 16px "JetBrains Mono"'),
        ]);
        await document.fonts.ready;
      }

      const width = 1200;
      const height = 630;
      const canvas = document.createElement("canvas");
      canvas.width = width;
      canvas.height = height;
      const ctx = canvas.getContext("2d");
      if (!ctx) return;

      const accent =
        verdict === "funded"
          ? { hex: "#10B981", glow: "rgba(16, 185, 129, 0.24)", soft: "rgba(16, 185, 129, 0.16)", wash: "rgba(16, 185, 129, 0.08)" }
          : verdict === "on_the_fence"
          ? { hex: "#F59E0B", glow: "rgba(245, 158, 11, 0.24)", soft: "rgba(245, 158, 11, 0.16)", wash: "rgba(245, 158, 11, 0.08)" }
          : { hex: "#FF3B30", glow: "rgba(255, 59, 48, 0.26)", soft: "rgba(255, 59, 48, 0.16)", wash: "rgba(255, 59, 48, 0.08)" };

      // Full-bleed dark-to-verdict linear wash
      const baseGrad = ctx.createLinearGradient(0, 0, width, height);
      baseGrad.addColorStop(0, "#09090B");
      baseGrad.addColorStop(0.55, "#0D0D11");
      baseGrad.addColorStop(1, "#111114");
      ctx.fillStyle = baseGrad;
      ctx.fillRect(0, 0, width, height);

      // Soft bottom-right verdict linear wash
      const tintGrad = ctx.createLinearGradient(0, height * 0.2, width, height);
      tintGrad.addColorStop(0, "rgba(9, 9, 11, 0)");
      tintGrad.addColorStop(1, accent.wash);
      ctx.fillStyle = tintGrad;
      ctx.fillRect(0, 0, width, height);

      // Centered radial glow behind the score
      const radial = ctx.createRadialGradient(
        width / 2,
        265,
        24,
        width / 2,
        265,
        420
      );
      radial.addColorStop(0, accent.glow);
      radial.addColorStop(1, "rgba(9, 9, 11, 0)");
      ctx.fillStyle = radial;
      ctx.fillRect(0, 0, width, height);

      // Top brand mark
      ctx.textBaseline = "alphabetic";
      ctx.textAlign = "left";
      ctx.fillStyle = "#8C8C96";
      ctx.font = '700 16px "Space Grotesk", sans-serif';
      ctx.fillText("HOTSEAT", 64, 64);

      if (ownerName) {
        ctx.textAlign = "right";
        ctx.fillStyle = "#A1A1AA";
        ctx.font = '500 15px "JetBrains Mono", monospace';
        ctx.fillText(`Verified founder · ${ownerName}`, width - 64, 64);
      }

      // Centered startup domain
      ctx.textAlign = "center";
      let domainFontSize = 42;
      ctx.font = `600 ${domainFontSize}px "Space Grotesk", sans-serif`;
      while (domainFontSize > 26 && ctx.measureText(hostname).width > 980) {
        domainFontSize -= 2;
        ctx.font = `600 ${domainFontSize}px "Space Grotesk", sans-serif`;
      }
      ctx.fillStyle = "#FAFAFA";
      ctx.fillText(hostname, width / 2, 138);

      // Giant centered tabular score
      ctx.fillStyle = "#FAFAFA";
      ctx.font = '700 132px "JetBrains Mono", monospace';
      ctx.fillText(String(score), width / 2, 282);

      // Verdict pill beneath score
      ctx.font = '600 19px "Space Grotesk", sans-serif';
      const pillLabelWidth = ctx.measureText(verdictLabel).width;
      const pillW = Math.max(128, pillLabelWidth + 48);
      const pillH = 40;
      const pillX = (width - pillW) / 2;
      const pillY = 308;

      ctx.fillStyle = accent.soft;
      drawRoundedPill(ctx, pillX, pillY, pillW, pillH);
      ctx.fill();

      ctx.fillStyle = accent.hex;
      ctx.textBaseline = "middle";
      ctx.fillText(verdictLabel, width / 2, pillY + pillH / 2 + 1);
      ctx.textBaseline = "alphabetic";

      // Single sharpest VC quote
      if (sharpestQuote && sharpestQuote.trim()) {
        ctx.fillStyle = "#D4D4D8";
        ctx.font = '500 22px "Space Grotesk", sans-serif';
        const lines = wrapLines(ctx, `“${sharpestQuote.trim()}”`, 940, 2);
        const startY = lines.length === 1 ? 438 : 422;
        lines.forEach((line, idx) => {
          ctx.fillText(line, width / 2, startY + idx * 34);
        });
      }

      // Subtle hairline divider above footer metadata
      ctx.fillStyle = "rgba(255, 255, 255, 0.08)";
      ctx.fillRect(64, 524, width - 128, 1);

      // Clean bottom metadata
      const metaParts = [
        `${fundVotes} Fund · ${passVotes} Pass`,
        `Score path: ${scorePathText}`,
      ];
      if (contradictionCount > 0) {
        metaParts.push(
          `${contradictionCount} caught claim${contradictionCount === 1 ? "" : "s"}`
        );
      }
      ctx.fillStyle = "#A1A1AA";
      ctx.font = '500 16px "JetBrains Mono", monospace';
      ctx.fillText(metaParts.join("  ·  "), width / 2, 570);

      const safeHost = hostname.replace(/[^a-zA-Z0-9.-]/g, "-");
      const safeSlug = slug.replace(/[^a-zA-Z0-9_-]/g, "-");
      const link = document.createElement("a");
      link.download = `hotseat-${safeHost}-${safeSlug}.png`;
      link.href = canvas.toDataURL("image/png");
      link.click();
    } finally {
      setExporting(false);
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
      <div className="modal-sheet scorecard-sheet">
        <div className="scorecard-topbar">
          <span className="scorecard-brand" translate="no">
            HOTSEAT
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

        <div className="scorecard-center">
          <h2 id="scorecard-title" className="scorecard-domain" translate="no">
            {hostname}
          </h2>
          <div className="scorecard-score">{score}</div>
          <span className={`pill ${verdict}`}>{verdictLabel}</span>
          <div className="scorecard-path">
            <span>Score path</span>
            <span className="mono" style={{ color: "var(--ink-secondary)" }}>
              {scorePathText}
            </span>
          </div>
        </div>

        {sharpestQuote && (
          <p className="scorecard-quote">“{sharpestQuote.trim()}”</p>
        )}

        <div className="scorecard-meta">
          <span>
            {fundVotes} Fund · {passVotes} Pass
          </span>
          {contradictionCount > 0 && (
            <>
              <span aria-hidden="true">·</span>
              <span>
                {contradictionCount} caught claim{contradictionCount === 1 ? "" : "s"}
              </span>
            </>
          )}
          {ownerName && (
            <>
              <span aria-hidden="true">·</span>
              <span className="scorecard-verified">
                <ShieldCheck size={14} aria-hidden="true" />
                {ownerName}
              </span>
            </>
          )}
        </div>

        <div className="scorecard-actions">
          <button
            type="button"
            className="btn-primary"
            style={{ width: "100%", height: 42 }}
            onClick={handleCopy}
          >
            {copied ? (
              <Check size={15} aria-hidden="true" />
            ) : (
              <Copy size={15} aria-hidden="true" />
            )}
            <span>{copied ? "Copied" : "Copy Link"}</span>
          </button>
          <button
            type="button"
            className="btn-pill"
            style={{ width: "100%", height: 42 }}
            onClick={() => void handleExportPng()}
            disabled={exporting}
          >
            <Download size={15} aria-hidden="true" />
            <span>{exporting ? "Saving…" : "Download PNG"}</span>
          </button>
        </div>
      </div>
    </div>
  );
}
