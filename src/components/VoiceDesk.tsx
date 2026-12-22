import * as Sentry from "@sentry/react";
import { useMutation } from "convex/react";
import {
  AlertTriangle,
  ChevronDown,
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

export interface RoundRow {
  _id: string;
  roundNumber: number;
  vcQuestion: string;
  vcAudioUrl: string | null;
  founderTranscript?: string;
  scoreDelta?: number;
  judgeNote?: string;
  contradictionFlag?: string;
  targetWeakness?: string;
  supermemoryStatus?: "indexed" | "queued" | "failed";
}

interface VoiceDeskProps {
  slug: string;
  status: "scouting" | "live" | "finished" | "error";
  currentRound: number;
  rounds: RoundRow[];
}

export function VoiceDesk({
  slug,
  status,
  currentRound,
  rounds,
}: VoiceDeskProps) {
  const submitDefense = useMutation(api.arenas.submitDefenseTranscript);
  const voice = useVoiceDefense();

  const [typedMode, setTypedMode] = useState(false);
  const [draftTranscript, setDraftTranscript] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [audioError, setAudioError] = useState<string | null>(null);
  const [muted, setMuted] = useState(false);
  const [vcSpeaking, setVcSpeaking] = useState(false);
  const [speechSynthActive, setSpeechSynthActive] = useState(false);
  const [audioProgress, setAudioProgress] = useState(0);
  const [audioDuration, setAudioDuration] = useState(0);
  const [autoplayBlocked, setAutoplayBlocked] = useState(false);
  const [pointerActive, setPointerActive] = useState(false);

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const playedRoundsRef = useRef<Set<number>>(new Set());

  const activeRound =
    rounds.find((r) => r.roundNumber === currentRound) ??
    rounds[rounds.length - 1];

  const isWaitingForGrading = Boolean(
    activeRound?.founderTranscript && status === "live"
  );

  const cancelAllVcAudio = useCallback(() => {
    if (audioRef.current) {
      audioRef.current.pause();
      try {
        audioRef.current.currentTime = 0;
      } catch {
        // Ignore if metadata not loaded
      }
    }
    if (typeof window !== "undefined" && "speechSynthesis" in window) {
      window.speechSynthesis.cancel();
    }
    setVcSpeaking(false);
    setSpeechSynthActive(false);
  }, []);

  // Only sync live STT transcript into composer while actively capturing
  useEffect(() => {
    if (voice.isRecording || voice.isConnecting) {
      setDraftTranscript(voice.liveTranscript);
    }
  }, [voice.liveTranscript, voice.isRecording, voice.isConnecting]);

  // Stop audio & voice cleanly whenever round changes or status leaves live
  useEffect(() => {
    cancelAllVcAudio();
    void voice.stop();
    voice.resetTranscript();
    setDraftTranscript("");
    setSubmitError(null);
    setAudioError(null);
    setAudioProgress(0);
    setAudioDuration(0);
    setAutoplayBlocked(false);
  }, [currentRound, status]); // eslint-disable-line react-hooks/exhaustive-deps

  // Cleanup speechSynthesis on unmount
  useEffect(() => {
    return () => {
      cancelAllVcAudio();
    };
  }, [cancelAllVcAudio]);

  // Auto-play VC audio once when a new live round arrives
  useEffect(() => {
    if (!activeRound || muted || status !== "live") return;
    if (playedRoundsRef.current.has(activeRound.roundNumber)) return;
    if (activeRound.founderTranscript) return;

    if (activeRound.vcAudioUrl && audioRef.current) {
      playedRoundsRef.current.add(activeRound.roundNumber);
      const audio = audioRef.current;
      audio.setAttribute("src", activeRound.vcAudioUrl);
      audio
        .play()
        .then(() => {
          setVcSpeaking(true);
          setAutoplayBlocked(false);
          setAudioError(null);
        })
        .catch((err: unknown) => {
          setVcSpeaking(false);
          const name = (err as { name?: string })?.name;
          if (name === "NotAllowedError") {
            setAutoplayBlocked(true);
          } else if (name !== "AbortError") {
            setAudioError("Could not auto-play voice clip. Tap Play to listen.");
          }
        });
    }
  }, [activeRound, muted, status]);

  const speakWithBrowserFallback = useCallback(
    (text: string) => {
      if (typeof window === "undefined" || !("speechSynthesis" in window)) {
        setAudioError("Voice playback is unavailable in this browser.");
        return;
      }
      window.speechSynthesis.cancel();
      const u = new SpeechSynthesisUtterance(text);
      u.rate = 1.04;
      u.onstart = () => {
        setSpeechSynthActive(true);
        setVcSpeaking(true);
      };
      u.onend = () => {
        setSpeechSynthActive(false);
        setVcSpeaking(false);
      };
      u.onerror = () => {
        setSpeechSynthActive(false);
        setVcSpeaking(false);
      };
      window.speechSynthesis.speak(u);
    },
    []
  );

  const toggleVcAudio = useCallback(() => {
    if (!activeRound) return;
    setAudioError(null);

    // If browser speechSynthesis is currently active, tapping cancels cleanly
    if (
      speechSynthActive ||
      (typeof window !== "undefined" &&
        "speechSynthesis" in window &&
        window.speechSynthesis.speaking)
    ) {
      window.speechSynthesis.cancel();
      setSpeechSynthActive(false);
      setVcSpeaking(false);
      return;
    }

    if (activeRound.vcAudioUrl && audioRef.current) {
      const audio = audioRef.current;
      if (!audio.paused) {
        audio.pause();
        setVcSpeaking(false);
        return;
      }
      if (audio.getAttribute("src") !== activeRound.vcAudioUrl) {
        audio.setAttribute("src", activeRound.vcAudioUrl);
      }
      audio
        .play()
        .then(() => {
          setVcSpeaking(true);
          setAutoplayBlocked(false);
        })
        .catch((err: unknown) => {
          const name = (err as { name?: string })?.name;
          if (name === "AbortError") return;
          setVcSpeaking(false);
          if (name === "NotAllowedError") {
            setAutoplayBlocked(true);
          } else {
            speakWithBrowserFallback(activeRound.vcQuestion);
          }
        });
      return;
    }

    speakWithBrowserFallback(activeRound.vcQuestion);
  }, [activeRound, speechSynthActive, speakWithBrowserFallback]);

  const showWaveform = voice.isRecording || vcSpeaking;

  // 60fps Canvas Audio Waveform — mounted & animated ONLY while speaking or recording
  useEffect(() => {
    if (!showWaveform) return;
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
      if (width > 0 && height > 0) {
        if (canvas.width !== Math.floor(width * dpr)) {
          canvas.width = Math.floor(width * dpr);
          canvas.height = Math.floor(height * dpr);
        }

        ctx.save();
        ctx.scale(dpr, dpr);
        ctx.clearRect(0, 0, width, height);

        const bars = 40;
        const gap = 3;
        const barWidth = Math.max(2, (width - gap * (bars - 1)) / bars);

        if (voice.isRecording && voice.analyserNode && freqData) {
          voice.analyserNode.getByteFrequencyData(freqData);
        }

        for (let i = 0; i < bars; i++) {
          let amplitude = 0.1;
          if (voice.isRecording && freqData) {
            const idx = Math.min(
              freqData.length - 1,
              Math.floor((i / bars) * (freqData.length * 0.65))
            );
            amplitude = Math.max(0.1, freqData[idx] / 255);
          } else {
            const wave =
              Math.sin(time * 0.012 + i * 0.45) * 0.32 +
              Math.cos(time * 0.02 - i * 0.25) * 0.25 +
              0.42;
            amplitude = Math.max(0.12, Math.min(0.95, wave));
          }

          const barHeight = Math.max(4, amplitude * (height - 8));
          const x = i * (barWidth + gap);
          const y = (height - barHeight) / 2;

          ctx.fillStyle = voice.isRecording ? "#FF3B30" : "#10B981";
          ctx.beginPath();
          ctx.roundRect(x, y, barWidth, barHeight, 2);
          ctx.fill();
        }
        ctx.restore();
      }
      rafId = window.requestAnimationFrame(render);
    };

    rafId = window.requestAnimationFrame(render);
    return () => window.cancelAnimationFrame(rafId);
  }, [showWaveform, voice.isRecording, voice.analyserNode]);

  const handleStartPushToTalk = useCallback(async () => {
    if (isWaitingForGrading || submitting) return;
    cancelAllVcAudio();
    await voice.start();
  }, [cancelAllVcAudio, isWaitingForGrading, submitting, voice]);

  const handleStopPushToTalk = useCallback(async () => {
    setPointerActive(false);
    const finalized = await voice.stop();
    if (finalized) {
      setDraftTranscript(finalized);
    }
  }, [voice]);

  // Keep latest handlers in refs so Spacebar & blur listeners never thrash
  const startRef = useRef(handleStartPushToTalk);
  const stopRef = useRef(handleStopPushToTalk);
  const recordingStateRef = useRef(false);
  useEffect(() => {
    startRef.current = handleStartPushToTalk;
  }, [handleStartPushToTalk]);
  useEffect(() => {
    stopRef.current = handleStopPushToTalk;
  }, [handleStopPushToTalk]);
  useEffect(() => {
    recordingStateRef.current = voice.isRecording || voice.isConnecting;
  }, [voice.isRecording, voice.isConnecting]);

  // Window pointerup / pointercancel guard while holding PTT
  useEffect(() => {
    if (!pointerActive) return;
    const onUp = () => void stopRef.current();
    window.addEventListener("pointerup", onUp);
    window.addEventListener("pointercancel", onUp);
    return () => {
      window.removeEventListener("pointerup", onUp);
      window.removeEventListener("pointercancel", onUp);
    };
  }, [pointerActive]);

  // Spacebar push-to-talk + blur/visibilitychange cleanup
  useEffect(() => {
    if (typedMode || status !== "live") return;
    const onKeyDown = (ev: KeyboardEvent) => {
      if (ev.code !== "Space" || ev.repeat) return;
      const tag = (ev.target as HTMLElement | null)?.tagName;
      if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return;
      ev.preventDefault();
      void startRef.current();
    };
    const onKeyUp = (ev: KeyboardEvent) => {
      if (ev.code !== "Space") return;
      if (recordingStateRef.current) {
        ev.preventDefault();
        void stopRef.current();
      }
    };
    const onBlurOrHide = () => {
      if (recordingStateRef.current) {
        void stopRef.current();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("keyup", onKeyUp);
    window.addEventListener("blur", onBlurOrHide);
    document.addEventListener("visibilitychange", onBlurOrHide);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("keyup", onKeyUp);
      window.removeEventListener("blur", onBlurOrHide);
      document.removeEventListener("visibilitychange", onBlurOrHide);
    };
  }, [typedMode, status]);

  const handleSubmit = async (e?: React.FormEvent) => {
    e?.preventDefault();
    if (!activeRound || submitting || isWaitingForGrading) return;
    setSubmitError(null);
    setSubmitting(true);
    try {
      const flushed =
        voice.isRecording || voice.isConnecting ? await voice.stop() : "";
      const text = (flushed || draftTranscript).trim();
      if (!text) {
        setSubmitError("Speak or type your defense before submitting.");
        return;
      }
      await submitDefense({
        slug,
        roundNumber: activeRound.roundNumber,
        transcript: text,
        inputMode: typedMode ? "text" : "voice",
      });
    } catch (err) {
      Sentry.captureException(err);
      setSubmitError(
        err instanceof Error ? err.message : "Failed to submit defense."
      );
    } finally {
      setSubmitting(false);
    }
  };

  const progressPct =
    audioDuration > 0 && Number.isFinite(audioDuration)
      ? Math.min(100, Math.round((audioProgress / audioDuration) * 100))
      : 0;

  const priorRounds = rounds.filter(
    (r) =>
      r.roundNumber !== activeRound?.roundNumber &&
      (r.founderTranscript || r.judgeNote)
  );

  return (
    <section className="pane stage-pane">
      <div className="pane-header">
        <span style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
          <span
            className={`on-air-dot ${voice.isRecording || vcSpeaking ? "" : "idle"}`}
            aria-hidden="true"
          />
          <span>THE HOTSEAT</span>
        </span>
        <button
          type="button"
          className="btn"
          style={{ padding: "3px 9px", fontSize: 10 }}
          onClick={() => {
            setMuted((m) => {
              const next = !m;
              if (next) {
                cancelAllVcAudio();
              }
              return next;
            });
          }}
        >
          {muted ? (
            <VolumeX size={12} aria-hidden="true" />
          ) : (
            <Volume2 size={12} aria-hidden="true" />
          )}
          <span>{muted ? "Muted" : "Audio On"}</span>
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
        onLoadedMetadata={(e) => {
          const d = e.currentTarget.duration;
          setAudioDuration(Number.isFinite(d) ? d : 0);
        }}
        onTimeUpdate={(e) => setAudioProgress(e.currentTarget.currentTime || 0)}
        onError={() => {
          setVcSpeaking(false);
          if (activeRound?.vcAudioUrl) {
            setAudioError(
              "Voice clip failed to load — tap Play to hear browser voice instead."
            );
          }
        }}
        style={{ display: "none" }}
      />

      <div className="pane-body stage-body">
        {activeRound && (
          <div className="vc-grill-card">
            <div className="vc-meta-row">
              <span className="pill live" style={{ fontSize: 10 }}>
                Round {activeRound.roundNumber} of 3 ·{" "}
                {activeRound.roundNumber === 1
                  ? "Opening Grill"
                  : activeRound.roundNumber === 2
                  ? "Cross-Examination"
                  : "Final Reckoning"}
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
                style={{ padding: "5px 12px", fontSize: 11 }}
                onClick={toggleVcAudio}
              >
                {vcSpeaking ? (
                  <>
                    <Pause size={12} aria-hidden="true" /> Pause
                  </>
                ) : (
                  <>
                    <Play size={12} aria-hidden="true" />{" "}
                    {activeRound.vcAudioUrl ? "Play Voice" : "Speak Question"}
                  </>
                )}
              </button>
              <div className="audio-progress-track">
                <div
                  className="audio-progress-fill"
                  style={{
                    width: `${vcSpeaking ? Math.max(8, progressPct) : progressPct}%`,
                  }}
                />
              </div>
              <span className="mono" style={{ fontSize: 10, color: "var(--muted)" }}>
                {autoplayBlocked
                  ? "Tap Play"
                  : audioDuration > 0
                  ? `${audioDuration.toFixed(1)}s`
                  : vcSpeaking
                  ? "Speaking"
                  : "Ready"}
              </span>
            </div>

            {audioError && (
              <div
                role="alert"
                className="mono"
                style={{ fontSize: 11, color: "var(--amber)", marginTop: 8 }}
              >
                {audioError}
              </div>
            )}

            {showWaveform && (
              <div className="waveform-box" style={{ marginTop: 10 }}>
                <div
                  className="mono"
                  style={{
                    display: "flex",
                    justifyContent: "space-between",
                    fontSize: 10,
                    color: voice.isRecording ? "#ff6961" : "var(--emerald)",
                    marginBottom: 4,
                  }}
                >
                  <span>
                    {voice.isRecording ? "● Listening…" : "● VC speaking"}
                  </span>
                  {voice.isRecording && (
                    <span>Auto-stop in {voice.silenceSecondsLeft}s</span>
                  )}
                </div>
                <canvas ref={canvasRef} className="waveform-canvas" />
              </div>
            )}
          </div>
        )}

        {status === "live" && activeRound && (
          <form onSubmit={handleSubmit} className="defense-form">
            <div className="defense-mode-row">
              <div className="segmented" role="group" aria-label="Defense input mode">
                <button
                  type="button"
                  className={`segmented-btn ${!typedMode ? "active" : ""}`}
                  onClick={() => setTypedMode(false)}
                >
                  <Mic size={12} aria-hidden="true" />
                  Voice
                </button>
                <button
                  type="button"
                  className={`segmented-btn ${typedMode ? "active" : ""}`}
                  onClick={() => {
                    if (voice.isRecording || voice.isConnecting) {
                      void handleStopPushToTalk();
                    }
                    setTypedMode(true);
                  }}
                >
                  <Keyboard size={12} aria-hidden="true" />
                  Type
                </button>
              </div>
              {!typedMode && (
                <span className="mono" style={{ fontSize: 10, color: "var(--dim)" }}>
                  Hold Space or click &amp; hold
                </span>
              )}
            </div>

            {!typedMode && (
              <button
                type="button"
                className={`ptt-button ${voice.isRecording ? "recording" : ""}`}
                disabled={isWaitingForGrading || submitting}
                onPointerDown={(e) => {
                  if (e.button !== 0 && e.pointerType === "mouse") return;
                  try {
                    e.currentTarget.setPointerCapture(e.pointerId);
                  } catch {
                    // Ignore capture errors on unsupported devices
                  }
                  setPointerActive(true);
                  void handleStartPushToTalk();
                }}
                onPointerUp={() => void handleStopPushToTalk()}
                onPointerCancel={() => void handleStopPushToTalk()}
              >
                {voice.isConnecting ? (
                  <>
                    <Loader2
                      size={18}
                      style={{ animation: "spin 1s linear infinite" }}
                      aria-hidden="true"
                    />
                    Starting Mic…
                  </>
                ) : voice.isRecording ? (
                  <>
                    <Mic size={18} aria-hidden="true" /> Listening — Release to Stop
                  </>
                ) : (
                  <>
                    <Mic size={18} aria-hidden="true" /> Hold to Defend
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
                  {voice.error} — Switch to <strong>Type</strong> above to continue without a mic.
                </span>
              </div>
            )}

            <textarea
              name="defenseTranscript"
              aria-label="Your defense"
              className="transcript-box"
              value={draftTranscript}
              onChange={(e) => setDraftTranscript(e.target.value)}
              disabled={isWaitingForGrading || submitting}
              placeholder={
                typedMode
                  ? "Type your defense — metrics, moat, pricing, retention…"
                  : "Hold the button above (or hold Space) to speak — your transcript appears here…"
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
                voice.isConnecting ||
                !draftTranscript.trim()
              }
              style={{ padding: "12px 16px", fontSize: 13 }}
            >
              {isWaitingForGrading || submitting ? (
                <>
                  <Loader2
                    size={15}
                    style={{ animation: "spin 1s linear infinite" }}
                    aria-hidden="true"
                  />
                  Checking your defense…
                </>
              ) : (
                <>
                  <Send size={15} aria-hidden="true" />
                  Submit Defense
                </>
              )}
            </button>
          </form>
        )}

        {/* Collapsible Previous Rounds Accordion */}
        {priorRounds.length > 0 && (
          <details className="rounds-accordion">
            <summary className="rounds-accordion-summary">
              <span className="mono" style={{ fontSize: 11, fontWeight: 600 }}>
                PREVIOUS ROUNDS ({priorRounds.length})
              </span>
              <ChevronDown size={15} aria-hidden="true" />
            </summary>
            <div className="rounds-accordion-body">
              {priorRounds.map((r) => (
                <div key={r._id} className="round-recap-card">
                  <div className="round-recap-head">
                    <div style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
                      <span className="mono" style={{ fontSize: 11, fontWeight: 700 }}>
                        ROUND {r.roundNumber}
                      </span>
                      {r.contradictionFlag && (
                        <span className="pill amber" style={{ padding: "1px 6px", fontSize: 9 }}>
                          <AlertTriangle size={10} aria-hidden="true" /> Caught Claim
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
                  <div style={{ fontSize: 12, color: "var(--muted)", lineHeight: 1.45 }}>
                    <strong className="mono" style={{ fontSize: 10, color: "var(--ink)" }}>
                      Q:{" "}
                    </strong>
                    {r.vcQuestion}
                  </div>
                  {r.founderTranscript && (
                    <div style={{ fontSize: 12, color: "var(--ink)", lineHeight: 1.45 }}>
                      <strong className="mono" style={{ fontSize: 10, color: "var(--muted)" }}>
                        YOU:{" "}
                      </strong>
                      {r.founderTranscript}
                    </div>
                  )}
                  {r.judgeNote && (
                    <div style={{ fontSize: 12, color: "var(--muted)", lineHeight: 1.45 }}>
                      <strong className="mono" style={{ fontSize: 10, color: "var(--ink)" }}>
                        NOTE:{" "}
                      </strong>
                      {r.judgeNote}
                    </div>
                  )}
                </div>
              ))}
            </div>
          </details>
        )}
      </div>
    </section>
  );
}
