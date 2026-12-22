import * as Sentry from "@sentry/react";
import { useMutation } from "convex/react";
import {
  Loader2,
  Mic,
  MicOff,
  Pause,
  Play,
  Send,
  Volume2,
  VolumeX,
} from "lucide-react";
import {
  forwardRef,
  useCallback,
  useEffect,
  useImperativeHandle,
  useRef,
  useState,
} from "react";
import { api } from "../../convex/_generated/api";
import { useVoiceDefense } from "../hooks/useVoiceDefense";
import { getPersona, type PersonaId } from "../utils/personas";
import { playCountdownTick, playMicOn } from "../utils/soundFx";
import { PersonaAvatar } from "./PersonaAvatar";

const SHOT_CLOCK_SECONDS = 25;
const AUTO_MIC_STORAGE_KEY = "hotseat_auto_mic";
const TENSION_LINES = [
  "Checking your receipts…",
  "Consulting the group chat…",
  "Sharpening the red pen…",
];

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

export interface VoiceDeskHandle {
  playActiveRoundAudio: () => void;
}

interface VoiceDeskProps {
  slug: string;
  hostname: string;
  hostClientKey?: string;
  status: "scouting" | "live" | "finished" | "error";
  currentRound: number;
  rounds: RoundRow[];
  isSpectator?: boolean;
  isBeatActive?: boolean;
  muted?: boolean;
  onToggleMute?: () => void;
  persona?: PersonaId;
  onPitchYourself?: () => void;
  pitchRetrying?: boolean;
}

