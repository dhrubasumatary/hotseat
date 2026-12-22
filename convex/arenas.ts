import { ConvexError, v } from "convex/values";
import { internal } from "./_generated/api";
import type { Id } from "./_generated/dataModel";
import {
  action,
  internalMutation,
  internalQuery,
  mutation,
  query,
  type MutationCtx,
} from "./_generated/server";

const SLUG_ALPHABET = "abcdefghjkmnpqrstuvwxyz23456789";

function generateSlug(): string {
  let slug = "";
  for (let i = 0; i < 6; i++) {
    slug += SLUG_ALPHABET[Math.floor(Math.random() * SLUG_ALPHABET.length)];
  }
  return slug;
}

function isBlockedHostname(hostname: string): boolean {
  const lower = hostname.toLowerCase().replace(/^\[|\]$/g, "");
  if (
    lower === "localhost" ||
    lower === "0.0.0.0" ||
    lower === "::1" ||
    lower.endsWith(".localhost") ||
    lower.endsWith(".local") ||
    lower.endsWith(".internal")
  ) {
    return true;
  }
  // Block RFC1918, loopback, link-local, and CGNAT IPv4 literals
  const ipv4Match = lower.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
  if (ipv4Match) {
    const [, a, b] = ipv4Match.map(Number);
    if (
      a === 10 ||
      a === 127 ||
      a === 0 ||
      (a === 169 && b === 254) ||
      (a === 172 && b >= 16 && b <= 31) ||
      (a === 192 && b === 168) ||
      (a === 100 && b >= 64 && b <= 127)
    ) {
      return true;
    }
  }
  // Block IPv6 private/link-local ranges
  if (
    lower.startsWith("fc") ||
    lower.startsWith("fd") ||
    lower.startsWith("fe80:")
  ) {
    return true;
  }
  return !lower.includes(".");
}

export function normalizeTargetUrl(rawUrl: string): {
  url: string;
  hostname: string;
} {
  const trimmed = rawUrl.trim();
  if (!trimmed) {
    throw new ConvexError("Please paste a startup or product URL.");
  }
  const withScheme = /^https?:\/\//i.test(trimmed)
    ? trimmed
    : `https://${trimmed}`;

  let parsed: URL;
  try {
    parsed = new URL(withScheme);
  } catch {
    throw new ConvexError("Invalid URL format. Example: https://convex.dev");
  }

  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    throw new ConvexError("Only http:// and https:// URLs are supported.");
  }

  if (isBlockedHostname(parsed.hostname)) {
    throw new ConvexError("Private, loopback, or local URLs are not allowed.");
  }

  const hostname = parsed.hostname.replace(/^www\./i, "").toLowerCase();
  return { url: parsed.toString(), hostname };
}

async function enforceRateLimit(
  ctx: { db: any },
  key: string,
  cooldownMs: number,
  maxPerWindow: number,
  windowMs: number
) {
  const now = Date.now();
  const existing = await ctx.db
    .query("rateLimits")
    .withIndex("by_key", (q: any) => q.eq("key", key))
    .unique();

  if (!existing) {
    await ctx.db.insert("rateLimits", {
      key,
      lastRequestAt: now,
      count: 1,
    });
    return;
  }

  if (now - existing.lastRequestAt < cooldownMs) {
    const waitSec = Math.ceil((cooldownMs - (now - existing.lastRequestAt)) / 1000);
    throw new ConvexError(`Rate limit: wait ${waitSec}s before starting another Hotseat.`);
  }

  const withinWindow = now - existing.lastRequestAt < windowMs;
  const nextCount = withinWindow ? existing.count + 1 : 1;
  if (nextCount > maxPerWindow) {
    throw new ConvexError("Hourly session quota reached for this client. Try again shortly.");
  }

  await ctx.db.patch(existing._id, {
    lastRequestAt: now,
    count: nextCount,
  });
}

