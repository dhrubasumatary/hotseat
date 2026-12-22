import { AlertTriangle, ExternalLink, ThumbsDown, ThumbsUp } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";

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
  isSpectator: boolean;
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
  isSpectator,
}: ReceiptsPanelProps) {
  const [activeTab, setActiveTab] = useState<"sources" | "contradictions">(
    "sources"
  );

  const marketReceipts = useMemo(
    () => receipts.filter((r) => r.kind !== "memory"),
    [receipts]
  );

  const contradictions = useMemo(() => {
    const items: Array<{ id: string; title: string; detail: string }> = [];
    const seenDetails = new Set<string>();

    for (const r of receipts) {
      if (r.kind !== "memory") continue;
      const key = r.snippet.trim().toLowerCase();
      seenDetails.add(key);
      items.push({ id: r._id, title: r.title, detail: r.snippet });
    }

    for (const round of rounds) {
      if (!round.contradictionFlag) continue;
      const key = round.contradictionFlag.trim().toLowerCase();
      if (seenDetails.has(key)) continue;
      seenDetails.add(key);
      items.push({
        id: `round-${round._id}`,
        title: `Round ${round.roundNumber}`,
        detail: round.contradictionFlag,
      });
    }

    return items;
  }, [receipts, rounds]);

  const prevContradictionCountRef = useRef<number | null>(null);
  useEffect(() => {
    if (prevContradictionCountRef.current === null) {
      prevContradictionCountRef.current = contradictions.length;
      return;
    }
    if (contradictions.length > prevContradictionCountRef.current) {
      setActiveTab("contradictions");
    }
    prevContradictionCountRef.current = contradictions.length;
  }, [contradictions.length]);

  const totalVotes = fundVotes + passVotes;
  const fundPct = totalVotes > 0 ? Math.round((fundVotes / totalVotes) * 100) : 0;
  const passPct = totalVotes > 0 ? 100 - fundPct : 0;

  return (
    <div className="receipts-panel-root">
      <section className="rail-section receipts-section-flex" aria-label="Sources and contradictions">
        <div className="evidence-tabs" role="tablist" aria-label="Evidence views">
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === "sources"}
            className={`evidence-tab ${activeTab === "sources" ? "active" : ""}`}
            onClick={() => setActiveTab("sources")}
          >
            Sources{marketReceipts.length > 0 ? ` (${marketReceipts.length})` : ""}
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === "contradictions"}
            className={`evidence-tab ${
              activeTab === "contradictions" ? "active" : ""
            }`}
            onClick={() => setActiveTab("contradictions")}
          >
            Contradictions ({contradictions.length})
          </button>
        </div>

        <div className="receipts-scroll-body">
          {activeTab === "sources" ? (
            <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
              {marketReceipts.map((r) => {
                const domain = getSourceDomain(r.sourceUrl);
                const sourceLabel = domain ? `${r.kind} · ${domain}` : r.kind;
                return (
                  <div key={r._id} className="evidence-row">
                    <div
                      style={{
                        display: "flex",
                        alignItems: "center",
                        justifyContent: "space-between",
                        gap: 8,
                      }}
                    >
                      <span className="evidence-source">{sourceLabel}</span>
                      {r.sourceUrl && (
                        <a
                          href={r.sourceUrl}
                          target="_blank"
                          rel="noreferrer"
                          aria-label={`Open source for ${r.title}`}
                          style={{
                            display: "inline-flex",
                            alignItems: "center",
                            gap: 4,
                            fontSize: 11,
                            color: "var(--muted)",
                            flexShrink: 0,
                          }}
                        >
                          <span>Source</span>
                          <ExternalLink size={11} aria-hidden="true" />
                        </a>
                      )}
                    </div>
                    <p className="evidence-quote">{r.snippet || r.title}</p>
                  </div>
                );
              })}

              {marketReceipts.length === 0 && (
                <div className="evidence-row">
                  <p className="evidence-quote" style={{ color: "var(--muted)" }}>
                    {status === "scouting"
                      ? "Checking public sources…"
                      : "No public sources returned for this domain."}
                  </p>
                </div>
              )}
            </div>
          ) : (
            <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
              {contradictions.map((item) => (
                <div key={item.id} className="evidence-row">
                  <span
                    className="evidence-source"
                    style={{
                      display: "inline-flex",
                      alignItems: "center",
                      gap: 5,
                      color: "var(--amber)",
                    }}
                  >
                    <AlertTriangle size={11} aria-hidden="true" />
                    <span>{item.title}</span>
                  </span>
                  <p className="evidence-quote">{item.detail}</p>
                </div>
              ))}
              {contradictions.length === 0 && (
                <div className="evidence-row">
                  <p className="evidence-quote" style={{ color: "var(--muted)" }}>
                    No contradictions flagged.
                  </p>
                </div>
              )}
            </div>
          )}
        </div>
      </section>

      <section className="crowd-bar crowd-bar-pinned" aria-label="Audience vote">
        <div className="crowd-header">
          <span style={{ color: "var(--ink)", fontWeight: 500 }}>Audience</span>
          <span className="mono tabular">
            {fundVotes} Fund · {passVotes} Pass
          </span>
        </div>

        <div
          className="crowd-track"
          role="img"
          aria-label={`${fundVotes} Fund votes and ${passVotes} Pass votes`}
        >
          <div className="crowd-fill-fund" style={{ width: `${fundPct}%` }} />
          <div className="crowd-fill-pass" style={{ width: `${passPct}%` }} />
        </div>

        {isSpectator && (
          <div className="crowd-actions">
            <button
              type="button"
              className={`crowd-btn fund ${myVote === "fund" ? "active" : ""}`}
              aria-pressed={myVote === "fund"}
              disabled={myVote === "fund"}
              onClick={() => onCastVote("fund")}
            >
              <ThumbsUp size={13} aria-hidden="true" />
              <span>Fund ({fundVotes})</span>
            </button>
            <button
              type="button"
              className={`crowd-btn pass ${myVote === "pass" ? "active" : ""}`}
              aria-pressed={myVote === "pass"}
              disabled={myVote === "pass"}
              onClick={() => onCastVote("pass")}
            >
              <ThumbsDown size={13} aria-hidden="true" />
              <span>Pass ({passVotes})</span>
            </button>
          </div>
        )}
      </section>
    </div>
  );
}
