import * as Sentry from "@sentry/react";
import { useAction, useConvexAuth, useMutation, useQuery } from "convex/react";
import {
  Activity,
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  Award,
  Check,
  CheckCircle2,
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
import { useEffect, useRef, useState } from "react";
import { api } from "../../convex/_generated/api";
import { useOptionalAuth } from "../auth/AuthBridge";
import { InspectorDrawer } from "./InspectorDrawer";
import { LiveBrowserPane } from "./LiveBrowserPane";
import { ReceiptsPanel } from "./ReceiptsPanel";
import { ScoreCardModal } from "./ScoreCardModal";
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

interface VerdictBeatState {
  roundNumber: number;
  scoreDelta: number;
  judgeNote: string;
  contradictionFlag?: string;
  currentTranscript?: string;
  priorRoundNumber?: number;
  priorTranscript?: string;
}

function getClientKey(): string | null {
  try {
    return window.localStorage.getItem("hotseat_client_key");
  } catch {
    return null;
  }
}

function wrapLines(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number,
  maxLines: number
): string[] {
  const words = text.trim().split(/\s+/);
  const lines: string[] = [];
  let current = "";
  for (const word of words) {
    const candidate = current ? `${current} ${word}` : word;
    if (ctx.measureText(candidate).width <= maxWidth) {
      current = candidate;
    } else {
      if (current) lines.push(current);
      current = word;
      if (lines.length >= maxLines) break;
    }
  }
  if (current && lines.length < maxLines) {
    lines.push(current);
  }
  if (
    lines.length === maxLines &&
    words.join(" ").length > lines.join(" ").length
  ) {
    lines[maxLines - 1] = `${lines[maxLines - 1].replace(/[.,;:\s]+$/, "")}…`;
  }
  return lines;
}

function exportVerdictPng(params: {
  slug: string;
  hostname: string;
  score: number;
  verdict: "funded" | "on_the_fence" | "cooked";
  fundVotes: number;
  passVotes: number;
  scoreTrajectory: number[];
  sharpestQuote?: string;
  contradictionCount: number;
  ownerName?: string;
}) {
  const canvas = document.createElement("canvas");
  canvas.width = 1200;
  canvas.height = 630;
  const ctx = canvas.getContext("2d");
  if (!ctx) return;

  ctx.fillStyle = "#0B0C0E";
  ctx.fillRect(0, 0, 1200, 630);

  ctx.strokeStyle = "#242830";
  ctx.lineWidth = 4;
  ctx.strokeRect(24, 24, 1152, 582);

  const accent =
    params.verdict === "funded"
      ? "#10B981"
      : params.verdict === "on_the_fence"
      ? "#F59E0B"
      : "#FF3B30";

  const verdictLabel =
    params.verdict === "funded"
      ? "FUNDED"
      : params.verdict === "on_the_fence"
      ? "ON THE FENCE"
      : "COOKED";

  ctx.fillStyle = accent;
  ctx.fillRect(24, 24, 1152, 8);

  ctx.fillStyle = "#8B92A0";
  ctx.font = "bold 20px monospace";
  ctx.fillText(
    `HOTSEAT // OFFICIAL PITCH VERDICT  ·  ARENA ${params.slug.toUpperCase()}`,
    64,
    86
  );

  ctx.fillStyle = "#F4F5F7";
  ctx.font = "bold 54px sans-serif";
  ctx.fillText(params.hostname, 64, 158);

  ctx.fillStyle = accent;
  ctx.font = "bold 104px monospace";
  ctx.fillText(`${params.score}/100`, 64, 276);

  ctx.fillStyle = accent;
  ctx.font = "bold 30px monospace";
  ctx.fillText(`VERDICT: ${verdictLabel}`, 64, 330);

  ctx.fillStyle = "#8B92A0";
  ctx.font = "20px monospace";
  ctx.fillText(`SCORE PATH: ${params.scoreTrajectory.join(" → ")}`, 64, 368);

  if (params.sharpestQuote) {
    ctx.fillStyle = "#D1D5DB";
    ctx.font = "24px sans-serif";
    const lines = wrapLines(ctx, `“${params.sharpestQuote}”`, 1060, 3);
    lines.forEach((line, idx) => {
      ctx.fillText(line, 64, 424 + idx * 34);
    });
  }

  ctx.fillStyle = "#8B92A0";
  ctx.font = "19px monospace";
  ctx.fillText(
    `AUDIENCE: ${params.fundVotes} FUND · ${params.passVotes} PASS  ·  CAUGHT CLAIMS: ${
      params.contradictionCount
    }${params.ownerName ? `  ·  VERIFIED: ${params.ownerName}` : ""}`,
    64,
    556
  );

  const link = document.createElement("a");
  link.download = `hotseat-${params.hostname}-${params.slug}.png`;
  link.href = canvas.toDataURL("image/png");
  link.click();
}

export function Arena({ slug, onNavigateHome, onOpenArena }: ArenaProps) {
  const data = useQuery(api.arenas.getArenaBySlug, { slug });
  const castVote = useMutation(api.arenas.castVote);
  const createArena = useMutation(api.arenas.createArena);
  const claimArenaVerified = useAction(api.arenas.claimArenaVerified);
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
  const [elapsedSec, setElapsedSec] = useState(0);
  const [verdictBeat, setVerdictBeat] = useState<VerdictBeatState | null>(null);

  const prevScoreRef = useRef<number | null>(null);
  const prevStatusRef = useRef<string | null>(null);
  const prevRoundRef = useRef<number | null>(null);
  const seenJudgedRoundsRef = useRef<Set<number>>(new Set());
  const autoClaimStartedRef = useRef(false);
  const menuRef = useRef<HTMLDivElement | null>(null);

  const arena = data?.arena;
  const rounds = data?.rounds ?? [];
  const receipts = data?.receipts ?? [];
  const events = data?.events ?? [];

  // Reset per-arena state cleanly when navigating between slugs
  useEffect(() => {
    prevScoreRef.current = null;
    prevStatusRef.current = null;
    prevRoundRef.current = null;
    seenJudgedRoundsRef.current = new Set();
    autoClaimStartedRef.current = false;
    setMyVote(null);
    setShowModal(false);
    setInspectorOpen(false);
    setMenuOpen(false);
    setMobileTab("stage");
    setClaimMessage(null);
    setScoreDeltaFlash(null);
    setVerdictBeat(null);
  }, [slug]);

  // Dynamic document title
  useEffect(() => {
    if (!arena) return;
    document.title = `HOTSEAT — ${arena.hostname}`;
    return () => {
      document.title = "HOTSEAT — Live AI VC Pitch Interrogation";
    };
  }, [arena?.hostname]); // eslint-disable-line react-hooks/exhaustive-deps

  // Close overflow menu on outside click or Escape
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

  // Track scouting elapsed time
  useEffect(() => {
    if (!arena || arena.status !== "scouting") {
      setElapsedSec(0);
      return;
    }
    const tick = () => {
      setElapsedSec(Math.max(0, Math.floor((Date.now() - arena.createdAt) / 1000)));
    };
    tick();
    const id = window.setInterval(tick, 1000);
    return () => window.clearInterval(id);
  }, [arena?.status, arena?.createdAt]);

  // Score delta flash animation on top bar readout
  useEffect(() => {
    if (!arena) return;
    if (prevScoreRef.current !== null && prevScoreRef.current !== arena.score) {
      const delta = arena.score - prevScoreRef.current;
      prevScoreRef.current = arena.score;
      setScoreDeltaFlash({ key: Date.now(), delta });
      const t = window.setTimeout(() => setScoreDeltaFlash(null), 1400);
      return () => window.clearTimeout(t);
    }
    prevScoreRef.current = arena.score;
  }, [arena?.score]); // eslint-disable-line react-hooks/exhaustive-deps

  // Detect round transitions / newly judged rounds while live and show 3.5s verdict beat
  useEffect(() => {
    if (!arena) return;

    const judgedRounds = rounds.filter((r) => Boolean(r.judgeNote));

    if (prevStatusRef.current === null) {
      seenJudgedRoundsRef.current = new Set(judgedRounds.map((r) => r.roundNumber));
      prevStatusRef.current = arena.status;
      prevRoundRef.current = arena.currentRound;
      return;
    }

    const wasLive = prevStatusRef.current === "live";
    const prevRound = prevRoundRef.current;
    const newlyJudged = judgedRounds.filter(
      (r) => !seenJudgedRoundsRef.current.has(r.roundNumber)
    );

    if (wasLive && (newlyJudged.length > 0 || (prevRound !== null && arena.currentRound > prevRound))) {
      const targetRound =
        newlyJudged[newlyJudged.length - 1] ??
        (prevRound !== null
          ? rounds.find((r) => r.roundNumber === prevRound && Boolean(r.judgeNote))
          : undefined);

      if (targetRound && targetRound.judgeNote) {
        const priorRound =
          rounds.find(
            (r) =>
              r.roundNumber === 1 &&
              r.roundNumber < targetRound.roundNumber &&
              Boolean(r.founderTranscript)
          ) ??
          rounds.find(
            (r) =>
              r.roundNumber < targetRound.roundNumber &&
              Boolean(r.founderTranscript)
          );

        setVerdictBeat({
          roundNumber: targetRound.roundNumber,
          scoreDelta: targetRound.scoreDelta ?? 0,
          judgeNote: targetRound.judgeNote,
          contradictionFlag: targetRound.contradictionFlag,
          currentTranscript: targetRound.founderTranscript,
          priorRoundNumber: priorRound?.roundNumber,
          priorTranscript: priorRound?.founderTranscript,
        });
      }
    }

    for (const r of judgedRounds) {
      seenJudgedRoundsRef.current.add(r.roundNumber);
    }
    prevStatusRef.current = arena.status;
    prevRoundRef.current = arena.currentRound;
  }, [arena, rounds]);

  // Auto-advance Verdict Beat after 3.5 seconds
  const beatRoundNumber = verdictBeat?.roundNumber ?? null;
  useEffect(() => {
    if (beatRoundNumber === null) return;
    const id = window.setTimeout(() => setVerdictBeat(null), 3500);
    return () => window.clearTimeout(id);
  }, [beatRoundNumber]);

  const handleCopyLink = async () => {
    try {
      await navigator.clipboard.writeText(`${window.location.origin}/arena/${slug}`);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      // Ignore clipboard failures
    }
  };

  const myClientKey = getClientKey();
  const arenaHostKey = (arena as { hostClientKey?: string } | undefined)
    ?.hostClientKey;
  const isFounder = arena
    ? arena.ownerId
      ? Boolean(auth.userId && auth.userId === arena.ownerId)
      : arenaHostKey
      ? Boolean(myClientKey && arenaHostKey === myClientKey)
      : true
    : true;
  const isSpectator = !isFounder;

  const handleCastVote = async (choice: "fund" | "pass") => {
    if (!isSpectator) return;
    setMyVote(choice);
    try {
      await castVote({ slug, choice, clientKey: myClientKey ?? "anon" });
    } catch (err) {
      Sentry.captureException(err);
    }
  };

  const handleRetry = async () => {
    if (!arena || retrying) return;
    setRetrying(true);
    try {
      const res = await createArena({
        url: arena.url,
        clientKey: myClientKey ?? "anon",
      });
      onOpenArena(res.slug);
    } catch (err) {
      Sentry.captureException(err);
      setClaimMessage({
        text: err instanceof Error ? err.message : "Could not restart arena.",
        tone: "error",
      });
      setRetrying(false);
    }
  };

  const handleClaimBadge = async () => {
    setMenuOpen(false);
    setClaimMessage(null);
    if (!auth.configured) {
      setClaimMessage({
        text: "Founder verification is not configured yet.",
        tone: "error",
      });
      return;
    }
    if (!auth.isAuthenticated) {
      await auth.signIn(`/arena/${slug}?claim=1`);
      return;
    }
    try {
      const res = await claimArenaVerified({ slug });
      setClaimMessage({
        text: `Verified badge claimed as ${res.ownerName}.`,
        tone: "success",
      });
    } catch (err) {
      Sentry.captureException(err);
      setClaimMessage({
        text: err instanceof Error ? err.message : "Could not claim badge.",
        tone: "error",
      });
    }
  };

  useEffect(() => {
    if (autoClaimStartedRef.current) return;
    if (!convexAuthenticated || !arena || arena.ownerId) return;
    const params = new URLSearchParams(window.location.search);
    if (params.get("claim") !== "1") return;

    autoClaimStartedRef.current = true;
    window.history.replaceState({}, "", window.location.pathname);
    claimArenaVerified({ slug })
      .then((res) => {
        setClaimMessage({
          text: `Verified badge claimed as ${res.ownerName}.`,
          tone: "success",
        });
      })
      .catch((err) => {
        Sentry.captureException(err);
        setClaimMessage({
          text: err instanceof Error ? err.message : "Could not claim badge.",
          tone: "error",
        });
      });
  }, [convexAuthenticated, arena, slug, claimArenaVerified]);

  if (data === undefined) {
    return (
      <div className="arena-shell">
        <header className="topbar arena-bar">
          <div className="topbar-left">
            <a
              href="/"
              className="topbar-back"
              aria-label="Back to arenas"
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
        <main className="scouting-stage">
          <Loader2
            size={24}
            color="#FF3B30"
            style={{ animation: "spin 1s linear infinite" }}
            aria-hidden="true"
          />
          <p className="mono" style={{ fontSize: 13, color: "var(--muted)" }}>
            Opening arena {slug}…
          </p>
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
              aria-label="Back to arenas"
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
          <h2 className="display">Arena {slug} not found</h2>
          <p style={{ color: "var(--muted)" }}>
            Check the link or drop a new startup URL into the Hotseat.
          </p>
          <button type="button" className="btn-pill" onClick={onNavigateHome}>
            <ArrowLeft size={14} aria-hidden="true" />
            <span>Back to Arenas</span>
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

  const renderVerdictBeat = (beat: VerdictBeatState) => {
    const isPos = beat.scoreDelta >= 0;
    const formattedDelta = isPos ? `+${beat.scoreDelta}` : `${beat.scoreDelta}`;
    return (
      <section
        className="verdict-beat"
        aria-live="assertive"
        aria-label={`Round ${beat.roundNumber} verdict`}
      >
        <div
          className="mono"
          style={{
            fontSize: 11,
            letterSpacing: "0.08em",
            textTransform: "uppercase",
            color: "var(--muted)",
          }}
        >
          Round {beat.roundNumber} Verdict
        </div>

        <div className={`verdict-beat-delta ${isPos ? "pos" : "neg"}`}>
          {formattedDelta}
        </div>

        <p className="verdict-beat-note">{beat.judgeNote}</p>

        {beat.contradictionFlag && (
          <div className="contradiction-callout">
            <div
              style={{
                display: "flex",
                alignItems: "center",
                gap: 6,
                fontWeight: 700,
                fontSize: 12,
                textTransform: "uppercase",
                letterSpacing: "0.04em",
              }}
            >
              <AlertTriangle size={14} aria-hidden="true" />
              <span>Contradiction Caught</span>
            </div>
            {(beat.priorTranscript || beat.currentTranscript) && (
              <div className="contradiction-compare">
                {beat.priorTranscript && (
                  <div>
                    <div
                      className="mono"
                      style={{
                        fontSize: 10,
                        color: "var(--muted)",
                        marginBottom: 4,
                        textTransform: "uppercase",
                      }}
                    >
                      Round {beat.priorRoundNumber ?? 1} said
                    </div>
                    <div>“{beat.priorTranscript}”</div>
                  </div>
                )}
                {beat.currentTranscript && (
                  <div>
                    <div
                      className="mono"
                      style={{
                        fontSize: 10,
                        color: "var(--muted)",
                        marginBottom: 4,
                        textTransform: "uppercase",
                      }}
                    >
                      Round {beat.roundNumber} said
                    </div>
                    <div>“{beat.currentTranscript}”</div>
                  </div>
                )}
              </div>
            )}
            <p style={{ margin: 0, fontSize: 13, lineHeight: 1.45 }}>
              {beat.contradictionFlag}
            </p>
          </div>
        )}

        <button
          type="button"
          className="btn-pill"
          onClick={() => setVerdictBeat(null)}
        >
          <span>Continue</span>
          <ArrowRight size={14} aria-hidden="true" />
        </button>
      </section>
    );
  };

  return (
    <div className="arena-shell">
      <header className="topbar arena-bar">
        <div className="topbar-left">
          <a
            href="/"
            className="topbar-back"
            aria-label="Back to arenas"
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
            className="progress-segments"
            aria-label={
              arena.status === "finished"
                ? "All 3 rounds complete"
                : arena.status === "scouting"
                ? "Preparing Round 1 of 3"
                : `Round ${Math.min(3, Math.max(1, arena.currentRound))} of 3`
            }
          >
            {[1, 2, 3].map((rNum) => {
              const r = rounds.find((x) => x.roundNumber === rNum);
              const isDone =
                Boolean(r?.judgeNote) || (arena.status === "finished" && Boolean(r));
              const isActive =
                arena.status === "live" && arena.currentRound === rNum && !isDone;
              return (
                <span
                  key={rNum}
                  className={`progress-seg ${
                    isDone ? "done" : isActive ? "active" : ""
                  }`}
                />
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
            <span className="tabular">{arena.score}</span>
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
            className="btn-icon"
            onClick={handleCopyLink}
            aria-label={copied ? "Link copied" : "Copy shareable arena link"}
            title={copied ? "Copied" : "Share link"}
          >
            {copied ? (
              <Check size={15} aria-hidden="true" />
            ) : (
              <Share2 size={15} aria-hidden="true" />
            )}
          </button>

          <div className="overflow-menu" ref={menuRef}>
            <button
              type="button"
              className="overflow-trigger"
              aria-haspopup="menu"
              aria-expanded={menuOpen}
              aria-label="More arena actions"
              onClick={() => setMenuOpen((prev) => !prev)}
            >
              <MoreHorizontal size={16} aria-hidden="true" />
            </button>

            {menuOpen && (
              <div className="overflow-popover" role="menu">
                {arena.ownerId ? (
                  <div
                    className="overflow-item"
                    role="menuitem"
                    aria-disabled="true"
                    style={{ color: "var(--emerald)", cursor: "default" }}
                  >
                    <ShieldCheck size={14} aria-hidden="true" />
                    <span>Verified: {arena.ownerName || "Founder"}</span>
                  </div>
                ) : (
                  <button
                    type="button"
                    className="overflow-item"
                    role="menuitem"
                    onClick={handleClaimBadge}
                  >
                    <Award size={14} aria-hidden="true" />
                    <span>Claim Founder Badge</span>
                  </button>
                )}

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
          className={`claim-banner ${claimMessage.tone}`}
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

      {arena.status === "scouting" && (
        <main className="scouting-stage">
          <Loader2
            size={26}
            color="#FF3B30"
            style={{ animation: "spin 1s linear infinite" }}
            aria-hidden="true"
          />
          <h1 className="scouting-title">
            Setting up the Hotseat for {arena.hostname}
          </h1>
          <p style={{ color: "var(--muted)", fontSize: 14, margin: 0, maxWidth: 460 }}>
            Inspecting your live site and gathering real criticism before putting you on air.
          </p>

          <div className="scouting-steps">
            <div className={`scouting-step ${hasSiteStepDone ? "done" : "active"}`}>
              {hasSiteStepDone ? (
                <CheckCircle2 size={16} color="#10B981" aria-hidden="true" />
              ) : (
                <Loader2
                  size={15}
                  style={{ animation: "spin 1s linear infinite" }}
                  aria-hidden="true"
                />
              )}
              <span>Reading live site</span>
            </div>
            <div
              className={`scouting-step ${
                hasMarketStepDone ? "done" : hasSiteStepDone ? "active" : ""
              }`}
            >
              {hasMarketStepDone ? (
                <CheckCircle2 size={16} color="#10B981" aria-hidden="true" />
              ) : hasSiteStepDone ? (
                <Loader2
                  size={15}
                  style={{ animation: "spin 1s linear infinite" }}
                  aria-hidden="true"
                />
              ) : (
                <span className="step-dot" aria-hidden="true" />
              )}
              <span>Pulling reviews &amp; competitors</span>
            </div>
            <div className={`scouting-step ${hasMarketStepDone ? "active" : ""}`}>
              {hasMarketStepDone ? (
                <Loader2
                  size={15}
                  style={{ animation: "spin 1s linear infinite" }}
                  aria-hidden="true"
                />
              ) : (
                <span className="step-dot" aria-hidden="true" />
              )}
              <span>Preparing Round 1</span>
            </div>
          </div>

          {elapsedSec >= 20 && (
            <div className="mono" style={{ fontSize: 11, color: "var(--muted)" }}>
              Still working ({elapsedSec}s elapsed) — larger sites take a few extra seconds.
            </div>
          )}
        </main>
      )}

      {arena.status === "error" && (
        <main className="error-stage">
          <AlertTriangle size={28} color="#FF3B30" aria-hidden="true" />
          <h1 className="display" style={{ fontSize: 24, margin: 0 }}>
            Couldn&apos;t finish preparing this round
          </h1>
          <p
            style={{
              color: "var(--muted)",
              fontSize: 14,
              margin: 0,
              maxWidth: 460,
              lineHeight: 1.5,
            }}
          >
            {arena.errorMessage ||
              "Something interrupted the session before it could complete."}
          </p>
          <div
            style={{
              display: "flex",
              gap: 10,
              justifyContent: "center",
              flexWrap: "wrap",
            }}
          >
            <button
              type="button"
              className="btn-primary"
              onClick={handleRetry}
              disabled={retrying}
            >
              <RotateCcw size={14} aria-hidden="true" />
              <span>{retrying ? "Restarting…" : "Try Again"}</span>
            </button>
            <button type="button" className="btn-pill" onClick={onNavigateHome}>
              <ArrowLeft size={14} aria-hidden="true" />
              <span>Back to Arenas</span>
            </button>
          </div>
        </main>
      )}

      {(arena.status === "live" || arena.status === "finished") && (
        <>
          <div className="mobile-tabs" role="tablist" aria-label="Arena views">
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
              Evidence
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={mobileTab === "site"}
              className={`mobile-tab ${mobileTab === "site" ? "active" : ""}`}
              onClick={() => setMobileTab("site")}
            >
              Live Site
            </button>
          </div>

          <main className="stage-layout">
            <div
              className={`stage-primary ${mobileTab !== "stage" ? "mobile-hide" : ""}`}
            >
              {verdictBeat ? (
                renderVerdictBeat(verdictBeat)
              ) : arena.status === "live" ? (
                <VoiceDesk
                  key={arena.slug}
                  slug={arena.slug}
                  status={arena.status}
                  currentRound={arena.currentRound}
                  rounds={rounds}
                  isSpectator={isSpectator}
                  onRequestClaim={handleClaimBadge}
                />
              ) : (
                <>
                  <section className={`verdict-inline-hero ${resolvedVerdict}`}>
                    <span className={`pill ${resolvedVerdict}`}>
                      <Award size={12} aria-hidden="true" />
                      {verdictLabel}
                    </span>

                    <div className="verdict-inline-score tabular">
                      {arena.score}/100
                    </div>

                    <div style={{ fontSize: 13, color: "var(--muted)" }}>
                      Score path: {scoreTrajectory.join(" → ")} · {arena.fundVotes}{" "}
                      Fund · {arena.passVotes} Pass
                      {contradictionCount > 0
                        ? ` · ${contradictionCount} caught`
                        : ""}
                    </div>

                    <div className="verdict-inline-actions">
                      <button
                        type="button"
                        className="btn-primary"
                        onClick={() => setShowModal(true)}
                      >
                        <Share2 size={14} aria-hidden="true" />
                        <span>Share Verdict Card</span>
                      </button>
                      <button
                        type="button"
                        className="btn-pill"
                        onClick={() =>
                          exportVerdictPng({
                            slug: arena.slug,
                            hostname: arena.hostname,
                            score: arena.score,
                            verdict: resolvedVerdict,
                            fundVotes: arena.fundVotes,
                            passVotes: arena.passVotes,
                            scoreTrajectory,
                            sharpestQuote,
                            contradictionCount,
                            ownerName: arena.ownerName,
                          })
                        }
                      >
                        <Download size={14} aria-hidden="true" />
                        <span>Download PNG</span>
                      </button>
                      <button
                        type="button"
                        className="btn-pill"
                        onClick={handleRetry}
                        disabled={retrying}
                      >
                        <RotateCcw size={14} aria-hidden="true" />
                        <span>{retrying ? "Restarting…" : "Run Again"}</span>
                      </button>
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
                            flexWrap: "wrap",
                          }}
                        >
                          <div
                            style={{
                              display: "inline-flex",
                              alignItems: "center",
                              gap: 6,
                              flexWrap: "wrap",
                            }}
                          >
                            <span
                              className="mono"
                              style={{ fontSize: 11, fontWeight: 700 }}
                            >
                              Round {r.roundNumber}
                            </span>
                            {r.targetWeakness && (
                              <span
                                className="pill amber"
                                style={{ padding: "1px 7px", fontSize: 10 }}
                              >
                                {r.targetWeakness}
                              </span>
                            )}
                          </div>
                          {typeof r.scoreDelta === "number" && (
                            <span
                              className={`pill ${
                                r.scoreDelta >= 0 ? "funded" : "cooked"
                              }`}
                              style={{ padding: "1px 7px", fontSize: 10 }}
                            >
                              {r.scoreDelta >= 0 ? `+${r.scoreDelta}` : r.scoreDelta}{" "}
                              pts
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
                              color: "var(--ink)",
                              lineHeight: 1.5,
                            }}
                          >
                            <strong
                              className="mono"
                              style={{ fontSize: 10, color: "var(--muted)" }}
                            >
                              DEFENSE:{" "}
                            </strong>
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
                            <strong
                              className="mono"
                              style={{ fontSize: 10, color: "var(--ink)" }}
                            >
                              VERDICT:{" "}
                            </strong>
                            {r.judgeNote}
                          </p>
                        )}

                        {r.contradictionFlag && (
                          <div className="contradiction-callout">
                            <AlertTriangle
                              size={14}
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
              <div className={mobileTab !== "site" ? "mobile-hide" : ""}>
                <LiveBrowserPane
                  url={arena.url}
                  hostname={arena.hostname}
                  status={arena.status}
                  liveViewUrl={arena.liveViewUrl}
                  pageHeadline={arena.pageHeadline}
                  sitePreview={arena.sitePreview}
                />
              </div>

              <div className={mobileTab !== "evidence" ? "mobile-hide" : ""}>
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
                onClick={() => handleCastVote("fund")}
              >
                <ThumbsUp size={14} aria-hidden="true" />
                <span>Fund ({arena.fundVotes})</span>
              </button>
              <button
                type="button"
                className={`crowd-btn pass ${myVote === "pass" ? "active" : ""}`}
                aria-pressed={myVote === "pass"}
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
          ownerName={arena.ownerName}
          onClose={() => setShowModal(false)}
        />
      )}
    </div>
  );
}