export const listRecentArenas = query({
  args: {
    search: v.optional(v.string()),
    limit: v.optional(v.number()),
  },
  handler: async (ctx, args) => {
    const limit = Math.min(args.limit ?? 24, 50);
    const term = args.search?.trim();

    if (term) {
      return await ctx.db
        .query("arenas")
        .withSearchIndex("search_arenas", (q) => q.search("hostname", term))
        .take(limit);
    }

    return await ctx.db
      .query("arenas")
      .withIndex("by_created")
      .order("desc")
      .take(limit);
  },
});

export const getFeaturedRoast = query({
  args: {},
  handler: async (ctx) => {
    const recent = await ctx.db
      .query("arenas")
      .withIndex("by_created")
      .order("desc")
      .take(30);

    for (const arena of recent) {
      if (arena.status !== "finished" || !arena.verdict) continue;
      const round1 = await ctx.db
        .query("rounds")
        .withIndex("by_arena", (q) =>
          q.eq("arenaId", arena._id).eq("roundNumber", 1)
        )
        .unique();
      if (!round1?.vcAudioStorageId) continue;
      const vcAudioUrl = await ctx.storage.getUrl(round1.vcAudioStorageId);
      if (!vcAudioUrl) continue;
      return {
        slug: arena.slug,
        hostname: arena.hostname,
        score: arena.score,
        verdict: arena.verdict,
        persona: arena.persona ?? "vc",
        vcQuestion: round1.vcQuestion,
        vcAudioUrl,
      };
    }

    return null;
  },
});

export const getArenaBySlug = query({
  args: { slug: v.string() },
  handler: async (ctx, args) => {
    const arena = await ctx.db
      .query("arenas")
      .withIndex("by_slug", (q) => q.eq("slug", args.slug))
      .unique();

    if (!arena) return null;

    const [rawRounds, receipts, events] = await Promise.all([
      ctx.db
        .query("rounds")
        .withIndex("by_arena", (q) => q.eq("arenaId", arena._id))
        .collect(),
      ctx.db
        .query("receipts")
        .withIndex("by_arena", (q) => q.eq("arenaId", arena._id))
        .collect(),
      ctx.db
        .query("events")
        .withIndex("by_arena", (q) => q.eq("arenaId", arena._id))
        .collect(),
    ]);

    const rounds = await Promise.all(
      rawRounds
        .sort((a, b) => a.roundNumber - b.roundNumber)
        .map(async (round) => ({
          ...round,
          vcAudioUrl: round.vcAudioStorageId
            ? await ctx.storage.getUrl(round.vcAudioStorageId)
            : null,
        }))
    );

    return {
      arena,
      rounds,
      receipts: receipts.sort((a, b) => a.createdAt - b.createdAt),
      events: events.sort((a, b) => a.createdAt - b.createdAt),
    };
  },
});

export const createArena = mutation({
  args: {
    url: v.string(),
    clientKey: v.optional(v.string()),
    persona: v.optional(
      v.union(v.literal("vc"), v.literal("hn"), v.literal("buyer"))
    ),
  },
  handler: async (ctx, args) => {
    const { url, hostname } = normalizeTargetUrl(args.url);
    const rateKey = `create:${(args.clientKey || "anon").slice(0, 64)}`;
    await enforceRateLimit(ctx, rateKey, 3000, 20, 60 * 60 * 1000);

    let slug = generateSlug();
    for (let attempt = 0; attempt < 5; attempt++) {
      const clash = await ctx.db
        .query("arenas")
        .withIndex("by_slug", (q) => q.eq("slug", slug))
        .unique();
      if (!clash) break;
      slug = generateSlug();
    }

    const now = Date.now();
    const hostClientKey = args.clientKey?.trim().slice(0, 64) || undefined;
    const persona = args.persona ?? "vc";
    const arenaId = await ctx.db.insert("arenas", {
      slug,
      url,
      hostname,
      source: "web",
      status: "scouting",
      currentRound: 1,
      score: 50,
      totalCostMicroUsd: 0,
      fundVotes: 0,
      passVotes: 0,
      hostClientKey,
      persona,
      createdAt: now,
    });

    await ctx.db.insert("events", {
      arenaId,
      partner: "convex",
      message: `Arena ${slug} opened for ${hostname}. Launching live scouting pipeline...`,
      createdAt: now,
    });

    await ctx.scheduler.runAfter(0, internal.pipeline.scoutAndOpenArena, {
      arenaId,
    });

    return { arenaId, slug, hostname };
  },
});

