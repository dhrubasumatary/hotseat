import * as Sentry from "@sentry/react";
import { useMutation } from "convex/react";
import {
  AlertTriangle,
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
import { playMicOn } from "../utils/soundFx";

const AUTO_MIC_STORAGE_KEY = "hotseat_auto_mic";
const AUTO_SUBMIT_PAUSE_SECONDS = 2.6;
const NO_AUDIO_FALLBACK_MS = 6_500;

function readInitialAutoMic(): boolean {
  try {
    const raw = window.localStorage.getItem(AUTO_MIC_STORAGE_KEY);
    return raw === null ? true : raw === "1";
  } catch {
    return true;
  }
}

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
  hostname: string;
  hostClientKey?: string;
  status: "scouting" | "live" | "finished" | "error";
  currentRound: number;
  rounds: RoundRow[];
  isSpectator?: boolean;
  muted?: boolean;
  onToggleMute?: () => void;
  onPitchYourself?: () => void;
  pitchRetrying?: boolean;
}

export function VoiceDesk({
  slug,
  hostname,
  hostClientKey,
  status,
  currentRound,
  rounds,
  isSpectator = false,
  muted: controlledMuted,
  onToggleMute,
  onPitchYourself,
  pitchRetrying = false,
}: VoiceDeskProps) {
  const submitDefense = useMutation(api.arenas.submitDefenseTranscript);

  const [typedMode, setTypedMode] = useState(false);
  const [draftTranscript, setDraftTranscript] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [audioError, setAudioError] = useState<string | null>(null);
  const [localMuted, setLocalMuted] = useState(false);
  const muted = controlledMuted ?? localMuted;
  const [vcSpeaking, setVcSpeaking] = useState(false);
  const [speechSynthActive, setSpeechSynthActive] = useState(false);
  const [audioDuration, setAudioDuration] = useState(0);
  const [autoplayBlocked, setAutoplayBlocked] = useState(false);
  const [autoMic, setAutoMic] = useState<boolean>(readInitialAutoMic);
  const [echoGuardActive, setEchoGuardActive] = useState(false);

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const playedRoundsRef = useRef<Set<number>>(new Set());
  const autoSubmittedRoundRef = useRef<number | null>(null);
  const submittingRef = useRef(false);
  const manualStopInFlightRef = useRef(false);
  const echoGuardTimerRef = useRef<number | null>(null);
  const noAudioFallbackTimerRef = useRef<number | null>(null);
  const autoMicRef = useRef(autoMic);
  const mutedRef = useRef(muted);
  const activeHasTranscriptRef = useRef(false);
  const mountedRef = useRef(true);

  const activeRound =
    rounds.find((r) => r.roundNumber === currentRound) ??
    rounds[rounds.length - 1];

  const previousRound = activeRound
    ? rounds.find(
        (r) =>
          r.roundNumber === activeRound.roundNumber - 1 &&
          (Boolean(r.judgeNote) || typeof r.scoreDelta === "number")
      )
    : undefined;

  const isWaitingForGrading = Boolean(
    activeRound?.founderTranscript && status === "live"
  );

  const activeRoundNumberRef = useRef<number | undefined>(
    activeRound?.roundNumber
  );
  const isWaitingRef = useRef(isWaitingForGrading);
  const statusRef = useRef(status);
  const typedModeRef = useRef(typedMode);
  const isSpectatorRef = useRef(isSpectator);
  const draftTranscriptRef = useRef(draftTranscript);
  const activeHasTranscript = Boolean(activeRound?.founderTranscript);

  useEffect(() => {
    activeRoundNumberRef.current = activeRound?.roundNumber;
  }, [activeRound?.roundNumber]);
  useEffect(() => {
    isWaitingRef.current = isWaitingForGrading;
  }, [isWaitingForGrading]);
  useEffect(() => {
    statusRef.current = status;
  }, [status]);
  useEffect(() => {
    typedModeRef.current = typedMode;
  }, [typedMode]);
  useEffect(() => {
    isSpectatorRef.current = isSpectator;
  }, [isSpectator]);
  useEffect(() => {
    draftTranscriptRef.current = draftTranscript;
  }, [draftTranscript]);
  useEffect(() => {
    autoMicRef.current = autoMic;
    try {
      window.localStorage.setItem(AUTO_MIC_STORAGE_KEY, autoMic ? "1" : "0");
    } catch {
      // Ignore storage failures
    }
  }, [autoMic]);
  useEffect(() => {
    mutedRef.current = muted;
  }, [muted]);
  useEffect(() => {
    activeHasTranscriptRef.current = activeHasTranscript;
  }, [activeHasTranscript]);

  const clearEchoGuard = useCallback(() => {
    if (echoGuardTimerRef.current !== null) {
      window.clearTimeout(echoGuardTimerRef.current);
      echoGuardTimerRef.current = null;
    }
    setEchoGuardActive(false);
  }, []);

  const clearNoAudioFallback = useCallback(() => {
    if (noAudioFallbackTimerRef.current !== null) {
      window.clearTimeout(noAudioFallbackTimerRef.current);
      noAudioFallbackTimerRef.current = null;
    }
  }, []);

  const submitTranscriptText = useCallback(
    async (rawText: string, mode: "voice" | "text", roundNumber: number) => {
      if (
        submittingRef.current ||
        isWaitingRef.current ||
        autoSubmittedRoundRef.current === roundNumber
      ) {
        return;
      }
      const text = rawText.trim();
      if (!text) {
        setSubmitError("Speak or type your response before submitting.");
        return;
      }

      autoSubmittedRoundRef.current = roundNumber;
      submittingRef.current = true;
      setSubmitting(true);
      setSubmitError(null);

      try {
        await submitDefense({
          slug,
          roundNumber,
          transcript: text,
          inputMode: mode,
          hostClientKey,
        });
      } catch (err) {
        autoSubmittedRoundRef.current = null;
        Sentry.captureException(err);
        setSubmitError(
          err instanceof Error ? err.message : "Failed to submit response."
        );
      } finally {
        submittingRef.current = false;
        setSubmitting(false);
      }
    },
    [slug, hostClientKey, submitDefense]
  );

  const handleAutoSubmit = useCallback(
    (transcript: string) => {
      const roundNumber = activeRoundNumberRef.current;
      if (
        roundNumber === undefined ||
        isSpectatorRef.current ||
        statusRef.current !== "live" ||
        typedModeRef.current ||
        isWaitingRef.current
      ) {
        return;
      }
      setDraftTranscript(transcript);
      void submitTranscriptText(transcript, "voice", roundNumber);
    },
    [submitTranscriptText]
  );

  const voice = useVoiceDefense({ onAutoSubmit: handleAutoSubmit });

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

  useEffect(() => {
    if (voice.isRecording || voice.isConnecting) {
      setDraftTranscript(voice.liveTranscript);
    }
  }, [voice.liveTranscript, voice.isRecording, voice.isConnecting]);

  useEffect(() => {
    if (voice.error && !isSpectator && status === "live") {
      setTypedMode(true);
    }
  }, [voice.error, isSpectator, status]);

  const scheduleAutoMicAfterAiSpeech = useCallback(
    (endedRoundNumber: number | undefined) => {
      if (
        endedRoundNumber === undefined ||
        endedRoundNumber !== activeRoundNumberRef.current
      ) {
        return;
      }
      clearEchoGuard();
      if (
        !autoMicRef.current ||
        mutedRef.current ||
        typedModeRef.current ||
        isSpectatorRef.current ||
        statusRef.current !== "live" ||
        activeHasTranscriptRef.current
      ) {
        return;
      }

      setEchoGuardActive(true);
      echoGuardTimerRef.current = window.setTimeout(() => {
        echoGuardTimerRef.current = null;
        setEchoGuardActive(false);
        if (
          endedRoundNumber !== activeRoundNumberRef.current ||
          !autoMicRef.current ||
          mutedRef.current ||
          typedModeRef.current ||
          isSpectatorRef.current ||
          statusRef.current !== "live" ||
          activeHasTranscriptRef.current
        ) {
          return;
        }
        void voice.start({ fromAutoMic: true, inputBlankMs: 350 }).then((ok) => {
          if (ok && mountedRef.current) {
            playMicOn(mutedRef.current);
          }
        });
      }, 250);
    },
    [clearEchoGuard, voice]
  );

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      clearEchoGuard();
      clearNoAudioFallback();
      cancelAllVcAudio();
    };
  }, [cancelAllVcAudio, clearEchoGuard, clearNoAudioFallback]);

  const activeRoundNumber = activeRound?.roundNumber;
  const prewarmToken = voice.prewarmToken;
  useEffect(() => {
    if (isSpectator || status !== "live") return;
    if (activeRoundNumber === undefined || activeHasTranscript) return;
    void prewarmToken();
  }, [isSpectator, status, activeRoundNumber, activeHasTranscript, prewarmToken]);

  useEffect(() => {
    autoSubmittedRoundRef.current = null;
    manualStopInFlightRef.current = false;
    clearEchoGuard();
    clearNoAudioFallback();
    cancelAllVcAudio();
    void voice.stop();
    voice.resetTranscript();
    voice.clearAutoMicBlocked();
    setDraftTranscript("");
    setSubmitError(null);
    setAudioError(null);
    setAudioDuration(0);
    setAutoplayBlocked(false);
  }, [currentRound, status]); // eslint-disable-line react-hooks/exhaustive-deps

  // Auto-play round audio (reaction + next question in one continuous turn)
  // and open mic gracefully if TTS never arrives.
  const activeAudioUrl = activeRound?.vcAudioUrl ?? null;
  useEffect(() => {
    clearNoAudioFallback();
    if (!activeRound || muted || status !== "live") return;
    if (playedRoundsRef.current.has(activeRound.roundNumber)) return;
    if (activeRound.founderTranscript) return;

    const targetRoundNum = activeRound.roundNumber;

    if (!activeAudioUrl) {
      if (!isSpectator) {
        noAudioFallbackTimerRef.current = window.setTimeout(() => {
          noAudioFallbackTimerRef.current = null;
          if (
            targetRoundNum === activeRoundNumberRef.current &&
            !playedRoundsRef.current.has(targetRoundNum) &&
            !activeHasTranscriptRef.current
          ) {
            playedRoundsRef.current.add(targetRoundNum);
            scheduleAutoMicAfterAiSpeech(targetRoundNum);
          }
        }, NO_AUDIO_FALLBACK_MS);
      }
      return () => clearNoAudioFallback();
    }

    if (!audioRef.current) return;
    const audio = audioRef.current;
    if (audio.getAttribute("src") !== activeAudioUrl) {
      audio.setAttribute("src", activeAudioUrl);
    }
    audio
      .play()
      .then(() => {
        playedRoundsRef.current.add(targetRoundNum);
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
          playedRoundsRef.current.add(targetRoundNum);
          setAudioError("Voice clip could not play. Opening microphone.");
          scheduleAutoMicAfterAiSpeech(targetRoundNum);
        }
      });
  }, [
    activeRound,
    activeAudioUrl,
    muted,
    status,
    isSpectator,
    clearNoAudioFallback,
    scheduleAutoMicAfterAiSpeech,
  ]);

  const speakWithBrowserFallback = useCallback(
    (text: string, roundNumber?: number) => {
      if (typeof window === "undefined" || !("speechSynthesis" in window)) {
        setAudioError("Voice playback is unavailable in this browser.");
        scheduleAutoMicAfterAiSpeech(roundNumber ?? activeRoundNumberRef.current);
        return;
      }
      window.speechSynthesis.cancel();
      const u = new SpeechSynthesisUtterance(text);
      u.rate = 1.02;
      u.onstart = () => {
        setSpeechSynthActive(true);
        setVcSpeaking(true);
      };
      u.onend = () => {
        setSpeechSynthActive(false);
        setVcSpeaking(false);
        scheduleAutoMicAfterAiSpeech(roundNumber ?? activeRoundNumberRef.current);
      };
      u.onerror = () => {
        setSpeechSynthActive(false);
        setVcSpeaking(false);
        scheduleAutoMicAfterAiSpeech(roundNumber ?? activeRoundNumberRef.current);
      };
      window.speechSynthesis.speak(u);
    },
    [scheduleAutoMicAfterAiSpeech]
  );

  const toggleVcAudio = useCallback(() => {
    if (!activeRound) return;
    setAudioError(null);
    clearNoAudioFallback();

    const spokenFallback = previousRound?.judgeNote
      ? `${previousRound.judgeNote} ${activeRound.vcQuestion}`
      : activeRound.vcQuestion;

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
      if (voice.isRecording || voice.isConnecting) {
        void voice.stop();
      }
      if (audio.getAttribute("src") !== activeRound.vcAudioUrl) {
        audio.setAttribute("src", activeRound.vcAudioUrl);
      }
      const targetRoundNum = activeRound.roundNumber;
      audio
        .play()
        .then(() => {
          playedRoundsRef.current.add(targetRoundNum);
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
            speakWithBrowserFallback(spokenFallback, targetRoundNum);
          }
        });
      return;
    }

    if (voice.isRecording || voice.isConnecting) {
      void voice.stop();
    }
    speakWithBrowserFallback(spokenFallback, activeRound.roundNumber);
  }, [
    activeRound,
    clearNoAudioFallback,
    previousRound?.judgeNote,
    speechSynthActive,
    speakWithBrowserFallback,
    voice,
  ]);

  // Calm minimal 60fps Canvas Waveform (always mounted — zero layout shift)
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const prefersReducedMotion =
      typeof window !== "undefined" &&
      window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;

    let rafId = 0;
    const freqData = voice.analyserNode
      ? new Uint8Array(voice.analyserNode.frequencyBinCount)
      : null;

    const drawFrame = (time: number) => {
      const dpr = window.devicePixelRatio || 1;
      const width = canvas.clientWidth;
      const height = canvas.clientHeight;
      if (width > 0 && height > 0) {
        const targetW = Math.floor(width * dpr);
        const targetH = Math.floor(height * dpr);
        if (canvas.width !== targetW || canvas.height !== targetH) {
          canvas.width = targetW;
          canvas.height = targetH;
        }

        ctx.save();
        ctx.scale(dpr, dpr);
        ctx.clearRect(0, 0, width, height);

        if (voice.isRecording || vcSpeaking) {
          const bars = Math.max(20, Math.min(44, Math.floor(width / 7)));
          const gap = 3;
          const barWidth = Math.max(2, (width - gap * (bars - 1)) / bars);

          if (voice.isRecording && voice.analyserNode && freqData) {
            voice.analyserNode.getByteFrequencyData(freqData);
          }

          for (let i = 0; i < bars; i++) {
            let amplitude = 0.12;
            if (voice.isRecording && freqData) {
              const idx = Math.min(
                freqData.length - 1,
                Math.floor((i / bars) * (freqData.length * 0.65))
              );
              amplitude = Math.max(0.08, freqData[idx] / 255);
            } else if (voice.isRecording) {
              amplitude = prefersReducedMotion
                ? 0.25
                : 0.16 + Math.abs(Math.sin(time * 0.008 + i * 0.35)) * 0.2;
            } else {
              const wave = prefersReducedMotion
                ? 0.34
                : Math.sin(time * 0.011 + i * 0.42) * 0.28 +
                  Math.cos(time * 0.018 - i * 0.25) * 0.2 +
                  0.38;
              amplitude = Math.max(0.12, Math.min(0.9, wave));
            }

            const barHeight = Math.max(3, amplitude * (height - 8));
            const x = i * (barWidth + gap);
            const y = (height - barHeight) / 2;

            ctx.fillStyle = voice.isRecording ? "#FF3B30" : "#E4E4E7";
            ctx.beginPath();
            ctx.roundRect(x, y, barWidth, barHeight, 2);
            ctx.fill();
          }
        } else {
          const midY = height / 2;
          ctx.strokeStyle = "rgba(161, 161, 170, 0.28)";
          ctx.lineWidth = 1.5;
          ctx.lineCap = "round";
          ctx.beginPath();
          ctx.moveTo(0, midY);
          ctx.lineTo(width, midY);
          ctx.stroke();
        }

        ctx.restore();
      }

      if (!prefersReducedMotion && (voice.isRecording || vcSpeaking)) {
        rafId = window.requestAnimationFrame(drawFrame);
      }
    };

    drawFrame(performance.now());
    return () => {
      if (rafId) window.cancelAnimationFrame(rafId);
    };
  }, [voice.isRecording, voice.analyserNode, vcSpeaking]);

  const handleStartSpeak = useCallback(async () => {
    if (isSpectator || isWaitingForGrading || submitting) return;
    clearEchoGuard();
    clearNoAudioFallback();
    setSubmitError(null);
    cancelAllVcAudio();
    voice.clearAutoMicBlocked();
    const ok = await voice.start({ fromAutoMic: false, inputBlankMs: 350 });
    if (ok && mountedRef.current) {
      playMicOn(mutedRef.current);
    }
  }, [
    cancelAllVcAudio,
    clearEchoGuard,
    clearNoAudioFallback,
    isSpectator,
    isWaitingForGrading,
    submitting,
    voice,
  ]);

  const handleStopAndSubmit = useCallback(
    async (showEmptyError = false) => {
      if (manualStopInFlightRef.current) return;
      manualStopInFlightRef.current = true;
      try {
        const finalized = await voice.stop();
        const text = (finalized || draftTranscriptRef.current).trim();
        if (text) {
          setDraftTranscript(text);
          if (activeRound) {
            await submitTranscriptText(text, "voice", activeRound.roundNumber);
          }
        } else if (showEmptyError) {
          setSubmitError("No speech detected yet — try speaking or type instead.");
        }
      } finally {
        manualStopInFlightRef.current = false;
      }
    },
    [activeRound, submitTranscriptText, voice]
  );

  const handleToggleSpeak = useCallback(() => {
    if (voice.isRecording || voice.isConnecting) {
      void handleStopAndSubmit(false);
    } else {
      void handleStartSpeak();
    }
  }, [handleStartSpeak, handleStopAndSubmit, voice.isConnecting, voice.isRecording]);

  const handleStopQuietly = useCallback(async () => {
    const finalized = await voice.stop();
    if (finalized) {
      setDraftTranscript(finalized);
    }
  }, [voice]);

  const handleSwitchToType = useCallback(() => {
    if (voice.isRecording || voice.isConnecting) {
      void handleStopQuietly();
    }
    setSubmitError(null);
    setTypedMode(true);
  }, [handleStopQuietly, voice.isConnecting, voice.isRecording]);

  const handleSwitchToVoice = useCallback(() => {
    voice.resetTranscript();
    setSubmitError(null);
    setTypedMode(false);
  }, [voice]);

  const handleTypedSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeRound) return;
    await submitTranscriptText(draftTranscript, "text", activeRound.roundNumber);
  };

  const toggleSpeakRef = useRef(handleToggleSpeak);
  const stopQuietlyRef = useRef(handleStopQuietly);
  const recordingStateRef = useRef(false);
  useEffect(() => {
    toggleSpeakRef.current = handleToggleSpeak;
  }, [handleToggleSpeak]);
  useEffect(() => {
    stopQuietlyRef.current = handleStopQuietly;
  }, [handleStopQuietly]);
  useEffect(() => {
    recordingStateRef.current = voice.isRecording || voice.isConnecting;
  }, [voice.isRecording, voice.isConnecting]);

  useEffect(() => {
    if (isSpectator || typedMode || status !== "live" || isWaitingForGrading || submitting) {
      return;
    }

    const onKeyDown = (ev: KeyboardEvent) => {
      if (ev.code !== "Space" || ev.repeat) return;
      const target = ev.target as HTMLElement | null;
      const tag = target?.tagName;
      if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return;
      if (target?.isContentEditable) return;
      if (target && tag === "BUTTON" && !target.classList.contains("speak-btn")) return;
      ev.preventDefault();
      toggleSpeakRef.current();
    };

    const onVisibilityChange = () => {
      if (document.hidden && recordingStateRef.current) {
        void stopQuietlyRef.current();
      }
    };

    window.addEventListener("keydown", onKeyDown);
    document.addEventListener("visibilitychange", onVisibilityChange);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      document.removeEventListener("visibilitychange", onVisibilityChange);
    };
  }, [isSpectator, typedMode, status, isWaitingForGrading, submitting]);

  const stripMetaLabel = voice.isConnecting
    ? "Connecting"
    : voice.isRecording
    ? "Listening"
    : echoGuardActive
    ? "Ready"
    : vcSpeaking
    ? "Speaking"
    : autoplayBlocked
    ? "Tap Play"
    : audioDuration > 0 && Number.isFinite(audioDuration)
    ? `${audioDuration.toFixed(1)}s`
    : "Ready";

  const activeCaptionText =
    voice.isRecording || voice.isConnecting
      ? voice.liveTranscript ||
        (voice.isConnecting ? "Opening mic…" : "Listening — pauses auto-send")
      : voice.liveTranscript || draftTranscript;

  return (
    <section className="voice-stage">
      <audio
        ref={audioRef}
        onPlay={() => {
          clearNoAudioFallback();
          setVcSpeaking(true);
        }}
        onEnded={() => {
          setVcSpeaking(false);
          scheduleAutoMicAfterAiSpeech(activeRoundNumberRef.current);
        }}
        onPause={() => setVcSpeaking(false)}
        onLoadedMetadata={(e) => {
          const d = e.currentTarget.duration;
          setAudioDuration(Number.isFinite(d) ? d : 0);
        }}
        onError={() => {
          setVcSpeaking(false);
          clearNoAudioFallback();
          const rn = activeRoundNumberRef.current;
          if (activeRound?.vcAudioUrl && rn !== undefined) {
            playedRoundsRef.current.add(rn);
            setAudioError("Voice clip failed to load. Opening microphone.");
            scheduleAutoMicAfterAiSpeech(rn);
          }
        }}
        style={{ display: "none" }}
      />

      {activeRound && (
        <>
          <div className="whisper-line">
            <span className="round-whisper">
              Round {activeRound.roundNumber} of 3
            </span>
          </div>

          <div className="prior-reaction-slot">
            {previousRound && (
              <div className="prior-reaction-note" aria-live="polite">
                <div className="prior-reaction-row">
                  {typeof previousRound.scoreDelta === "number" && (
                    <span
                      className={`prior-delta ${
                        previousRound.scoreDelta >= 0 ? "pos" : "neg"
                      }`}
                    >
                      {previousRound.scoreDelta >= 0
                        ? `+${previousRound.scoreDelta}`
                        : previousRound.scoreDelta}
                    </span>
                  )}
                  {previousRound.judgeNote && (
                    <span className="prior-note-text">
                      {previousRound.judgeNote}
                    </span>
                  )}
                </div>
                {previousRound.contradictionFlag && (
                  <div className="prior-contradiction">
                    <AlertTriangle size={12} aria-hidden="true" />
                    <span>{previousRound.contradictionFlag}</span>
                  </div>
                )}
              </div>
            )}
          </div>

          <h2 className="vc-hero-question" key={activeRound._id}>
            “{activeRound.vcQuestion}”
          </h2>

          <div className="voice-strip">
            <button
              type="button"
              className="voice-play-btn"
              onClick={toggleVcAudio}
              aria-label={
                vcSpeaking
                  ? "Pause interviewer voice"
                  : activeRound.vcAudioUrl
                  ? "Play interviewer voice"
                  : "Speak question"
              }
            >
              {vcSpeaking ? (
                <Pause size={15} aria-hidden="true" />
              ) : (
                <Play size={15} aria-hidden="true" />
              )}
            </button>

            <canvas
              ref={canvasRef}
              className="voice-waveform"
              style={{ height: 36 }}
              aria-hidden="true"
            />

            <span className="voice-strip-meta">{stripMetaLabel}</span>

            <button
              type="button"
              aria-label={muted ? "Unmute voice" : "Mute voice"}
              title={muted ? "Unmute voice" : "Mute voice"}
              onClick={() => {
                const next = !muted;
                if (next) {
                  cancelAllVcAudio();
                  clearNoAudioFallback();
                }
                if (onToggleMute) {
                  onToggleMute();
                } else {
                  setLocalMuted(next);
                }
              }}
              className="voice-mute-btn"
              style={{ color: muted ? "var(--ink-dim)" : "var(--ink-muted)" }}
            >
              {muted ? (
                <VolumeX size={15} aria-hidden="true" />
              ) : (
                <Volume2 size={15} aria-hidden="true" />
              )}
            </button>
          </div>

          {audioError && (
            <div role="alert" className="voice-error">
              {audioError}
            </div>
          )}

          <div className="voice-controls">
            {isSpectator ? (
              <>
                {activeRound.founderTranscript && (
                  <p className="live-caption">{activeRound.founderTranscript}</p>
                )}
                <div className="spectator-voice-note">
                  <span>Watching live</span>
                  {onPitchYourself && (
                    <button
                      type="button"
                      className="claim-mic-link"
                      disabled={pitchRetrying}
                      onClick={() => onPitchYourself()}
                    >
                      {pitchRetrying ? "Starting…" : `Pitch ${hostname} yourself →`}
                    </button>
                  )}
                </div>
              </>
            ) : status === "live" ? (
              isWaitingForGrading || submitting ? (
                <>
                  {(activeRound.founderTranscript || draftTranscript) && (
                    <p className="live-caption">
                      {activeRound.founderTranscript || draftTranscript}
                    </p>
                  )}
                  <button type="button" className="speak-btn" disabled>
                    <Loader2 size={16} className="spin" aria-hidden="true" />
                    Evaluating response…
                  </button>
                </>
              ) : !typedMode ? (
                <>
                  <div className="speak-btn-wrap">
                    <button
                      type="button"
                      className={`speak-btn${
                        voice.isRecording
                          ? " listening"
                          : voice.isConnecting
                          ? " connecting"
                          : ""
                      }`}
                      onClick={handleToggleSpeak}
                    >
                      {voice.isConnecting ? (
                        <>
                          <Loader2 size={16} className="spin" aria-hidden="true" />
                          Connecting…
                        </>
                      ) : voice.isRecording ? (
                        <>
                          <Mic size={16} aria-hidden="true" />
                          Listening…
                        </>
                      ) : (
                        <>
                          <Mic size={16} aria-hidden="true" />
                          {voice.autoMicBlocked
                            ? "Tap once to enable mic"
                            : "Speak"}
                        </>
                      )}
                    </button>
                    <div className="pause-fuse-slot" aria-hidden="true">
                      {voice.isRecording && voice.hasSpeechActivity && (
                        <div className="pause-fuse-track">
                          <div
                            className="pause-fuse-fill"
                            style={{
                              width: `${Math.max(
                                0,
                                Math.min(
                                  100,
                                  (voice.silenceSecondsLeft /
                                    AUTO_SUBMIT_PAUSE_SECONDS) *
                                    100
                                )
                              )}%`,
                            }}
                          />
                        </div>
                      )}
                    </div>
                  </div>

                  <div className="caption-slot">
                    {activeCaptionText ? (
                      <p className="live-caption">{activeCaptionText}</p>
                    ) : !voice.isRecording && !voice.isConnecting ? (
                      <span className="ptt-hint">
                        {voice.autoMicBlocked
                          ? "Unlocks hands-free replies for Rounds 2 and 3"
                          : "Space to toggle · pauses auto-send after 2.6s"}
                      </span>
                    ) : null}
                  </div>

                  {voice.error && (
                    <div role="alert" className="voice-error">
                      <MicOff size={14} aria-hidden="true" />
                      <span>{voice.error}</span>
                    </div>
                  )}

                  {submitError && (
                    <div role="alert" className="voice-error">
                      {submitError}
                    </div>
                  )}

                  <div className="voice-action-row">
                    {(voice.isRecording || voice.isConnecting) && (
                      <button
                        type="button"
                        className="send-now-pill"
                        onClick={() => void handleStopAndSubmit(true)}
                      >
                        <Send size={12} aria-hidden="true" />
                        Send
                      </button>
                    )}

                    {!voice.isRecording &&
                      !voice.isConnecting &&
                      submitError &&
                      draftTranscript.trim() && (
                        <button
                          type="button"
                          className="send-now-pill"
                          onClick={() =>
                            void submitTranscriptText(
                              draftTranscript,
                              "voice",
                              activeRound.roundNumber
                            )
                          }
                        >
                          <Send size={12} aria-hidden="true" />
                          Retry send
                        </button>
                      )}

                    <button
                      type="button"
                      className={`automic-pill ${autoMic ? "on" : ""}`}
                      aria-pressed={autoMic}
                      onClick={() => setAutoMic((v) => !v)}
                    >
                      Auto-mic {autoMic ? "on" : "off"}
                    </button>

                    <button
                      type="button"
                      className="type-toggle-link"
                      onClick={handleSwitchToType}
                    >
                      Type instead
                    </button>
                  </div>
                </>
              ) : (
                <>
                  {voice.error && (
                    <div role="alert" className="voice-error">
                      <MicOff size={14} aria-hidden="true" />
                      <span>{voice.error} — type below to continue.</span>
                    </div>
                  )}

                  <form className="type-composer" onSubmit={handleTypedSubmit}>
                    <textarea
                      name="defenseTranscript"
                      aria-label="Your response"
                      className="type-textarea"
                      value={draftTranscript}
                      onChange={(e) => setDraftTranscript(e.target.value)}
                      onKeyDown={(e) => {
                        if (
                          (e.metaKey || e.ctrlKey) &&
                          e.key === "Enter" &&
                          draftTranscript.trim()
                        ) {
                          e.preventDefault();
                          void submitTranscriptText(
                            draftTranscript,
                            "text",
                            activeRound.roundNumber
                          );
                        }
                      }}
                      placeholder="Write your response…"
                      autoFocus
                    />
                    <button
                      type="submit"
                      className="type-send-btn"
                      disabled={!draftTranscript.trim() || submitting}
                    >
                      Send
                    </button>
                  </form>

                  <span className="type-hint">⌘/Ctrl+Enter to send</span>

                  {submitError && (
                    <div role="alert" className="voice-error">
                      {submitError}
                    </div>
                  )}

                  <div className="voice-action-row">
                    <button
                      type="button"
                      className="type-toggle-link"
                      onClick={handleSwitchToVoice}
                    >
                      Use voice instead
                    </button>
                  </div>
                </>
              )
            ) : (
              activeRound.founderTranscript && (
                <p className="live-caption">{activeRound.founderTranscript}</p>
              )
            )}
          </div>
        </>
      )}
    </section>
  );
}
