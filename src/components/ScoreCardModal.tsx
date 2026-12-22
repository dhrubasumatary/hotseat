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
  const words = text.trim().split(/\s+/);
  const lines: string[] = [];
  let current = "";
  for (const word of words) {
    const candidate = current ? `${current} ${word}` : word;
    if (ctx.measureText(candidate).width <= maxWidth) {
      current = candidate;
    } else {
      if (current) lines.push(current);
      current = word;
      if (lines.length >= maxLines) break;
    }
  }
  if (current && lines.length < maxLines) {
    lines.push(current);
  }
  if (lines.length === maxLines && words.join(" ").length > lines.join(" ").length) {
    lines[maxLines - 1] = `${lines[maxLines - 1].replace(/[.,;:\s]+$/, "")}…`;
  }
  return lines;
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

  useEffect(() => {
    const onKeyDown = (ev: KeyboardEvent) => {
      if (ev.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [onClose]);

  const verdictLabel =
    verdict === "funded"
      ? "FUNDED"
      : verdict === "on_the_fence"
      ? "ON THE FENCE"
      : "COOKED";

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

  const handleExportPng = () => {
    const canvas = document.createElement("canvas");
    canvas.width = 1200;
    canvas.height = 630;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    ctx.fillStyle = "#0B0C0E";
    ctx.fillRect(0, 0, 1200, 630);

    ctx.strokeStyle = "#242830";
    ctx.lineWidth = 4;
    ctx.strokeRect(24, 24, 1152, 582);

    const accent =
      verdict === "funded"
        ? "#10B981"
        : verdict === "on_the_fence"
        ? "#F59E0B"
        : "#FF3B30";

    ctx.fillStyle = accent;
    ctx.fillRect(24, 24, 1152, 8);

    ctx.fillStyle = "#8B92A0";
    ctx.font = "bold 20px monospace";
    ctx.fillText(
      `HOTSEAT // OFFICIAL PITCH VERDICT  ·  ARENA ${slug.toUpperCase()}`,
      64,
      86
    );

    ctx.fillStyle = "#F4F5F7";
    ctx.font = "bold 54px sans-serif";
    ctx.fillText(hostname, 64, 158);

    ctx.fillStyle = accent;
    ctx.font = "bold 104px monospace";
    ctx.fillText(`${score}/100`, 64, 276);

    ctx.fillStyle = accent;
    ctx.font = "bold 32px monospace";
    ctx.fillText(`VERDICT: ${verdictLabel}`, 64, 332);

    ctx.fillStyle = "#8B92A0";
    ctx.font = "20px monospace";
    ctx.fillText(`SCORE PATH: ${scoreTrajectory.join(" → ")}`, 460, 332);

    if (sharpestQuote) {
      ctx.fillStyle = "#D1D5DB";
      ctx.font = "24px sans-serif";
      const lines = wrapLines(ctx, `“${sharpestQuote}”`, 1060, 3);
      lines.forEach((line, idx) => {
        ctx.fillText(line, 64, 405 + idx * 34);
      });
    }

    ctx.fillStyle = "#8B92A0";
    ctx.font = "19px monospace";
    ctx.fillText(
      `AUDIENCE: ${fundVotes} FUND / ${passVotes} PASS  ·  CONTRADICTIONS: ${contradictionCount}${
        ownerName ? `  ·  VERIFIED: ${ownerName}` : ""
      }`,
      64,
      556
    );

    const link = document.createElement("a");
    link.download = `hotseat-${hostname}-${slug}.png`;
    link.href = canvas.toDataURL("image/png");
    link.click();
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
      <div className="modal-card">
        <div className="pane-header">
          <span id="scorecard-title">
            FINAL VERDICT // ARENA {slug.toUpperCase()}
          </span>
          <button
            type="button"
            onClick={onClose}
            style={{
              background: "transparent",
              border: "none",
              color: "var(--muted)",
              padding: 4,
            }}
            aria-label="Close modal"
          >
            <X size={16} aria-hidden="true" />
          </button>
        </div>

        <div className="pane-body" style={{ padding: 22, gap: 16 }}>
          <div
            style={{
              display: "flex",
              alignItems: "center",
              justifyContent: "space-between",
              gap: 12,
              flexWrap: "wrap",
            }}
          >
            <div>
              <div className="mono" style={{ fontSize: 11, color: "var(--muted)" }}>
                TARGET STARTUP
              </div>
              <div className="display" style={{ fontSize: 26, fontWeight: 700 }}>
                {hostname}
              </div>
            </div>
            <span className={`pill ${verdict}`} style={{ fontSize: 13, padding: "7px 14px" }}>
              {verdictLabel}
            </span>
          </div>

          <div className="modal-stats-grid">
            <div className="receipt-item">
              <span className="mono" style={{ fontSize: 10, color: "var(--muted)" }}>
                SURVIVAL SCORE
              </span>
              <span className="mono" style={{ fontSize: 24, fontWeight: 700 }}>
                {score}/100
              </span>
            </div>
            <div className="receipt-item">
              <span className="mono" style={{ fontSize: 10, color: "var(--muted)" }}>
                AUDIENCE VOTE
              </span>
              <span className="mono" style={{ fontSize: 22, fontWeight: 700 }}>
                {fundVotes}F / {passVotes}P
              </span>
            </div>
            <div className="receipt-item">
              <span className="mono" style={{ fontSize: 10, color: "var(--muted)" }}>
                CONTRADICTIONS
              </span>
              <span
                className="mono"
                style={{
                  fontSize: 24,
                  fontWeight: 700,
                  color: contradictionCount > 0 ? "var(--amber)" : "var(--emerald)",
                }}
              >
                {contradictionCount}
              </span>
            </div>
          </div>

          {sharpestQuote && (
            <div className="vc-grill-card" style={{ padding: 14 }}>
              <div className="mono" style={{ fontSize: 10, color: "var(--muted)", marginBottom: 4 }}>
                SHARPEST VC NOTE
              </div>
              <div style={{ fontSize: 14, lineHeight: 1.5 }}>{sharpestQuote}</div>
            </div>
          )}

          {ownerName && (
            <div className="pill funded" style={{ alignSelf: "flex-start" }}>
              <ShieldCheck size={13} aria-hidden="true" />
              FOUNDER VERIFIED VIA WORKOS: {ownerName}
            </div>
          )}

          <div className="modal-cta-row">
            <button
              type="button"
              className="btn btn-primary"
              style={{ flex: 1, padding: "11px 14px" }}
              onClick={handleCopy}
            >
              {copied ? <Check size={15} aria-hidden="true" /> : <Copy size={15} aria-hidden="true" />}
              {copied ? "Arena Link Copied" : "Copy Arena Link"}
            </button>
            <button
              type="button"
              className="btn"
              style={{ flex: 1, padding: "11px 14px" }}
              onClick={handleExportPng}
            >
              <Download size={15} aria-hidden="true" />
              Export Verdict PNG
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