export const createArenaFromPhoton = internalMutation({
  args: {
    url: v.string(),
    senderKey: v.string(),
    dedupeKey: v.string(),
  },
  handler: async (ctx, args) => {
    // Deduplicate webhook redeliveries atomically via rateLimits table
    const existingDelivery = await ctx.db
      .query("rateLimits")
      .withIndex("by_key", (q) => q.eq("key", `photon_msg:${args.dedupeKey}`))
      .unique();
    if (existingDelivery) {
      return { duplicate: true as const, slug: null };
    }
    await ctx.db.insert("rateLimits", {
      key: `photon_msg:${args.dedupeKey}`,
      lastRequestAt: Date.now(),
      count: 1,
    });

    const { url, hostname } = normalizeTargetUrl(args.url);
    await enforceRateLimit(
      ctx,
      `photon:${args.senderKey.slice(0, 64)}`,
      3000,
      20,
      60 * 60 * 1000
    );

    let slug = generateSlug();
    for (let attempt = 0; attempt < 5; attempt++) {
      const clash = await ctx.db
        .query("arenas")
        .withIndex("by_slug", (q) => q.eq("slug", slug))
        .unique();
      if (!clash) break;
      slug = generateSlug();
    }

    const now = Date.now();
    const arenaId = await ctx.db.insert("arenas", {
      slug,
      url,
      hostname,
      source: "photon",
      status: "scouting",
      currentRound: 1,
      score: 50,
      totalCostMicroUsd: 0,
      fundVotes: 0,
      passVotes: 0,
      createdAt: now,
    });

    await ctx.db.insert("events", {
      arenaId,
      partner: "photon",
      message: `Inbound Photon message dropped ${hostname} into Hotseat ${slug}.`,
      createdAt: now,
    });

    await ctx.scheduler.runAfter(0, internal.pipeline.scoutAndOpenArena, {
      arenaId,
    });

    return { duplicate: false as const, arenaId, slug, hostname };
  },
});

export const submitDefenseTranscript = mutation({
  args: {
    slug: v.string(),
    roundNumber: v.number(),
    transcript: v.string(),
    inputMode: v.optional(v.union(v.literal("voice"), v.literal("text"))),
  },
  handler: async (ctx, args) => {
    const cleanTranscript = args.transcript.trim();
    if (!cleanTranscript) {
      throw new ConvexError("Say or type your defense before submitting.");
    }
    if (cleanTranscript.length > 2500) {
      throw new ConvexError("Defense response is too long (max 2500 chars).");
    }

    const arena = await ctx.db
      .query("arenas")
      .withIndex("by_slug", (q) => q.eq("slug", args.slug))
      .unique();
    if (!arena) {
      throw new ConvexError("Arena not found.");
    }
    if (arena.status !== "live") {
      throw new ConvexError("This arena is not currently accepting defenses.");
    }
    if (arena.currentRound !== args.roundNumber) {
      throw new ConvexError(`Round ${args.roundNumber} is no longer active.`);
    }

    const round = await ctx.db
      .query("rounds")
      .withIndex("by_arena", (q) =>
        q.eq("arenaId", arena._id).eq("roundNumber", args.roundNumber)
      )
      .unique();
    if (!round) {
      throw new ConvexError("Active round question is not ready yet.");
    }
    if (round.founderTranscript) {
      // Idempotent guard if submitted twice
      return { ok: true, alreadySubmitted: true };
    }

    const now = Date.now();
    await ctx.db.patch(round._id, {
      founderTranscript: cleanTranscript,
    });

    const modeLabel =
      args.inputMode === "text" ? "typed defense" : "AssemblyAI voice transcript";
    await ctx.db.insert("events", {
      arenaId: arena._id,
      partner: args.inputMode === "text" ? "convex" : "assemblyai",
      message: `Round ${args.roundNumber} ${modeLabel} locked (${cleanTranscript.length} chars). Grading & checking Supermemory...`,
      createdAt: now,
    });

    await ctx.scheduler.runAfter(0, internal.pipeline.gradeAndNextRound, {
      arenaId: arena._id,
      roundNumber: args.roundNumber,
    });

    return { ok: true, alreadySubmitted: false };
  },
});

