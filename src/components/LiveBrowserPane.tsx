import { ExternalLink, Globe, Lock, Radio, ShieldCheck } from "lucide-react";
import { useMemo, useState } from "react";

interface ArenaEvent {
  _id: string;
  partner: string;
  message: string;
  createdAt: number;
}

interface SitePreviewData {
  title: string;
  description?: string;
  ogImage?: string;
  faviconUrl?: string;
  subheadlines: string[];
  latencyMs?: number;
  anchorStatus?: string;
}

interface LiveBrowserPaneProps {
  url: string;
  hostname: string;
  status: "scouting" | "live" | "finished" | "error";
  liveViewUrl?: string;
  pageHeadline?: string;
  sitePreview?: SitePreviewData;
  events: ArenaEvent[];
}

export function LiveBrowserPane({
  url,
  hostname,
  status,
  liveViewUrl,
  pageHeadline,
  sitePreview,
  events,
}: LiveBrowserPaneProps) {
  const [ogLoaded, setOgLoaded] = useState(false);
  const [ogBroken, setOgBroken] = useState(false);
  const [iconBroken, setIconBroken] = useState(false);
  const [viewMode, setViewMode] = useState<"stream" | "dossier">("stream");

  const embedLiveViewUrl = useMemo(() => {
    if (!liveViewUrl) return undefined;
    try {
      const parsed = new URL(liveViewUrl);
      parsed.searchParams.set("viewer", "3");
      parsed.searchParams.set("theme", "dark");
      parsed.searchParams.set("bgColor", "#070809");
      parsed.searchParams.set("brand", "0");
      return parsed.toString();
    } catch {
      return liveViewUrl;
    }
  }, [liveViewUrl]);

  const hasLiveStream = Boolean(embedLiveViewUrl && status !== "finished");
  const showLiveIframe = hasLiveStream && viewMode === "stream";
  const badgeText = hasLiveStream
    ? "LIVE STREAM"
    : status === "scouting"
    ? "SCOUTING"
    : status === "finished"
    ? "DOSSIER ARCHIVED"
    : "SITE DOSSIER";

  const favicon =
    sitePreview?.faviconUrl ||
    `https://www.google.com/s2/favicons?domain=${encodeURIComponent(hostname)}&sz=64`;

  return (
    <section className="pane">
      <div className="pane-header">
        <span style={{ display: "inline-flex", alignItems: "center", gap: 6, whiteSpace: "nowrap" }}>
          <Globe size={13} color="#10B981" aria-hidden="true" />
          ANCHOR // LIVE PROOF
        </span>
        <span style={{ display: "inline-flex", alignItems: "center", gap: 6, flexShrink: 0, whiteSpace: "nowrap" }}>
          {hasLiveStream && (
            <button
              type="button"
              className="btn"
              style={{ padding: "2px 8px", fontSize: 10 }}
              onClick={() =>
                setViewMode((prev) => (prev === "stream" ? "dossier" : "stream"))
              }
            >
              {viewMode === "stream" ? "VIEW DOSSIER" : "BACK TO STREAM"}
            </button>
          )}
          <span
            className={`pill ${hasLiveStream ? "funded" : ""}`}
            style={{ padding: "2px 8px", fontSize: 10 }}
          >
            {hasLiveStream && <ShieldCheck size={11} color="#10B981" aria-hidden="true" />}
            {badgeText}
          </span>
        </span>
      </div>

      <div className="pane-body">
        <div
          style={{
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            gap: 8,
            padding: "6px 10px",
            borderRadius: 5,
            background: "var(--surface-inset)",
            border: "1px solid var(--border)",
            fontFamily: "var(--font-mono)",
            fontSize: 11,
            color: "var(--muted)",
          }}
        >
          <span
            style={{
              display: "inline-flex",
              alignItems: "center",
              gap: 6,
              overflow: "hidden",
              textOverflow: "ellipsis",
              whiteSpace: "nowrap",
              minWidth: 0,
            }}
          >
            <Lock size={11} color="#10B981" aria-hidden="true" />
            <span style={{ overflow: "hidden", textOverflow: "ellipsis" }}>
              {url}
            </span>
          </span>
          <a
            href={embedLiveViewUrl || url}
            target="_blank"
            rel="noreferrer"
            title="Open site in new tab"
            style={{
              display: "inline-flex",
              alignItems: "center",
              gap: 4,
              color: "var(--ink)",
              flexShrink: 0,
            }}
          >
            OPEN <ExternalLink size={11} aria-hidden="true" />
          </a>
        </div>

        {showLiveIframe ? (
          <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
            <div className="browser-frame-wrap">
              <iframe
                src={embedLiveViewUrl}
                title={`Anchor Browser Live View — ${hostname}`}
                sandbox="allow-same-origin allow-scripts"
                allow="clipboard-read; clipboard-write"
              />
            </div>
            <div
              className="mono"
              style={{
                display: "flex",
                justifyContent: "space-between",
                gap: 8,
                flexWrap: "wrap",
                fontSize: 10,
                color: "var(--muted)",
              }}
            >
              <span>
                Anchor cloud video stream active · Proxy + CAPTCHA solver on · Auto-closes on verdict
              </span>
              {pageHeadline && (
                <span style={{ color: "var(--emerald)" }}>
                  Extracted: {pageHeadline.slice(0, 48)}
                  {pageHeadline.length > 48 ? "…" : ""}
                </span>
              )}
            </div>
          </div>
        ) : status === "scouting" ? (
          <div
            className="site-dossier-card"
            style={{
              minHeight: 220,
              alignItems: "center",
              justifyContent: "center",
              padding: 24,
              textAlign: "center",
            }}
          >
            <Radio size={24} color="#FF3B30" aria-hidden="true" />
            <div className="mono" style={{ fontSize: 12, color: "var(--ink)", marginTop: 10 }}>
              Launching Anchor session &amp; extracting {hostname}…
            </div>
            <div style={{ fontSize: 12, color: "var(--muted)", marginTop: 4 }}>
              Proxy &amp; CAPTCHA solver enabled · Session recording off
            </div>
          </div>
        ) : (
          <div className="site-dossier-card">
            {sitePreview?.ogImage && !ogBroken && (
              <img
                src={sitePreview.ogImage}
                alt={`${hostname} social preview`}
                className="site-dossier-og"
                style={{ display: ogLoaded ? "block" : "none" }}
                onLoad={() => setOgLoaded(true)}
                onError={() => setOgBroken(true)}
              />
            )}
            <div className="site-dossier-content">
              <div
                style={{
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "space-between",
                  gap: 8,
                }}
              >
                <span
                  style={{
                    display: "inline-flex",
                    alignItems: "center",
                    gap: 8,
                    minWidth: 0,
                  }}
                >
                  {!iconBroken ? (
                    <img
                      src={favicon}
                      alt=""
                      width={18}
                      height={18}
                      style={{ borderRadius: 4, flexShrink: 0 }}
                      onError={() => setIconBroken(true)}
                    />
                  ) : (
                    <Globe size={15} color="#10B981" style={{ flexShrink: 0 }} aria-hidden="true" />
                  )}
                  <strong
                    className="mono"
                    style={{
                      fontSize: 12,
                      color: "var(--ink)",
                      overflow: "hidden",
                      textOverflow: "ellipsis",
                      whiteSpace: "nowrap",
                    }}
                  >
                    {sitePreview?.title || hostname}
                  </strong>
                </span>
                {typeof sitePreview?.latencyMs === "number" && (
                  <span className="mono" style={{ fontSize: 10, color: "var(--emerald)", flexShrink: 0 }}>
                    {sitePreview.latencyMs}ms
                  </span>
                )}
              </div>

              <div style={{ fontSize: 13, fontWeight: 600, color: "var(--ink)", lineHeight: 1.4 }}>
                {pageHeadline || hostname}
              </div>

              {sitePreview?.description && (
                <div style={{ fontSize: 12, color: "var(--muted)", lineHeight: 1.45 }}>
                  {sitePreview.description}
                </div>
              )}

              {sitePreview?.subheadlines && sitePreview.subheadlines.length > 0 && (
                <ul className="site-claim-list">
                  {sitePreview.subheadlines.slice(0, 3).map((sub, idx) => (
                    <li key={idx}>{sub}</li>
                  ))}
                </ul>
              )}

              <div
                className="mono"
                style={{
                  fontSize: 10,
                  color: "var(--dim)",
                  paddingTop: 6,
                  borderTop: "1px solid var(--border)",
                }}
              >
                {sitePreview?.anchorStatus === "credits_required"
                  ? "Live DOM dossier active · Add Anchor credits for interactive video stream"
                  : status === "finished"
                  ? "Anchor browser session closed after Final Verdict"
                  : "Live DOM claim extraction verified"}
              </div>
            </div>
          </div>
        )}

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
                <span style={{ color: "var(--ink)", minWidth: 0, wordBreak: "break-word" }}>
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
    </section>
  );
}
