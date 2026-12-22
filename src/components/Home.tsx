import { useMutation, useQuery } from "convex/react";
import {
  ArrowUpRight,
  Flame,
  Globe,
  Loader2,
  LogIn,
  LogOut,
  Mic,
  Search,
  ShieldCheck,
  Sparkles,
  Tv,
} from "lucide-react";
import { useRef, useState } from "react";
import { api } from "../../convex/_generated/api";
import { useOptionalAuth } from "../auth/AuthBridge";

const PRESET_TARGETS = [
  { label: "convex.dev", url: "https://www.convex.dev" },
  { label: "treg.to", url: "https://treg.to" },
  { label: "assemblyai.com", url: "https://www.assemblyai.com" },
];

function getOrCreateClientKey(): string {
  const storageKey = "hotseat_client_key";
  try {
    const existing = window.localStorage.getItem(storageKey);
    if (existing) return existing;
    const fresh = `hs_${Math.random().toString(36).slice(2, 12)}`;
    window.localStorage.setItem(storageKey, fresh);
    return fresh;
  } catch {
    return "hs_browser";
  }
}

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

interface HomeProps {
  onOpenArena: (slug: string) => void;
}

export function Home({ onOpenArena }: HomeProps) {
  const [urlInput, setUrlInput] = useState("");
  const [searchTerm, setSearchTerm] = useState("");
  const [launching, setLaunching] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);

  const auth = useOptionalAuth();
  const createArena = useMutation(api.arenas.createArena);
  const arenas = useQuery(api.arenas.listRecentArenas, {
    search: searchTerm.trim() || undefined,
    limit: 18,
  });

  const launchTarget = async (targetUrl: string) => {
    const clean = targetUrl.trim();
    if (!clean) {
      setError("Paste a startup URL or select one of the live targets below.");
      inputRef.current?.focus();
      return;
    }
    if (launching) return;
    setError(null);
    setLaunching(true);
    try {
      const res = await createArena({
        url: clean,
        clientKey: getOrCreateClientKey(),
      });
      onOpenArena(res.slug);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Could not launch arena session."
      );
      setLaunching(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    await launchTarget(urlInput);
  };

  const liveCount = arenas?.filter((a) => a.status === "live" || a.status === "scouting").length ?? 0;

  return (
    <div>
      <header className="studio-header">
        <div className="header-left">
          <div className="brand-mark">
            <span className="on-air-dot" aria-hidden="true" />
            <Flame size={17} color="#FF3B30" aria-hidden="true" />
            <span translate="no">HOTSEAT</span>
          </div>
          <span className="pill hide-mobile" style={{ padding: "2px 8px", fontSize: 10 }}>
            AI VC BROADCAST DESK
          </span>
        </div>

        <div className="header-actions">
          {arenas && (
            <span className="pill live" style={{ fontSize: 10 }}>
              {liveCount > 0 ? `${liveCount} LIVE` : `${arenas.length} ARENAS`}
            </span>
          )}
          {auth.configured &&
            (auth.isAuthenticated ? (
              <button
                type="button"
                className="btn"
                onClick={() => void auth.signOut()}
              >
                <ShieldCheck size={14} color="#10B981" aria-hidden="true" />
                <span className="hide-mobile">{auth.userEmail || "Signed In"}</span>
                <LogOut size={13} aria-hidden="true" />
              </button>
            ) : (
              <button
                type="button"
                className="btn"
                onClick={() => void auth.signIn()}
              >
                <LogIn size={14} aria-hidden="true" />
                <span>Sign In</span>
                <span className="hide-mobile">(WorkOS)</span>
              </button>
            ))}
        </div>
      </header>

      <main className="home-shell">
        <section className="hero-panel">
          <div className="hero-kicker">
            <Tv size={13} aria-hidden="true" />
            LIVE AI VC PITCH INTERROGATION · NO SIGN-UP REQUIRED
          </div>
          <h1 className="hero-title">
            Drop any startup URL. Step into the{" "}
            <span style={{ color: "var(--red)" }}>HOTSEAT</span>.
          </h1>
          <p className="hero-subtitle">
            An AI VC opens your live site on screen, pulls real Reddit &amp;
            competitor receipts, grills your weakest claim by voice, and catches
            contradictions across 3 live rounds in front of a multiplayer audience.
          </p>

          <form className="url-launch-form" onSubmit={handleSubmit}>
            <div className="url-input-wrap">
              <Globe size={17} color="#8B92A0" aria-hidden="true" />
              <input
                ref={inputRef}
                type="text"
                name="startupUrl"
                autoComplete="off"
                spellCheck={false}
                className="url-input"
                value={urlInput}
                onChange={(e) => {
                  setUrlInput(e.target.value);
                  if (error) setError(null);
                }}
                placeholder="https://your-startup.com…"
                aria-label="Startup URL"
                disabled={launching}
              />
            </div>
            <button
              type="submit"
              className="btn btn-primary"
              disabled={launching}
              style={{ padding: "0 22px", minHeight: 48 }}
            >
              {launching ? (
                <>
                  <Loader2 size={16} style={{ animation: "spin 1s linear infinite" }} aria-hidden="true" />
                  Launching…
                </>
              ) : (
                <>
                  <Flame size={16} aria-hidden="true" /> Enter Hotseat
                </>
              )}
            </button>
          </form>

          {error && (
            <div
              role="alert"
              aria-live="polite"
              className="mono"
              style={{ color: "#ff6961", fontSize: 12, marginTop: 10 }}
            >
              {error}
            </div>
          )}

          <div className="preset-row">
            <span className="mono" style={{ fontSize: 11, color: "var(--muted)" }}>
              ONE-CLICK LIVE TARGETS:
            </span>
            {PRESET_TARGETS.map((p) => (
              <button
                key={p.url}
                type="button"
                className="preset-chip"
                disabled={launching}
                onClick={() => {
                  setUrlInput(p.url);
                  void launchTarget(p.url);
                }}
              >
                <Sparkles size={12} color="#FF3B30" aria-hidden="true" />
                {p.label}
              </button>
            ))}
          </div>
        </section>

        <section className="pipeline-strip" aria-label="Broadcast pipeline">
          <div className="pipeline-node">
            <div className="pipeline-node-title">
              <span>01 // Anchor Browser</span>
              <Globe size={13} color="#10B981" aria-hidden="true" />
            </div>
            <div className="pipeline-node-desc">
              Opens your live URL in a stealth session and extracts hero claims &amp; metadata.
            </div>
          </div>
          <div className="pipeline-node">
            <div className="pipeline-node-title">
              <span>02 // Treg Receipts</span>
              <Search size={13} color="#F59E0B" aria-hidden="true" />
            </div>
            <div className="pipeline-node-desc">
              Pulls real Reddit criticism &amp; competitor SERPs with micro-USD cost tracking.
            </div>
          </div>
          <div className="pipeline-node">
            <div className="pipeline-node-title">
              <span>03 // AssemblyAI Voice</span>
              <Mic size={13} color="#FF3B30" aria-hidden="true" />
            </div>
            <div className="pipeline-node-desc">
              AI VC speaks via TTS-1.1; push-to-talk streams STT with auto socket-close guards.
            </div>
          </div>
          <div className="pipeline-node">
            <div className="pipeline-node-title">
              <span>04 // Supermemory</span>
              <ShieldCheck size={13} color="#10B981" aria-hidden="true" />
            </div>
            <div className="pipeline-node-desc">
              Indexes every round claim and flags contradictions in real time.
            </div>
          </div>
        </section>

        <section className="feed-section">
          <div className="feed-header">
            <h2 className="feed-title">
              <span className="on-air-dot" aria-hidden="true" />
              Live &amp; Recent Hotseat Arenas
            </h2>

            <div className="search-box">
              <Search size={13} color="#8B92A0" aria-hidden="true" />
              <input
                type="text"
                name="arenaSearch"
                autoComplete="off"
                spellCheck={false}
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                placeholder="Filter by domain…"
                aria-label="Filter arenas by domain"
              />
            </div>
          </div>

          {arenas === undefined ? (
            <div className="mono" style={{ fontSize: 12, color: "var(--muted)" }}>
              Subscribing to Convex live arena feed…
            </div>
          ) : arenas.length === 0 ? (
            <div
              className="receipt-item"
              style={{ padding: 24, textAlign: "center", color: "var(--muted)" }}
            >
              No matching arenas yet. Drop a URL above or pick a live target to start a broadcast.
            </div>
          ) : (
            <div className="arena-grid">
              {arenas.map((arena) => {
                const badgeClass =
                  arena.status === "finished" && arena.verdict
                    ? arena.verdict
                    : arena.status === "error"
                    ? "cooked"
                    : "live";
                const badgeLabel =
                  arena.status === "finished" && arena.verdict
                    ? arena.verdict.replace(/_/g, " ")
                    : arena.status === "scouting"
                    ? "SCOUTING"
                    : arena.status === "live"
                    ? `R${arena.currentRound}/3 LIVE`
                    : "ERROR";

                const href = `/arena/${arena.slug}`;

                return (
                  <article key={arena._id} className="arena-card">
                    <div>
                      <div className="arena-card-top">
                        <div>
                          <div className="arena-host" translate="no">
                            {arena.hostname}
                          </div>
                          <div
                            className="mono"
                            style={{ fontSize: 10, color: "var(--dim)", marginTop: 2 }}
                          >
                            /{arena.slug} · {arena.source.toUpperCase()}
                          </div>
                        </div>
                        <span className={`pill ${badgeClass}`} style={{ fontSize: 10 }}>
                          {badgeLabel}
                        </span>
                      </div>
                      <p className="arena-headline">{formatArenaSummary(arena)}</p>
                    </div>

                    <div className="arena-card-footer">
                      <span>
                        SCORE:{" "}
                        <strong style={{ color: "var(--ink)" }}>
                          {arena.score}/100
                        </strong>{" "}
                        · {arena.fundVotes}F/{arena.passVotes}P
                      </span>
                      <a
                        href={href}
                        className="btn"
                        style={{ padding: "5px 10px", fontSize: 11 }}
                        onClick={(e) => {
                          if (!e.metaKey && !e.ctrlKey && !e.shiftKey && !e.altKey) {
                            e.preventDefault();
                            onOpenArena(arena.slug);
                          }
                        }}
                      >
                        Spectate <ArrowUpRight size={12} aria-hidden="true" />
                      </a>
                    </div>
                  </article>
                );
              })}
            </div>
          )}
        </section>
      </main>
    </div>
  );
}
