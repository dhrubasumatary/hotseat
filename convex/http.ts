import { httpRouter } from "convex/server";
import { internal } from "./_generated/api";
import { httpAction } from "./_generated/server";

const http = httpRouter();

function constantTimeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let mismatch = 0;
  for (let i = 0; i < a.length; i++) {
    mismatch |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return mismatch === 0;
}

function decodeBase64(b64: string): Uint8Array {
  const binary = atob(b64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

function encodeBase64(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer);
  let binary = "";
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary);
}

async function verifyStandardWebhooks(
  rawBody: string,
  headers: Headers,
  secret: string
): Promise<{ valid: boolean; webhookId?: string }> {
  const msgId = headers.get("webhook-id") ?? "";
  const timestamp = headers.get("webhook-timestamp") ?? "";
  const sigHeader = headers.get("webhook-signature") ?? "";

  if (!msgId || !timestamp || !sigHeader) {
    return { valid: false };
  }

  const tsNum = Number(timestamp);
  if (!Number.isFinite(tsNum) || Math.abs(Date.now() / 1000 - tsNum) > 300) {
    return { valid: false };
  }

  const cleanSecret = secret.startsWith("whsec_") ? secret.slice(6) : secret;
  let keyBytes: Uint8Array;
  try {
    keyBytes = decodeBase64(cleanSecret);
  } catch {
    return { valid: false };
  }

  const key = await crypto.subtle.importKey(
    "raw",
    keyBytes.buffer as ArrayBuffer,
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"]
  );
  const signedPayload = `${msgId}.${timestamp}.${rawBody}`;
  const mac = await crypto.subtle.sign(
    "HMAC",
    key,
    new TextEncoder().encode(signedPayload)
  );
  const expectedSig = encodeBase64(mac);

  const candidates = sigHeader.split(/\s+/);
  for (const candidate of candidates) {
    const [version, sig] = candidate.split(",", 2);
    if (version === "v1" && sig && constantTimeEqual(sig, expectedSig)) {
      return { valid: true, webhookId: msgId };
    }
  }
  return { valid: false };
}

function extractUrlFromText(text: string): string | null {
  const fullUrl = text.match(/https?:\/\/[^\s<>"')]+/i);
  if (fullUrl) {
    try {
      const cleaned = fullUrl[0].replace(/[.,!?;:]+$/, "");
      const parsed = new URL(cleaned);
      if (parsed.protocol === "http:" || parsed.protocol === "https:") {
        return parsed.toString();
      }
    } catch {
      // Fall through to bare domain match
    }
  }
  const blockedExts = new Set([
    "js", "ts", "tsx", "jsx", "json", "md", "png", "jpg", "jpeg", "svg",
    "pdf", "wav", "mp3", "css", "html", "txt", "gif", "webp", "zip",
  ]);
  const domainMatches = text.matchAll(
    /\b([a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)*\.([a-z]{2,12})(?:\/[^\s<>"')]*)?)\b/gi
  );
  for (const match of domainMatches) {
    const candidate = match[1];
    const tld = match[2].toLowerCase();
    if (blockedExts.has(tld)) continue;
    try {
      const parsed = new URL(`https://${candidate}`);
      if (parsed.hostname.includes(".")) {
        return parsed.toString();
      }
    } catch {
      continue;
    }
  }
  return null;
}

http.route({
  path: "/health",
  method: "GET",
  handler: httpAction(async () => {
    return new Response(JSON.stringify({ ok: true, service: "hotseat" }), {
      status: 200,
      headers: { "Content-Type": "application/json" },
    });
  }),
});

http.route({
  path: "/webhooks/photon",
  method: "POST",
  handler: httpAction(async (ctx, request) => {
    const secret = process.env.PHOTON_WEBHOOK_SECRET;
    if (!secret) {
      return new Response(
        JSON.stringify({ error: "PHOTON_WEBHOOK_SECRET is not configured" }),
        { status: 500, headers: { "Content-Type": "application/json" } }
      );
    }

    const rawBody = await request.text();
    const sharedSecretHeader =
      request.headers.get("x-photon-secret") ||
      request.headers.get("x-webhook-secret");

    let authorized = false;
    let webhookId: string | undefined;

    if (request.headers.get("webhook-signature")) {
      const check = await verifyStandardWebhooks(rawBody, request.headers, secret);
      authorized = check.valid;
      webhookId = check.webhookId;
    } else if (sharedSecretHeader) {
      authorized = constantTimeEqual(sharedSecretHeader, secret);
    }

    if (!authorized) {
      return new Response(JSON.stringify({ error: "Unauthorized webhook signature" }), {
        status: 401,
        headers: { "Content-Type": "application/json" },
      });
    }

    let payload: any;
    try {
      payload = JSON.parse(rawBody);
    } catch {
      return new Response(JSON.stringify({ error: "Invalid JSON payload" }), {
        status: 400,
        headers: { "Content-Type": "application/json" },
      });
    }

    // Ignore Photon non-message events cleanly so Photon does not retry them
    if (payload?.type && payload.type !== "message.received") {
      return new Response(null, { status: 204 });
    }

    const msgObj = payload?.data?.object;
    const text: string =
      msgObj?.content?.text ||
      payload?.text ||
      payload?.url ||
      payload?.body ||
      "";

    const extractedUrl = extractUrlFromText(text);
    if (!extractedUrl) {
      return new Response(
        JSON.stringify({
          ok: true,
          ignored: true,
          reason: "No startup URL found in inbound message.",
        }),
        { status: 200, headers: { "Content-Type": "application/json" } }
      );
    }

    const spaceId: string | undefined =
      msgObj?.space?.id || payload?.spaceId || payload?.conversationId;
    const senderId: string | undefined =
      msgObj?.receivedBy?.id || payload?.senderId;
    const messageId: string | undefined = msgObj?.id || payload?.messageId;
    const senderKey: string =
      msgObj?.sender?.id || spaceId || payload?.from || "photon-inbound";
    const dedupeKey =
      webhookId ||
      messageId ||
      `direct-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;

    try {
      const created = await ctx.runMutation(
        internal.arenas.createArenaFromPhoton,
        {
          url: extractedUrl,
          senderKey,
          dedupeKey,
        }
      );

      if (created.duplicate || !created.slug || !created.arenaId) {
        return new Response(JSON.stringify({ ok: true, duplicate: true }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        });
      }

      await ctx.scheduler.runAfter(0, internal.partners.photon.sendPhotonReply, {
        arenaId: created.arenaId,
        slug: created.slug,
        hostname: created.hostname,
        spaceId,
        senderId,
        replyToMessageId: messageId,
      });

      const appBase = (
        process.env.PUBLIC_APP_URL || "https://hotseat-tan.vercel.app"
      ).replace(/\/$/, "");

      return new Response(
        JSON.stringify({
          ok: true,
          slug: created.slug,
          arenaUrl: `${appBase}/arena/${created.slug}`,
        }),
        { status: 200, headers: { "Content-Type": "application/json" } }
      );
    } catch (err) {
      return new Response(
        JSON.stringify({
          error: err instanceof Error ? err.message : String(err),
        }),
        { status: 400, headers: { "Content-Type": "application/json" } }
      );
    }
  }),
});

export default http;
