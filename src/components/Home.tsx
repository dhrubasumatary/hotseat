import * as Sentry from "@sentry/react";
import { useMutation, useQuery } from "convex/react";
import { ArrowRight, Loader2, Search } from "lucide-react";
import { useEffect, useRef, useState } from "react";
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

function unlockAudioContext(): void {
  try {
    const w = window as Window & { webkitAudioContext?: typeof AudioContext };
    const Ctx = window.AudioContext || w.webkitAudioContext;
    if (!Ctx) return;
    const ac = new Ctx();
    void ac.resume().catch(() => {});
    window.setTimeout(() => void ac.close().catch(() => {}), 500);
  } catch {
    // Ignore browsers blocking AudioContext initialization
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
  const [launching, setLaunching] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);

  const auth = useOptionalAuth();
  const createArena = useMutation(api.arenas.createArena);
  const arenas = useQuery(api.arenas.listRecentArenas, {
    search: searchTerm.trim() || undefined,
    limit: 18,
  });

  useEffect(() => {
    document.title = "HOTSEAT — Pitch an AI VC. Live.";
  }, []);

  const launchTarget = async (targetUrl: string) => {
    const clean = targetUrl.trim();
    if (!clean) {
      setError("Drop a startup URL or pick one below.");
      inputRef.current?.focus();
      return;
    }
    if (launching) return;

    unlockAudioContext();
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
          <h1 className="hero-headline">Pitch an AI VC. Live.</h1>
          <p className="hero-subhead">
            Drop your startup URL. It reads your site, pulls receipts, and grills you.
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
                  <Loader2 size={15} className="spin" aria-hidden="true" />
                  <span>Starting</span>
                </>
              ) : (
                <>
                  <span>Enter</span>
                  <ArrowRight size={15} aria-hidden="true" />
                </>
              )}
            </button>
          </form>

          {error && (
            <p role="alert" aria-live="polite" className="home-error">
              {error}
            </p>
          )}

          <div className="preset-links">
            <span>Try:</span>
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
        </section>

        <section className="gallery-section" aria-label="Recent arenas">
          <div className="gallery-head">
            <h2 className="gallery-title">Recent arenas</h2>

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
                aria-label="Filter arenas by domain"
              />
            </div>
          </div>

          {arenas === undefined ? (
            <div className="gallery-state">Loading arenas…</div>
          ) : arenas.length === 0 ? (
            <div className="gallery-state">
              No matching arenas yet. Drop a startup URL above to start one.
            </div>
          ) : (
            <div className="gallery-grid">
              {arenas.map((arena) => {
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
                      <span className="gallery-tile-score">{arena.score}</span>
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
