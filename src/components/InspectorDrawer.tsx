import { Activity, X } from "lucide-react";
import { useEffect } from "react";

interface ArenaEvent {
  _id: string;
  partner: string;
  message: string;
  createdAt: number;
}

interface RoundStatus {
  _id: string;
  roundNumber: number;
  supermemoryStatus?: "indexed" | "queued" | "failed";
  vcAudioUrl: string | null;
}

interface InspectorDrawerProps {
  slug: string;
  status: "scouting" | "live" | "finished" | "error";
  anchorSessionId?: string;
  hasLiveView: boolean;
  sitePreviewLatencyMs?: number;
  hasHostClientKey: boolean;
  playerName?: string;
  totalCostMicroUsd: number;
  events: ArenaEvent[];
  rounds: RoundStatus[];
  onClose: () => void;
}

export function InspectorDrawer({
  slug,
  status,
  anchorSessionId,
  hasLiveView,
  sitePreviewLatencyMs,
  hasHostClientKey,
  playerName,
  totalCostMicroUsd,
  events,
  rounds,
  onClose,
}: InspectorDrawerProps) {
  useEffect(() => {
    const onKeyDown = (ev: KeyboardEvent) => {
      if (ev.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [onClose]);

  const tregCostUsd = (totalCostMicroUsd / 1_000_000).toFixed(5);
  const hasVoiceAudio = rounds.some((r) => Boolean(r.vcAudioUrl));
  const anchorState = anchorSessionId
    ? "LIVE SESSION OPEN"
    : hasLiveView && status === "finished"
    ? "CLOSED ON VERDICT"
    : hasLiveView
    ? "STREAM READY"
    : status === "scouting"
    ? "STARTING"
    : "DOSSIER ONLY";

  return (
    <div
      className="drawer-backdrop"
      role="dialog"
      aria-modal="true"
      aria-labelledby="inspector-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <aside className="inspector-sheet">
        <div className="pane-header">
          <span
            id="inspector-title"
            style={{ display: "inline-flex", alignItems: "center", gap: 6 }}
          >
            <Activity size={13} color="#10B981" aria-hidden="true" />
            STACK INSPECTOR // {slug.toUpperCase()}
          </span>
          <button
            type="button"
            className="btn-icon"
            onClick={onClose}
            aria-label="Close inspector"
          >
            <X size={16} aria-hidden="true" />
          </button>
        </div>

        <div className="inspector-body">
          {/* Thermal Micro-Cost Receipt */}
          <div className="thermal-receipt">
            <div style={{ color: "var(--ink)", fontWeight: 700, marginBottom: 2 }}>
              HOTSEAT // TELEMETRY RECEIPT
            </div>
            <div className="thermal-row">
              <span>TREG (X-Treg-Cost-Micro)</span>
              <span>${tregCostUsd}</span>
            </div>
            <div className="thermal-row">
              <span>ANCHOR BROWSER</span>
              <span>{anchorState}</span>
            </div>
            {anchorSessionId && (
              <div className="thermal-row">
                <span>ANCHOR SESSION</span>
                <span>{anchorSessionId.slice(0, 12)}…</span>
              </div>
            )}
            <div className="thermal-row">
              <span>SITE PREVIEW LATENCY</span>
              <span>
                {typeof sitePreviewLatencyMs === "number"
                  ? `${sitePreviewLatencyMs}ms`
                  : "—"}
              </span>
            </div>
            <div className="thermal-row">
              <span>HOST CLIENT KEY</span>
              <span>{hasHostClientKey ? "set" : "unset"}</span>
            </div>
            <div className="thermal-row">
              <span>PITCHER PROFILE</span>
              <span>{playerName ? `${playerName} (verified)` : "guest"}</span>
            </div>
            <div className="thermal-row">
              <span>ASSEMBLYAI VOICE</span>
              <span>{hasVoiceAudio ? "TTS-1.1 + STT" : "STT READY"}</span>
            </div>
            <div className="thermal-row">
              <span>SUPERMEMORY NS</span>
              <span>hotseat_{slug}</span>
            </div>
            <div className="thermal-row thermal-total">
              <span>API COST LEDGER</span>
              <span>${tregCostUsd} USD</span>
            </div>
          </div>

          {/* Per-round Memory Index Status */}
          {rounds.length > 0 && (
            <div className="thermal-receipt">
              <div
                style={{
                  fontSize: 10,
                  color: "var(--muted)",
                  marginBottom: 4,
                  letterSpacing: "0.06em",
                }}
              >
                SUPERMEMORY INDEX STATUS
              </div>
              <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
                {rounds.map((r) => (
                  <span
                    key={r._id}
                    className={`pill ${
                      r.supermemoryStatus === "indexed"
                        ? "funded"
                        : r.supermemoryStatus === "failed"
                        ? "cooked"
                        : r.supermemoryStatus === "queued"
                        ? "amber"
                        : ""
                    }`}
                    style={{ padding: "2px 7px", fontSize: 10 }}
                  >
                    R{r.roundNumber}: {r.supermemoryStatus ?? "pending"}
                  </span>
                ))}
              </div>
            </div>
          )}

          {/* Full Live Convex Event Stream */}
          <div className="event-feed-wrap">
            <div
              className="mono"
              style={{
                fontSize: 10,
                color: "var(--muted)",
                marginBottom: 6,
                letterSpacing: "0.06em",
              }}
            >
              LIVE PARTNER TELEMETRY (CONVEX STREAM)
            </div>
            <div className="event-feed">
              {events.map((ev) => (
                <div key={ev._id} className="event-line">
                  <span className="event-partner">[{ev.partner}]</span>
                  <span
                    style={{
                      color: "var(--ink)",
                      minWidth: 0,
                      wordBreak: "break-word",
                    }}
                  >
                    {ev.message}
                  </span>
                </div>
              ))}
              {events.length === 0 && (
                <div className="event-line">Waiting for pipeline events…</div>
              )}
            </div>
          </div>
        </div>
      </aside>
    </div>
  );
}