export const castVote = mutation({
  args: {
    slug: v.string(),
    choice: v.union(v.literal("fund"), v.literal("pass")),
    clientKey: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const rateKey = `vote:${args.slug}:${(args.clientKey || "anon").slice(0, 48)}`;
    await enforceRateLimit(ctx, rateKey, 1000, 30, 60 * 60 * 1000);

    const arena = await ctx.db
      .query("arenas")
      .withIndex("by_slug", (q) => q.eq("slug", args.slug))
      .unique();
    if (!arena) {
      throw new ConvexError("Arena not found.");
    }
    const voterClientKey = args.clientKey?.trim().slice(0, 64);
    if (
      arena.hostClientKey &&
      voterClientKey &&
      voterClientKey === arena.hostClientKey
    ) {
      throw new ConvexError("Founders cannot vote on their own pitch.");
    }
    await ctx.db.patch(arena._id, {
      fundVotes: arena.fundVotes + (args.choice === "fund" ? 1 : 0),
      passVotes: arena.passVotes + (args.choice === "pass" ? 1 : 0),
    });
    return {
      fundVotes: arena.fundVotes + (args.choice === "fund" ? 1 : 0),
      passVotes: arena.passVotes + (args.choice === "pass" ? 1 : 0),
    };
  },
});

async function applyOwnerClaim(
  ctx: MutationCtx,
  slug: string,
  ownerId: string,
  ownerName: string
): Promise<{ ownerId: string; ownerName: string }> {
  const arena = await ctx.db
    .query("arenas")
    .withIndex("by_slug", (q) => q.eq("slug", slug))
    .unique();
  if (!arena) {
    throw new ConvexError("Arena not found.");
  }
  if (arena.ownerId && arena.ownerId !== ownerId) {
    throw new ConvexError("This arena has already been claimed by another founder.");
  }

  await ctx.db.patch(arena._id, {
    ownerId,
    ownerName,
  });

  await ctx.db.insert("events", {
    arenaId: arena._id,
    partner: "workos",
    message: `Founder badge verified via WorkOS AuthKit (${ownerName}).`,
    createdAt: Date.now(),
  });

  return { ownerId, ownerName };
}

export const finalizeArenaClaim = internalMutation({
  args: {
    slug: v.string(),
    ownerId: v.string(),
    ownerName: v.string(),
  },
  handler: async (ctx, args) => {
    return applyOwnerClaim(ctx, args.slug, args.ownerId, args.ownerName);
  },
});

export const claimArena = mutation({
  args: { slug: v.string() },
  handler: async (ctx, args) => {
    const identity = await ctx.auth.getUserIdentity();
    if (!identity) {
      throw new ConvexError("Sign in with WorkOS AuthKit to claim your Founder Badge.");
    }

    const displayName =
      identity.name ||
      identity.givenName ||
      identity.nickname ||
      identity.email ||
      "Verified Founder";

    return applyOwnerClaim(ctx, args.slug, identity.subject, displayName);
  },
});

export const claimArenaVerified = action({
  args: { slug: v.string() },
  handler: async (ctx, args): Promise<{ ownerId: string; ownerName: string }> => {
    const identity = await ctx.auth.getUserIdentity();
    if (!identity) {
      throw new ConvexError("Sign in with WorkOS AuthKit to claim your Founder Badge.");
    }

    let displayName =
      identity.name ||
      identity.givenName ||
      identity.nickname ||
      identity.email ||
      "";

    if (!displayName && process.env.WORKOS_API_KEY) {
      try {
        const res = await fetch(
          `https://api.workos.com/user_management/users/${encodeURIComponent(
            identity.subject
          )}`,
          {
            headers: {
              Authorization: `Bearer ${process.env.WORKOS_API_KEY}`,
            },
            signal: AbortSignal.timeout(5000),
          }
        );
        if (res.ok) {
          const user = (await res.json()) as {
            first_name?: string | null;
            last_name?: string | null;
            email?: string | null;
          };
          const fullName = [user.first_name, user.last_name]
            .filter(Boolean)
            .join(" ")
            .trim();
          displayName = fullName || user.email || "";
        }
      } catch {
        // Fallback to Verified Founder if WorkOS lookup times out
      }
    }

    return ctx.runMutation(internal.arenas.finalizeArenaClaim, {
      slug: args.slug,
      ownerId: identity.subject,
      ownerName: displayName || "Verified Founder",
    });
  },
});

