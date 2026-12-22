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
import { getPersona } from "../utils/personas";
import { ConfettiBurst } from "./ConfettiBurst";
import { InspectorDrawer } from "./InspectorDrawer";
import { LiveBrowserPane } from "./LiveBrowserPane";
import { PersonaAvatar } from "./PersonaAvatar";
import { ReceiptsPanel } from "./ReceiptsPanel";
import { ScoreCardModal, exportVerdictPng } from "./ScoreCardModal";
import { VoiceDesk, type VoiceDeskHandle } from "./VoiceDesk";
import {
  playContradiction,
  playOnAirGong,
  playScoreDown,
  playScoreUp,
  playStampSlam,
  playVerdict,
} from "../utils/soundFx";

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
  shortPunchline?: string;
  contradictionFlag?: string;
  currentTranscript?: string;
  priorRoundNumber?: number;
  priorTranscript?: string;
}

function getDealStakesLabel(score: number): string {
  if (score >= 85) return "$10M LEAD";
  if (score >= 70) return "$5M SEED";
  if (score >= 45) return "$2M SEED";
  return "$0 PULLED";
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

function findBestPriorRound<
  T extends { roundNumber: number; founderTranscript?: string }
>(rounds: T[], targetRoundNumber: number, contradictionFlag?: string): T | undefined {
  const candidates = rounds.filter(
    (r) => r.roundNumber < targetRoundNumber && Boolean(r.founderTranscript)
  );
  if (candidates.length === 0) return undefined;
  if (candidates.length === 1 || !contradictionFlag) {
    return candidates[candidates.length - 1];
  }
  const flagTokens = new Set(
    contradictionFlag
      .toLowerCase()
      .split(/[^a-z0-9]+/)
      .filter((t) => t.length >= 4)
  );
  let best = candidates[candidates.length - 1];
  let bestScore = -1;
  for (const c of candidates) {
    const words = (c.founderTranscript || "")
      .toLowerCase()
      .split(/[^a-z0-9]+/)
      .filter((t) => t.length >= 4);
    let overlap = 0;
    for (const w of words) {
      if (flagTokens.has(w)) overlap += 1;
    }
    if (overlap >= bestScore) {
      bestScore = overlap;
      best = c;
    }
  }
  return best;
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
  const [elapsedSec, setElapsedSec] = useState(0);
  const [verdictBeat, setVerdictBeat] = useState<VerdictBeatState | null>(null);
  const [muted, setMuted] = useState(false);
  const [shakeMode, setShakeMode] = useState<"soft" | "hard" | null>(null);
  const [sirenFlash, setSirenFlash] = useState(false);
  const [confettiKey, setConfettiKey] = useState(0);

  const prevScoreRef = useRef<number | null>(null);
  const prevStatusRef = useRef<string | null>(null);
  const prevRoundRef = useRef<number | null>(null);
  const mutedRef = useRef(muted);
  const seenJudgedRoundsRef = useRef<Set<number>>(new Set());
  const autoClaimStartedRef = useRef(false);
  const menuRef = useRef<HTMLDivElement | null>(null);
  const voiceDeskRef = useRef<VoiceDeskHandle | null>(null);
  const playVerdictTimerRef = useRef<number | null>(null);
  const shakeTimerRef = useRef<number | null>(null);

  useEffect(() => {
    mutedRef.current = muted;
  }, [muted]);

  const arena = data?.arena;
  const rounds = data?.rounds ?? [];
  const receipts = data?.receipts ?? [];
  const events = data?.events ?? [];
  const challengedRun = data?.challengedRun ?? null;

  const triggerShake = (mode: "soft" | "hard", flashSiren = false) => {
    if (shakeTimerRef.current !== null) {
      window.clearTimeout(shakeTimerRef.current);
    }
    setShakeMode(mode);
    if (flashSiren) setSirenFlash(true);
    shakeTimerRef.current = window.setTimeout(() => {
      setShakeMode(null);
      setSirenFlash(false);
      shakeTimerRef.current = null;
    }, 620);
  };

  // Reset per-arena state cleanly when navigating between slugs
  useEffect(() => {
    if (playVerdictTimerRef.current !== null) {
      window.clearTimeout(playVerdictTimerRef.current);
      playVerdictTimerRef.current = null;
    }
    if (shakeTimerRef.current !== null) {
      window.clearTimeout(shakeTimerRef.current);
      shakeTimerRef.current = null;
    }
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
    setShakeMode(null);
    setSirenFlash(false);
    return () => {
      if (playVerdictTimerRef.current !== null) {
        window.clearTimeout(playVerdictTimerRef.current);
        playVerdictTimerRef.current = null;
      }
      if (shakeTimerRef.current !== null) {
        window.clearTimeout(shakeTimerRef.current);
        shakeTimerRef.current = null;
      }
    };
  }, [slug]);

  // Dynamic document title (synced with Home.tsx on unmount)
  useEffect(() => {
    if (!arena) return;
    document.title = `HOTSEAT — ${arena.hostname}`;
    return () => {
      document.title = "HOTSEAT — Your landing page is about to get roasted live.";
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

    const wasScouting = prevStatusRef.current === "scouting";
    const wasLive = prevStatusRef.current === "live";
    const prevRound = prevRoundRef.current;
    const newlyJudged = judgedRounds.filter(
      (r) => !seenJudgedRoundsRef.current.has(r.roundNumber)
    );

    if (wasScouting && arena.status === "live") {
      playOnAirGong(mutedRef.current);
    }

    if (wasLive && (newlyJudged.length > 0 || (prevRound !== null && arena.currentRound > prevRound))) {
      const targetRound =
        newlyJudged[newlyJudged.length - 1] ??
        (prevRound !== null
          ? rounds.find((r) => r.roundNumber === prevRound && Boolean(r.judgeNote))
          : undefined);

      if (targetRound && targetRound.judgeNote) {
        const priorRound = findBestPriorRound(
          rounds,
          targetRound.roundNumber,
          targetRound.contradictionFlag
        );
        const delta = targetRound.scoreDelta ?? 0;

        if (targetRound.contradictionFlag) {
          playContradiction(mutedRef.current);
          triggerShake("hard", true);
        } else if (delta <= -8) {
          playScoreDown(mutedRef.current);
          triggerShake("soft", false);
        } else if (delta > 0) {
          playScoreUp(mutedRef.current);
          if (delta >= 15) {
            setConfettiKey((k) => k + 1);
          }
        } else if (delta < 0) {
          playScoreDown(mutedRef.current);
        }

        if (arena.status !== "finished" && !targetRound.contradictionFlag) {
          window.setTimeout(() => playStampSlam(mutedRef.current), 140);
        }

        if (arena.status === "finished" && arena.verdict) {
          if (playVerdictTimerRef.current !== null) {
            window.clearTimeout(playVerdictTimerRef.current);
          }
          const finalVerdict = arena.verdict;
          if (finalVerdict === "funded") {
            setConfettiKey((k) => k + 1);
          } else if (finalVerdict === "cooked") {
            triggerShake("hard", true);
          }
          // Delay 580ms so round sting & final verdict chord/gavel never collide
          playVerdictTimerRef.current = window.setTimeout(() => {
            playVerdictTimerRef.current = null;
            playVerdict(finalVerdict, mutedRef.current);
          }, 580);
        }

        setVerdictBeat({
          roundNumber: targetRound.roundNumber,
          scoreDelta: delta,
          judgeNote: targetRound.judgeNote,
          shortPunchline: targetRound.shortPunchline,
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

  // Auto-advance Verdict Beat after 4s unless a contradiction is caught (require Continue click)
  const beatRoundNumber = verdictBeat?.roundNumber ?? null;
  const beatHasContradiction = Boolean(verdictBeat?.contradictionFlag);
  useEffect(() => {
    if (beatRoundNumber === null || beatHasContradiction) return;
    const id = window.setTimeout(() => setVerdictBeat(null), 4000);
    return () => window.clearTimeout(id);
  }, [beatRoundNumber, beatHasContradiction]);

  const handleDismissVerdictBeat = () => {
    setVerdictBeat(null);
    // Invoke synchronously inside the Continue click gesture so browsers allow Round N+1 audio
    if (arena?.status === "live") {
      voiceDeskRef.current?.playActiveRoundAudio();
    }
  };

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
        persona: arena.persona,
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
        text: `Stamped run as ${res.playerName} ✓`,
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
          text: `Stamped run as ${res.playerName} ✓`,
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
          <div className="topbar-center">
            <div className="step-tracker" aria-label="Loading arena">
              {["00", "R1", "R2", "R3"].map((lbl, idx) => (
                <span key={lbl} className={`step-chip${idx === 0 ? " active" : ""}`}>
                  {lbl}
                </span>
              ))}
            </div>
          </div>
          <div className="topbar-right" />
        </header>
        <main className="ammo-stage" aria-busy="true">
          <div className="ammo-header">
            <span className="ammo-live-pill">
              <span className="verdict-dot live" aria-hidden="true" />
              CONNECTING
            </span>
            <span className="mono" style={{ fontSize: 12, color: "var(--ink-muted)" }}>
              0s
            </span>
          </div>
          <div className="ammo-title-row">
            <PersonaAvatar persona="vc" size={44} reaction="idle" />
            <h1 className="scouting-title">Opening arena {slug}…</h1>
          </div>
          <p className="ammo-quip">Syncing live broadcast stage…</p>
          <div className="ammo-grid">
            <div className="ammo-left">
              <div className="ammo-media-slot shimmer">
                <div className="ammo-skeleton-layer">
                  <Loader2 size={20} color="#FF3B30" className="spin" aria-hidden="true" />
                  <span>Connecting to live stream…</span>
                </div>
              </div>
            </div>
            <div className="ammo-right">
              <div className="scouting-steps">
                <div className="scouting-step active">
                  <span className="step-num">01 / 03</span>
                  <span>Reading live site</span>
                </div>
                <div className="scouting-step">
                  <span className="step-num">02 / 03</span>
                  <span>Pulling Reddit &amp; rivals</span>
                </div>
                <div className="scouting-step">
                  <span className="step-num">03 / 03</span>
                  <span>Loading Round 1 zinger</span>
                </div>
              </div>
              <div className="ammo-receipts-stream" />
            </div>
          </div>
          <div className="ammo-ticker">
            <span className="ammo-ticker-tag">[convex]</span>
            <span className="ammo-ticker-msg">Initializing scouting pipeline…</span>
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

  const personaCfg = getPersona(arena.persona);
  const renderVerdictBeat = (beat: VerdictBeatState) => {
    const isPos = beat.scoreDelta >= 0;
    const formattedDelta = isPos ? `+${beat.scoreDelta}` : `${beat.scoreDelta}`;
    const stampText =
      beat.contradictionFlag
        ? "CAUGHT IN 4K"
        : beat.shortPunchline || (isPos ? "BIG W" : "PURE COPE");
    const stampTone = beat.contradictionFlag
      ? "amber"
      : isPos
      ? "funded"
      : "cooked";
    const beatReaction =
      beat.contradictionFlag || beat.scoreDelta < 0
        ? "angry"
        : beat.scoreDelta >= 10
        ? "impressed"
        : "idle";
    return (
      <div className="verdict-beat-overlay" role="dialog" aria-modal="false">
      <section
        className="verdict-beat"
        aria-live="assertive"
        aria-label={`Round ${beat.roundNumber} verdict`}
      >
        <div style={{ display: "inline-flex", alignItems: "center", gap: 10 }}>
          <PersonaAvatar persona={personaCfg.id} size={42} reaction={beatReaction} />
          <div style={{ textAlign: "left" }}>
            <div className="mono" style={{ fontSize: 11, fontWeight: 700, color: personaCfg.accent }}>
              {personaCfg.name.toUpperCase()}
            </div>
            <div className="mono" style={{ fontSize: 10, color: "var(--muted)", letterSpacing: "0.06em" }}>
              ROUND {beat.roundNumber} REACTION
            </div>
          </div>
        </div>

        <div className={`rubber-stamp-slam ${stampTone}`}>{stampText}</div>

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

        {!beatHasContradiction && (
          <div className="beat-countdown-track" aria-hidden="true">
            <div className="beat-countdown-fill" />
          </div>
        )}

        <button
          type="button"
          className="btn-pill"
          onClick={handleDismissVerdictBeat}
        >
          <span>Continue</span>
          <ArrowRight size={14} aria-hidden="true" />
        </button>
      </section>
      </div>
    );
  };

  const stakesLabel = getDealStakesLabel(arena.score);
  const stakesTone =
    arena.score >= 70 ? "funded" : arena.score >= 45 ? "on_the_fence" : "cooked";
  const scoutingQuips = personaCfg.standbyQuips;
  const activeQuip = scoutingQuips[Math.floor(elapsedSec / 3) % scoutingQuips.length];
  const latestEvent = events[events.length - 1];
  const scoutingEmbedUrl = toEmbedViewerUrl(arena.liveViewUrl);

  return (
    <div
      className={`arena-shell${
        shakeMode === "hard"
          ? " shake-hard"
          : shakeMode === "soft"
          ? " shake-soft"
          : ""
      }${sirenFlash ? " siren-flash" : ""}`}
    >
      <ConfettiBurst triggerKey={confettiKey} />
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
            className="step-tracker"
            aria-label={
              arena.status === "finished"
                ? "All 3 rounds complete"
                : arena.status === "scouting"
                ? "Scouting site"
                : `Round ${Math.min(3, Math.max(1, arena.currentRound))} of 3`
            }
          >
            {(() => {
              const scoutDone = arena.status !== "scouting";
              const steps = [
                { key: "00", label: "00", done: scoutDone, active: arena.status === "scouting" },
                ...[1, 2, 3].map((rNum) => {
                  const r = rounds.find((x) => x.roundNumber === rNum);
                  const done =
                    Boolean(r?.judgeNote) || (arena.status === "finished" && Boolean(r));
                  const active =
                    arena.status === "live" && arena.currentRound === rNum && !done;
                  return { key: `R${rNum}`, label: `R${rNum}`, done, active };
                }),
              ];
              return steps.map((s) => (
                <span
                  key={s.key}
                  className={`step-chip${s.done ? " done" : s.active ? " active" : ""}`}
                  style={s.active ? { borderColor: personaCfg.accent, color: "#fff", background: personaCfg.accent } : undefined}
                >
                  {s.done ? <Check size={11} aria-hidden="true" /> : s.label}
                </span>
              ));
            })()}
          </div>
        </div>

        <div className="topbar-right">
          <div
            className="score-stack"
            aria-live="polite"
            aria-label={`Score ${arena.score} out of 100`}
          >
            <div className="score-readout">
              <span className={`valuation-tag hide-mobile ${stakesTone}`}>
                {stakesLabel}
              </span>
              <span className="score-label">SCORE</span>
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
            <div
              className="score-threshold-bar hide-mobile"
              title="45+ On the Fence · 70+ Funded"
              aria-hidden="true"
            >
              <span
                className={`score-threshold-fill ${
                  arena.score >= 70
                    ? "funded"
                    : arena.score >= 45
                    ? "on_the_fence"
                    : "cooked"
                }`}
                style={{ width: `${Math.max(0, Math.min(100, arena.score))}%` }}
              />
              <span className="score-tick" style={{ left: "45%" }} />
              <span className="score-tick funded" style={{ left: "70%" }} />
            </div>
          </div>

          <button
            type="button"
            className="btn-pill btn-share"
            onClick={handleCopyLink}
            aria-label={copied ? "Link copied" : "Copy shareable arena link"}
            title={copied ? "Copied" : "Share link"}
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
              aria-label="More arena actions"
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
                    <span>Pitched by {resolvedPlayerName} ✓</span>
                  </div>
                ) : isPlayer && auth.configured ? (
                  <button
                    type="button"
                    className="overflow-item"
                    role="menuitem"
                    onClick={() => void handleStampProfile(false)}
                  >
                    <Award size={14} aria-hidden="true" />
                    <span>Save run to profile</span>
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
                  <span>Debug &amp; Logs</span>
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
            Challenging{" "}
            <strong style={{ color: "var(--ink)" }}>
              {challengedRun.playerName || "Pitcher"}
            </strong>
            &apos;s{" "}
            <strong className="mono" style={{ color: "var(--ink)" }}>
              {challengedRun.score}/100
            </strong>
          </span>
        </div>
      )}

      {arena.status === "scouting" && (
        <main className="ammo-stage" aria-live="polite">
          <div className="ammo-header">
            <span className="ammo-live-pill">
              <span className="verdict-dot live" aria-hidden="true" />
              LOADING AMMO
            </span>
            <span className="mono" style={{ fontSize: 12, color: "var(--ink-muted)" }}>
              {elapsedSec}s
            </span>
          </div>

          <div className="ammo-title-row">
            <PersonaAvatar persona={personaCfg.id} size={44} reaction="speaking" />
            <h1 className="scouting-title">
              Digging up dirt on {arena.hostname}
            </h1>
          </div>
          <p className="ammo-quip">{activeQuip}</p>

          <div className="ammo-grid">
            <div className="ammo-left">
              <div className="ammo-media-slot">
                {/* Layer 0: Skeleton */}
                <div className="ammo-skeleton-layer">
                  <Loader2 size={20} color="#FF3B30" className="spin" aria-hidden="true" />
                  <span>Opening live browser &amp; reading landing page…</span>
                </div>

                {/* Layer 1: OG Site Preview */}
                {arena.sitePreview && (
                  <div
                    className="ammo-site-layer"
                    style={{ opacity: scoutingEmbedUrl ? 0.2 : 1 }}
                  >
                    {arena.sitePreview.ogImage && (
                      <img
                        src={arena.sitePreview.ogImage}
                        alt={`${arena.hostname} preview`}
                        className="ammo-site-og-fill"
                      />
                    )}
                    <div className="ammo-site-overlay">
                      {arena.sitePreview.faviconUrl && (
                        <img
                          src={arena.sitePreview.faviconUrl}
                          alt=""
                          width={18}
                          height={18}
                          className="ammo-favicon"
                        />
                      )}
                      <div style={{ minWidth: 0 }}>
                        <div className="ammo-site-title">{arena.sitePreview.title}</div>
                        {arena.sitePreview.description && (
                          <div className="ammo-site-desc">{arena.sitePreview.description}</div>
                        )}
                      </div>
                    </div>
                  </div>
                )}

                {/* Layer 2: Live Anchor Scrape iframe stacked on top of SAME 16:9 slot */}
                {scoutingEmbedUrl && (
                  <div className="ammo-live-layer">
                    <span className="ammo-badge-live">
                      <span className="verdict-dot live" aria-hidden="true" />
                      LIVE SCRAPE
                    </span>
                    <iframe
                      src={scoutingEmbedUrl}
                      title={`Live browser loading ${arena.hostname}`}
                      sandbox="allow-same-origin allow-scripts"
                    />
                  </div>
                )}
              </div>
            </div>

            <div className="ammo-right">
              <div className="scouting-steps">
                <div className={`scouting-step ${hasSiteStepDone ? "done" : "active"}`}>
                  <span className="step-num">
                    {hasSiteStepDone ? <Check size={12} color="#10B981" /> : "01 / 03"}
                  </span>
                  <span>Reading live site</span>
                </div>
                <div
                  className={`scouting-step ${
                    hasMarketStepDone ? "done" : hasSiteStepDone ? "active" : ""
                  }`}
                >
                  <span className="step-num">
                    {hasMarketStepDone ? <Check size={12} color="#10B981" /> : "02 / 03"}
                  </span>
                  <span>Pulling Reddit &amp; rivals</span>
                </div>
                <div className={`scouting-step ${hasMarketStepDone ? "active" : ""}`}>
                  <span className="step-num">03 / 03</span>
                  <span>Loading Round 1 zinger</span>
                </div>
              </div>

              <div className="ammo-receipts-stream">
                {receipts.slice(0, 3).map((r) => (
                  <div key={r._id} className="ammo-receipt-slap">
                    <span className="ammo-intel-label">
                      INTEL LOCKED · [{r.kind.toUpperCase()}]
                    </span>
                    <span className="ammo-intel-title">{r.title}</span>
                  </div>
                ))}
              </div>
            </div>
          </div>

          <div className="ammo-ticker">
            <span className="ammo-ticker-tag">
              [{latestEvent?.partner ?? "convex"}]
            </span>
            <span className="ammo-ticker-msg">
              {latestEvent?.message ?? "Initializing scouting pipeline…"}
            </span>
          </div>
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
              onClick={() => void handleStartNewRun()}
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

          <main className={`stage-layout${arena.status === "finished" ? " is-finished" : ""}`}>
            <div
              className={`stage-primary ${mobileTab !== "stage" ? "mobile-hide" : ""}`}
              style={{ position: "relative" }}
            >
              {verdictBeat && renderVerdictBeat(verdictBeat)}

              {arena.status === "live" ? (
                <VoiceDesk
                  key={arena.slug}
                  ref={voiceDeskRef}
                  slug={arena.slug}
                  hostname={arena.hostname}
                  hostClientKey={myClientKey}
                  status={arena.status}
                  currentRound={arena.currentRound}
                  rounds={rounds}
                  isSpectator={isSpectator}
                  isBeatActive={Boolean(verdictBeat)}
                  muted={muted}
                  onToggleMute={() => setMuted((m) => !m)}
                  persona={arena.persona}
                  onPitchYourself={() =>
                    void handleStartNewRun({ challengeSlug: arena.slug })
                  }
                  pitchRetrying={retrying}
                />
              ) : (
                !verdictBeat && (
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
                        <Award size={12} aria-hidden="true" />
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
                            ? `BEAT RECORD (+${arena.score - challengedRun.score})`
                            : arena.score === challengedRun.score
                            ? `TIED ${challengedRun.score}/100`
                            : `Challenged ${
                                challengedRun.playerName || "Pitcher"
                              }'s ${challengedRun.score}/100`}
                        </a>
                      )}
                    </div>

                    <div className="verdict-inline-score tabular">
                      {arena.score}/100
                    </div>

                    <div className="player-badge-inline">
                      {resolvedPlayerName ? (
                        <>
                          <ShieldCheck size={13} color="#10B981" aria-hidden="true" />
                          <span>Pitched by {resolvedPlayerName} ✓</span>
                        </>
                      ) : (
                        <span>Guest Pitcher</span>
                      )}
                    </div>

                    <div style={{ fontSize: 13, color: "var(--muted)" }}>
                      Round scores: {scoreTrajectory.join(" → ")} · {arena.fundVotes}{" "}
                      Fund · {arena.passVotes} Pass
                      {contradictionCount > 0
                        ? ` · ${contradictionCount} caught`
                        : ""}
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
                              {retrying
                                ? "Starting…"
                                : `Try to Beat ${arena.score}/100`}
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
                            <span>Share Verdict Card</span>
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
                                  persona: arena.persona,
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
                            <span>{retrying ? "Restarting…" : "Run Again"}</span>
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
                              PITCH:{" "}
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
                              JUDGE NOTE:{" "}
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
                )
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
          persona={arena.persona}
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
