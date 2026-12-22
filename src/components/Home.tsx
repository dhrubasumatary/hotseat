import * as Sentry from "@sentry/react";
import { useMutation, useQuery } from "convex/react";
import { Loader2, Search } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { api } from "../../convex/_generated/api";
import { useOptionalAuth } from "../auth/AuthBridge";
import { getOrCreateClientKey } from "../utils/clientKey";
import { warmAudioContext } from "../utils/soundFx";

const STALE_LIVE_MS = 30 * 60 * 1000;

function formatArenaSummary(arena: {
  hostname: string;
  pageHeadline?: string;
  sitePreview?: { title: string; description?: string };
}): string {
  const candidate = (
    arena.sitePreview?.description ||
    arena.pageHeadline ||
    arena.sitePreview?.title ||
    ""
  ).trim();
  if (!candidate || candidate.toLowerCase() === arena.hostname.toLowerCase()) {
    return arena.hostname;
  }
  return candidate;
}

function formatArenaVerdict(arena: {
  status: string;
  verdict?: "funded" | "on_the_fence" | "cooked";
}): { dotClass: string; label: string } {
  if (arena.status === "finished" && arena.verdict) {
    if (arena.verdict === "funded") return { dotClass: "funded", label: "Funded" };
    if (arena.verdict === "on_the_fence") return { dotClass: "on_the_fence", label: "On the Fence" };
    return { dotClass: "cooked", label: "Cooked" };
  }
  if (arena.status === "error") {
    return { dotClass: "error", label: "Error" };
  }
  return { dotClass: "live", label: "Live" };
}

interface HomeProps {
  onOpenArena: (slug: string) => void;
}