// Internal queries & mutations for pipeline orchestration

export const getArenaBundleInternal = internalQuery({
  args: { arenaId: v.id("arenas") },
  handler: async (ctx, args) => {
    const arena = await ctx.db.get(args.arenaId);
    if (!arena) return null;
    const [rounds, receipts] = await Promise.all([
      ctx.db
        .query("rounds")
        .withIndex("by_arena", (q) => q.eq("arenaId", arena._id))
        .collect(),
      ctx.db
        .query("receipts")
        .withIndex("by_arena", (q) => q.eq("arenaId", arena._id))
        .collect(),
    ]);
    return {
      arena,
      rounds: rounds.sort((a, b) => a.roundNumber - b.roundNumber),
      receipts,
    };
  },
});

export const recordEvent = internalMutation({
  args: {
    arenaId: v.id("arenas"),
    partner: v.string(),
    message: v.string(),
  },
  handler: async (ctx, args) => {
    const arena = await ctx.db.get(args.arenaId);
    if (!arena) return;
    await ctx.db.insert("events", {
      arenaId: args.arenaId,
      partner: args.partner,
      message: args.message,
      createdAt: Date.now(),
    });
  },
});

export const attachAnchorSession = internalMutation({
  args: {
    arenaId: v.id("arenas"),
    sessionId: v.optional(v.string()),
    liveViewUrl: v.optional(v.string()),
    anchorStatus: v.string(),
  },
  handler: async (ctx, args) => {
    const arena = await ctx.db.get(args.arenaId);
    if (!arena) {
      return { shouldCloseImmediately: true };
    }
    if (arena.status === "finished" || arena.status === "error") {
      return { shouldCloseImmediately: true };
    }
    const nextSitePreview = arena.sitePreview
      ? { ...arena.sitePreview, anchorStatus: args.anchorStatus }
      : undefined;
    await ctx.db.patch(args.arenaId, {
      ...(args.sessionId ? { anchorSessionId: args.sessionId } : {}),
      ...(args.liveViewUrl ? { liveViewUrl: args.liveViewUrl } : {}),
      ...(nextSitePreview ? { sitePreview: nextSitePreview } : {}),
    });
    return { shouldCloseImmediately: false };
  },
});

export const addReceiptsAndCost = internalMutation({
  args: {
    arenaId: v.id("arenas"),
    costMicroUsd: v.number(),
    receipts: v.array(
      v.object({
        kind: v.union(
          v.literal("reddit"),
          v.literal("competitor"),
          v.literal("pricing"),
          v.literal("memory")
        ),
        title: v.string(),
        snippet: v.string(),
        sourceUrl: v.optional(v.string()),
        costMicroUsd: v.optional(v.number()),
        callId: v.optional(v.string()),
      })
    ),
  },
  handler: async (ctx, args) => {
    const arena = await ctx.db.get(args.arenaId);
    if (!arena) return;
    const now = Date.now();
    for (const r of args.receipts) {
      await ctx.db.insert("receipts", {
        arenaId: args.arenaId,
        kind: r.kind,
        title: r.title,
        snippet: r.snippet,
        sourceUrl: r.sourceUrl,
        costMicroUsd: r.costMicroUsd,
        callId: r.callId,
        createdAt: now,
      });
    }
    if (args.costMicroUsd > 0) {
      await ctx.db.patch(args.arenaId, {
        totalCostMicroUsd: arena.totalCostMicroUsd + args.costMicroUsd,
      });
    }
  },
});

