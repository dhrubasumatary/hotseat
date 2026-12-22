import * as Sentry from "@sentry/react";
import { useMutation, useQuery } from "convex/react";
import { ArrowRight, Loader2, Play, Search, Square } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { api } from "../../convex/_generated/api";
import { useOptionalAuth } from "../auth/AuthBridge";
import { getOrCreateClientKey } from "../utils/clientKey";
import { PERSONA_LIST, getPersona, type PersonaId } from "../utils/personas";
import { warmAudioContext } from "../utils/soundFx";
import { PersonaAvatar } from "./PersonaAvatar";

const PRESET_TARGETS = [
  { label: "convex.dev", url: "https://www.convex.dev" },
  { label: "treg.to", url: "https://treg.to" },
  { label: "assemblyai.com", url: "https://www.assemblyai.com" },
];

const STALE_LIVE_MS = 30 * 60 * 1000;

function formatArenaSummary(arena: {
  url: string;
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
    return `Live pitch interrogation for ${arena.hostname}`;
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
  const [persona, setPersona] = useState<PersonaId>("vc");
  const [galleryTab, setGalleryTab] = useState<"all" | "mine">("all");
  const [showAllArenas, setShowAllArenas] = useState(false);
  const [roastPlaying, setRoastPlaying] = useState(false);
  const [launching, setLaunching] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const roastAudioRef = useRef<HTMLAudioElement | null>(null);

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
  const featuredRoast = useQuery(api.arenas.getFeaturedRoast);

  const activePersonaCfg = getPersona(persona);
  const activePersonaHint = activePersonaCfg.hint;

  useEffect(() => {
    if (!auth.isAuthenticated && galleryTab === "mine") {
      setGalleryTab("all");
    }
  }, [auth.isAuthenticated, galleryTab]);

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

  useEffect(() => {
    document.title = "HOTSEAT — Your landing page is about to get roasted live.";
  }, []);

  useEffect(() => {
    return () => {
      if (roastAudioRef.current) {
        roastAudioRef.current.pause();
      }
    };
  }, []);

  const toggleFeaturedRoast = () => {
    const audio = roastAudioRef.current;
    if (!audio || !featuredRoast?.vcAudioUrl) return;
    if (!audio.paused) {
      audio.pause();
      audio.currentTime = 0;
      setRoastPlaying(false);
      return;
    }
    if (audio.getAttribute("src") !== featuredRoast.vcAudioUrl) {
      audio.setAttribute("src", featuredRoast.vcAudioUrl);
    }
    audio
      .play()
      .then(() => setRoastPlaying(true))
      .catch(() => setRoastPlaying(false));
  };

  const launchTarget = async (targetUrl: string) => {
    const clean = targetUrl.trim();
    if (!clean) {
      setError("Drop a startup URL or pick one below.");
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
        persona,
      });
      onOpenArena(res.slug);
    } catch (err) {
      Sentry.captureException(err);
      setError(
        err instanceof Error ? err.message : "Could not launch arena session."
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
            Your landing page is about to get roasted live.
          </h1>
          <p className="hero-subhead">
            Paste any site — yours or a famous one. 3 savage voice rounds. Hit 70+ to get Funded.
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
              placeholder="stripe.com or your-startup.com"
              aria-label="Website URL to pitch"
              disabled={launching}
            />
            <button
              type="submit"
              className="command-submit"
              disabled={launching}
            >
              {launching ? (
                <>
                  <Loader2 size={15} className="spin" aria-hidden="true" />
                  <span>Starting</span>
                </>
              ) : (
                <>
                  <span className="hide-mobile">Step into the Hotseat</span>
                  <span className="hide-desktop">Pitch</span>
                  <ArrowRight size={15} aria-hidden="true" />
                </>
              )}
            </button>
          </form>

          <div
            className="persona-row"
            role="radiogroup"
            aria-label="Choose interviewer persona"
          >
            {PERSONA_LIST.map((opt) => {
              const selected = persona === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  role="radio"
                  aria-checked={selected}
                  className={`persona-chip persona-char-chip ${selected ? "active" : ""}`}
                  style={selected ? { borderColor: opt.accent } : undefined}
                  onClick={() => setPersona(opt.id)}
                >
                  <PersonaAvatar
                    persona={opt.id}
                    size={32}
                    reaction={selected ? "speaking" : "idle"}
                  />
                  <span className="persona-chip-text">
                    <span className="persona-chip-name">{opt.name}</span>
                    <span className="persona-chip-role">{opt.shortRole}</span>
                  </span>
                </button>
              );
            })}
          </div>
          <p className="persona-hint-caption" aria-live="polite">
            {activePersonaHint}
          </p>

          <div className="home-error-slot">
            {error && (
              <p role="alert" aria-live="polite" className="home-error">
                {error}
              </p>
            )}
          </div>

          <div className="preset-links">
            <span>Try a demo:</span>
            {PRESET_TARGETS.map((preset, idx) => (
              <span
                key={preset.url}
                style={{ display: "inline-flex", alignItems: "center", gap: 6 }}
              >
                {idx > 0 && (
                  <span className="preset-sep" aria-hidden="true">
                    ·
                  </span>
                )}
                <button
                  type="button"
                  className="preset-link"
                  title="Starts a live 3-round pitch immediately"
                  disabled={launching}
                  onClick={() => {
                    setUrlInput(preset.url);
                    void launchTarget(preset.url);
                  }}
                >
                  {preset.label}
                </button>
              </span>
            ))}
          </div>

          <div className="featured-roast-slot">
            {featuredRoast === undefined ? (
              <div className="featured-roast-skeleton shimmer" aria-hidden="true" />
            ) : featuredRoast ? (
              <div className="featured-roast-bar">
                <audio
                  ref={roastAudioRef}
                  onEnded={() => setRoastPlaying(false)}
                  onPause={() => setRoastPlaying(false)}
                  style={{ display: "none" }}
                />
                <button
                  type="button"
                  className={`featured-roast-play ${roastPlaying ? "playing" : ""}`}
                  onClick={toggleFeaturedRoast}
                >
                  {roastPlaying ? (
                    <>
                      <Square size={11} aria-hidden="true" />
                      <span>Stop</span>
                    </>
                  ) : (
                    <>
                      <span className="roast-mini-bars" aria-hidden="true">
                        <i />
                        <i />
                        <i />
                      </span>
                      <Play size={11} aria-hidden="true" />
                      <span>PLAY ROAST</span>
                    </>
                  )}
                </button>
                <a
                  href={`/arena/${featuredRoast.slug}`}
                  className="featured-roast-link"
                  onClick={(e) => {
                    if (!e.metaKey && !e.ctrlKey && !e.shiftKey && !e.altKey) {
                      e.preventDefault();
                      onOpenArena(featuredRoast.slug);
                    }
                  }}
                >
                  <span className="featured-roast-host" translate="no">
                    {featuredRoast.hostname}
                  </span>
                  <span className="featured-roast-sep" aria-hidden="true">
                    ·
                  </span>
                  <span className="featured-roast-quote">
                    “{featuredRoast.vcQuestion}”
                  </span>
                </a>
              </div>
            ) : null}
          </div>
        </section>

        <section className="gallery-section" aria-label="Recent pitches">
          <div className="gallery-head">
            <div className="gallery-head-left">
              <div style={{ display: "flex", alignItems: "center", gap: 14, flexWrap: "wrap" }}>
                <h2 className="gallery-title">
                  {galleryTab === "mine" ? "My Runs" : "Recent pitches"}
                </h2>
                {auth.isAuthenticated && (
                  <div className="gallery-tabs" role="tablist" aria-label="Pitch list view">
                    <button
                      type="button"
                      role="tab"
                      aria-selected={galleryTab === "all"}
                      className={`gallery-tab ${galleryTab === "all" ? "active" : ""}`}
                      onClick={() => setGalleryTab("all")}
                    >
                      All Pitches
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
              <span className="gallery-legend">
                70+ Funded · 45–69 On the Fence · &lt;45 Cooked
              </span>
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
                  aria-label="Filter pitches by domain"
                />
              </div>
            </div>
          </div>

          {curatedResult.list === undefined ? (
            <div className="gallery-grid" aria-busy="true" aria-label="Loading pitches">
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
                ? "No saved runs yet — finish a pitch and stamp your name to keep it here."
                : "No matching pitches yet. Drop a startup URL above to start one."}
            </div>
          ) : (
            <div className="gallery-grid">
              {curatedResult.list.map((arena) => {
                const { dotClass, label } = formatArenaVerdict(arena);
                const href = `/arena/${arena.slug}`;
                const cardTint =
                  arena.status === "finished" && arena.verdict === "funded"
                    ? " funded"
                    : arena.status === "finished" && arena.verdict === "cooked"
                    ? " cooked"
                    : "";

                return (
                  <a
                    key={arena._id}
                    href={href}
                    className={`gallery-tile${cardTint}`}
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
                      <span aria-hidden="true">·</span>
                      <span>
                        {arena.fundVotes} Fund · {arena.passVotes} Pass
                      </span>
                      {(arena.playerName ?? arena.ownerName) && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span style={{ color: "var(--ink-secondary)" }}>
                            Pitched by {arena.playerName ?? arena.ownerName} ✓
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
