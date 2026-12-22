import * as Sentry from "@sentry/react";
import { useAction } from "convex/react";
import { useCallback, useEffect, useRef, useState } from "react";
import { api } from "../../convex/_generated/api";

const TARGET_SAMPLE_RATE = 16000;
const SILENCE_TIMEOUT_MS = 20_000;
const AUTO_SUBMIT_PAUSE_MS = 2_000;
const MAX_DURATION_MS = 45_000;
const TOKEN_FRESH_MS = 60_000;
const SILENCE_RMS_THRESHOLD = 0.018;
const FLUSH_TIMEOUT_MS = 1350;
const CHECK_INTERVAL_MS = 150;

interface StreamingTokenPayload {
  token: string;
  expiresInSeconds: number;
  wsUrl: string;
  speechModel: string;
}

interface CachedToken {
  payload: StreamingTokenPayload;
  fetchedAtMs: number;
}

function downsampleToInt16Pcm(
  input: Float32Array,
  inputSampleRate: number
): ArrayBuffer {
  if (inputSampleRate === TARGET_SAMPLE_RATE) {
    const out = new Int16Array(input.length);
    for (let i = 0; i < input.length; i++) {
      const s = Math.max(-1, Math.min(1, input[i]));
      out[i] = s < 0 ? s * 0x8000 : s * 0x7fff;
    }
    return out.buffer;
  }

  const ratio = inputSampleRate / TARGET_SAMPLE_RATE;
  const newLength = Math.max(1, Math.floor(input.length / ratio));
  const out = new Int16Array(newLength);
  for (let i = 0; i < newLength; i++) {
    const srcIndex = i * ratio;
    const idx0 = Math.floor(srcIndex);
    const idx1 = Math.min(idx0 + 1, input.length - 1);
    const frac = srcIndex - idx0;
    const sample = input[idx0] * (1 - frac) + input[idx1] * frac;
    const clamped = Math.max(-1, Math.min(1, sample));
    out[i] = clamped < 0 ? clamped * 0x8000 : clamped * 0x7fff;
  }
  return out.buffer;
}

export interface UseVoiceDefenseOptions {
  onAutoSubmit?: (transcript: string) => void;
}

export interface UseVoiceDefenseReturn {
  hasSpeechActivity: boolean;
  prewarmToken: () => Promise<void>;
  isConnecting: boolean;
  isRecording: boolean;
  liveTranscript: string;
  analyserNode: AnalyserNode | null;
  silenceSecondsLeft: number;
  error: string | null;
  start: () => Promise<void>;
  stop: () => Promise<string>;
  resetTranscript: () => void;
}

