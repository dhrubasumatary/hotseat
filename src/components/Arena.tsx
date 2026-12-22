import { useAction, useConvexAuth, useMutation, useQuery } from "convex/react";
import {
  ArrowLeft,
  Award,
  Check,
  Copy,
  Flame,
  Loader2,
  ShieldCheck,
} from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { api } from "../../convex/_generated/api";
import { useOptionalAuth } from "../auth/AuthBridge";
import { LiveBrowserPane } from "./LiveBrowserPane";
import { ReceiptsPanel } from "./ReceiptsPanel";
import { ScoreCardModal } from "./ScoreCardModal";
import { VoiceDesk } from "./VoiceDesk";

interface ArenaProps {
  slug: string;
  onNavigateHome: () => void;
}

export function Arena({ slug, onNavigateHome }: ArenaProps) {
  const data = useQuery(api.arenas.getArenaBySlug, { slug });
  const castVote = useMutation(api.arenas.castVote);
  const claimArenaVerified = useAction(api.arenas.claimArenaVerified);
  const auth = useOptionalAuth();
  const { isAuthenticated: convexAuthenticated } = useConvexAuth();
  const autoClaimStartedRef = useRef(false);

  const [myVote, setMyVote] = useState<"fund" | "pass" | null>(null);
  const [copied, setCopied] = useState(false);
  const [showModal, setShowModal] = useState(false);
  const [scoreAnim, setScoreAnim] = useState<"flash-up" | "flash-down" | "">("");
  const [claimMessage, setClaimMessage] = useState<string | null>(null);

  const prevScoreRef = useRef<number | null>(null);
  const prevStatusRef = useRef<string | null>(null);

  const arena = data?.arena;
  const rounds = data?.rounds ?? [];
  const receipts = data?.receipts ?? [];
  const events = data?.events ?? [];

  useEffect(() => {
    if (!arena) return;
    if (prevScoreRef.current !== null && prevScoreRef.current !== arena.score) {
      const dir = arena.score >= prevScoreRef.current ? "flash-up" : "flash-down";
      setScoreAnim(dir);
      const t = window.setTimeout(() => setScoreAnim(""), 900);
      prevScoreRef.current = arena.score;
      return () => window.clearTimeout(t);
    }
    prevScoreRef.current = arena.score;
  }, [arena?.score]); // eslint-disable-line react-hooks/exhaustive-deps

  // Auto-open Final Verdict Modal only when transitioning live -> finished in real time
  useEffect(() => {
    if (!arena) return;
    if (prevStatusRef.current === "live" && arena.status === "finished") {
      setShowModal(true);
    }
    prevStatusRef.current = arena.status;
  }, [arena?.status]); // eslint-disable-line react-hooks/exhaustive-deps

  const handleCopyLink = async () => {
    try {
      await navigator.clipboard.writeText(`${window.location.origin}/arena/${slug}`);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      // Ignore
    }
  };

  const handleCastVote = async (choice: "fund" | "pass") => {
    setMyVote(choice);
    let clientKey = "anon";
    try {
      clientKey = window.localStorage.getItem("hotseat_client_key") || "anon";
    } catch {
      // Ignore
    }
    try {
      await castVote({ slug, choice, clientKey });
    } catch {
      // Ignore transient cooldown or network errors
    }
  };

  const handleClaimBadge = async () => {
    setClaimMessage(null);
    if (!auth.configured) {
      setClaimMessage("Configure VITE_WORKOS_CLIENT_ID to enable Founder Badge verification.");
      return;
    }
    if (!auth.isAuthenticated) {
      await auth.signIn(`/arena/${slug}?claim=1`);
      return;
    }
    try {
      const res = await claimArenaVerified({ slug });
      setClaimMessage(`Verified badge claimed as ${res.ownerName}.`);
    } catch (err) {
      setClaimMessage(
        err instanceof Error ? err.message : "Could not claim badge."
      );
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
        setClaimMessage(`Verified badge claimed as ${res.ownerName}.`);
      })
      .catch((err) => {
        setClaimMessage(
          err instanceof Error ? err.message : "Could not claim badge."
        );
      });
  }, [convexAuthenticated, arena, slug, claimArenaVerified]);

  if (data === undefined) {
    return (
      <div className="arena-shell">
        <header className="studio-header">
          <div className="brand-mark">
            <span className="on-air-dot" aria-hidden="true" />
            HOTSEAT
          </div>
        </header>
        <div style={{ padding: 48, textAlign: "center" }}>
          <Loader2
            size={28}
            color="#FF3B30"
            style={{ animation: "spin 1s linear infinite" }}
            aria-hidden="true"
          />
          <p className="mono" style={{ fontSize: 13, color: "var(--muted)" }}>
            Connecting to Convex arena stream {slug}…
          </p>
        </div>
      </div>
    );
  }

  if (data === null || !arena) {
    return (
      <div className="arena-shell">
        <header className="studio-header">
          <a
            href="/"
            className="btn"
            onClick={(e) => {
              if (!e.metaKey && !e.ctrlKey && !e.shiftKey && !e.altKey) {
                e.preventDefault();
                onNavigateHome();
              }
            }}
          >
            <ArrowLeft size={14} aria-hidden="true" /> Back to Arenas
          </a>
        </header>
        <div style={{ padding: 48, textAlign: "center" }}>
          <h2 className="display">Arena {slug} not found</h2>
          <p style={{ color: "var(--muted)" }}>
            Check the slug or launch a new startup into the Hotseat.
          </p>
        </div>
      </div>
    );
  }

  const contradictionCount = rounds.filter((r) => Boolean(r.contradictionFlag)).length;
  const lastGradedRound = [...rounds].reverse().find((r) => Boolean(r.judgeNote));

  const scoreTrajectory: number[] = [50];
  let running = 50;
  for (const r of rounds) {
    if (typeof r.scoreDelta === "number") {
      running = Math.max(0, Math.min(100, running + r.scoreDelta));
      scoreTrajectory.push(running);
    }
  }

  return (
    <div className="arena-shell">
      <header className="studio-header">
        <div className="header-left">
          <a
            href="/"
            className="btn"
            style={{ padding: "5px 9px" }}
            aria-label="Back to Arenas"
            onClick={(e) => {
              if (!e.metaKey && !e.ctrlKey && !e.shiftKey && !e.altKey) {
                e.preventDefault();
                onNavigateHome();
              }
            }}
          >
            <ArrowLeft size={14} aria-hidden="true" />
            <span className="hide-mobile">ARENAS</span>
          </a>
          <div className="brand-mark">
            <Flame size={16} color="#FF3B30" style={{ flexShrink: 0 }} aria-hidden="true" />
            <span className="hide-mobile" translate="no">
              HOTSEAT
            </span>
            <span className="brand-host" translate="no">
              {arena.hostname}
            </span>
          </div>
        </div>

        <div className="header-actions">
          <span
            className={`pill ${
              arena.status === "finished" && arena.verdict
                ? arena.verdict
                : "live"
            }`}
          >
            <span
              className={`on-air-dot ${
                arena.status === "live" || arena.status === "scouting" ? "" : "idle"
              }`}
              aria-hidden="true"
            />
            {arena.status === "scouting"
              ? "SCOUTING"
              : arena.status === "live"
              ? "ON AIR"
              : arena.verdict
              ? arena.verdict.replace(/_/g, " ")
              : arena.status}
          </span>

          <button type="button" className="btn" onClick={handleCopyLink} aria-label="Copy shareable arena link">
            {copied ? <Check size={13} aria-hidden="true" /> : <Copy size={13} aria-hidden="true" />}
            <span>{copied ? "Copied" : "Share"}</span>
          </button>

          {arena.ownerId ? (
            <span className="pill funded">
              <ShieldCheck size={12} aria-hidden="true" />
              <span className="hide-mobile">FOUNDER: {arena.ownerName || "VERIFIED"}</span>
              <span className="hide-desktop">VERIFIED</span>
            </span>
          ) : (
            <button
              type="button"
              className="btn"
              onClick={handleClaimBadge}
              title="Optional WorkOS AuthKit founder verification"
            >
              <Award size={13} color="#10B981" aria-hidden="true" />
              <span>{auth.isAuthenticated ? "Claim" : "Claim Badge"}</span>
            </button>
          )}
        </div>
      </header>

      <div className="arena-control-bar">
        <div className="round-stepper">
          {[1, 2, 3].map((rNum) => {
            const r = rounds.find((x) => x.roundNumber === rNum);
            const isDone = Boolean(r?.judgeNote);
            const isCurrent = arena.status === "live" && arena.currentRound === rNum;
            return (
              <span
                key={rNum}
                className={`round-dot ${isCurrent ? "active" : isDone ? "done" : ""}`}
              >
                R{rNum} {isDone ? "✓" : isCurrent ? "● LIVE" : ""}
              </span>
            );
          })}
        </div>

        {claimMessage && (
          <span aria-live="polite" className="mono" style={{ fontSize: 11, color: "var(--emerald)" }}>
            {claimMessage}
          </span>
        )}

        <div className={`score-gauge ${scoreAnim}`}>
          <span style={{ fontSize: 11, color: "var(--muted)" }}>
            SCORE
          </span>
          <span
            style={{
              fontSize: 17,
              fontWeight: 700,
              color:
                arena.score >= 70
                  ? "var(--emerald)"
                  : arena.score >= 45
                  ? "var(--amber)"
                  : "var(--red)",
            }}
          >
            {arena.score}/100
          </span>
        </div>
      </div>

      <main className="broadcast-grid">
        <LiveBrowserPane
          url={arena.url}
          hostname={arena.hostname}
          status={arena.status}
          liveViewUrl={arena.liveViewUrl}
          pageHeadline={arena.pageHeadline}
          sitePreview={arena.sitePreview}
          events={events}
        />

        <VoiceDesk
          slug={arena.slug}
          hostname={arena.hostname}
          status={arena.status}
          score={arena.score}
          verdict={arena.verdict}
          currentRound={arena.currentRound}
          rounds={rounds}
          errorMessage={arena.errorMessage}
          onOpenScoreCard={() => setShowModal(true)}
        />

        <ReceiptsPanel
          slug={arena.slug}
          status={arena.status}
          receipts={receipts}
          rounds={rounds}
          totalCostMicroUsd={arena.totalCostMicroUsd}
          fundVotes={arena.fundVotes}
          passVotes={arena.passVotes}
          hasLiveView={Boolean(arena.liveViewUrl)}
          hasSitePreview={Boolean(arena.sitePreview)}
          hasVoiceAudio={rounds.some((r) => Boolean(r.vcAudioUrl))}
          onCastVote={handleCastVote}
          myVote={myVote}
        />
      </main>

      {showModal && arena.status === "finished" && (
        <ScoreCardModal
          slug={arena.slug}
          hostname={arena.hostname}
          score={arena.score}
          verdict={
            arena.verdict ??
            (arena.score >= 70
              ? "funded"
              : arena.score >= 45
              ? "on_the_fence"
              : "cooked")
          }
          fundVotes={arena.fundVotes}
          passVotes={arena.passVotes}
          scoreTrajectory={scoreTrajectory}
          sharpestQuote={lastGradedRound?.judgeNote ?? rounds[0]?.vcQuestion}
          contradictionCount={contradictionCount}
          ownerName={arena.ownerName}
          onClose={() => setShowModal(false)}
        />
      )}
    </div>
  );
}