export const openArenaWithRoundOne = internalMutation({
  args: {
    arenaId: v.id("arenas"),
    liveViewUrl: v.optional(v.string()),
    anchorSessionId: v.optional(v.string()),
    pageHeadline: v.optional(v.string()),
    pageSummary: v.optional(v.string()),
    sitePreview: v.optional(
      v.object({
        title: v.string(),
        description: v.optional(v.string()),
        ogImage: v.optional(v.string()),
        faviconUrl: v.optional(v.string()),
        subheadlines: v.array(v.string()),
        latencyMs: v.optional(v.number()),
        anchorStatus: v.optional(v.string()),
      })
    ),
    vcQuestion: v.string(),
    targetWeakness: v.optional(v.string()),
    vcAudioStorageId: v.optional(v.id("_storage")),
  },
  handler: async (ctx, args) => {
    const arena = await ctx.db.get(args.arenaId);
    if (!arena) return;
    const mergedSitePreview = args.sitePreview
      ? {
          ...args.sitePreview,
          anchorStatus: arena.liveViewUrl
            ? "live_stream"
            : args.sitePreview.anchorStatus,
        }
      : undefined;
    await ctx.db.patch(args.arenaId, {
      status: "live",
      currentRound: 1,
      liveViewUrl: args.liveViewUrl ?? arena.liveViewUrl,
      anchorSessionId: args.anchorSessionId ?? arena.anchorSessionId,
      pageHeadline: args.pageHeadline,
      pageSummary: args.pageSummary,
      sitePreview: mergedSitePreview,
    });
    const existingRound1 = await ctx.db
      .query("rounds")
      .withIndex("by_arena", (q) =>
        q.eq("arenaId", args.arenaId).eq("roundNumber", 1)
      )
      .unique();
    if (!existingRound1) {
      await ctx.db.insert("rounds", {
        arenaId: args.arenaId,
        roundNumber: 1,
        vcQuestion: args.vcQuestion,
        vcAudioStorageId: args.vcAudioStorageId,
        targetWeakness: args.targetWeakness,
        createdAt: Date.now(),
      });
    }
  },
});

export const applyRoundGradeAndAdvance = internalMutation({
  args: {
    arenaId: v.id("arenas"),
    roundNumber: v.number(),
    scoreDelta: v.number(),
    judgeNote: v.string(),
    contradictionFlag: v.optional(v.string()),
    supermemoryStatus: v.optional(
      v.union(v.literal("indexed"), v.literal("queued"), v.literal("failed"))
    ),
    nextVcQuestion: v.optional(v.string()),
    nextTargetWeakness: v.optional(v.string()),
    nextVcAudioStorageId: v.optional(v.id("_storage")),
    verdict: v.optional(
      v.union(
        v.literal("funded"),
        v.literal("on_the_fence"),
        v.literal("cooked")
      )
    ),
  },
  handler: async (ctx, args) => {
    const arena = await ctx.db.get(args.arenaId);
    if (!arena) return;

    const round = await ctx.db
      .query("rounds")
      .withIndex("by_arena", (q) =>
        q.eq("arenaId", args.arenaId).eq("roundNumber", args.roundNumber)
      )
      .unique();
    if (!round) return;
    if (round.judgeNote) return;

    await ctx.db.patch(round._id, {
      scoreDelta: args.scoreDelta,
      judgeNote: args.judgeNote,
      contradictionFlag: args.contradictionFlag,
      ...(args.supermemoryStatus ? { supermemoryStatus: args.supermemoryStatus } : {}),
    });

    if (args.contradictionFlag) {
      await ctx.db.insert("receipts", {
        arenaId: args.arenaId,
        kind: "memory",
        title: `Round ${args.roundNumber} Contradiction Alert`,
        snippet: args.contradictionFlag,
        createdAt: Date.now(),
      });
    }

    const nextScore = Math.max(0, Math.min(100, arena.score + args.scoreDelta));
    const isFinalRound = args.roundNumber >= 3 || !args.nextVcQuestion;

    if (isFinalRound) {
      const computedVerdict =
        nextScore >= 70 ? "funded" : nextScore >= 45 ? "on_the_fence" : "cooked";
      await ctx.db.patch(args.arenaId, {
        score: nextScore,
        status: "finished",
        verdict: computedVerdict,
      });
      await ctx.db.insert("events", {
        arenaId: args.arenaId,
        partner: "convex",
        message: `Final Verdict: ${computedVerdict.toUpperCase()} (${nextScore}/100).`,
        createdAt: Date.now(),
      });
      if (arena.anchorSessionId) {
        await ctx.scheduler.runAfter(0, internal.pipeline.cleanupAnchorSession, {
          arenaId: args.arenaId,
          sessionId: arena.anchorSessionId,
        });
      }
    } else {
      const nextRound = args.roundNumber + 1;
      await ctx.db.patch(args.arenaId, {
        score: nextScore,
        currentRound: nextRound,
      });
      await ctx.db.insert("rounds", {
        arenaId: args.arenaId,
        roundNumber: nextRound,
        vcQuestion: args.nextVcQuestion!,
        vcAudioStorageId: args.nextVcAudioStorageId,
        targetWeakness: args.nextTargetWeakness,
        createdAt: Date.now(),
      });
    }
  },
});

