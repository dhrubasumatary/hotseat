import {
  AlertTriangle,
  Brain,
  CheckCircle2,
  ExternalLink,
  Receipt,
  ThumbsDown,
  ThumbsUp,
} from "lucide-react";

interface ReceiptRow {
  _id: string;
  kind: "reddit" | "competitor" | "pricing" | "memory";
  title: string;
  snippet: string;
  sourceUrl?: string;
  costMicroUsd?: number;
  callId?: string;
}

interface RoundSummary {
  _id: string;
  roundNumber: number;
  founderTranscript?: string;
  contradictionFlag?: string;
}

interface ReceiptsPanelProps {
  slug: string;
  status: "scouting" | "live" | "finished" | "error";
  receipts: ReceiptRow[];
  rounds: RoundSummary[];
  totalCostMicroUsd: number;
  fundVotes: number;
  passVotes: number;
  hasLiveView: boolean;
  hasSitePreview: boolean;
  hasVoiceAudio: boolean;
  onCastVote: (choice: "fund" | "pass") => void;
  myVote: "fund" | "pass" | null;
}

function getSourceDomain(url?: string): string | null {
  if (!url) return null;
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return null;
  }
}

export function ReceiptsPanel({
  slug,
  status,
  receipts,
  rounds,
  totalCostMicroUsd,
  fundVotes,
  passVotes,
  hasLiveView,
  hasSitePreview,
  hasVoiceAudio,
  onCastVote,
  myVote,
}: ReceiptsPanelProps) {
  const totalVotes = fundVotes + passVotes;
  const fundPct = totalVotes > 0 ? Math.round((fundVotes / totalVotes) * 100) : 50;
  const passPct = 100 - fundPct;

  const memoryReceipts = receipts.filter((r) => r.kind === "memory");
  const marketReceipts = receipts.filter((r) => r.kind !== "memory");
  const spokenRounds = rounds.filter((r) => Boolean(r.founderTranscript));

  const tregCostUsd = (totalCostMicroUsd / 1_000_000).toFixed(5);
  const anchorLabel = hasLiveView
    ? "LIVE STREAM"
    : status === "finished"
    ? "CLOSED"
    : hasSitePreview
    ? "DOM DOSSIER"
    : status === "scouting"
    ? "SCOUTING"
    : "FALLBACK";

  return (
    <section className="pane">
      <div className="pane-header">
        <span style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
          <Receipt size={13} color="#F59E0B" aria-hidden="true" />
          RECEIPTS &amp; AUDIENCE
        </span>
        <span className="mono" style={{ fontSize: 10 }}>
          TREG + SUPERMEMORY
        </span>
      </div>

      <div className="pane-body">
        {/* Multiplayer Audience Vote Bar */}
        <div
          style={{
            border: "1px solid var(--border-strong)",
            background: "var(--surface-inset)",
            borderRadius: 7,
            padding: 12,
          }}
        >
          <div
            style={{
              display: "flex",
              justifyContent: "space-between",
              alignItems: "center",
              marginBottom: 8,
            }}
          >
            <span className="mono" style={{ fontSize: 11, color: "var(--ink)" }}>
              LIVE AUDIENCE VOTE
            </span>
            <span className="mono" style={{ fontSize: 11, color: "var(--muted)" }}>
              {totalVotes} {totalVotes === 1 ? "VOTE" : "VOTES"}
            </span>
          </div>

          <div className="vote-bar-track" style={{ marginBottom: 10 }}>
            <div className="vote-bar-fund" style={{ width: `${fundPct}%` }} />
            <div className="vote-bar-pass" style={{ width: `${passPct}%` }} />
          </div>

          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8 }}>
            <button
              type="button"
              className={`btn ${myVote === "fund" ? "btn-emerald" : ""}`}
              onClick={() => onCastVote("fund")}
            >
              <ThumbsUp size={13} aria-hidden="true" />
              <span>FUND ({fundVotes})</span>
            </button>
            <button
              type="button"
              className="btn"
              style={
                myVote === "pass"
                  ? {
                      background: "var(--red-soft)",
                      borderColor: "var(--red)",
                      color: "#ff6961",
                    }
                  : undefined
              }
              onClick={() => onCastVote("pass")}
            >
              <ThumbsDown size={13} aria-hidden="true" />
              <span>PASS ({passVotes})</span>
            </button>
          </div>
        </div>

        {/* Supermemory Claim Graph & Contradiction Alerts */}
        <div>
          <div
            className="mono"
            style={{
              display: "flex",
              alignItems: "center",
              justifyContent: "space-between",
              fontSize: 10,
              color: "var(--muted)",
              marginBottom: 6,
            }}
          >
            <span style={{ display: "inline-flex", alignItems: "center", gap: 5 }}>
              <Brain size={12} color="#F59E0B" aria-hidden="true" />
              SUPERMEMORY (<code className="mono">hotseat_{slug}</code>)
            </span>
            <span>
              {memoryReceipts.length}{" "}
              {memoryReceipts.length === 1 ? "FLAG" : "FLAGS"}
            </span>
          </div>

          {memoryReceipts.length > 0 ? (
            <div style={{ display: "flex", flexDirection: "column", gap: 7 }}>
              {memoryReceipts.map((m) => (
                <div key={m._id} className="receipt-item memory">
                  <div
                    style={{
                      display: "flex",
                      alignItems: "center",
                      gap: 6,
                      fontSize: 12,
                      fontWeight: 700,
                      color: "#fcd34d",
                    }}
                  >
                    <AlertTriangle size={13} aria-hidden="true" />
                    {m.title}
                  </div>
                  <div style={{ fontSize: 12, color: "var(--ink)", lineHeight: 1.45 }}>
                    {m.snippet}
                  </div>
                </div>
              ))}
            </div>
          ) : spokenRounds.length > 0 ? (
            <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
              {spokenRounds.map((sr) => (
                <div key={sr._id} className="receipt-item">
                  <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                    <span className="mono" style={{ fontSize: 10, color: "var(--emerald)", display: "inline-flex", alignItems: "center", gap: 4 }}>
                      <CheckCircle2 size={11} aria-hidden="true" /> R{sr.roundNumber} CLAIM INDEXED
                    </span>
                  </div>
                  <div style={{ fontSize: 12, color: "var(--muted)", lineHeight: 1.4 }}>
                    {sr.founderTranscript}
                  </div>
                </div>
              ))}
            </div>
          ) : (
            <div className="receipt-item" style={{ fontSize: 12, color: "var(--muted)" }}>
              <span>
                Namespace <code className="mono">hotseat_{slug}</code> armed — every defense is stored and checked for contradictions.
              </span>
            </div>
          )}
        </div>

        {/* Treg Market & Reddit Receipts */}
        <div>
          <div
            className="mono"
            style={{
              display: "flex",
              justifyContent: "space-between",
              fontSize: 10,
              color: "var(--muted)",
              marginBottom: 6,
            }}
          >
            <span>TREG MARKET &amp; REDDIT RECEIPTS</span>
            <span>{marketReceipts.length} ITEMS</span>
          </div>

          <div className="receipt-scroll">
            {marketReceipts.map((r) => {
              const domain = getSourceDomain(r.sourceUrl);
              return (
                <div key={r._id} className="receipt-item">
                  <div
                    style={{
                      display: "flex",
                      alignItems: "center",
                      justifyContent: "space-between",
                      gap: 8,
                    }}
                  >
                    <div style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
                      <span
                        className={`pill ${
                          r.kind === "reddit"
                            ? "live"
                            : r.kind === "pricing"
                            ? "amber"
                            : "funded"
                        }`}
                        style={{ padding: "1px 6px", fontSize: 10 }}
                      >
                        {r.kind}
                      </span>
                      {domain && (
                        <span className="mono" style={{ fontSize: 10, color: "var(--dim)" }}>
                          {domain}
                        </span>
                      )}
                    </div>
                    {r.sourceUrl && (
                      <a
                        href={r.sourceUrl}
                        target="_blank"
                        rel="noreferrer"
                        aria-label={`Open source for ${r.title}`}
                        className="mono"
                        style={{
                          fontSize: 10,
                          color: "var(--muted)",
                          display: "inline-flex",
                          alignItems: "center",
                          gap: 3,
                        }}
                      >
                        SOURCE <ExternalLink size={10} aria-hidden="true" />
                      </a>
                    )}
                  </div>
                  <div style={{ fontSize: 12, fontWeight: 600, color: "var(--ink)" }}>
                    {r.title}
                  </div>
                  <div style={{ fontSize: 12, color: "var(--muted)", lineHeight: 1.4 }}>
                    {r.snippet}
                  </div>
                </div>
              );
            })}
            {marketReceipts.length === 0 && (
              <div className="receipt-item" style={{ fontSize: 12, color: "var(--muted)" }}>
                Pulling live Reddit threads and competitor SERP data via Treg…
              </div>
            )}
          </div>
        </div>

        {/* Thermal Receipt Micro-Cost Ledger */}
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
            <span>{anchorLabel}</span>
          </div>
          <div className="thermal-row">
            <span>ASSEMBLYAI VOICE</span>
            <span>{hasVoiceAudio ? "TTS-1.1 + STT" : "STT READY"}</span>
          </div>
          <div className="thermal-row thermal-total">
            <span>API COST LEDGER</span>
            <span>${tregCostUsd} USD</span>
          </div>
        </div>
      </div>
    </section>
  );
}