export const VoiceDesk = forwardRef<VoiceDeskHandle, VoiceDeskProps>(
  function VoiceDesk(
    {
      slug,
      hostname,
      hostClientKey,
      status,
      currentRound,
      rounds,
      isSpectator = false,
      isBeatActive = false,
      muted: controlledMuted,
      onToggleMute,
      persona = "vc",
      onPitchYourself,
      pitchRetrying = false,
    },
    ref
  ) {
  const submitDefense = useMutation(api.arenas.submitDefenseTranscript);

  const personaCfg = getPersona(persona);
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
  const [shotClock, setShotClock] = useState(SHOT_CLOCK_SECONDS);
  const [tensionIdx, setTensionIdx] = useState(0);
  const [autoMic, setAutoMic] = useState<boolean>(readInitialAutoMic);
  const [echoGuardActive, setEchoGuardActive] = useState(false);
  const [turnPhase, setTurnPhase] = useState<"listening_ai" | "awaiting_tap" | "open">("listening_ai");

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const playedRoundsRef = useRef<Set<number>>(new Set());
  const autoSubmittedRoundRef = useRef<number | null>(null);
  const submittingRef = useRef(false);
  const manualStopInFlightRef = useRef(false);
  const echoGuardTimerRef = useRef<number | null>(null);
  const autoMicRef = useRef(autoMic);
  const mutedRef = useRef(muted);
  const isBeatActiveRef = useRef(isBeatActive);
  const activeHasTranscriptRef = useRef(false);

  const activeRound =
    rounds.find((r) => r.roundNumber === currentRound) ??
    rounds[rounds.length - 1];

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
  const activeHasTranscript = Boolean(activeRound?.founderTranscript);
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
    isBeatActiveRef.current = isBeatActive;
  }, [isBeatActive]);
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
        setSubmitError("Speak or type your pitch before submitting.");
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
          err instanceof Error ? err.message : "Failed to submit pitch."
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

  // Keep draftTranscript synced during active speech so fallback preserves partial text
  useEffect(() => {
    if (voice.isRecording || voice.isConnecting) {
      setDraftTranscript(voice.liveTranscript);
    }
  }, [voice.liveTranscript, voice.isRecording, voice.isConnecting]);

  // Automatically reveal Type mode only on real mic/STT errors (never on fromAutoMic NotAllowedError)
  useEffect(() => {
    if (voice.error && !isSpectator && status === "live") {
      setTypedMode(true);
    }
  }, [voice.error, isSpectator, status]);

  useEffect(() => {
    if (voice.autoMicBlocked) {
      setTurnPhase("awaiting_tap");
    }
  }, [voice.autoMicBlocked]);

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
        isBeatActiveRef.current ||
        activeHasTranscriptRef.current
      ) {
        setTurnPhase("awaiting_tap");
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
          isBeatActiveRef.current ||
          activeHasTranscriptRef.current
        ) {
          return;
        }
        playMicOn(mutedRef.current);
        setTurnPhase("open");
        void voice.start({ fromAutoMic: true, inputBlankMs: 160 }).then((ok) => {
          if (!ok && mountedAutoCheckRef.current) {
            setTurnPhase("awaiting_tap");
          }
        });
      }, 250);
    },
    [clearEchoGuard, voice]
  );

  const mountedAutoCheckRef = useRef(true);
  useEffect(() => {
    mountedAutoCheckRef.current = true;
    return () => {
      mountedAutoCheckRef.current = false;
      clearEchoGuard();
    };
  }, [clearEchoGuard]);

  // Prewarm AssemblyAI streaming token when a founder round becomes live
  const activeRoundNumber = activeRound?.roundNumber;
  const prewarmToken = voice.prewarmToken;
  useEffect(() => {
    if (isSpectator || status !== "live") return;
    if (activeRoundNumber === undefined || activeHasTranscript) return;
    void prewarmToken();
  }, [isSpectator, status, activeRoundNumber, activeHasTranscript, prewarmToken]);

  // Stop audio & voice cleanly whenever round changes or status leaves live
  useEffect(() => {
    autoSubmittedRoundRef.current = null;
    manualStopInFlightRef.current = false;
    clearEchoGuard();
    cancelAllVcAudio();
    void voice.stop();
    voice.resetTranscript();
    voice.clearAutoMicBlocked();
    setDraftTranscript("");
    setSubmitError(null);
    setAudioError(null);
    setAudioDuration(0);
    setAutoplayBlocked(false);
    setShotClock(SHOT_CLOCK_SECONDS);
    setTensionIdx(0);
    setTurnPhase("listening_ai");
  }, [currentRound, status]); // eslint-disable-line react-hooks/exhaustive-deps

  // Pause 25s shot clock while AI is speaking, echoing, or awaiting autoplay tap
  const canTickShotClock =
    status === "live" &&
    !isSpectator &&
    !isWaitingForGrading &&
    !submitting &&
    !isBeatActive &&
    !vcSpeaking &&
    !speechSynthActive &&
    !echoGuardActive &&
    !voice.isConnecting &&
    !autoplayBlocked &&
    (voice.isRecording || typedMode || turnPhase === "awaiting_tap");

  useEffect(() => {
    if (!canTickShotClock) return;
    const id = window.setInterval(() => {
      setShotClock((prev) => {
        if (prev <= 0) return 0;
        const next = prev - 1;
        if (next > 0 && next <= 5) {
          playCountdownTick(next <= 3, muted);
        }
        return next;
      });
    }, 1000);
    return () => window.clearInterval(id);
  }, [canTickShotClock, muted]);

  // Cycle tension copy while AI grades
  useEffect(() => {
    if (!isWaitingForGrading && !submitting) return;
    const id = window.setInterval(() => {
      setTensionIdx((i) => (i + 1) % TENSION_LINES.length);
    }, 1300);
    return () => window.clearInterval(id);
  }, [isWaitingForGrading, submitting]);

  // Cleanup VC audio on unmount
  useEffect(() => {
    return () => {
      cancelAllVcAudio();
    };
  }, [cancelAllVcAudio]);

  // Auto-play VC audio once when a live round has audio (waits until Verdict Beat closes)
  const activeAudioUrl = activeRound?.vcAudioUrl ?? null;
  useEffect(() => {
    if (!activeRound || muted || status !== "live" || isBeatActive) return;
    if (playedRoundsRef.current.has(activeRound.roundNumber)) return;
    if (activeRound.founderTranscript) return;
    if (!activeAudioUrl || !audioRef.current) return;

    const targetRoundNum = activeRound.roundNumber;
    const audio = audioRef.current;
    if (audio.getAttribute("src") !== activeAudioUrl) {
      audio.setAttribute("src", activeAudioUrl);
    }
    audio
      .play()
      .then(() => {
        // Add to playedRoundsRef ONLY after playback actually starts
        playedRoundsRef.current.add(targetRoundNum);
        setVcSpeaking(true);
        setAutoplayBlocked(false);
        setAudioError(null);
        setTurnPhase("listening_ai");
      })
      .catch((err: unknown) => {
        setVcSpeaking(false);
        const name = (err as { name?: string })?.name;
        if (name === "NotAllowedError") {
          setAutoplayBlocked(true);
        } else if (name !== "AbortError") {
          setAudioError("Could not auto-play voice clip. Tap Play to listen.");
          setTurnPhase("awaiting_tap");
        }
      });
  }, [activeRound, activeAudioUrl, muted, status, isBeatActive]);

  useImperativeHandle(
    ref,
    () => ({
      playActiveRoundAudio: () => {
        if (muted || status !== "live") return;
        const round =
          rounds.find((r) => r.roundNumber === currentRound) ??
          rounds[rounds.length - 1];
        if (!round || round.founderTranscript || !round.vcAudioUrl || !audioRef.current) {
          return;
        }
        const targetRoundNum = round.roundNumber;
        const audio = audioRef.current;
        if (audio.getAttribute("src") !== round.vcAudioUrl) {
          audio.setAttribute("src", round.vcAudioUrl);
        }
        audio
          .play()
          .then(() => {
            playedRoundsRef.current.add(targetRoundNum);
            setVcSpeaking(true);
            setAutoplayBlocked(false);
            setAudioError(null);
            setTurnPhase("listening_ai");
          })
          .catch((err: unknown) => {
            setVcSpeaking(false);
            const name = (err as { name?: string })?.name;
            if (name === "NotAllowedError") {
              setAutoplayBlocked(true);
            }
          });
      },
    }),
    [currentRound, muted, rounds, status]
  );

  const speakWithBrowserFallback = useCallback(
    (text: string, roundNumber?: number) => {
      if (typeof window === "undefined" || !("speechSynthesis" in window)) {
        setAudioError("Voice playback is unavailable in this browser.");
        setTurnPhase("awaiting_tap");
        return;
      }
      window.speechSynthesis.cancel();
      const u = new SpeechSynthesisUtterance(text);
      u.rate = 1.04;
      u.onstart = () => {
        setSpeechSynthActive(true);
        setVcSpeaking(true);
        setTurnPhase("listening_ai");
      };
      u.onend = () => {
        setSpeechSynthActive(false);
        setVcSpeaking(false);
        scheduleAutoMicAfterAiSpeech(roundNumber ?? activeRoundNumberRef.current);
      };
      u.onerror = () => {
        setSpeechSynthActive(false);
        setVcSpeaking(false);
        setTurnPhase("awaiting_tap");
      };
      window.speechSynthesis.speak(u);
    },
    [scheduleAutoMicAfterAiSpeech]
  );

  const toggleVcAudio = useCallback(() => {
    if (!activeRound) return;
    setAudioError(null);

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

    if (voice.isRecording || voice.isConnecting) {
      void voice.stop();
    }
    speakWithBrowserFallback(activeRound.vcQuestion);
  }, [activeRound, speechSynthActive, speakWithBrowserFallback, voice]);

  // Fixed-height 60fps Canvas Waveform (always mounted — zero layout shift)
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
                ? 0.38
                : Math.sin(time * 0.012 + i * 0.45) * 0.32 +
                  Math.cos(time * 0.02 - i * 0.25) * 0.25 +
                  0.42;
              amplitude = Math.max(0.12, Math.min(0.95, wave));
            }

            const barHeight = Math.max(3, amplitude * (height - 8));
            const x = i * (barWidth + gap);
            const y = (height - barHeight) / 2;

            ctx.fillStyle = voice.isRecording ? "#FF3B30" : personaCfg.accent;
            ctx.beginPath();
            ctx.roundRect(x, y, barWidth, barHeight, 2);
            ctx.fill();
          }
        } else {
          // Calm minimal ambient pulse line when idle
          const midY = height / 2;
          const phase = prefersReducedMotion ? 0 : time * 0.0022;
          const pulse = prefersReducedMotion
            ? 0.28
            : 0.24 + Math.sin(time * 0.0018) * 0.09;

          ctx.strokeStyle = `rgba(152, 160, 174, ${pulse.toFixed(3)})`;
          ctx.lineWidth = 1.5;
          ctx.lineCap = "round";
          ctx.beginPath();

          const steps = Math.max(24, Math.floor(width / 6));
          for (let i = 0; i <= steps; i++) {
            const t = i / steps;
            const x = t * width;
            const env = Math.sin(t * Math.PI);
            const offset = prefersReducedMotion
              ? 0
              : Math.sin(t * 14 - phase) * 3.2 * env * env;
            const y = midY + offset;
            if (i === 0) {
              ctx.moveTo(x, y);
            } else {
              ctx.lineTo(x, y);
            }
          }
          ctx.stroke();
        }

        ctx.restore();
      }

      if (!prefersReducedMotion) {
        rafId = window.requestAnimationFrame(drawFrame);
      }
    };

    drawFrame(performance.now());
    return () => {
      if (rafId) window.cancelAnimationFrame(rafId);
    };
  }, [voice.isRecording, voice.analyserNode, vcSpeaking, personaCfg.accent]);

  const handleStartSpeak = useCallback(async () => {
    if (isSpectator || isWaitingForGrading || submitting) return;
    clearEchoGuard();
    setSubmitError(null);
    cancelAllVcAudio();
    voice.clearAutoMicBlocked();
    setTurnPhase("open");
    playMicOn(muted);
    await voice.start({ fromAutoMic: false, inputBlankMs: 120 });
  }, [cancelAllVcAudio, clearEchoGuard, isSpectator, isWaitingForGrading, muted, submitting, voice]);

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

  // Stable refs for Spacebar toggle & blur/visibilitychange cleanup
  const toggleSpeakRef = useRef(handleToggleSpeak);
  const stopQuietlyRef = useRef(handleStopQuietly);
  const recordingOnlyRef = useRef(false);
  const recordingStateRef = useRef(false);
  useEffect(() => {
    toggleSpeakRef.current = handleToggleSpeak;
  }, [handleToggleSpeak]);
  useEffect(() => {
    stopQuietlyRef.current = handleStopQuietly;
  }, [handleStopQuietly]);
  useEffect(() => {
    recordingOnlyRef.current = voice.isRecording;
    recordingStateRef.current = voice.isRecording || voice.isConnecting;
  }, [voice.isRecording, voice.isConnecting]);

  // Tap-to-Speak Spacebar toggle (Founder Voice mode only) + blur/visibility cleanup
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
        (voice.isConnecting
          ? "Opening mic…"
          : "Speak now — auto-sends on a 2s pause")
      : voice.liveTranscript || draftTranscript;

  return (
    <section className="voice-stage">
      <audio
        ref={audioRef}
        onPlay={() => setVcSpeaking(true)}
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
          if (activeRound?.vcAudioUrl) {
            setAudioError(
              "Voice clip failed to load — tap Play to hear browser voice instead."
            );
          }
        }}
        style={{ display: "none" }}
      />

      {activeRound && (
        <>
          <div className="whisper-line">
            <PersonaAvatar
              persona={personaCfg.id}
              size={30}
              reaction={vcSpeaking ? "speaking" : "idle"}
            />
            <span className="on-air-round-tag" style={{ color: personaCfg.accent }}>
              {personaCfg.name}
            </span>
            <span className="whisper-sep" aria-hidden="true">·</span>
            <span className="on-air-round-tag">
              ROUND {activeRound.roundNumber}/3
            </span>
            {!isSpectator && status === "live" && (
              <span
                className={`shot-clock-pill${
                  shotClock <= 5
                    ? " urgent"
                    : shotClock <= 10
                    ? " warn"
                    : ""
                }`}
                aria-label={`${shotClock} seconds on shot clock`}
              >
                {vcSpeaking
                  ? "HOLD"
                  : shotClock > 0
                  ? `${shotClock}s`
                  : "OT"}
              </span>
            )}
            {activeRound.targetWeakness && (
              <span className="verdict-topic-tag">
                {activeRound.targetWeakness}
              </span>
            )}
          </div>

          <h2 className="vc-hero-question" key={activeRound._id}>
            <span className="vc-hero-text">
              {(() => {
                const words = activeRound.vcQuestion.trim().split(/\s+/);
                return words.map((word, idx) => (
                  <span
                    key={`${activeRound._id}-w-${idx}`}
                    className="word-reveal"
                    style={{ animationDelay: `${Math.min(idx * 26, 560)}ms` }}
                  >
                    {idx === 0 ? `“${word}` : word}
                    {idx === words.length - 1 ? "”" : " "}
                  </span>
                ));
              })()}
            </span>
          </h2>

          <div className="voice-strip">
            <button
              type="button"
              className="voice-play-btn"
              onClick={toggleVcAudio}
              aria-label={
                vcSpeaking
                  ? "Pause VC voice"
                  : activeRound.vcAudioUrl
                  ? "Play VC voice"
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
              aria-label={muted ? "Unmute VC voice" : "Mute VC voice"}
              title={muted ? "Unmute VC voice" : "Mute VC voice"}
              onClick={() => {
                const next = !muted;
                if (next) {
                  cancelAllVcAudio();
                }
                if (onToggleMute) {
                  onToggleMute();
                } else {
                  setLocalMuted(next);
                }
              }}
              style={{
                background: "transparent",
                border: "none",
                color: muted ? "var(--dim)" : "var(--muted)",
                padding: 4,
                display: "inline-flex",
                alignItems: "center",
                justifyContent: "center",
                cursor: "pointer",
                flexShrink: 0,
                borderRadius: 999,
              }}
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
                  <span>Audience mode — vote Fund or Pass</span>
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
                    <Loader2
                      size={18}
                      style={{ animation: "spin 1s linear infinite" }}
                      aria-hidden="true"
                    />
                    {TENSION_LINES[tensionIdx]}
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
                          <Loader2
                            size={18}
                            style={{ animation: "spin 1s linear infinite" }}
                            aria-hidden="true"
                          />
                          Connecting…
                        </>
                      ) : voice.isRecording ? (
                        <>
                          <Mic size={18} aria-hidden="true" />
                          {voice.hasSpeechActivity && voice.silenceSecondsLeft <= 2
                            ? `Sending in ${voice.silenceSecondsLeft}s…`
                            : "Listening…"}
                        </>
                      ) : (
                        <>
                          <Mic size={18} aria-hidden="true" />
                          {voice.autoMicBlocked
                            ? "Tap once to arm hands-free mic"
                            : "Take the Mic"}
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
                                Math.min(100, (voice.silenceSecondsLeft / 2) * 100)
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
                          ? "After 1 tap, Rounds 2 & 3 open automatically"
                          : "Tap or press Space · auto-sends after 2s pause"}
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
                        Send now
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
                      Auto-Mic: {autoMic ? "ON" : "OFF"}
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
                      <span>
                        {voice.error} — type your pitch below to continue.
                      </span>
                    </div>
                  )}

                  <form className="type-composer" onSubmit={handleTypedSubmit}>
                    <textarea
                      name="defenseTranscript"
                      aria-label="Your pitch"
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
                      placeholder="Type your answer (why customers pay, what makes you different)…"
                      autoFocus
                    />
                    <button
                      type="submit"
                      className="type-send-btn"
                      disabled={!draftTranscript.trim() || submitting}
                    >
                      Send →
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
);