export const markArenaError = internalMutation({
  args: {
    arenaId: v.id("arenas"),
    errorMessage: v.string(),
  },
  handler: async (ctx, args) => {
    const arena = await ctx.db.get(args.arenaId);
    if (!arena) return;
    await ctx.db.patch(args.arenaId, {
      status: "error",
      errorMessage: args.errorMessage,
    });
    await ctx.db.insert("events", {
      arenaId: args.arenaId,
      partner: "convex",
      message: `Pipeline error: ${args.errorMessage}`,
      createdAt: Date.now(),
    });
    if (arena.anchorSessionId) {
      await ctx.scheduler.runAfter(0, internal.pipeline.cleanupAnchorSession, {
        arenaId: args.arenaId,
        sessionId: arena.anchorSessionId,
      });
    }
  },
});

export const attachRoundAudio = internalMutation({
  args: {
    arenaId: v.id("arenas"),
    roundNumber: v.number(),
    vcAudioStorageId: v.id("_storage"),
  },
  handler: async (ctx, args) => {
    const round = await ctx.db
      .query("rounds")
      .withIndex("by_arena", (q) =>
        q.eq("arenaId", args.arenaId).eq("roundNumber", args.roundNumber)
      )
      .unique();
    if (!round) return;
    await ctx.db.patch(round._id, {
      vcAudioStorageId: args.vcAudioStorageId,
    });
  },
});

export const clearAnchorSessionId = internalMutation({
  args: { arenaId: v.id("arenas") },
  handler: async (ctx, args) => {
    const arena = await ctx.db.get(args.arenaId);
    if (arena?.anchorSessionId) {
      await ctx.db.patch(args.arenaId, { anchorSessionId: undefined });
    }
  },
});

export const deleteArenaBySlugInternal = internalMutation({
  args: { slug: v.string() },
  handler: async (ctx, args) => {
    const arena = await ctx.db
      .query("arenas")
      .withIndex("by_slug", (q) => q.eq("slug", args.slug))
      .unique();
    if (!arena) return { deleted: false };
    const [rounds, receipts, events] = await Promise.all([
      ctx.db.query("rounds").withIndex("by_arena", (q) => q.eq("arenaId", arena._id)).collect(),
      ctx.db.query("receipts").withIndex("by_arena", (q) => q.eq("arenaId", arena._id)).collect(),
      ctx.db.query("events").withIndex("by_arena", (q) => q.eq("arenaId", arena._id)).collect(),
    ]);
    if (arena.anchorSessionId) {
      await ctx.scheduler.runAfter(0, internal.pipeline.cleanupAnchorSession, {
        arenaId: arena._id,
        sessionId: arena.anchorSessionId,
      });
    }
    for (const r of rounds) {
      if (r.vcAudioStorageId) {
        await ctx.storage.delete(r.vcAudioStorageId).catch(() => {});
      }
      await ctx.db.delete(r._id);
    }
    for (const rec of receipts) await ctx.db.delete(rec._id);
    for (const ev of events) await ctx.db.delete(ev._id);
    await ctx.db.delete(arena._id);
    return { deleted: true, slug: args.slug };
  },
});

// Keep Id import referenced cleanly for TS
export type ArenaId = Id<"arenas">;