export function useVoiceDefense(
  options?: UseVoiceDefenseOptions
): UseVoiceDefenseReturn {
  const createStreamingToken = useAction(
    api.partners.assemblyai.createStreamingToken
  );

  const [isConnecting, setIsConnecting] = useState(false);
  const [isRecording, setIsRecording] = useState(false);
  const [hasSpeechActivity, setHasSpeechActivity] = useState(false);
  const [liveTranscript, setLiveTranscript] = useState("");
  const [silenceSecondsLeft, setSilenceSecondsLeft] = useState(20);
  const [error, setError] = useState<string | null>(null);
  const [analyserNode, setAnalyserNode] = useState<AnalyserNode | null>(null);

  const wsRef = useRef<WebSocket | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const processorRef = useRef<ScriptProcessorNode | null>(null);
  const silentGainRef = useRef<GainNode | null>(null);
  const sourceRef = useRef<MediaStreamAudioSourceNode | null>(null);
  const silenceTimerRef = useRef<number | null>(null);
  const maxTimerRef = useRef<number | null>(null);
  const lastActivityRef = useRef<number>(Date.now());
  const hasSpeechActivityRef = useRef<boolean>(false);
  const turnsRef = useRef<Map<number, string>>(new Map());
  const latestTranscriptRef = useRef<string>("");
  const stoppingRef = useRef<boolean>(false);
  const sessionGenRef = useRef<number>(0);
  const isRecordingRef = useRef<boolean>(false);
  const isConnectingRef = useRef<boolean>(false);
  const terminateResolveRef = useRef<(() => void) | null>(null);
  const tokenCacheRef = useRef<CachedToken | null>(null);
  const tokenInFlightRef = useRef<Promise<StreamingTokenPayload> | null>(null);
  const mountedRef = useRef<boolean>(true);
  const onAutoSubmitRef = useRef<((transcript: string) => void) | undefined>(
    options?.onAutoSubmit
  );

  useEffect(() => {
    onAutoSubmitRef.current = options?.onAutoSubmit;
  }, [options?.onAutoSubmit]);

  const fetchToken = useCallback(async (): Promise<StreamingTokenPayload> => {
    const cached = tokenCacheRef.current;
    if (cached && Date.now() - cached.fetchedAtMs <= TOKEN_FRESH_MS) {
      return cached.payload;
    }

    if (tokenInFlightRef.current) {
      return tokenInFlightRef.current;
    }

    const request = createStreamingToken({})
      .then((payload) => {
        tokenCacheRef.current = {
          payload,
          fetchedAtMs: Date.now(),
        };
        return payload;
      })
      .finally(() => {
        if (tokenInFlightRef.current === request) {
          tokenInFlightRef.current = null;
        }
      });

    tokenInFlightRef.current = request;
    return request;
  }, [createStreamingToken]);

  const prewarmToken = useCallback(async (): Promise<void> => {
    try {
      await fetchToken();
    } catch {
      // Background prewarm failure is retried and surfaced on start()
    }
  }, [fetchToken]);

  const markSpeechActivity = useCallback(() => {
    lastActivityRef.current = Date.now();
    if (!hasSpeechActivityRef.current) {
      hasSpeechActivityRef.current = true;
      setHasSpeechActivity(true);
    }
  }, []);

  const updateTranscriptFromTurns = useCallback(() => {
    const ordered = Array.from(turnsRef.current.entries())
      .sort((a, b) => a[0] - b[0])
      .map(([, text]) => text.trim())
      .filter(Boolean);
    const joined = ordered.join(" ").trim();
    latestTranscriptRef.current = joined;
    setLiveTranscript(joined);
  }, []);

  const teardownMediaAndTimers = useCallback(() => {
    if (silenceTimerRef.current !== null) {
      window.clearInterval(silenceTimerRef.current);
      silenceTimerRef.current = null;
    }
    if (maxTimerRef.current !== null) {
      window.clearTimeout(maxTimerRef.current);
      maxTimerRef.current = null;
    }
    if (processorRef.current) {
      processorRef.current.disconnect();
      processorRef.current.onaudioprocess = null;
      processorRef.current = null;
    }
    if (silentGainRef.current) {
      silentGainRef.current.disconnect();
      silentGainRef.current = null;
    }
    if (sourceRef.current) {
      sourceRef.current.disconnect();
      sourceRef.current = null;
    }
    if (streamRef.current) {
      for (const track of streamRef.current.getTracks()) {
        track.stop();
      }
      streamRef.current = null;
    }
    if (audioCtxRef.current) {
      void audioCtxRef.current.close().catch(() => {});
      audioCtxRef.current = null;
    }
    isRecordingRef.current = false;
    isConnectingRef.current = false;
    hasSpeechActivityRef.current = false;
    setHasSpeechActivity(false);
    setAnalyserNode(null);
    setIsRecording(false);
    setIsConnecting(false);
  }, []);

  const closeSocketHandle = useCallback((ws: WebSocket | null) => {
    if (!ws) return;
    ws.onmessage = null;
    ws.onerror = null;
    ws.onclose = null;
    if (ws.readyState === WebSocket.OPEN) {
      try {
        ws.send(JSON.stringify({ type: "Terminate" }));
      } catch {
        // Ignore send errors on close
      }
    }
    if (
      ws.readyState === WebSocket.OPEN ||
      ws.readyState === WebSocket.CONNECTING
    ) {
      ws.close();
    }
  }, []);

  const stop = useCallback(async (): Promise<string> => {
    const stopGen = ++sessionGenRef.current;
    const ws = wsRef.current;
    wsRef.current = null;
    teardownMediaAndTimers();

    if (!ws) {
      return latestTranscriptRef.current;
    }

    if (ws.readyState === WebSocket.OPEN) {
      stoppingRef.current = true;
      try {
        ws.send(JSON.stringify({ type: "Terminate" }));
      } catch {
        // Ignore
      }
      // Wait up to FLUSH_TIMEOUT_MS for final Turn + Termination or close
      await new Promise<void>((resolve) => {
        let done = false;
        const finish = () => {
          if (done) return;
          done = true;
          window.clearTimeout(timer);
          if (terminateResolveRef.current === finish) {
            terminateResolveRef.current = null;
          }
          resolve();
        };
        terminateResolveRef.current = finish;
        const timer = window.setTimeout(finish, FLUSH_TIMEOUT_MS);
        const origOnClose = ws.onclose;
        ws.onclose = (ev) => {
          if (origOnClose) origOnClose.call(ws, ev);
          finish();
        };
      });
      if (sessionGenRef.current === stopGen) {
        stoppingRef.current = false;
      }
    }

    closeSocketHandle(ws);

    if (mountedRef.current) {
      void prewarmToken();
    }

    return latestTranscriptRef.current;
  }, [closeSocketHandle, prewarmToken, teardownMediaAndTimers]);

  const start = useCallback(async () => {
    if (isConnectingRef.current || isRecordingRef.current) return;

    const gen = ++sessionGenRef.current;
    setError(null);
    isConnectingRef.current = true;
    setIsConnecting(true);
    stoppingRef.current = false;
    hasSpeechActivityRef.current = false;
    setHasSpeechActivity(false);
    turnsRef.current.clear();
    latestTranscriptRef.current = "";
    setLiveTranscript("");
    setSilenceSecondsLeft(20);
    lastActivityRef.current = Date.now();

    // Instantiate & resume AudioContext synchronously inside user gesture (iOS Safari)
    let audioCtx: AudioContext | null = null;
    try {
      const AudioCtxCtor =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext })
          .webkitAudioContext;
      audioCtx = new AudioCtxCtor();
      audioCtxRef.current = audioCtx;
      void audioCtx.resume().catch(() => {});
    } catch (err) {
      const msg =
        err instanceof Error ? err.message : "Audio playback is unavailable.";
      setError(msg);
      Sentry.captureException(err);
      teardownMediaAndTimers();
      return;
    }

    let localStream: MediaStream | null = null;
    let localWs: WebSocket | null = null;

    const abortIfStale = () => {
      if (gen === sessionGenRef.current) return false;
      if (localStream) {
        for (const t of localStream.getTracks()) t.stop();
        localStream = null;
      }
      if (localWs) {
        closeSocketHandle(localWs);
        localWs = null;
      }
      if (audioCtx && audioCtx.state !== "closed") {
        void audioCtx.close().catch(() => {});
      }
      if (audioCtxRef.current === audioCtx) {
        audioCtxRef.current = null;
      }
      return true;
    };

    try {
      const [tokenPayload, mediaStream] = await Promise.all([
        fetchToken(),
        navigator.mediaDevices.getUserMedia({
          audio: {
            channelCount: 1,
            echoCancellation: true,
            noiseSuppression: true,
            autoGainControl: true,
          },
        }),
      ]);

      // Consume the token once a WebSocket session is about to open
      if (tokenCacheRef.current?.payload.token === tokenPayload.token) {
        tokenCacheRef.current = null;
      }

      localStream = mediaStream;
      if (abortIfStale()) return;

      streamRef.current = mediaStream;
      if (audioCtx.state === "suspended") {
        await audioCtx.resume().catch(() => {});
        if (abortIfStale()) return;
      }

      const source = audioCtx.createMediaStreamSource(mediaStream);
      sourceRef.current = source;

      const analyser = audioCtx.createAnalyser();
      analyser.fftSize = 256;
      source.connect(analyser);
      setAnalyserNode(analyser);

      const params = new URLSearchParams({
        sample_rate: String(TARGET_SAMPLE_RATE),
        encoding: "pcm_s16le",
        speech_model: tokenPayload.speechModel,
        token: tokenPayload.token,
      });

      const ws = new WebSocket(`${tokenPayload.wsUrl}?${params.toString()}`);
      ws.binaryType = "arraybuffer";
      localWs = ws;
      wsRef.current = ws;

      await new Promise<void>((resolve, reject) => {
        const timeout = window.setTimeout(() => {
          reject(new Error("Voice connection timed out. Please try again."));
        }, 10000);

        ws.onopen = () => {
          window.clearTimeout(timeout);
          resolve();
        };

        ws.onerror = () => {
          window.clearTimeout(timeout);
          reject(
            new Error("Voice connection failed. Check your mic or network.")
          );
        };

        ws.onclose = (ev) => {
          window.clearTimeout(timeout);
          if (gen === sessionGenRef.current) {
            reject(
              new Error(
                ev.code && ev.code !== 1000 && ev.code !== 1005
                  ? `Voice stream closed unexpectedly (code ${ev.code}).`
                  : "Voice stream closed before connecting."
              )
            );
          } else {
            resolve();
          }
        };
      });

      if (abortIfStale()) return;

      // Reassign error & close handlers for mid-session disconnects
      ws.onerror = () => {
        if (wsRef.current === ws && !stoppingRef.current) {
          const msg = "Lost connection to live voice transcription.";
          setError(msg);
          Sentry.captureException(new Error(msg));
        }
      };

      ws.onmessage = (event) => {
        try {
          const msg = JSON.parse(String(event.data));
          if (msg.type === "Turn") {
            const order =
              typeof msg.turn_order === "number" ? msg.turn_order : 0;
            if (typeof msg.transcript === "string") {
              turnsRef.current.set(order, msg.transcript);
              updateTranscriptFromTurns();
              if (msg.transcript.trim()) {
                markSpeechActivity();
              }
            }
          } else if (msg.type === "SpeechStarted") {
            markSpeechActivity();
          } else if (msg.type === "Termination") {
            terminateResolveRef.current?.();
          } else if (msg.type === "Error" || msg.error) {
            const errMsg = String(msg.error || msg.message || "Voice error");
            setError(errMsg);
            Sentry.captureException(new Error(errMsg));
          }
        } catch {
          // Ignore malformed non-JSON control frames
        }
      };

      ws.onclose = (ev) => {
        if (wsRef.current === ws) {
          wsRef.current = null;
        }
        if (terminateResolveRef.current) {
          terminateResolveRef.current();
        }
        if (!stoppingRef.current && gen === sessionGenRef.current) {
          if (ev.code !== 1000 && ev.code !== 1005) {
            setError(`Voice stream interrupted (code ${ev.code}).`);
          }
          teardownMediaAndTimers();
        }
      };

      // Stream PCM audio chunks (~85ms at 48kHz = 4096 samples) via zero-gain node
      const processor = audioCtx.createScriptProcessor(4096, 1, 1);
      const silentGain = audioCtx.createGain();
      silentGain.gain.value = 0;
      processorRef.current = processor;
      silentGainRef.current = silentGain;

      processor.onaudioprocess = (ev) => {
        if (gen !== sessionGenRef.current) return;
        const input = ev.inputBuffer.getChannelData(0);
        let sumSq = 0;
        for (let i = 0; i < input.length; i++) {
          sumSq += input[i] * input[i];
        }
        const rms = Math.sqrt(sumSq / input.length);
        if (isRecordingRef.current && rms > SILENCE_RMS_THRESHOLD) {
          markSpeechActivity();
        }
        if (ws.readyState === WebSocket.OPEN) {
          const pcmBuffer = downsampleToInt16Pcm(input, audioCtx!.sampleRate);
          ws.send(pcmBuffer);
        }
      };

      lastActivityRef.current = Date.now();
      isConnectingRef.current = false;
      isRecordingRef.current = true;
      setIsConnecting(false);
      setIsRecording(true);

      source.connect(processor);
      processor.connect(silentGain);
      silentGain.connect(audioCtx.destination);

      // 2.0s pause auto-submit after speech activity + 20s initial silence cap
      silenceTimerRef.current = window.setInterval(() => {
        if (gen !== sessionGenRef.current || stoppingRef.current) return;
        const elapsed = Date.now() - lastActivityRef.current;

        if (hasSpeechActivityRef.current) {
          const left = Math.max(
            0,
            Math.ceil((AUTO_SUBMIT_PAUSE_MS - elapsed) / 1000)
          );
          setSilenceSecondsLeft((prev) => (prev === left ? prev : left));
          if (elapsed >= AUTO_SUBMIT_PAUSE_MS) {
            const expectedGenAfterStop = gen + 1;
            void stop().then((finalText) => {
              if (
                !mountedRef.current ||
                sessionGenRef.current !== expectedGenAfterStop
              ) {
                return;
              }
              const trimmed = finalText.trim();
              if (trimmed.length > 0) {
                onAutoSubmitRef.current?.(trimmed);
              }
            });
          }
        } else {
          const left = Math.max(
            0,
            Math.ceil((SILENCE_TIMEOUT_MS - elapsed) / 1000)
          );
          setSilenceSecondsLeft((prev) => (prev === left ? prev : left));
          if (elapsed >= SILENCE_TIMEOUT_MS) {
            void stop();
          }
        }
      }, CHECK_INTERVAL_MS);

      // Hard max duration guard so sockets never linger billing
      maxTimerRef.current = window.setTimeout(() => {
        if (gen !== sessionGenRef.current || stoppingRef.current) return;
        const expectedGenAfterStop = gen + 1;
        void stop().then((finalText) => {
          if (
            !mountedRef.current ||
            sessionGenRef.current !== expectedGenAfterStop
          ) {
            return;
          }
          const trimmed = finalText.trim();
          if (trimmed.length > 0) {
            onAutoSubmitRef.current?.(trimmed);
          }
        });
      }, MAX_DURATION_MS);
    } catch (err) {
      if (abortIfStale()) return;
      const msg =
        err instanceof Error ? err.message : "Could not start voice recording.";
      setError(msg);
      Sentry.captureException(err);
      if (localStream) {
        for (const t of localStream.getTracks()) t.stop();
      }
      if (localWs) {
        closeSocketHandle(localWs);
      }
      if (wsRef.current === localWs) {
        wsRef.current = null;
      }
      teardownMediaAndTimers();
    }
  }, [
    closeSocketHandle,
    fetchToken,
    markSpeechActivity,
    stop,
    teardownMediaAndTimers,
    updateTranscriptFromTurns,
  ]);

  const resetTranscript = useCallback(() => {
    turnsRef.current.clear();
    latestTranscriptRef.current = "";
    hasSpeechActivityRef.current = false;
    setHasSpeechActivity(false);
    setLiveTranscript("");
    setError(null);
  }, []);

  // Strict cleanup on component unmount so mic & WebSocket never linger open
  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      sessionGenRef.current += 1;
      const ws = wsRef.current;
      wsRef.current = null;
      teardownMediaAndTimers();
      closeSocketHandle(ws);
    };
  }, [closeSocketHandle, teardownMediaAndTimers]);

  return {
    hasSpeechActivity,
    prewarmToken,
    isConnecting,
    isRecording,
    liveTranscript,
    analyserNode,
    silenceSecondsLeft,
    error,
    start,
    stop,
    resetTranscript,
  };
}
