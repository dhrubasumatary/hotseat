"use node";

import { ConvexError } from "convex/values";
import type { Id } from "../_generated/dataModel";
import { action } from "../_generated/server";

export const createStreamingToken = action({
  args: {},
  handler: async () => {
    const apiKey = process.env.ASSEMBLYAI_API_KEY;
    if (!apiKey) {
      throw new ConvexError("ASSEMBLYAI_API_KEY is not configured.");
    }

    const res = await fetch("https://token.assemblyai.com/v1/token", {
      method: "POST",
      headers: {
        Authorization: apiKey,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        product: "streaming",
        expires_in_seconds: 90,
        max_session_duration_seconds: 90,
        access: {
          tts: { enabled: false },
          speech_to_speech: { enabled: false },
          llm_gateway: { enabled: false },
        },
      }),
      signal: AbortSignal.timeout(10000),
    });

    if (!res.ok) {
      const errText = await res.text();
      throw new ConvexError(
        `AssemblyAI temporary token error (${res.status}): ${errText.slice(0, 160)}`
      );
    }

    const json = (await res.json()) as {
      token: string;
      expires_in_seconds: number;
    };

    return {
      token: json.token,
      expiresInSeconds: json.expires_in_seconds ?? 90,
      wsUrl: "wss://streaming.assemblyai.com/v3/ws",
      speechModel: "assemblyai-stt-3-7-realtime-agent",
    };
  },
});

export async function synthesizeVcVoice(
  ctx: { storage: { store: (blob: Blob) => Promise<Id<"_storage">> } },
  text: string
): Promise<{
  storageId?: Id<"_storage">;
  durationMs?: number;
  billedChars?: number;
  model?: string;
  error?: string;
}> {
  const apiKey = process.env.ASSEMBLYAI_API_KEY;
  if (!apiKey) {
    return { error: "ASSEMBLYAI_API_KEY not configured" };
  }

  const cleanText = text.trim().slice(0, 900);
  if (!cleanText) {
    return { error: "Empty TTS text" };
  }

  let lastError = "Unknown TTS failure";
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const res = await fetch("https://tts.us.assemblyai.com/v1/speech", {
        method: "POST",
        headers: {
          Authorization: apiKey,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          text: cleanText,
          voice_id: "aai-montgomery",
          model_id: "assemblyai-tts-1-1",
          container: "wav",
          stream: false,
        }),
        signal: AbortSignal.timeout(20000),
      });

      if (!res.ok) {
        const errBody = await res.text();
        lastError = `HTTP ${res.status}: ${errBody.slice(0, 160)}`;
        if (res.status >= 500 || res.status === 429) {
          await new Promise((r) => setTimeout(r, 500));
          continue;
        }
        return { error: lastError };
      }

      const contentType = res.headers.get("content-type") ?? "";
      const audioBuffer = await res.arrayBuffer();
      const head = new Uint8Array(audioBuffer.slice(0, 4));
      const hasRiffMagic =
        head.length === 4 &&
        head[0] === 0x52 &&
        head[1] === 0x49 &&
        head[2] === 0x46 &&
        head[3] === 0x46;
      if (
        audioBuffer.byteLength <= 44 ||
        (!contentType.toLowerCase().includes("audio") && !hasRiffMagic)
      ) {
        lastError = `Invalid audio response (bytes=${audioBuffer.byteLength}, content-type=${contentType || "none"})`;
        continue;
      }
      const blob = new Blob([audioBuffer], { type: "audio/wav" });
      const storageId = await ctx.storage.store(blob);

      const durationMs = Number(
        res.headers.get("x-tts-audio-duration-ms") ?? "0"
      );
      const billedChars = Number(
        res.headers.get("x-tts-billed-characters") ?? cleanText.length
      );
      const model = res.headers.get("x-tts-model") ?? "assemblyai-tts-1-1";

      return {
        storageId,
        durationMs: Number.isFinite(durationMs) ? durationMs : undefined,
        billedChars: Number.isFinite(billedChars) ? billedChars : undefined,
        model,
      };
    } catch (err) {
      lastError = err instanceof Error ? err.message : String(err);
    }
  }

  return { error: lastError };
}
