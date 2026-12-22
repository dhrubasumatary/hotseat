import { useAction } from "convex/react";
import { useCallback, useEffect, useRef, useState } from "react";
import { api } from "../../convex/_generated/api";

const TARGET_SAMPLE_RATE = 16000;
const SILENCE_TIMEOUT_MS = 20_000;
const MAX_HOLD_MS = 45_000;
const SILENCE_RMS_THRESHOLD = 0.008;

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

export interface UseVoiceDefenseReturn {
  isConnecting: boolean;
  isRecording: boolean;
  liveTranscript: string;
  audioLevel: number;
  analyserNode: AnalyserNode | null;
  silenceSecondsLeft: number;
  error: string | null;
  start: () => Promise<void>;
  stop: () => Promise<string>;
  resetTranscript: () => void;
}

export function useVoiceDefense(): UseVoiceDefenseReturn {
  const createStreamingToken = useAction(
    api.partners.assemblyai.createStreamingToken
  );

  const [isConnecting, setIsConnecting] = useState(false);
  const [isRecording, setIsRecording] = useState(false);
  const [liveTranscript, setLiveTranscript] = useState("");
  const [audioLevel, setAudioLevel] = useState(0);
  const [silenceSecondsLeft, setSilenceSecondsLeft] = useState(20);
  const [error, setError] = useState<string | null>(null);
  const [analyserNode, setAnalyserNode] = useState<AnalyserNode | null>(null);

  const wsRef = useRef<WebSocket | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const processorRef = useRef<ScriptProcessorNode | null>(null);
  const sourceRef = useRef<MediaStreamAudioSourceNode | null>(null);
  const silenceTimerRef = useRef<number | null>(null);
  const maxTimerRef = useRef<number | null>(null);
  const lastActivityRef = useRef<number>(Date.now());
  const turnsRef = useRef<Map<number, string>>(new Map());
  const latestTranscriptRef = useRef<string>("");
  const stoppingRef = useRef<boolean>(false);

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
    setAnalyserNode(null);
    setAudioLevel(0);
    setIsRecording(false);
    setIsConnecting(false);
  }, []);

  const closeSocketNow = useCallback(() => {
    const ws = wsRef.current;
    wsRef.current = null;
    if (!ws) return;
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
    if (stoppingRef.current) {
      return latestTranscriptRef.current;
    }
    stoppingRef.current = true;
    teardownMediaAndTimers();

    const ws = wsRef.current;
    if (ws && ws.readyState === WebSocket.OPEN) {
      try {
        ws.send(JSON.stringify({ type: "Terminate" }));
      } catch {
        // Ignore
      }
      // Give AssemblyAI up to 550ms to flush the last finalized turn, then force-close
      await new Promise<void>((resolve) => {
        let done = false;
        const finish = () => {
          if (done) return;
          done = true;
          resolve();
        };
        const timer = window.setTimeout(finish, 550);
        const origOnClose = ws.onclose;
        ws.onclose = (ev) => {
          window.clearTimeout(timer);
          if (origOnClose) origOnClose.call(ws, ev);
          finish();
        };
      });
    }

    closeSocketNow();
    stoppingRef.current = false;
    return latestTranscriptRef.current;
  }, [closeSocketNow, teardownMediaAndTimers]);

  const start = useCallback(async () => {
    if (isConnecting || isRecording) return;
    setError(null);
    setIsConnecting(true);
    stoppingRef.current = false;
    turnsRef.current.clear();
    latestTranscriptRef.current = "";
    setLiveTranscript("");
    setSilenceSecondsLeft(20);
    lastActivityRef.current = Date.now();

    try {
      const [tokenPayload, mediaStream] = await Promise.all([
        createStreamingToken({}),
        navigator.mediaDevices.getUserMedia({
          audio: {
            channelCount: 1,
            echoCancellation: true,
            noiseSuppression: true,
            autoGainControl: true,
          },
        }),
      ]);

      streamRef.current = mediaStream;
      const audioCtx = new AudioContext();
      audioCtxRef.current = audioCtx;
      if (audioCtx.state === "suspended") {
        await audioCtx.resume();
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
      wsRef.current = ws;

      await new Promise<void>((resolve, reject) => {
        const timeout = window.setTimeout(() => {
          reject(new Error("AssemblyAI streaming WebSocket timed out connecting."));
        }, 10000);

        ws.onopen = () => {
          window.clearTimeout(timeout);
          resolve();
        };

        ws.onerror = () => {
          window.clearTimeout(timeout);
          reject(new Error("AssemblyAI streaming WebSocket connection failed."));
        };
      });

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
                lastActivityRef.current = Date.now();
              }
            }
          } else if (msg.type === "Error" || msg.error) {
            setError(String(msg.error || msg.message || "Streaming error"));
          }
        } catch {
          // Ignore malformed non-JSON control frames
        }
      };

      ws.onclose = () => {
        if (!stoppingRef.current) {
          teardownMediaAndTimers();
        }
      };

      // Stream PCM audio chunks (~85ms at 48kHz = 4096 samples)
      const processor = audioCtx.createScriptProcessor(4096, 1, 1);
      processorRef.current = processor;

      processor.onaudioprocess = (ev) => {
        const input = ev.inputBuffer.getChannelData(0);
        let sumSq = 0;
        for (let i = 0; i < input.length; i++) {
          sumSq += input[i] * input[i];
        }
        const rms = Math.sqrt(sumSq / input.length);
        setAudioLevel(Math.min(1, rms * 6));
        if (rms > SILENCE_RMS_THRESHOLD) {
          lastActivityRef.current = Date.now();
        }
        if (ws.readyState === WebSocket.OPEN) {
          const pcmBuffer = downsampleToInt16Pcm(input, audioCtx.sampleRate);
          ws.send(pcmBuffer);
        }
      };

      source.connect(processor);
      processor.connect(audioCtx.destination);

      setIsConnecting(false);
      setIsRecording(true);

      // Rule 3 Guard: auto-close WebSocket after 20s of silence
      silenceTimerRef.current = window.setInterval(() => {
        const elapsed = Date.now() - lastActivityRef.current;
        const left = Math.max(0, Math.ceil((SILENCE_TIMEOUT_MS - elapsed) / 1000));
        setSilenceSecondsLeft(left);
        if (elapsed >= SILENCE_TIMEOUT_MS) {
          void stop();
        }
      }, 500);

      maxTimerRef.current = window.setTimeout(() => {
        void stop();
      }, MAX_HOLD_MS);
    } catch (err) {
      const msg =
        err instanceof Error ? err.message : "Could not start voice stream.";
      setError(msg);
      teardownMediaAndTimers();
      closeSocketNow();
    }
  }, [
    closeSocketNow,
    createStreamingToken,
    isConnecting,
    isRecording,
    stop,
    teardownMediaAndTimers,
    updateTranscriptFromTurns,
  ]);

  const resetTranscript = useCallback(() => {
    turnsRef.current.clear();
    latestTranscriptRef.current = "";
    setLiveTranscript("");
    setError(null);
  }, []);

  // Strict cleanup on component unmount so WebSocket never lingers open
  useEffect(() => {
    return () => {
      teardownMediaAndTimers();
      closeSocketNow();
    };
  }, [closeSocketNow, teardownMediaAndTimers]);

  return {
    isConnecting,
    isRecording,
    liveTranscript,
    audioLevel,
    analyserNode,
    silenceSecondsLeft,
    error,
    start,
    stop,
    resetTranscript,
  };
}
