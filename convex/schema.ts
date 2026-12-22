import { defineSchema, defineTable } from "convex/server";
import { v } from "convex/values";

export default defineSchema({
  arenas: defineTable({
    slug: v.string(),
    url: v.string(),
    hostname: v.string(),
    source: v.union(v.literal("web"), v.literal("photon")),
    status: v.union(
      v.literal("scouting"),
      v.literal("live"),
      v.literal("finished"),
      v.literal("error")
    ),
    currentRound: v.number(),
    score: v.number(),
    verdict: v.optional(
      v.union(
        v.literal("funded"),
        v.literal("on_the_fence"),
        v.literal("cooked")
      )
    ),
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
    totalCostMicroUsd: v.number(),
    fundVotes: v.number(),
    passVotes: v.number(),
    ownerId: v.optional(v.string()),
    ownerName: v.optional(v.string()),
    playerUserId: v.optional(v.string()),
    playerName: v.optional(v.string()),
    challengedArenaSlug: v.optional(v.string()),
    hostClientKey: v.optional(v.string()),
    persona: v.optional(
      v.union(v.literal("vc"), v.literal("hn"), v.literal("buyer"))
    ),
    errorMessage: v.optional(v.string()),
    createdAt: v.number(),
  })
    .index("by_slug", ["slug"])
    .index("by_created", ["createdAt"])
    .index("by_player_user", ["playerUserId", "createdAt"])
    .index("by_hostname_score", ["hostname", "score"])
    .searchIndex("search_arenas", { searchField: "hostname" }),

  rounds: defineTable({
    arenaId: v.id("arenas"),
    roundNumber: v.number(),
    vcQuestion: v.string(),
    vcAudioStorageId: v.optional(v.id("_storage")),
    founderTranscript: v.optional(v.string()),
    scoreDelta: v.optional(v.number()),
    judgeNote: v.optional(v.string()),
    shortPunchline: v.optional(v.string()),
    contradictionFlag: v.optional(v.string()),
    targetWeakness: v.optional(v.string()),
    supermemoryStatus: v.optional(
      v.union(v.literal("indexed"), v.literal("queued"), v.literal("failed"))
    ),
    createdAt: v.number(),
  }).index("by_arena", ["arenaId", "roundNumber"]),

  receipts: defineTable({
    arenaId: v.id("arenas"),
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
    createdAt: v.number(),
  }).index("by_arena", ["arenaId", "createdAt"]),

  events: defineTable({
    arenaId: v.id("arenas"),
    partner: v.string(),
    message: v.string(),
    createdAt: v.number(),
  }).index("by_arena", ["arenaId", "createdAt"]),

  rateLimits: defineTable({
    key: v.string(),
    lastRequestAt: v.number(),
    windowStartAt: v.optional(v.number()),
    count: v.number(),
  }).index("by_key", ["key"]),
});
