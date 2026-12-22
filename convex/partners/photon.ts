"use node";

import { v } from "convex/values";
import { internal } from "../_generated/api";
import { internalAction } from "../_generated/server";

// Pure HTTP/Node Photon Cloud client — never imports macOS-only @spectrum-ts/imessage-local
export const sendPhotonReply = internalAction({
  args: {
    arenaId: v.id("arenas"),
    slug: v.string(),
    hostname: v.string(),
    spaceId: v.optional(v.string()),
    senderId: v.optional(v.string()),
    replyToMessageId: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const apiKey = process.env.PHOTON_API_KEY;
    const projectId = process.env.PHOTON_PROJECT_ID;
    const appBase = (
      process.env.PUBLIC_APP_URL || "https://hotseat-tan.vercel.app"
    ).replace(/\/$/, "");
    const arenaUrl = `${appBase}/arena/${args.slug}`;
    const text = `HOTSEAT LIVE for ${args.hostname}\nDefend your pitch live: ${arenaUrl}`;

    if (!apiKey) {
      await ctx.runMutation(internal.arenas.recordEvent, {
        arenaId: args.arenaId,
        partner: "photon",
        message: `Photon reply skipped (PHOTON_API_KEY unset). Live link: ${arenaUrl}`,
      });
      return { sent: false, arenaUrl };
    }

    if (!args.spaceId) {
      await ctx.runMutation(internal.arenas.recordEvent, {
        arenaId: args.arenaId,
        partner: "photon",
        message: `Photon arena created without outbound spaceId. Live link: ${arenaUrl}`,
      });
      return { sent: false, arenaUrl };
    }

    try {
      const endpoint = projectId
        ? `https://api.photon.codes/v1/projects/${encodeURIComponent(
            projectId
          )}/messages`
        : "https://api.photon.codes/v1/messages";

      const headers: Record<string, string> = {
        Authorization: `Bearer ${apiKey}`,
        "Content-Type": "application/json",
        "Idempotency-Key": `hotseat-${args.slug}`,
      };
      if (projectId) {
        headers["Photon-Version"] = "2026-07-01";
      }

      const body = projectId
        ? {
            spaceId: args.spaceId,
            ...(args.senderId ? { senderId: args.senderId } : {}),
            content: { type: "text", format: "plain", text },
          }
        : {
            conversationId: args.spaceId,
            spaceId: args.spaceId,
            text,
            content: { type: "text", format: "plain", text },
          };

      const res = await fetch(endpoint, {
        method: "POST",
        headers,
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(15000),
      });

      if (!res.ok) {
        const errBody = await res.text();
        await ctx.runMutation(internal.arenas.recordEvent, {
          arenaId: args.arenaId,
          partner: "photon",
          message: `Photon outbound reply failed (${res.status}): ${errBody.slice(
            0,
            140
          )}`,
        });
        return { sent: false, status: res.status, arenaUrl };
      }

      await ctx.runMutation(internal.arenas.recordEvent, {
        arenaId: args.arenaId,
        partner: "photon",
        message: `Replied via Photon Cloud with live Arena link (${arenaUrl}).`,
      });
      return { sent: true, arenaUrl };
    } catch (err) {
      await ctx.runMutation(internal.arenas.recordEvent, {
        arenaId: args.arenaId,
        partner: "photon",
        message: `Photon reply error: ${
          err instanceof Error ? err.message : String(err)
        }`,
      });
      return { sent: false, arenaUrl };
    }
  },
});
