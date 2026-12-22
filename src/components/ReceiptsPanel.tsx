import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  ExternalLink,
  Receipt,
  ThumbsDown,
  ThumbsUp,
  XCircle,
} from "lucide-react";
import { useState } from "react";

interface ReceiptRow {
  _id: string;
  kind: "reddit" | "competitor" | "pricing" | "memory";
  title: string;
  snippet: string;
  sourceUrl?: string;
}

interface RoundSummary {
  _id: string;
  roundNumber: number;
  founderTranscript?: string;
  contradictionFlag?: string;
  supermemoryStatus?: "indexed" | "queued" | "failed";
}

interface ReceiptsPanelProps {
  status: "scouting" | "live" | "finished" | "error";
  receipts: ReceiptRow[];
  rounds: RoundSummary[];
  fundVotes: number;
  passVotes: number;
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
  status,
  receipts,
  rounds,
  fundVotes,
  passVotes,
  onCastVote,
  myVote,
}: ReceiptsPanelProps) {
  const [activeTab, setActiveTab] = useState<"market" | "claims">("market");

  const totalVotes = fundVotes + passVotes;
  const fundPct = totalVotes > 0 ? Math.round((fundVotes / totalVotes) * 100) : 50;
  const passPct = 100 - fundPct;

  const memoryReceipts = receipts.filter((r) => r.kind === "memory");
  const marketReceipts = receipts.filter((r) => r.kind !== "memory");
  const spokenRounds = rounds.filter((r) => Boolean(r.founderTranscript));
  const caughtCount = memoryReceipts.length;

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 14, minWidth: 0 }}>
      {/* Audience Verdict Card */}
      <section className="pane">
        <div className="pane-header">
          <span>AUDIENCE VERDICT</span>
          <span className="mono" style={{ fontSize: 10 }}>
            {totalVotes} {totalVotes === 1 ? "VOTE" : "VOTES"}
          </span>
        </div>
        <div className="pane-body" style={{ gap: 10 }}>
          <div className="vote-bar-track">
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
              <span>Fund ({fundVotes})</span>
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
              <span>Pass ({passVotes})</span>
            </button>
          </div>
        </div>
      </section>

      {/* Market Proof & Caught Claims Tabbed Panel */}
      <section className="pane">
        <div className="pane-header">
          <span style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
            <Receipt size={13} color="#F59E0B" aria-hidden="true" />
            MARKET PROOF
          </span>
          <div className="segmented" role="tablist" aria-label="Evidence tabs">
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === "market"}
              className={`segmented-btn ${activeTab === "market" ? "active" : ""}`}
              onClick={() => setActiveTab("market")}
            >
              Market Proof ({marketReceipts.length})
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === "claims"}
              className={`segmented-btn ${activeTab === "claims" ? "active" : ""}`}
              onClick={() => setActiveTab("claims")}
            >
              Caught Claims{caughtCount > 0 ? ` (${caughtCount})` : ""}
            </button>
          </div>
        </div>

        <div className="pane-body">
          {activeTab === "market" ? (
            <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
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
                          Source <ExternalLink size={10} aria-hidden="true" />
                        </a>
                      )}
                    </div>
                    <div style={{ fontSize: 12, fontWeight: 600, color: "var(--ink)" }}>
                      {r.title}
                    </div>
                    <div style={{ fontSize: 12, color: "var(--muted)", lineHeight: 1.45 }}>
                      {r.snippet}
                    </div>
                  </div>
                );
              })}

              {marketReceipts.length === 0 && (
                <div className="receipt-item" style={{ fontSize: 12, color: "var(--muted)" }}>
                  {status === "scouting"
                    ? "Searching Reddit discussions and competitor reviews…"
                    : "No public Reddit discussions or competitor hits surfaced for this domain yet."}
                </div>
              )}
            </div>
          ) : (
            <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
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

              {spokenRounds.map((sr) => (
                <div key={sr._id} className="receipt-item">
                  <div
                    style={{
                      display: "flex",
                      justifyContent: "space-between",
                      alignItems: "center",
                      gap: 6,
                    }}
                  >
                    <span className="mono" style={{ fontSize: 10, color: "var(--ink)", fontWeight: 700 }}>
                      ROUND {sr.roundNumber} CLAIM
                    </span>
                    {sr.supermemoryStatus === "indexed" && (
                      <span
                        className="mono"
                        style={{
                          fontSize: 10,
                          color: "var(--emerald)",
                          display: "inline-flex",
                          alignItems: "center",
                          gap: 4,
                        }}
                      >
                        <CheckCircle2 size={11} aria-hidden="true" /> Indexed
                      </span>
                    )}
                    {sr.supermemoryStatus === "queued" && (
                      <span
                        className="mono"
                        style={{
                          fontSize: 10,
                          color: "var(--amber)",
                          display: "inline-flex",
                          alignItems: "center",
                          gap: 4,
                        }}
                      >
                        <Clock size={11} aria-hidden="true" /> Queued
                      </span>
                    )}
                    {sr.supermemoryStatus === "failed" && (
                      <span
                        className="mono"
                        style={{
                          fontSize: 10,
                          color: "#ff6961",
                          display: "inline-flex",
                          alignItems: "center",
                          gap: 4,
                        }}
                      >
                        <XCircle size={11} aria-hidden="true" /> Not indexed
                      </span>
                    )}
                  </div>
                  <div style={{ fontSize: 12, color: "var(--muted)", lineHeight: 1.45 }}>
                    {sr.founderTranscript}
                  </div>
                </div>
              ))}

              {memoryReceipts.length === 0 && spokenRounds.length === 0 && (
                <div className="receipt-item" style={{ fontSize: 12, color: "var(--muted)" }}>
                  Every defense you deliver is logged and cross-checked for contradictions in later rounds.
                </div>
              )}
            </div>
          )}
        </div>
      </section>
    </div>
  );
}
