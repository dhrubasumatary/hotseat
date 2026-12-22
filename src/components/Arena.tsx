import * as Sentry from "@sentry/react";
import { useAction, useConvexAuth, useMutation, useQuery } from "convex/react";
import {
  Activity,
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  Award,
  Check,
  Download,
  Loader2,
  MoreHorizontal,
  RotateCcw,
  Share2,
  ShieldCheck,
  ThumbsDown,
  ThumbsUp,
  X,
} from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { api } from "../../convex/_generated/api";
import { useOptionalAuth } from "../auth/AuthBridge";
import { getOrCreateClientKey } from "../utils/clientKey";
import { playOnAirGong, playVerdict } from "../utils/soundFx";
import { InspectorDrawer } from "./InspectorDrawer";
import { LiveBrowserPane } from "./LiveBrowserPane";
import { ReceiptsPanel } from "./ReceiptsPanel";
import { ScoreCardModal, exportVerdictPng } from "./ScoreCardModal";
import { VoiceDesk } from "./VoiceDesk";

interface ArenaProps {
  slug: string;
  onNavigateHome: () => void;
  onOpenArena: (slug: string) => void;
}

interface ClaimBanner {
  text: string;
  tone: "success" | "error";
}

function toEmbedViewerUrl(rawUrl?: string): string | undefined {
  if (!rawUrl) return undefined;
  try {
    const parsed = new URL(rawUrl);
    parsed.searchParams.set("viewer", "3");
    parsed.searchParams.set("theme", "dark");
    parsed.searchParams.set("bgColor", "#09090B");
    parsed.searchParams.set("brand", "0");
    return parsed.toString();
  } catch {
    return rawUrl;
  }
}

