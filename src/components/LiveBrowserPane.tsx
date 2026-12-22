import { ExternalLink, Globe, MonitorPlay, X } from "lucide-react";
import { useEffect, useMemo, useState } from "react";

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
  const [loadedOgUrl, setLoadedOgUrl] = useState<string | null>(null);
  const [brokenOgUrl, setBrokenOgUrl] = useState<string | null>(null);
  const [brokenIconUrl, setBrokenIconUrl] = useState<string | null>(null);
  const [pipOpen, setPipOpen] = useState(false);

  const embedLiveViewUrl = useMemo(() => {
    if (!liveViewUrl) return undefined;
    try {
      const parsed = new URL(liveViewUrl);
      parsed.searchParams.set("viewer", "3");
      parsed.searchParams.set("theme", "dark");
      parsed.searchParams.set("bgColor", "#09090B");
      parsed.searchParams.set("brand", "0");
      return parsed.toString();
    } catch {
      return liveViewUrl;
    }
  }, [liveViewUrl]);

  const hasLiveStream = Boolean(
    embedLiveViewUrl && (status === "live" || status === "scouting")
  );

  useEffect(() => {
    if (!hasLiveStream && pipOpen) {
      setPipOpen(false);
    }
  }, [hasLiveStream, pipOpen]);

  useEffect(() => {
    if (!pipOpen) return;
    const onKeyDown = (ev: KeyboardEvent) => {
      if (ev.key === "Escape") setPipOpen(false);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [pipOpen]);

  const ogImage = sitePreview?.ogImage;
  const ogLoaded = Boolean(ogImage && loadedOgUrl === ogImage);
  const ogBroken = Boolean(ogImage && brokenOgUrl === ogImage);

  const favicon =
    sitePreview?.faviconUrl ||
    `https://www.google.com/s2/favicons?domain=${encodeURIComponent(hostname)}&sz=64`;
  const iconBroken = brokenIconUrl === favicon;

  const displayTitle = sitePreview?.title || hostname;
  const rawBlurb =
    status === "scouting" && !sitePreview
      ? `Reading ${hostname}…`
      : sitePreview?.description || pageHeadline || "";
  const showBlurb =
    Boolean(rawBlurb) &&
    rawBlurb.trim().toLowerCase() !== displayTitle.trim().toLowerCase() &&
    rawBlurb.trim().toLowerCase() !== hostname.trim().toLowerCase();

  return (
    <section className="rail-section" aria-label="Website being pitched">
      <div className="rail-heading-wrap">
        <h3 className="rail-heading">Website Being Pitched</h3>
        {status === "finished" && (
          <span className="finished-note">
            Live browser ended when pitch finished
          </span>
        )}
      </div>
      <div className="site-card">
        <div className="site-card-thumb-slot">
          {ogImage && !ogBroken && (
            <img
              src={ogImage}
              alt={`${hostname} preview`}
              className="site-card-thumb"
              style={{ opacity: ogLoaded ? 1 : 0 }}
              onLoad={() => setLoadedOgUrl(ogImage)}
              onError={() => setBrokenOgUrl(ogImage)}
            />
          )}
          {!ogLoaded && (
            <div className="site-card-thumb-fallback" aria-hidden="true">
              <Globe size={18} />
              <span>{hostname}</span>
            </div>
          )}
        </div>

        <div className="site-card-row">
          {!iconBroken ? (
            <img
              src={favicon}
              alt=""
              width={18}
              height={18}
              style={{
                width: 20,
                height: 20,
                padding: 2,
                borderRadius: 5,
                background: "rgba(255, 255, 255, 0.9)",
                flexShrink: 0,
              }}
              onError={() => setBrokenIconUrl(favicon)}
            />
          ) : (
            <Globe
              size={16}
              style={{ color: "var(--muted)", flexShrink: 0 }}
              aria-hidden="true"
            />
          )}

          <div style={{ minWidth: 0, flex: 1 }}>
            <a
              href={url}
              target="_blank"
              rel="noreferrer"
              className="site-card-title"
              title={`Open ${url} in a new tab`}
              style={{
                display: "inline-flex",
                alignItems: "center",
                gap: 5,
                maxWidth: "100%",
              }}
            >
              <span
                style={{
                  overflow: "hidden",
                  textOverflow: "ellipsis",
                  whiteSpace: "nowrap",
                }}
              >
                {displayTitle}
              </span>
              <ExternalLink
                size={12}
                style={{ flexShrink: 0, opacity: 0.7 }}
                aria-hidden="true"
              />
            </a>
            <a
              href={url}
              target="_blank"
              rel="noreferrer"
              className="site-card-url"
              style={{ display: "block" }}
            >
              {hostname}
            </a>
          </div>
        </div>

        <p className="site-card-blurb">{showBlurb ? rawBlurb : "\u00A0"}</p>

        <div className="site-card-footer-slot">
          {hasLiveStream ? (
            <button
              type="button"
              className="site-card-watch"
              onClick={() => setPipOpen(true)}
            >
              <MonitorPlay size={13} aria-hidden="true" />
              <span>Watch Live Browser</span>
            </button>
          ) : (
            <span className="finished-note">
              {status === "finished"
                ? "Live browser closed"
                : status === "scouting"
                ? "Launching live browser…"
                : "Site snapshot ready"}
            </span>
          )}
        </div>
      </div>

      {pipOpen && hasLiveStream && embedLiveViewUrl && (
        <div
          className="pip-backdrop"
          role="dialog"
          aria-modal="true"
          aria-label={`Live browser view of ${hostname}`}
          onClick={(e) => {
            if (e.target === e.currentTarget) setPipOpen(false);
          }}
        >
          <div className="pip-modal">
            <div className="pip-header">
              <span
                style={{
                  display: "inline-flex",
                  alignItems: "center",
                  gap: 8,
                  minWidth: 0,
                }}
              >
                <Globe
                  size={14}
                  style={{ color: "var(--emerald)", flexShrink: 0 }}
                  aria-hidden="true"
                />
                <span
                  style={{
                    overflow: "hidden",
                    textOverflow: "ellipsis",
                    whiteSpace: "nowrap",
                  }}
                >
                  Live Browser — {hostname}
                </span>
              </span>
              <div
                style={{
                  display: "inline-flex",
                  alignItems: "center",
                  gap: 8,
                  flexShrink: 0,
                }}
              >
                <a
                  href={embedLiveViewUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="btn-pill"
                  style={{ height: 32, padding: "0 12px", fontSize: 12 }}
                >
                  <span>Open in tab</span>
                  <ExternalLink size={12} aria-hidden="true" />
                </a>
                <button
                  type="button"
                  className="btn-icon"
                  onClick={() => setPipOpen(false)}
                  aria-label="Close live browser"
                >
                  <X size={16} aria-hidden="true" />
                </button>
              </div>
            </div>
            <div className="pip-frame">
              <iframe
                src={embedLiveViewUrl}
                title={`Live Browser — ${hostname}`}
                sandbox="allow-same-origin allow-scripts"
                allow="clipboard-read; clipboard-write"
              />
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
