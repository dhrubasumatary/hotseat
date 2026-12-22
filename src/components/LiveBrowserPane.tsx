import { ExternalLink, Eye, EyeOff, Globe, Lock, Radio } from "lucide-react";
import { useMemo, useState } from "react";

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
}

export function LiveBrowserPane({
  url,
  hostname,
  status,
  liveViewUrl,
  pageHeadline,
  sitePreview,
}: LiveBrowserPaneProps) {
  const [ogLoaded, setOgLoaded] = useState(false);
  const [ogBroken, setOgBroken] = useState(false);
  const [iconBroken, setIconBroken] = useState(false);
  const [streamExpanded, setStreamExpanded] = useState(false);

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

  const hasLiveStream = Boolean(
    embedLiveViewUrl && (status === "live" || status === "scouting")
  );
  const showLiveIframe = hasLiveStream && streamExpanded;

  const favicon =
    sitePreview?.faviconUrl ||
    `https://www.google.com/s2/favicons?domain=${encodeURIComponent(hostname)}&sz=64`;

  return (
    <section className="pane">
      <div className="pane-header">
        <span style={{ display: "inline-flex", alignItems: "center", gap: 6, whiteSpace: "nowrap" }}>
          <Globe size={13} color="#10B981" aria-hidden="true" />
          LIVE SITE
        </span>
        <span style={{ display: "inline-flex", alignItems: "center", gap: 6, flexShrink: 0 }}>
          {hasLiveStream && (
            <button
              type="button"
              className={`btn ${streamExpanded ? "btn-emerald" : ""}`}
              style={{ padding: "3px 9px", fontSize: 10 }}
              onClick={() => setStreamExpanded((prev) => !prev)}
            >
              {streamExpanded ? (
                <>
                  <EyeOff size={11} aria-hidden="true" /> Hide Live Browser
                </>
              ) : (
                <>
                  <Eye size={11} aria-hidden="true" /> Watch Live Browser
                </>
              )}
            </button>
          )}
        </span>
      </div>

      <div className="pane-body">
        <div className="site-url-bar">
          <span className="site-url-text">
            <Lock size={11} color="#10B981" style={{ flexShrink: 0 }} aria-hidden="true" />
            <span style={{ overflow: "hidden", textOverflow: "ellipsis" }}>
              {url}
            </span>
          </span>
          <a
            href={hasLiveStream ? embedLiveViewUrl : url}
            target="_blank"
            rel="noreferrer"
            title={hasLiveStream ? "Open live browser in new tab" : "Open site in new tab"}
            className="site-url-open"
          >
            Open <ExternalLink size={11} aria-hidden="true" />
          </a>
        </div>

        {showLiveIframe ? (
          <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
            <div className="browser-frame-wrap">
              <iframe
                src={embedLiveViewUrl}
                title={`Live Browser — ${hostname}`}
                sandbox="allow-same-origin allow-scripts"
                allow="clipboard-read; clipboard-write"
              />
            </div>
            <div className="mono" style={{ fontSize: 10, color: "var(--muted)" }}>
              Interactive cloud browser active · Closes automatically when verdict lands
            </div>
          </div>
        ) : status === "scouting" && !sitePreview ? (
          <div
            className="site-dossier-card"
            style={{
              minHeight: 140,
              alignItems: "center",
              justifyContent: "center",
              padding: 20,
              textAlign: "center",
            }}
          >
            <Radio size={20} color="#FF3B30" aria-hidden="true" />
            <div className="mono" style={{ fontSize: 12, color: "var(--ink)", marginTop: 8 }}>
              Inspecting {hostname}…
            </div>
          </div>
        ) : (
          <div className="site-dossier-card">
            {sitePreview?.ogImage && !ogBroken && (
              <img
                src={sitePreview.ogImage}
                alt={`${hostname} preview`}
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
                {hasLiveStream && (
                  <span className="pill funded" style={{ padding: "1px 6px", fontSize: 9 }}>
                    LIVE READY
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

              {typeof sitePreview?.latencyMs === "number" && (
                <div
                  className="mono"
                  style={{
                    fontSize: 10,
                    color: "var(--dim)",
                    paddingTop: 6,
                    borderTop: "1px solid var(--border)",
                  }}
                >
                  {status === "finished"
                    ? `Site snapshot archived · ${sitePreview.latencyMs}ms`
                    : `Live claims inspected · ${sitePreview.latencyMs}ms`}
                </div>
              )}
            </div>
          </div>
        )}
      </div>
    </section>
  );
}