export function Arena({ slug, onNavigateHome, onOpenArena }: ArenaProps) {
  const data = useQuery(api.arenas.getArenaBySlug, { slug });
  const castVote = useMutation(api.arenas.castVote);
  const createArena = useMutation(api.arenas.createArena);
  const claimMyRun = useAction(api.arenas.claimMyRun);
  const auth = useOptionalAuth();
  const { isAuthenticated: convexAuthenticated } = useConvexAuth();

  const [myVote, setMyVote] = useState<"fund" | "pass" | null>(null);
  const [copied, setCopied] = useState(false);
  const [showModal, setShowModal] = useState(false);
  const [inspectorOpen, setInspectorOpen] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [mobileTab, setMobileTab] = useState<"stage" | "evidence" | "site">("stage");
  const [scoreDeltaFlash, setScoreDeltaFlash] = useState<{
    key: number;
    delta: number;
  } | null>(null);
  const [claimMessage, setClaimMessage] = useState<ClaimBanner | null>(null);
  const [retrying, setRetrying] = useState(false);
  const [muted, setMuted] = useState(false);

  const prevScoreRef = useRef<number | null>(null);
  const prevStatusRef = useRef<string | null>(null);
  const mutedRef = useRef(muted);
  const autoClaimStartedRef = useRef(false);
  const menuRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    mutedRef.current = muted;
  }, [muted]);

  const arena = data?.arena;
  const rounds = data?.rounds ?? [];
  const receipts = data?.receipts ?? [];
  const events = data?.events ?? [];
  const challengedRun = data?.challengedRun ?? null;

  useEffect(() => {
    prevScoreRef.current = null;
    prevStatusRef.current = null;
    autoClaimStartedRef.current = false;
    setMyVote(null);
    setShowModal(false);
    setInspectorOpen(false);
    setMenuOpen(false);
    setMobileTab("stage");
    setClaimMessage(null);
    setScoreDeltaFlash(null);
  }, [slug]);

  useEffect(() => {
    if (!arena) return;
    document.title = `HOTSEAT — ${arena.hostname}`;
    return () => {
      document.title = "HOTSEAT — Defend your startup in three questions";
    };
  }, [arena?.hostname]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (!menuOpen) return;
    const onMouseDown = (ev: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(ev.target as Node)) {
        setMenuOpen(false);
      }
    };
    const onKeyDown = (ev: KeyboardEvent) => {
      if (ev.key === "Escape") setMenuOpen(false);
    };
    document.addEventListener("mousedown", onMouseDown);
    window.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("mousedown", onMouseDown);
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [menuOpen]);

  useEffect(() => {
    if (!arena) return;
    if (prevScoreRef.current !== null && prevScoreRef.current !== arena.score) {
      const delta = arena.score - prevScoreRef.current;
      prevScoreRef.current = arena.score;
      setScoreDeltaFlash({ key: Date.now(), delta });
      const t = window.setTimeout(() => setScoreDeltaFlash(null), 1600);
      return () => window.clearTimeout(t);
    }
    prevScoreRef.current = arena.score;
  }, [arena?.score]); // eslint-disable-line react-hooks/exhaustive-deps

  // Quiet studio sound cues only: soft chime on Round 1, quiet chord on Round 3 finish
  useEffect(() => {
    if (!arena) return;
    if (prevStatusRef.current === null) {
      prevStatusRef.current = arena.status;
      return;
    }
    if (prevStatusRef.current === "scouting" && arena.status === "live") {
      playOnAirGong(mutedRef.current);
    } else if (
      prevStatusRef.current === "live" &&
      arena.status === "finished" &&
      arena.verdict
    ) {
      playVerdict(arena.verdict, mutedRef.current);
    }
    prevStatusRef.current = arena.status;
  }, [arena?.status, arena?.verdict]); // eslint-disable-line react-hooks/exhaustive-deps

  const handleCopyLink = async () => {
    try {
      await navigator.clipboard.writeText(`${window.location.origin}/arena/${slug}`);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      // Ignore clipboard failures
    }
  };

  const myClientKey = useMemo(() => getOrCreateClientKey(), []);
  const arenaHostKey = arena?.hostClientKey;
  const resolvedPlayerId = arena?.playerUserId ?? arena?.ownerId;
  const resolvedPlayerName = arena?.playerName ?? arena?.ownerName;
  const keyMatchesHost = Boolean(
    arenaHostKey && myClientKey && arenaHostKey === myClientKey
  );
  const isPlayer = arena
    ? resolvedPlayerId
      ? Boolean(auth.userId && auth.userId === resolvedPlayerId) || keyMatchesHost
      : arenaHostKey
      ? keyMatchesHost
      : true
    : true;
  const isSpectator = !isPlayer;

  const handleCastVote = async (choice: "fund" | "pass") => {
    if (!isSpectator || myVote === choice) return;
    const prevVote = myVote;
    setMyVote(choice);
    try {
      await castVote({ slug, choice, clientKey: myClientKey });
    } catch (err) {
      setMyVote(prevVote);
      Sentry.captureException(err);
      setClaimMessage({
        text: err instanceof Error ? err.message : "Could not record your vote.",
        tone: "error",
      });
    }
  };

  const handleStartNewRun = async (opts?: { challengeSlug?: string }) => {
    if (!arena || retrying) return;
    setRetrying(true);
    try {
      const res = await createArena({
        url: arena.url,
        clientKey: myClientKey,
        ...(opts?.challengeSlug ? { challengedArenaSlug: opts.challengeSlug } : {}),
      });
      onOpenArena(res.slug);
    } catch (err) {
      Sentry.captureException(err);
      setClaimMessage({
        text: err instanceof Error ? err.message : "Could not launch a new run.",
        tone: "error",
      });
      setRetrying(false);
    }
  };

  const handleStampProfile = async (fromModal = false) => {
    setMenuOpen(false);
    setClaimMessage(null);
    if (!auth.configured) {
      setClaimMessage({
        text: "Profile sign-in is not configured yet.",
        tone: "error",
      });
      return;
    }
    if (!auth.isAuthenticated) {
      await auth.signIn(`/arena/${slug}?${fromModal ? "stamp=1" : "claim=1"}`);
      return;
    }
    try {
      const res = await claimMyRun({
        slug,
        hostClientKey: myClientKey,
      });
      setClaimMessage({
        text: `Saved run as ${res.playerName}`,
        tone: "success",
      });
    } catch (err) {
      Sentry.captureException(err);
      setClaimMessage({
        text: err instanceof Error ? err.message : "Could not save run to profile.",
        tone: "error",
      });
    }
  };

  useEffect(() => {
    if (!arena) return;
    const params = new URLSearchParams(window.location.search);
    const mode =
      params.get("stamp") === "1"
        ? "stamp"
        : params.get("claim") === "1"
        ? "claim"
        : null;
    if (!mode) return;

    if (resolvedPlayerId) {
      window.history.replaceState({}, "", window.location.pathname);
      if (mode === "stamp" && arena.status === "finished") {
        setShowModal(true);
      }
      return;
    }
    if (autoClaimStartedRef.current || !convexAuthenticated) return;

    autoClaimStartedRef.current = true;
    claimMyRun({ slug, hostClientKey: myClientKey })
      .then((res) => {
        setClaimMessage({
          text: `Saved run as ${res.playerName}`,
          tone: "success",
        });
        if (mode === "stamp" && arena.status === "finished") {
          setShowModal(true);
        }
      })
      .catch((err) => {
        Sentry.captureException(err);
        setClaimMessage({
          text: err instanceof Error ? err.message : "Could not save run to profile.",
          tone: "error",
        });
      })
      .finally(() => {
        window.history.replaceState({}, "", window.location.pathname);
      });
  }, [convexAuthenticated, arena, resolvedPlayerId, slug, myClientKey, claimMyRun]);

  if (data === undefined) {
    return (
      <div className="arena-shell">
        <header className="topbar arena-bar">
          <div className="topbar-left">
            <a
              href="/"
              className="topbar-back"
              aria-label="Back to home"
              onClick={(e) => {
                if (!e.metaKey && !e.ctrlKey && !e.shiftKey && !e.altKey) {
                  e.preventDefault();
                  onNavigateHome();
                }
              }}
            >
              <ArrowLeft size={16} aria-hidden="true" />
            </a>
            <span className="topbar-host">HOTSEAT</span>
          </div>
          <div className="topbar-center">
            <div className="step-tracker" aria-label="Loading">
              {[1, 2, 3].map((n) => (
                <span key={n} className="step-chip">
                  {n}
                </span>
              ))}
            </div>
          </div>
          <div className="topbar-right" />
        </header>
        <main className="scouting-stage" aria-busy="true">
          <h1 className="scouting-title">Reading {slug}</h1>
          <div className="scout-media-slot shimmer">
            <div className="scout-skeleton-layer">
              <Loader2 size={18} className="spin" aria-hidden="true" />
            </div>
          </div>
          <div className="scouting-steps">
            <div className="scouting-step active">Site read</div>
            <div className="scouting-step">Sources checked</div>
            <div className="scouting-step">Question ready</div>
          </div>
        </main>
      </div>
    );
  }

  if (data === null || !arena) {
    return (
      <div className="arena-shell">
        <header className="topbar arena-bar">
          <div className="topbar-left">
            <a
              href="/"
              className="topbar-back"
              aria-label="Back to home"
              onClick={(e) => {
                if (!e.metaKey && !e.ctrlKey && !e.shiftKey && !e.altKey) {
                  e.preventDefault();
                  onNavigateHome();
                }
              }}
            >
              <ArrowLeft size={16} aria-hidden="true" />
            </a>
            <span className="topbar-host">HOTSEAT</span>
          </div>
        </header>
        <main className="error-stage">
          <h2 className="display">Session not found</h2>
          <p style={{ color: "var(--muted)" }}>
            Check the link or start a new session.
          </p>
          <button type="button" className="btn-pill" onClick={onNavigateHome}>
            <ArrowLeft size={14} aria-hidden="true" />
            <span>Back</span>
          </button>
        </main>
      </div>
    );
  }

  const scoreTrajectory = [50];
  let running = 50;
  for (const r of rounds) {
    if (typeof r.scoreDelta === "number") {
      running = Math.max(0, Math.min(100, running + r.scoreDelta));
      scoreTrajectory.push(running);
    }
  }

  const contradictionCount = rounds.filter((r) => Boolean(r.contradictionFlag)).length;
  const sharpestQuote = [...rounds]
    .filter((r) => r.judgeNote)
    .sort((a, b) => Math.abs(b.scoreDelta ?? 0) - Math.abs(a.scoreDelta ?? 0))[0]
    ?.judgeNote;

  const hasSiteStepDone = Boolean(arena.sitePreview);
  const hasMarketStepDone = events.some(
    (e) =>
      e.partner === "treg" &&
      (e.message.includes("returned") ||
        e.message.includes("found") ||
        e.message.includes("error"))
  );

  const resolvedVerdict = arena.verdict || "cooked";
  const verdictLabel = resolvedVerdict.replace(/_/g, " ").toUpperCase();
  const scoutingEmbedUrl = toEmbedViewerUrl(arena.liveViewUrl);

  return (
    <div className="arena-shell">
      <header className="topbar arena-bar">
        <div className="topbar-left">
          <a
            href="/"
            className="topbar-back"
            aria-label="Back to home"
            onClick={(e) => {
              if (!e.metaKey && !e.ctrlKey && !e.shiftKey && !e.altKey) {
                e.preventDefault();
                onNavigateHome();
              }
            }}
          >
            <ArrowLeft size={16} aria-hidden="true" />
          </a>
          <span className="topbar-host" translate="no">
            {arena.hostname}
          </span>
        </div>

        <div className="topbar-center">
          <div
            className="step-tracker"
            aria-label={
              arena.status === "finished"
                ? "All 3 rounds complete"
                : arena.status === "scouting"
                ? "Reading site"
                : `Round ${Math.min(3, Math.max(1, arena.currentRound))} of 3`
            }
          >
            {[1, 2, 3].map((rNum) => {
              const r = rounds.find((x) => x.roundNumber === rNum);
              const done =
                Boolean(r?.judgeNote) || (arena.status === "finished" && Boolean(r));
              const active =
                arena.status === "live" && arena.currentRound === rNum && !done;
              return (
                <span
                  key={rNum}
                  className={`step-chip${done ? " done" : active ? " active" : ""}`}
                >
                  {done ? <Check size={11} aria-hidden="true" /> : rNum}
                </span>
              );
            })}
          </div>
        </div>

        <div className="topbar-right">
          <div
            className="score-readout"
            aria-live="polite"
            aria-label={`Score ${arena.score} out of 100`}
          >
            <span className="tabular">{arena.score}/100</span>
            {scoreDeltaFlash && (
              <span
                key={scoreDeltaFlash.key}
                className={`score-delta-flash ${
                  scoreDeltaFlash.delta >= 0 ? "pos" : "neg"
                }`}
              >
                {scoreDeltaFlash.delta >= 0
                  ? `+${scoreDeltaFlash.delta}`
                  : scoreDeltaFlash.delta}
              </span>
            )}
          </div>

          <button
            type="button"
            className="btn-pill btn-share"
            onClick={handleCopyLink}
            aria-label={copied ? "Link copied" : "Copy share link"}
            title={copied ? "Copied" : "Share"}
          >
            {copied ? (
              <Check size={14} aria-hidden="true" />
            ) : (
              <Share2 size={14} aria-hidden="true" />
            )}
            <span className="hide-mobile">{copied ? "Copied" : "Share"}</span>
          </button>

          <div className="overflow-menu" ref={menuRef}>
            <button
              type="button"
              className="overflow-trigger"
              aria-haspopup="menu"
              aria-expanded={menuOpen}
              aria-label="More options"
              onClick={() => setMenuOpen((prev) => !prev)}
            >
              <MoreHorizontal size={16} aria-hidden="true" />
            </button>

            {menuOpen && (
              <div className="overflow-popover" role="menu">
                {resolvedPlayerName ? (
                  <div
                    className="overflow-item"
                    style={{ color: "var(--emerald)", cursor: "default" }}
                  >
                    <ShieldCheck size={14} aria-hidden="true" />
                    <span>{resolvedPlayerName}</span>
                  </div>
                ) : isPlayer && auth.configured ? (
                  <button
                    type="button"
                    className="overflow-item"
                    role="menuitem"
                    onClick={() => void handleStampProfile(false)}
                  >
                    <Award size={14} aria-hidden="true" />
                    <span>Save run</span>
                  </button>
                ) : null}

                <button
                  type="button"
                  className="overflow-item"
                  role="menuitem"
                  onClick={() => {
                    setMenuOpen(false);
                    setInspectorOpen(true);
                  }}
                >
                  <Activity size={14} aria-hidden="true" />
                  <span>Inspector</span>
                </button>
              </div>
            )}
          </div>
        </div>
      </header>

      {claimMessage && (
        <div
          className={`claim-banner floating-banner ${claimMessage.tone}`}
          role={claimMessage.tone === "error" ? "alert" : "status"}
          aria-live="polite"
        >
          <span>{claimMessage.text}</span>
          <button
            type="button"
            className="btn-icon"
            onClick={() => setClaimMessage(null)}
            aria-label="Dismiss message"
          >
            <X size={14} aria-hidden="true" />
          </button>
        </div>
      )}

      {!claimMessage && arena.status === "live" && challengedRun && (
        <div className="claim-banner floating-banner challenge-floating">
          <span>
            Beating{" "}
            <strong style={{ color: "var(--ink)" }}>
              {challengedRun.playerName || "previous run"}
            </strong>
            {" · "}
            <strong className="mono" style={{ color: "var(--ink)" }}>
              {challengedRun.score}/100
            </strong>
          </span>
        </div>
      )}

      {arena.status === "scouting" && (
        <main className="scouting-stage" aria-live="polite">
          <h1 className="scouting-title">Reading {arena.hostname}</h1>

          <div className="scout-media-slot">
            <div className="scout-skeleton-layer">
              <Loader2 size={18} className="spin" aria-hidden="true" />
            </div>

            {arena.sitePreview && (
              <div
                className="scout-site-layer"
                style={{ opacity: scoutingEmbedUrl ? 0.15 : 1 }}
              >
                {arena.sitePreview.ogImage && (
                  <img
                    src={arena.sitePreview.ogImage}
                    alt={`${arena.hostname} preview`}
                    className="scout-site-og"
                  />
                )}
              </div>
            )}

            {scoutingEmbedUrl && (
              <div className="scout-live-layer">
                <iframe
                  src={scoutingEmbedUrl}
                  title={`Browser loading ${arena.hostname}`}
                  sandbox="allow-same-origin allow-scripts"
                />
              </div>
            )}
          </div>

          <div className="scouting-steps">
            <div className={`scouting-step ${hasSiteStepDone ? "done" : "active"}`}>
              {hasSiteStepDone && <Check size={13} aria-hidden="true" />}
              <span>Site read</span>
            </div>
            <div
              className={`scouting-step ${
                hasMarketStepDone ? "done" : hasSiteStepDone ? "active" : ""
              }`}
            >
              {hasMarketStepDone && <Check size={13} aria-hidden="true" />}
              <span>Sources checked</span>
            </div>
            <div className={`scouting-step ${hasMarketStepDone ? "active" : ""}`}>
              <span>Question ready</span>
            </div>
          </div>
        </main>
      )}

      {arena.status === "error" && (
        <main className="error-stage">
          <AlertTriangle size={24} color="#FF3B30" aria-hidden="true" />
          <h1 className="display" style={{ fontSize: 22, margin: 0 }}>
            Couldn&apos;t prepare this session
          </h1>
          <p
            style={{
              color: "var(--muted)",
              fontSize: 14,
              margin: 0,
              maxWidth: 440,
              lineHeight: 1.5,
            }}
          >
            {arena.errorMessage || "Something interrupted setup."}
          </p>
          <div style={{ display: "flex", gap: 10, justifyContent: "center", flexWrap: "wrap" }}>
            <button
              type="button"
              className="btn-primary"
              onClick={() => void handleStartNewRun()}
              disabled={retrying}
            >
              <RotateCcw size={14} aria-hidden="true" />
              <span>{retrying ? "Starting…" : "Try Again"}</span>
            </button>
            <button type="button" className="btn-pill" onClick={onNavigateHome}>
              <ArrowLeft size={14} aria-hidden="true" />
              <span>Back</span>
            </button>
          </div>
        </main>
      )}

      {(arena.status === "live" || arena.status === "finished") && (
        <>
          <div className="mobile-tabs" role="tablist" aria-label="Views">
            <button
              type="button"
              role="tab"
              aria-selected={mobileTab === "stage"}
              className={`mobile-tab ${mobileTab === "stage" ? "active" : ""}`}
              onClick={() => setMobileTab("stage")}
            >
              Stage
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={mobileTab === "evidence"}
              className={`mobile-tab ${mobileTab === "evidence" ? "active" : ""}`}
              onClick={() => setMobileTab("evidence")}
            >
              Sources
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={mobileTab === "site"}
              className={`mobile-tab ${mobileTab === "site" ? "active" : ""}`}
              onClick={() => setMobileTab("site")}
            >
              Site
            </button>
          </div>

          <main className={`stage-layout${arena.status === "finished" ? " is-finished" : ""}`}>
            <div className={`stage-primary${mobileTab !== "stage" ? " mobile-hide" : ""}`}>
              {arena.status === "live" ? (
                <VoiceDesk
                  key={arena.slug}
                  slug={arena.slug}
                  hostname={arena.hostname}
                  hostClientKey={myClientKey}
                  status={arena.status}
                  currentRound={arena.currentRound}
                  rounds={rounds}
                  isSpectator={isSpectator}
                  muted={muted}
                  onToggleMute={() => setMuted((m) => !m)}
                  onPitchYourself={() =>
                    void handleStartNewRun({ challengeSlug: arena.slug })
                  }
                  pitchRetrying={retrying}
                />
              ) : (
                <>
                  <section className={`verdict-inline-hero ${resolvedVerdict}`}>
                    <div
                      style={{
                        display: "inline-flex",
                        alignItems: "center",
                        gap: 8,
                        flexWrap: "wrap",
                        justifyContent: "center",
                      }}
                    >
                      <span className={`pill ${resolvedVerdict}`}>
                        {verdictLabel}
                      </span>

                      {challengedRun && (
                        <a
                          href={`/arena/${challengedRun.slug}`}
                          onClick={(e) => {
                            if (!e.metaKey && !e.ctrlKey && !e.shiftKey && !e.altKey) {
                              e.preventDefault();
                              onOpenArena(challengedRun.slug);
                            }
                          }}
                          className={`challenge-badge ${
                            arena.score > challengedRun.score ? "beaten" : ""
                          }`}
                        >
                          {arena.score > challengedRun.score
                            ? `BEAT ${challengedRun.score}/100`
                            : arena.score === challengedRun.score
                            ? `TIED ${challengedRun.score}/100`
                            : `VS ${challengedRun.score}/100`}
                        </a>
                      )}
                    </div>

                    <div className="verdict-inline-score tabular">
                      {arena.score}/100
                    </div>

                    {resolvedPlayerName && (
                      <div className="player-badge-inline">
                        <ShieldCheck size={13} color="#10B981" aria-hidden="true" />
                        <span>{resolvedPlayerName}</span>
                      </div>
                    )}

                    <div style={{ fontSize: 13, color: "var(--muted)" }}>
                      {scoreTrajectory.join(" → ")} · {arena.fundVotes} Fund ·{" "}
                      {arena.passVotes} Pass
                    </div>

                    <div className="verdict-inline-actions">
                      {isSpectator ? (
                        <>
                          <button
                            type="button"
                            className="btn-primary"
                            onClick={() =>
                              void handleStartNewRun({ challengeSlug: arena.slug })
                            }
                            disabled={retrying}
                          >
                            <ArrowRight size={14} aria-hidden="true" />
                            <span>
                              {retrying ? "Starting…" : `Beat ${arena.score}/100`}
                            </span>
                          </button>
                          <button
                            type="button"
                            className="btn-pill"
                            onClick={() => setShowModal(true)}
                          >
                            <Share2 size={14} aria-hidden="true" />
                            <span>Share Card</span>
                          </button>
                        </>
                      ) : (
                        <>
                          <button
                            type="button"
                            className="btn-primary"
                            onClick={() => setShowModal(true)}
                          >
                            <Share2 size={14} aria-hidden="true" />
                            <span>Share Card</span>
                          </button>
                          <button
                            type="button"
                            className="btn-pill"
                            onClick={() =>
                              void exportVerdictPng(
                                {
                                  slug: arena.slug,
                                  hostname: arena.hostname,
                                  score: arena.score,
                                  verdict: resolvedVerdict,
                                  fundVotes: arena.fundVotes,
                                  passVotes: arena.passVotes,
                                  scoreTrajectory,
                                  sharpestQuote,
                                  contradictionCount,
                                  playerName: resolvedPlayerName,
                                  challengedRun,
                                },
                                "x"
                              )
                            }
                          >
                            <Download size={14} aria-hidden="true" />
                            <span>Download PNG</span>
                          </button>
                          <button
                            type="button"
                            className="btn-pill"
                            onClick={() => void handleStartNewRun()}
                            disabled={retrying}
                          >
                            <RotateCcw size={14} aria-hidden="true" />
                            <span>{retrying ? "Starting…" : "Run Again"}</span>
                          </button>
                        </>
                      )}
                    </div>
                  </section>

                  <section className="verdict-rounds-list" aria-label="Round replay">
                    {rounds.map((r) => (
                      <article key={r._id} className="verdict-round-item">
                        <div
                          style={{
                            display: "flex",
                            alignItems: "center",
                            justifyContent: "space-between",
                            gap: 8,
                          }}
                        >
                          <span className="mono" style={{ fontSize: 11, color: "var(--muted)" }}>
                            Round {r.roundNumber}
                          </span>
                          {typeof r.scoreDelta === "number" && (
                            <span
                              className={`pill ${
                                r.scoreDelta >= 0 ? "funded" : "cooked"
                              }`}
                              style={{ padding: "1px 8px", fontSize: 11 }}
                            >
                              {r.scoreDelta >= 0 ? `+${r.scoreDelta}` : r.scoreDelta}
                            </span>
                          )}
                        </div>

                        <div
                          className="display"
                          style={{
                            fontSize: 18,
                            fontWeight: 600,
                            color: "var(--ink)",
                            lineHeight: 1.35,
                          }}
                        >
                          “{r.vcQuestion}”
                        </div>

                        {r.founderTranscript && (
                          <p
                            style={{
                              margin: 0,
                              fontSize: 13,
                              color: "var(--ink-secondary)",
                              lineHeight: 1.5,
                            }}
                          >
                            {r.founderTranscript}
                          </p>
                        )}

                        {r.judgeNote && (
                          <p
                            style={{
                              margin: 0,
                              fontSize: 13,
                              color: "var(--muted)",
                              lineHeight: 1.5,
                            }}
                          >
                            {r.judgeNote}
                          </p>
                        )}

                        {r.contradictionFlag && (
                          <div className="contradiction-callout">
                            <AlertTriangle
                              size={13}
                              style={{ flexShrink: 0, marginTop: 2 }}
                              aria-hidden="true"
                            />
                            <span>{r.contradictionFlag}</span>
                          </div>
                        )}
                      </article>
                    ))}
                  </section>
                </>
              )}
            </div>

            <aside className="stage-rail">
              <div className={`rail-top-slot${mobileTab !== "site" ? " mobile-hide" : ""}`}>
                <LiveBrowserPane
                  url={arena.url}
                  hostname={arena.hostname}
                  status={arena.status}
                  liveViewUrl={arena.liveViewUrl}
                  pageHeadline={arena.pageHeadline}
                  sitePreview={arena.sitePreview}
                />
              </div>

              <div className={`rail-bottom-slot${mobileTab !== "evidence" ? " mobile-hide" : ""}`}>
                <ReceiptsPanel
                  status={arena.status}
                  receipts={receipts}
                  rounds={rounds}
                  fundVotes={arena.fundVotes}
                  passVotes={arena.passVotes}
                  onCastVote={handleCastVote}
                  myVote={myVote}
                  isSpectator={isSpectator}
                />
              </div>
            </aside>
          </main>

          {isSpectator && (
            <div
              className="spectator-sticky-bar"
              role="region"
              aria-label="Vote on this pitch"
            >
              <button
                type="button"
                className={`crowd-btn fund ${myVote === "fund" ? "active" : ""}`}
                aria-pressed={myVote === "fund"}
                disabled={myVote === "fund"}
                onClick={() => handleCastVote("fund")}
              >
                <ThumbsUp size={14} aria-hidden="true" />
                <span>Fund ({arena.fundVotes})</span>
              </button>
              <button
                type="button"
                className={`crowd-btn pass ${myVote === "pass" ? "active" : ""}`}
                aria-pressed={myVote === "pass"}
                disabled={myVote === "pass"}
                onClick={() => handleCastVote("pass")}
              >
                <ThumbsDown size={14} aria-hidden="true" />
                <span>Pass ({arena.passVotes})</span>
              </button>
            </div>
          )}
        </>
      )}

      {inspectorOpen && (
        <InspectorDrawer
          slug={arena.slug}
          status={arena.status}
          anchorSessionId={arena.anchorSessionId}
          hasLiveView={Boolean(arena.liveViewUrl)}
          sitePreviewLatencyMs={arena.sitePreview?.latencyMs}
          hasHostClientKey={Boolean(arenaHostKey)}
          playerName={resolvedPlayerName}
          totalCostMicroUsd={arena.totalCostMicroUsd}
          events={events}
          rounds={rounds}
          onClose={() => setInspectorOpen(false)}
        />
      )}

      {showModal && arena.status === "finished" && (
        <ScoreCardModal
          slug={arena.slug}
          hostname={arena.hostname}
          score={arena.score}
          verdict={resolvedVerdict}
          fundVotes={arena.fundVotes}
          passVotes={arena.passVotes}
          scoreTrajectory={scoreTrajectory}
          sharpestQuote={sharpestQuote}
          contradictionCount={contradictionCount}
          playerName={resolvedPlayerName}
          challengedRun={challengedRun}
          isPlayer={isPlayer}
          authConfigured={auth.configured}
          authAuthenticated={auth.isAuthenticated}
          onStampProfile={() => handleStampProfile(true)}
          onChallenge={() => {
            setShowModal(false);
            void handleStartNewRun({ challengeSlug: arena.slug });
          }}
          onClose={() => setShowModal(false)}
        />
      )}
    </div>
  );
}