export function Home({ onOpenArena }: HomeProps) {
  const [urlInput, setUrlInput] = useState("");
  const [searchTerm, setSearchTerm] = useState("");
  const [galleryTab, setGalleryTab] = useState<"all" | "mine">("all");
  const [showAllArenas, setShowAllArenas] = useState(false);
  const [launching, setLaunching] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);

  const auth = useOptionalAuth();
  const createArena = useMutation(api.arenas.createArena);
  const arenas = useQuery(api.arenas.listRecentArenas, {
    search: searchTerm.trim() || undefined,
    limit: 40,
  });
  const myArenas = useQuery(
    api.arenas.listMyArenas,
    auth.isAuthenticated ? { limit: 30 } : "skip"
  );

  useEffect(() => {
    if (!auth.isAuthenticated && galleryTab === "mine") {
      setGalleryTab("all");
    }
  }, [auth.isAuthenticated, galleryTab]);

  useEffect(() => {
    document.title = "HOTSEAT — Defend your startup in three questions";
  }, []);

  const curatedResult = useMemo(() => {
    if (galleryTab === "mine") {
      const q = searchTerm.trim().toLowerCase();
      const filtered = myArenas
        ? q
          ? myArenas.filter((a) => a.hostname.toLowerCase().includes(q))
          : myArenas
        : undefined;
      return { list: filtered, hiddenCount: 0 };
    }
    if (!arenas) return { list: undefined, hiddenCount: 0 };
    if (showAllArenas || searchTerm.trim()) {
      return { list: arenas, hiddenCount: 0 };
    }
    const now = Date.now();
    const seenHosts = new Set<string>();
    const curated: typeof arenas = [];
    let hidden = 0;

    for (const arena of arenas) {
      const isAbandonedLive =
        (arena.status === "live" || arena.status === "scouting") &&
        now - arena.createdAt > STALE_LIVE_MS;
      const hostKey = arena.hostname.toLowerCase();
      if (isAbandonedLive || seenHosts.has(hostKey)) {
        hidden += 1;
        continue;
      }
      seenHosts.add(hostKey);
      curated.push(arena);
    }

    return { list: curated, hiddenCount: hidden };
  }, [arenas, myArenas, galleryTab, showAllArenas, searchTerm]);

  const launchTarget = async (targetUrl: string) => {
    const clean = targetUrl.trim();
    if (!clean) {
      setError("Paste a startup URL to begin.");
      inputRef.current?.focus();
      return;
    }
    if (launching) return;

    warmAudioContext();
    setError(null);
    setLaunching(true);
    try {
      const res = await createArena({
        url: clean,
        clientKey: getOrCreateClientKey(),
      });
      onOpenArena(res.slug);
    } catch (err) {
      Sentry.captureException(err);
      setError(
        err instanceof Error ? err.message : "Could not start session."
      );
      setLaunching(false);
    }
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    void launchTarget(urlInput);
  };

  return (
    <div>
      <header className="topbar">
        <div className="topbar-left">
          <a href="/" className="topbar-brand" translate="no">
            HOTSEAT
          </a>
        </div>

        <div className="topbar-right">
          {auth.configured &&
            (auth.isAuthenticated ? (
              <>
                {auth.userEmail && (
                  <span
                    className="hide-mobile"
                    style={{ fontSize: 13, color: "var(--ink-muted)" }}
                  >
                    {auth.userEmail}
                  </span>
                )}
                <button
                  type="button"
                  className="topbar-signin"
                  onClick={() => void auth.signOut()}
                >
                  Sign Out
                </button>
              </>
            ) : (
              <button
                type="button"
                className="topbar-signin"
                onClick={() => void auth.signIn()}
              >
                Sign In
              </button>
            ))}
        </div>
      </header>

      <main className="home-main">
        <section className="hero-stage">
          <h1 className="hero-headline">
            Defend your startup in three questions.
          </h1>
          <p className="hero-subhead">
            Paste a URL. We read the site and public sources, then question you by voice.
          </p>

          <form className="command-bar" onSubmit={handleSubmit}>
            <input
              ref={inputRef}
              type="text"
              name="startupUrl"
              autoComplete="off"
              spellCheck={false}
              className="command-input"
              value={urlInput}
              onChange={(e) => {
                setUrlInput(e.target.value);
                if (error) setError(null);
              }}
              placeholder="your-startup.com"
              aria-label="Startup URL"
              disabled={launching}
            />
            <button
              type="submit"
              className="command-submit"
              disabled={launching}
            >
              {launching ? (
                <>
                  <Loader2 size={14} className="spin" aria-hidden="true" />
                  <span>Starting</span>
                </>
              ) : (
                <span>Start</span>
              )}
            </button>
          </form>

          <div className="home-error-slot">
            {error && (
              <p role="alert" aria-live="polite" className="home-error">
                {error}
              </p>
            )}
          </div>

          <p className="preset-links">
            <span>or try </span>
            <button
              type="button"
              className="preset-link"
              disabled={launching}
              onClick={() => {
                setUrlInput("https://www.convex.dev");
                void launchTarget("https://www.convex.dev");
              }}
            >
              convex.dev
            </button>
          </p>
        </section>

        <section className="gallery-section" aria-label="Recent runs">
          <div className="gallery-head">
            <div className="gallery-head-left">
              <div style={{ display: "flex", alignItems: "center", gap: 14, flexWrap: "wrap" }}>
                <h2 className="gallery-title">
                  {galleryTab === "mine" ? "My Runs" : "Recent runs"}
                </h2>
                {auth.isAuthenticated && (
                  <div className="gallery-tabs" role="tablist" aria-label="Runs view">
                    <button
                      type="button"
                      role="tab"
                      aria-selected={galleryTab === "all"}
                      className={`gallery-tab ${galleryTab === "all" ? "active" : ""}`}
                      onClick={() => setGalleryTab("all")}
                    >
                      All
                    </button>
                    <button
                      type="button"
                      role="tab"
                      aria-selected={galleryTab === "mine"}
                      className={`gallery-tab ${galleryTab === "mine" ? "active" : ""}`}
                      onClick={() => setGalleryTab("mine")}
                    >
                      My Runs
                    </button>
                  </div>
                )}
              </div>
            </div>

            <div className="gallery-search-wrap">
              {galleryTab === "all" &&
                (curatedResult.hiddenCount > 0 || showAllArenas) &&
                !searchTerm.trim() && (
                  <button
                    type="button"
                    className="gallery-toggle-btn"
                    onClick={() => setShowAllArenas((v) => !v)}
                  >
                    {showAllArenas
                      ? "Show curated"
                      : `Show all (+${curatedResult.hiddenCount})`}
                  </button>
                )}
              <div className="gallery-search">
                <Search size={14} aria-hidden="true" />
                <input
                  type="text"
                  name="arenaSearch"
                  autoComplete="off"
                  spellCheck={false}
                  value={searchTerm}
                  onChange={(e) => setSearchTerm(e.target.value)}
                  placeholder="Filter by domain"
                  aria-label="Filter runs by domain"
                />
              </div>
            </div>
          </div>

          {curatedResult.list === undefined ? (
            <div className="gallery-grid" aria-busy="true" aria-label="Loading runs">
              {Array.from({ length: 6 }).map((_, idx) => (
                <div key={idx} className="gallery-tile skeleton shimmer" aria-hidden="true">
                  <div className="skeleton-line short" />
                  <div className="skeleton-line long" />
                  <div className="skeleton-line mid" />
                </div>
              ))}
            </div>
          ) : curatedResult.list.length === 0 ? (
            <div className="gallery-state">
              {galleryTab === "mine"
                ? "No saved runs yet."
                : "No matching runs yet."}
            </div>
          ) : (
            <div className="gallery-grid">
              {curatedResult.list.map((arena) => {
                const { dotClass, label } = formatArenaVerdict(arena);
                const href = `/arena/${arena.slug}`;

                return (
                  <a
                    key={arena._id}
                    href={href}
                    className="gallery-tile"
                    onClick={(e) => {
                      if (!e.metaKey && !e.ctrlKey && !e.shiftKey && !e.altKey) {
                        e.preventDefault();
                        onOpenArena(arena.slug);
                      }
                    }}
                  >
                    <div className="gallery-tile-head">
                      <span className="gallery-tile-domain" translate="no">
                        {arena.hostname}
                      </span>
                      <span className="gallery-tile-score">
                        {arena.score}
                        <span className="gallery-tile-denom">/100</span>
                      </span>
                    </div>

                    <p className="gallery-tile-summary">
                      {formatArenaSummary(arena)}
                    </p>

                    <div className="gallery-tile-meta">
                      <span
                        className={`verdict-dot ${dotClass}`}
                        aria-hidden="true"
                      />
                      <span>{label}</span>
                      {(arena.playerName ?? arena.ownerName) && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span style={{ color: "var(--ink-secondary)" }}>
                            {arena.playerName ?? arena.ownerName}
                          </span>
                        </>
                      )}
                    </div>
                  </a>
                );
              })}
            </div>
          )}
        </section>
      </main>
    </div>
  );
}
