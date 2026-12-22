import { useMutation } from "convex/react";
import {
  AlertTriangle,
  Award,
  Keyboard,
  Loader2,
  Mic,
  MicOff,
  Pause,
  Play,
  Send,
  Volume2,
  VolumeX,
} from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { api } from "../../convex/_generated/api";
import { useVoiceDefense } from "../hooks/useVoiceDefense";

interface RoundRow {
  _id: string;
  roundNumber: number;
  vcQuestion: string;
  vcAudioUrl: string | null;
  founderTranscript?: string;
  scoreDelta?: number;
  judgeNote?: string;
  contradictionFlag?: string;
  targetWeakness?: string;
}

interface VoiceDeskProps {
  slug: string;
  hostname: string;
  status: "scouting" | "live" | "finished" | "error";
  score: number;
  verdict?: "funded" | "on_the_fence" | "cooked";
  currentRound: number;
  rounds: RoundRow[];
  errorMessage?: string;
  onOpenScoreCard: () => void;
}

export function VoiceDesk({
  slug,
  hostname,
  status,
  score,
  verdict,
  currentRound,
  rounds,
  errorMessage,
  onOpenScoreCard,
}: VoiceDeskProps) {
  const submitDefense = useMutation(api.arenas.submitDefenseTranscript);
  const voice = useVoiceDefense();

  const [typedMode, setTypedMode] = useState(false);
  const [draftTranscript, setDraftTranscript] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [muted, setMuted] = useState(false);
  const [vcSpeaking, setVcSpeaking] = useState(false);
  const [audioProgress, setAudioProgress] = useState(0);
  const [audioDuration, setAudioDuration] = useState(0);
  const [autoplayBlocked, setAutoplayBlocked] = useState(false);

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const playedRoundsRef = useRef<Set<number>>(new Set());

  const activeRound =
    rounds.find((r) => r.roundNumber === currentRound) ??
    rounds[rounds.length - 1];

  const isWaitingForGrading = Boolean(
    activeRound?.founderTranscript && status === "live"
  );

  useEffect(() => {
    if (voice.liveTranscript) {
      setDraftTranscript(voice.liveTranscript);
    }
  }, [voice.liveTranscript]);

  useEffect(() => {
    setDraftTranscript("");
    setSubmitError(null);
    setAudioProgress(0);
    setAudioDuration(0);
    setAutoplayBlocked(false);
    voice.resetTranscript();
  }, [currentRound]); // eslint-disable-line react-hooks/exhaustive-deps

  // Auto-play AssemblyAI TTS-1.1 audio once when a new live round arrives
  useEffect(() => {
    if (!activeRound || muted || status !== "live") return;
    if (playedRoundsRef.current.has(activeRound.roundNumber)) return;
    if (activeRound.founderTranscript) return;

    if (activeRound.vcAudioUrl && audioRef.current) {
      playedRoundsRef.current.add(activeRound.roundNumber);
      audioRef.current.src = activeRound.vcAudioUrl;
      audioRef.current
        .play()
        .then(() => {
          setVcSpeaking(true);
          setAutoplayBlocked(false);
        })
        .catch(() => {
          setVcSpeaking(false);
          setAutoplayBlocked(true);
        });
    }
  }, [activeRound, muted, status]);

  const toggleVcAudio = useCallback(() => {
    if (!activeRound) return;
    if (activeRound.vcAudioUrl && audioRef.current) {
      const audio = audioRef.current;
      if (!audio.paused) {
        audio.pause();
        setVcSpeaking(false);
        return;
      }
      if (audio.src !== activeRound.vcAudioUrl) {
        audio.src = activeRound.vcAudioUrl;
      }
      audio
        .play()
        .then(() => {
          setVcSpeaking(true);
          setAutoplayBlocked(false);
        })
        .catch(() => {});
      return;
    }
    if ("speechSynthesis" in window) {
      window.speechSynthesis.cancel();
      const u = new SpeechSynthesisUtterance(activeRound.vcQuestion);
      u.rate = 1.04;
      u.onstart = () => setVcSpeaking(true);
      u.onend = () => setVcSpeaking(false);
      window.speechSynthesis.speak(u);
    }
  }, [activeRound]);

  // 60fps Canvas Audio Waveform
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    let rafId = 0;
    const freqData = voice.analyserNode
      ? new Uint8Array(voice.analyserNode.frequencyBinCount)
      : null;

    const render = (time: number) => {
      const dpr = window.devicePixelRatio || 1;
      const width = canvas.clientWidth;
      const height = canvas.clientHeight;
      if (canvas.width !== Math.floor(width * dpr)) {
        canvas.width = Math.floor(width * dpr);
        canvas.height = Math.floor(height * dpr);
      }

      ctx.save();
      ctx.scale(dpr, dpr);
      ctx.clearRect(0, 0, width, height);

      const bars = 44;
      const gap = 3;
      const barWidth = Math.max(2, (width - gap * (bars - 1)) / bars);

      if (voice.isRecording && voice.analyserNode && freqData) {
        voice.analyserNode.getByteFrequencyData(freqData);
      }

      for (let i = 0; i < bars; i++) {
        let amplitude = 0.08;
        if (voice.isRecording && freqData) {
          const idx = Math.min(
            freqData.length - 1,
            Math.floor((i / bars) * (freqData.length * 0.65))
          );
          amplitude = Math.max(0.08, freqData[idx] / 255);
        } else if (vcSpeaking) {
          const wave =
            Math.sin(time * 0.012 + i * 0.45) * 0.32 +
            Math.cos(time * 0.02 - i * 0.25) * 0.25 +
            0.42;
          amplitude = Math.max(0.1, Math.min(0.95, wave));
        } else {
          amplitude = 0.07 + 0.03 * Math.sin(time * 0.003 + i * 0.4);
        }

        const barHeight = Math.max(4, amplitude * (height - 12));
        const x = i * (barWidth + gap);
        const y = (height - barHeight) / 2;

        ctx.fillStyle = voice.isRecording
          ? "#FF3B30"
          : vcSpeaking
          ? "#10B981"
          : "#323846";
        ctx.fillRect(x, y, barWidth, barHeight);
      }

      ctx.restore();
      rafId = window.requestAnimationFrame(render);
    };

    rafId = window.requestAnimationFrame(render);
    return () => window.cancelAnimationFrame(rafId);
  }, [voice.analyserNode, voice.isRecording, vcSpeaking]);

  const handleStartPushToTalk = async () => {
    if (
      status !== "live" ||
      isWaitingForGrading ||
      submitting ||
      voice.isRecording ||
      voice.isConnecting
    ) {
      return;
    }
    if (audioRef.current && !audioRef.current.paused) {
      audioRef.current.pause();
      setVcSpeaking(false);
    }
    await voice.start();
  };

  const handleStopPushToTalk = async () => {
    if (!voice.isRecording && !voice.isConnecting) return;
    const finalized = await voice.stop();
    if (finalized) {
      setDraftTranscript(finalized);
    }
  };

  // Spacebar push-to-talk shortcut in Voice mode
  useEffect(() => {
    if (typedMode || status !== "live") return;
    const onKeyDown = (ev: KeyboardEvent) => {
      if (ev.code !== "Space" || ev.repeat) return;
      const tag = (ev.target as HTMLElement | null)?.tagName;
      if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT" || tag === "BUTTON") return;
      ev.preventDefault();
      void handleStartPushToTalk();
    };
    const onKeyUp = (ev: KeyboardEvent) => {
      if (ev.code !== "Space") return;
      const tag = (ev.target as HTMLElement | null)?.tagName;
      if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT" || tag === "BUTTON") return;
      ev.preventDefault();
      void handleStopPushToTalk();
    };
    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("keyup", onKeyUp);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("keyup", onKeyUp);
    };
  });

  const handleSubmit = async (e?: React.FormEvent) => {
    e?.preventDefault();
    if (!activeRound || !draftTranscript.trim() || submitting) return;
    setSubmitError(null);
    setSubmitting(true);
    try {
      if (voice.isRecording) {
        await voice.stop();
      }
      await submitDefense({
        slug,
        roundNumber: activeRound.roundNumber,
        transcript: draftTranscript.trim(),
        inputMode: typedMode ? "text" : "voice",
      });
    } catch (err) {
      setSubmitError(
        err instanceof Error ? err.message : "Failed to submit defense."
      );
    } finally {
      setSubmitting(false);
    }
  };

  const progressPct =
    audioDuration > 0 ? Math.min(100, Math.round((audioProgress / audioDuration) * 100)) : 0;

  return (
    <section className="pane">
      <div className="pane-header">
        <span style={{ display: "inline-flex", alignItems: "center", gap: 6, minWidth: 0 }}>
          <span
            className={`on-air-dot ${voice.isRecording || vcSpeaking ? "" : "idle"}`}
            aria-hidden="true"
          />
          <span>VOICE DESK // ASSEMBLYAI</span>
        </span>
        <button
          type="button"
          className="btn"
          style={{ padding: "3px 8px", fontSize: 10 }}
          onClick={() => {
            setMuted((m) => {
              const next = !m;
              if (next && audioRef.current) {
                audioRef.current.pause();
                setVcSpeaking(false);
              }
              return next;
            });
          }}
        >
          {muted ? <VolumeX size={12} aria-hidden="true" /> : <Volume2 size={12} aria-hidden="true" />}
          <span>{muted ? "MUTED" : "AUDIO ON"}</span>
        </button>
      </div>

      <audio
        ref={audioRef}
        onPlay={() => setVcSpeaking(true)}
        onEnded={() => {
          setVcSpeaking(false);
          setAudioProgress(0);
        }}
        onPause={() => setVcSpeaking(false)}
        onLoadedMetadata={(e) => setAudioDuration(e.currentTarget.duration || 0)}
        onTimeUpdate={(e) => setAudioProgress(e.currentTarget.currentTime || 0)}
        style={{ display: "none" }}
      />

      <div className="pane-body">
        {/* Finished Verdict Highlight Bar */}
        {status === "finished" && (
          <div
            style={{
              display: "flex",
              alignItems: "center",
              justifyContent: "space-between",
              gap: 10,
              padding: "10px 12px",
              borderRadius: 7,
              border: `1px solid ${
                verdict === "funded"
                  ? "rgba(16, 185, 129, 0.5)"
                  : verdict === "on_the_fence"
                  ? "rgba(245, 158, 11, 0.5)"
                  : "rgba(255, 59, 48, 0.5)"
              }`,
              background:
                verdict === "funded"
                  ? "var(--emerald-soft)"
                  : verdict === "on_the_fence"
                  ? "var(--amber-soft)"
                  : "var(--red-soft)",
              flexWrap: "wrap",
            }}
          >
            <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
              <Award size={16} aria-hidden="true" />
              <span className="mono" style={{ fontSize: 12, fontWeight: 700 }}>
                FINAL VERDICT: {(verdict || "cooked").replace(/_/g, " ").toUpperCase()} ({score}/100)
              </span>
            </div>
            <button
              type="button"
              className="btn btn-emerald"
              style={{ fontSize: 11, padding: "5px 10px" }}
              onClick={onOpenScoreCard}
            >
              View &amp; Export Scorecard
            </button>
          </div>
        )}

        {/* Reactive Studio Waveform */}
        <div className="waveform-box">
          <div
            className="mono"
            style={{
              display: "flex",
              justifyContent: "space-between",
              fontSize: 10,
              color: "var(--muted)",
              marginBottom: 4,
            }}
          >
            <span>
              {voice.isRecording
                ? "● FOUNDER MIC HOT (STREAMING PCM16)"
                : vcSpeaking
                ? "● AI VC PARTNER SPEAKING (TTS-1.1)"
                : "STUDIO AUDIO BUS // READY"}
            </span>
            {voice.isRecording && (
              <span style={{ color: "#ff6961" }}>
                SILENCE GUARD: {voice.silenceSecondsLeft}s
              </span>
            )}
          </div>
          <canvas ref={canvasRef} className="waveform-canvas" />
        </div>

        {status === "scouting" && (
          <div className="vc-grill-card" style={{ textAlign: "center", padding: 28 }}>
            <Loader2
              size={26}
              color="#FF3B30"
              style={{ animation: "spin 1s linear infinite", marginBottom: 10 }}
              aria-hidden="true"
            />
            <div className="display" style={{ fontSize: 17, fontWeight: 700 }}>
              Preparing VC Interrogation for {hostname}…
            </div>
            <div style={{ fontSize: 13, color: "var(--muted)", marginTop: 6 }}>
              Extracting live site claims, pulling Treg Reddit/SERP receipts, and synthesizing Round 1 voice.
            </div>
          </div>
        )}

        {status === "error" && (
          <div
            role="alert"
            className="contradiction-banner"
            style={{
              borderColor: "var(--red)",
              background: "var(--red-soft)",
              color: "#fca5a5",
            }}
          >
            <AlertTriangle size={16} style={{ flexShrink: 0, marginTop: 2 }} aria-hidden="true" />
            <div>
              <div style={{ fontWeight: 700 }}>Arena Pipeline Error</div>
              <div>{errorMessage || "Unable to complete scouting pipeline."}</div>
            </div>
          </div>
        )}

        {activeRound && status !== "scouting" && (
          <div className="vc-grill-card">
            <div
              style={{
                display: "flex",
                alignItems: "center",
                justifyContent: "space-between",
                gap: 8,
                flexWrap: "wrap",
              }}
            >
              <span className="pill live" style={{ fontSize: 10 }}>
                ROUND {activeRound.roundNumber} OF 3 //{" "}
                {activeRound.roundNumber === 1
                  ? "OPENING GRILL"
                  : activeRound.roundNumber === 2
                  ? "CROSS-EXAMINATION"
                  : "FINAL RECKONING"}
              </span>
              {activeRound.targetWeakness && (
                <span className="pill amber" style={{ fontSize: 10 }}>
                  {activeRound.targetWeakness}
                </span>
              )}
            </div>

            <div className="vc-question-text">“{activeRound.vcQuestion}”</div>

            <div className="audio-player-bar">
              <button
                type="button"
                className="btn"
                style={{ padding: "4px 10px", fontSize: 11 }}
                onClick={toggleVcAudio}
              >
                {vcSpeaking ? (
                  <>
                    <Pause size={12} aria-hidden="true" /> Pause
                  </>
                ) : (
                  <>
                    <Play size={12} aria-hidden="true" />{" "}
                    {activeRound.vcAudioUrl ? "Play VC Roast" : "Speak Question"}
                  </>
                )}
              </button>
              <div className="audio-progress-track">
                <div
                  className="audio-progress-fill"
                  style={{ width: `${vcSpeaking ? Math.max(8, progressPct) : progressPct}%` }}
                />
              </div>
              <span className="mono" style={{ fontSize: 10, color: "var(--muted)" }}>
                {autoplayBlocked
                  ? "Tap Play"
                  : audioDuration > 0
                  ? `${audioDuration.toFixed(1)}s`
                  : "TTS-1.1"}
              </span>
            </div>
          </div>
        )}

        {status === "live" && activeRound && (
          <form onSubmit={handleSubmit} style={{ display: "flex", flexDirection: "column", gap: 10 }}>
            <div
              style={{
                display: "flex",
                alignItems: "center",
                justifyContent: "space-between",
                gap: 8,
                flexWrap: "wrap",
              }}
            >
              <div className="segmented" role="group" aria-label="Defense input mode">
                <button
                  type="button"
                  className={`segmented-btn ${!typedMode ? "active" : ""}`}
                  onClick={() => setTypedMode(false)}
                >
                  <Mic size={12} aria-hidden="true" />
                  Voice [Space]
                </button>
                <button
                  type="button"
                  className={`segmented-btn ${typedMode ? "active" : ""}`}
                  onClick={() => setTypedMode(true)}
                >
                  <Keyboard size={12} aria-hidden="true" />
                  Keyboard
                </button>
              </div>
              <span className="mono" style={{ fontSize: 10, color: "var(--muted)" }}>
                Socket closes on release or 20s silence
              </span>
            </div>

            {!typedMode && (
              <button
                type="button"
                className={`ptt-button ${voice.isRecording ? "recording" : ""}`}
                disabled={isWaitingForGrading || submitting || voice.isConnecting}
                onPointerDown={handleStartPushToTalk}
                onPointerUp={handleStopPushToTalk}
                onPointerLeave={handleStopPushToTalk}
                onPointerCancel={handleStopPushToTalk}
              >
                {voice.isConnecting ? (
                  <>
                    <Loader2 size={18} style={{ animation: "spin 1s linear infinite" }} aria-hidden="true" />
                    Connecting Stream…
                  </>
                ) : voice.isRecording ? (
                  <>
                    <Mic size={18} aria-hidden="true" /> Live — Release to Lock Transcript
                  </>
                ) : (
                  <>
                    <Mic size={18} aria-hidden="true" /> Hold to Defend (Push-to-Talk)
                  </>
                )}
              </button>
            )}

            {voice.error && (
              <div
                role="alert"
                className="contradiction-banner"
                style={{
                  borderColor: "var(--red)",
                  background: "var(--red-soft)",
                  color: "#fca5a5",
                }}
              >
                <MicOff size={14} style={{ flexShrink: 0 }} aria-hidden="true" />
                <span>
                  {voice.error} — Switch to <strong>Keyboard</strong> above to continue without a mic.
                </span>
              </div>
            )}

            <textarea
              name="defenseTranscript"
              aria-label="Founder defense transcript"
              className="transcript-box"
              value={draftTranscript}
              onChange={(e) => setDraftTranscript(e.target.value)}
              disabled={isWaitingForGrading || submitting}
              placeholder={
                typedMode
                  ? "Type your defense (metrics, moat, pricing, unit economics)…"
                  : "Hold the red button above (or Spacebar) and speak — live AssemblyAI transcript streams here…"
              }
            />

            {submitError && (
              <div role="alert" className="mono" style={{ fontSize: 11, color: "#ff6961" }}>
                {submitError}
              </div>
            )}

            <button
              type="submit"
              className="btn btn-primary"
              disabled={
                isWaitingForGrading ||
                submitting ||
                voice.isRecording ||
                !draftTranscript.trim()
              }
              style={{ padding: "11px 16px" }}
            >
              {isWaitingForGrading || submitting ? (
                <>
                  <Loader2 size={15} style={{ animation: "spin 1s linear infinite" }} aria-hidden="true" />
                  Grading &amp; Checking Supermemory…
                </>
              ) : (
                <>
                  <Send size={15} aria-hidden="true" />
                  Submit Round {activeRound.roundNumber} Defense
                </>
              )}
            </button>
          </form>
        )}

        {/* Compact Interrogation Record (no duplicate full contradiction paragraph) */}
        {rounds.some((r) => r.judgeNote || r.founderTranscript) && (
          <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
            <div className="mono" style={{ fontSize: 10, color: "var(--muted)" }}>
              INTERROGATION RECORD
            </div>
            {rounds
              .filter((r) => r.founderTranscript || r.judgeNote)
              .map((r) => (
                <div
                  key={r._id}
                  style={{
                    border: "1px solid var(--border)",
                    background: "var(--surface-inset)",
                    borderRadius: 6,
                    padding: 11,
                    display: "flex",
                    flexDirection: "column",
                    gap: 6,
                  }}
                >
                  <div
                    style={{
                      display: "flex",
                      alignItems: "center",
                      justifyContent: "space-between",
                      gap: 8,
                    }}
                  >
                    <div style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
                      <span className="mono" style={{ fontSize: 11, fontWeight: 700 }}>
                        ROUND {r.roundNumber}
                      </span>
                      {r.contradictionFlag && (
                        <span className="pill amber" style={{ padding: "1px 6px", fontSize: 9 }}>
                          <AlertTriangle size={10} aria-hidden="true" /> CONTRADICTION
                        </span>
                      )}
                    </div>
                    {typeof r.scoreDelta === "number" && (
                      <span
                        className={`pill ${r.scoreDelta >= 0 ? "funded" : "cooked"}`}
                        style={{ padding: "1px 7px", fontSize: 10 }}
                      >
                        {r.scoreDelta >= 0 ? `+${r.scoreDelta}` : r.scoreDelta} PTS
                      </span>
                    )}
                  </div>

                  {r.founderTranscript && (
                    <div style={{ fontSize: 12, color: "var(--ink)", lineHeight: 1.45 }}>
                      <strong className="mono" style={{ fontSize: 10, color: "var(--muted)" }}>
                        DEFENSE:{" "}
                      </strong>
                      {r.founderTranscript}
                    </div>
                  )}

                  {r.judgeNote && (
                    <div style={{ fontSize: 12, color: "var(--muted)", lineHeight: 1.45 }}>
                      <strong className="mono" style={{ fontSize: 10, color: "var(--ink)" }}>
                        VC VERDICT:{" "}
                      </strong>
                      {r.judgeNote}
                    </div>
                  )}
                </div>
              ))}
          </div>
        )}
      </div>
    </section>
  );
}
