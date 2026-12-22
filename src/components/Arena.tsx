import * as Sentry from "@sentry/react";
import { useAction, useConvexAuth, useMutation, useQuery } from "convex/react";
import {
  Activity,
  AlertTriangle,
  ArrowLeft,
  Award,
  Check,
  CheckCircle2,
  Copy,
  Flame,
  Loader2,
  RotateCcw,
  Share2,
  ShieldCheck,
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

function getClientKey(): string {
  try {
    return window.localStorage.getItem("hotseat_client_key") || "anon";
  } catch {
    return "anon";
  }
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
  const [mobileTab, setMobileTab] = useState<"stage" | "evidence" | "site">("stage");
  const [scoreAnim, setScoreAnim] = useState<"flash-up" | "flash-down" | "">("");
  const [claimMessage, setClaimMessage] = useState<string | null>(null);
  const [retrying, setRetrying] = useState(false);
  const [elapsedSec, setElapsedSec] = useState(0);

  const prevScoreRef = useRef<number | null>(null);
  const prevStatusRef = useRef<string | null>(null);
  const autoClaimStartedRef = useRef(false);

  const arena = data?.arena;
  const rounds = data?.rounds ?? [];
  const receipts = data?.receipts ?? [];
  const events = data?.events ?? [];

  // Reset per-arena state cleanly when navigating between slugs
  useEffect(() => {
    prevScoreRef.current = null;
    prevStatusRef.current = null;
    autoClaimStartedRef.current = false;
    setMyVote(null);
    setShowModal(false);
    setInspectorOpen(false);
    setMobileTab("stage");
    setClaimMessage(null);
    setScoreAnim("");
  }, [slug]);

  // Dynamic document title
  useEffect(() => {
    if (!arena) return;
    document.title = `HOTSEAT — ${arena.hostname}`;
    return () => {
      document.title = "HOTSEAT — Live AI VC Pitch Interrogation";
    };
  }, [arena?.hostname]); // eslint-disable-line react-hooks/exhaustive-deps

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
      // Ignore clipboard failures
    }
  };

  const handleCastVote = async (choice: "fund" | "pass") => {
    setMyVote(choice);
    try {
      await castVote({ slug, choice, clientKey: getClientKey() });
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
        clientKey: getClientKey(),
      });
      onOpenArena(res.slug);
    } catch (err) {
      Sentry.captureException(err);
      setClaimMessage(
        err instanceof Error ? err.message : "Could not restart arena."
      );
      setRetrying(false);
    }
  };

  const handleClaimBadge = async () => {
    setClaimMessage(null);
    if (!auth.configured) {
      setClaimMessage("Founder verification is not configured yet.");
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
      Sentry.captureException(err);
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
        Sentry.captureException(err);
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
            Opening arena {slug}…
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
            Check the link or drop a new startup URL into the Hotseat.
          </p>
        </div>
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
    .sort((a, b) => Math.abs(b.scoreDelta ?? 0) - Math.abs(a.scoreDelta ?? 0))[0]?.judgeNote;

  const marketCount = receipts.filter((r) => r.kind !== "memory").length;
  const hasSiteStepDone = Boolean(arena.sitePreview);
  const hasMarketStepDone = events.some(
    (e) =>
      e.partner === "treg" &&
      (e.message.includes("returned") ||
        e.message.includes("found") ||
        e.message.includes("error"))
  );

  const verdictLabel = (arena.verdict || "cooked").replace(/_/g, " ").toUpperCase();

  return (
    <div className="arena-shell">
      <header className="studio-header">
        <div className="header-left">
          <a
            href="/"
            className="btn"
            style={{ padding: "5px 10px" }}
            aria-label="Back to arenas"
            onClick={(e) => {
              if (!e.metaKey && !e.ctrlKey && !e.shiftKey && !e.altKey) {
                e.preventDefault();
                onNavigateHome();
              }
            }}
          >
            <ArrowLeft size={14} aria-hidden="true" />
            <span className="hide-mobile">Arenas</span>
          </a>
          <div className="brand-mark">
            <Flame size={16} color="#FF3B30" aria-hidden="true" />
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
                : arena.status === "error"
                ? "cooked"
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
              ? "PREPARING"
              : arena.status === "live"
              ? "ON AIR"
              : arena.verdict
              ? arena.verdict.replace(/_/g, " ")
              : arena.status}
          </span>

          <button
            type="button"
            className="btn"
            onClick={handleCopyLink}
            aria-label="Copy shareable arena link"
          >
            {copied ? (
              <Check size={13} aria-hidden="true" />
            ) : (
              <Copy size={13} aria-hidden="true" />
            )}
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
              title="Verify your founder badge"
            >
              <Award size={13} color="#10B981" aria-hidden="true" />
              <span>{auth.isAuthenticated ? "Claim" : "Claim Badge"}</span>
            </button>
          )}

          <button
            type="button"
            className="btn"
            onClick={() => setInspectorOpen(true)}
            aria-label="Open stack inspector drawer"
          >
            <Activity size={13} color="#8B92A0" aria-hidden="true" />
            <span className="hide-mobile">Inspector</span>
          </button>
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
          <span
            aria-live="polite"
            className="mono"
            style={{ fontSize: 11, color: "var(--emerald)" }}
          >
            {claimMessage}
          </span>
        )}

        <div className={`score-gauge ${scoreAnim}`}>
          <span style={{ fontSize: 11, color: "var(--muted)" }}>SCORE</span>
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

      {/* State-Specific Arena Views */}
      {arena.status === "scouting" && (
        <main className="centered-stage">
          <div className="scouting-card">
            <Loader2
              size={28}
              color="#FF3B30"
              style={{ animation: "spin 1s linear infinite" }}
              aria-hidden="true"
            />
            <h1 className="display" style={{ fontSize: 26, margin: "12px 0 6px" }}>
              Setting up the Hotseat for {arena.hostname}
            </h1>
            <p style={{ color: "var(--muted)", fontSize: 14, margin: "0 0 22px" }}>
              We inspect your live site, gather real criticism, and write Round 1 before putting you on air.
            </p>

            <div className="scouting-steps">
              <div className={`scouting-step ${hasSiteStepDone ? "done" : "active"}`}>
                {hasSiteStepDone ? (
                  <CheckCircle2 size={16} color="#10B981" aria-hidden="true" />
                ) : (
                  <Loader2 size={15} style={{ animation: "spin 1s linear infinite" }} aria-hidden="true" />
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
                  <Loader2 size={15} style={{ animation: "spin 1s linear infinite" }} aria-hidden="true" />
                ) : (
                  <span className="step-dot" aria-hidden="true" />
                )}
                <span>Pulling criticism &amp; competitors</span>
              </div>
              <div className={`scouting-step ${hasMarketStepDone ? "active" : ""}`}>
                {hasMarketStepDone ? (
                  <Loader2 size={15} style={{ animation: "spin 1s linear infinite" }} aria-hidden="true" />
                ) : (
                  <span className="step-dot" aria-hidden="true" />
                )}
                <span>Writing Round 1 grill</span>
              </div>
            </div>

            {elapsedSec >= 20 && (
              <div
                className="mono"
                style={{ fontSize: 11, color: "var(--muted)", marginTop: 16 }}
              >
                Still working ({elapsedSec}s elapsed) — larger sites take a few extra seconds.
              </div>
            )}
          </div>
        </main>
      )}

      {arena.status === "error" && (
        <main className="centered-stage">
          <div className="scouting-card">
            <AlertTriangle size={28} color="#FF3B30" aria-hidden="true" />
            <h1 className="display" style={{ fontSize: 24, margin: "12px 0 8px" }}>
              Couldn&apos;t finish preparing this round
            </h1>
            <p style={{ color: "var(--muted)", fontSize: 14, margin: "0 0 22px", lineHeight: 1.5 }}>
              {arena.errorMessage || "Something interrupted the session before it could complete."}
            </p>
            <div style={{ display: "flex", gap: 10, justifyContent: "center", flexWrap: "wrap" }}>
              <button
                type="button"
                className="btn btn-primary"
                onClick={handleRetry}
                disabled={retrying}
              >
                <RotateCcw size={14} aria-hidden="true" />
                {retrying ? "Restarting…" : "Try Again"}
              </button>
              <button type="button" className="btn" onClick={onNavigateHome}>
                <ArrowLeft size={14} aria-hidden="true" />
                Back to Arenas
              </button>
            </div>
          </div>
        </main>
      )}

      {arena.status === "live" && (
        <>
          <div className="mobile-arena-tabs" role="tablist" aria-label="Arena views">
            <button
              type="button"
              role="tab"
              aria-selected={mobileTab === "stage"}
              className={`mobile-tab-btn ${mobileTab === "stage" ? "active" : ""}`}
              onClick={() => setMobileTab("stage")}
            >
              Interrogation
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={mobileTab === "evidence"}
              className={`mobile-tab-btn ${mobileTab === "evidence" ? "active" : ""}`}
              onClick={() => setMobileTab("evidence")}
            >
              Evidence ({marketCount})
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={mobileTab === "site"}
              className={`mobile-tab-btn ${mobileTab === "site" ? "active" : ""}`}
              onClick={() => setMobileTab("site")}
            >
              Live Site
            </button>
          </div>

          <main className="broadcast-stage-grid">
            <div className={`stage-col ${mobileTab !== "stage" ? "mobile-hidden" : ""}`}>
              <VoiceDesk
                key={arena.slug}
                slug={arena.slug}
                status={arena.status}
                currentRound={arena.currentRound}
                rounds={rounds}
              />
            </div>

            <aside className="context-rail">
              <div className={mobileTab !== "site" ? "mobile-hidden" : ""}>
                <LiveBrowserPane
                  url={arena.url}
                  hostname={arena.hostname}
                  status={arena.status}
                  liveViewUrl={arena.liveViewUrl}
                  pageHeadline={arena.pageHeadline}
                  sitePreview={arena.sitePreview}
                />
              </div>

              <div className={mobileTab !== "evidence" ? "mobile-hidden" : ""}>
                <ReceiptsPanel
                  status={arena.status}
                  receipts={receipts}
                  rounds={rounds}
                  fundVotes={arena.fundVotes}
                  passVotes={arena.passVotes}
                  onCastVote={handleCastVote}
                  myVote={myVote}
                />
              </div>
            </aside>
          </main>
        </>
      )}

      {arena.status === "finished" && (
        <main className="verdict-layout">
          {/* Verdict-First Hero Banner */}
          <section className={`verdict-hero ${arena.verdict || "cooked"}`}>
            <div className="verdict-hero-left">
              <span className={`pill ${arena.verdict || "cooked"}`} style={{ fontSize: 11 }}>
                <Award size={12} aria-hidden="true" />
                {verdictLabel}
              </span>
              <div className="verdict-score mono">{arena.score}/100</div>
              <div style={{ fontSize: 13, color: "var(--muted)" }}>
                Score path: {scoreTrajectory.join(" → ")} · {arena.fundVotes} Fund ·{" "}
                {arena.passVotes} Pass
                {contradictionCount > 0 ? ` · ${contradictionCount} caught` : ""}
              </div>
            </div>
            <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
              <button
                type="button"
                className="btn btn-primary"
                onClick={() => setShowModal(true)}
              >
                <Share2 size={14} aria-hidden="true" />
                Share / Export PNG
              </button>
              <button type="button" className="btn" onClick={handleRetry} disabled={retrying}>
                <RotateCcw size={14} aria-hidden="true" />
                Run Again
              </button>
            </div>
          </section>

          <div className="broadcast-stage-grid" style={{ padding: 0 }}>
            <section className="pane">
              <div className="pane-header">
                <span>FULL 3-ROUND INTERROGATION</span>
                <span className="mono" style={{ fontSize: 10 }}>
                  {rounds.length} ROUNDS
                </span>
              </div>
              <div className="pane-body" style={{ gap: 12 }}>
                {rounds.map((r) => (
                  <div key={r._id} className="round-recap-card">
                    <div className="round-recap-head">
                      <div style={{ display: "inline-flex", alignItems: "center", gap: 6, flexWrap: "wrap" }}>
                        <span className="mono" style={{ fontSize: 11, fontWeight: 700 }}>
                          ROUND {r.roundNumber}
                        </span>
                        {r.targetWeakness && (
                          <span className="pill amber" style={{ padding: "1px 7px", fontSize: 10 }}>
                            {r.targetWeakness}
                          </span>
                        )}
                      </div>
                      {typeof r.scoreDelta === "number" && (
                        <span
                          className={`pill ${r.scoreDelta >= 0 ? "funded" : "cooked"}`}
                          style={{ padding: "1px 7px", fontSize: 10 }}
                        >
                          {r.scoreDelta >= 0 ? `+${r.scoreDelta}` : r.scoreDelta} pts
                        </span>
                      )}
                    </div>
                    <div
                      className="display"
                      style={{ fontSize: 18, fontWeight: 600, color: "#F7F8FA", lineHeight: 1.35 }}
                    >
                      “{r.vcQuestion}”
                    </div>
                    {r.founderTranscript && (
                      <div style={{ fontSize: 13, color: "var(--ink)", lineHeight: 1.5 }}>
                        <strong className="mono" style={{ fontSize: 10, color: "var(--muted)" }}>
                          DEFENSE:{" "}
                        </strong>
                        {r.founderTranscript}
                      </div>
                    )}
                    {r.judgeNote && (
                      <div style={{ fontSize: 13, color: "var(--muted)", lineHeight: 1.5 }}>
                        <strong className="mono" style={{ fontSize: 10, color: "var(--ink)" }}>
                          NOTE:{" "}
                        </strong>
                        {r.judgeNote}
                      </div>
                    )}
                    {r.contradictionFlag && (
                      <div className="contradiction-banner">
                        <AlertTriangle size={14} style={{ flexShrink: 0, marginTop: 2 }} aria-hidden="true" />
                        <span>{r.contradictionFlag}</span>
                      </div>
                    )}
                  </div>
                ))}
              </div>
            </section>

            <aside className="context-rail">
              <LiveBrowserPane
                url={arena.url}
                hostname={arena.hostname}
                status={arena.status}
                liveViewUrl={arena.liveViewUrl}
                pageHeadline={arena.pageHeadline}
                sitePreview={arena.sitePreview}
              />
              <ReceiptsPanel
                status={arena.status}
                receipts={receipts}
                rounds={rounds}
                fundVotes={arena.fundVotes}
                passVotes={arena.passVotes}
                onCastVote={handleCastVote}
                myVote={myVote}
              />
            </aside>
          </div>
        </main>
      )}

      {inspectorOpen && (
        <InspectorDrawer
          slug={arena.slug}
          status={arena.status}
          anchorSessionId={arena.anchorSessionId}
          hasLiveView={Boolean(arena.liveViewUrl)}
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
          verdict={arena.verdict || "cooked"}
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
