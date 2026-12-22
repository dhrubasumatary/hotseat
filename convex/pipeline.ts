"use node";

import { v } from "convex/values";
import { internal } from "./_generated/api";
import type { Id } from "./_generated/dataModel";
import { internalAction } from "./_generated/server";
import {
  deleteAnchorSession,
  openAnchorSessionAndScrape,
} from "./partners/anchor";
import { synthesizeVcVoice } from "./partners/assemblyai";
import {
  generateOpeningGrill,
  gradeDefenseAndFollowUp,
} from "./partners/llm";
import { checkPriorClaims, storeFounderClaim } from "./partners/supermemory";
import { scoutTargetReceipts } from "./partners/treg";

const ANCHOR_MAX_HOLD_MS = 8 * 60 * 1000;

export const scoutAndOpenArena = internalAction({
  args: { arenaId: v.id("arenas") },
  handler: async (ctx, args) => {
    const bundle = await ctx.runQuery(internal.arenas.getArenaBundleInternal, {
      arenaId: args.arenaId,
    });
    if (!bundle) return;
    const { arena } = bundle;

    await ctx.runMutation(internal.arenas.recordEvent, {
      arenaId: arena._id,
      partner: "anchor",
      message: `Launching stealth headful browser session & extracting ${arena.hostname}...`,
    });
    await ctx.runMutation(internal.arenas.recordEvent, {
      arenaId: arena._id,
      partner: "treg",
      message: `Querying live Reddit threads & competitor SERP via X-Treg-Token...`,
    });

    const [anchorSettled, tregSettled] = await Promise.allSettled([
      openAnchorSessionAndScrape(arena.url, arena.hostname),
      scoutTargetReceipts(arena.hostname, arena.slug),
    ]);

    let sessionId: string | undefined;
    let liveViewUrl: string | undefined;
    let pageHeadline = arena.hostname;
    let pageSummary = `Target URL: ${arena.url}`;
    let sitePreview:
      | {
          title: string;
          description?: string;
          ogImage?: string;
          faviconUrl?: string;
          subheadlines: string[];
          latencyMs?: number;
          anchorStatus?: string;
        }
      | undefined;

    if (anchorSettled.status === "fulfilled") {
      const a = anchorSettled.value;
      sessionId = a.sessionId;
      liveViewUrl = a.liveViewUrl;
      pageHeadline = a.pageHeadline;
      pageSummary = a.pageSummary;
      sitePreview = a.sitePreview;
      for (const line of a.logs) {
        await ctx.runMutation(internal.arenas.recordEvent, {
          arenaId: arena._id,
          partner: "anchor",
          message: line,
        });
      }
      if (sessionId) {
        await ctx.scheduler.runAfter(
          ANCHOR_MAX_HOLD_MS,
          internal.pipeline.cleanupAnchorSession,
          { arenaId: arena._id, sessionId }
        );
      }
    } else {
      await ctx.runMutation(internal.arenas.recordEvent, {
        arenaId: arena._id,
        partner: "anchor",
        message: `Anchor Browser error: ${
          anchorSettled.reason instanceof Error
            ? anchorSettled.reason.message
            : String(anchorSettled.reason)
        }`,
      });
    }

    let receiptsForLlm: Array<{
      kind: "reddit" | "competitor" | "pricing";
      title: string;
      snippet: string;
      sourceUrl?: string;
      costMicroUsd: number;
      callId?: string;
    }> = [];

    if (tregSettled.status === "fulfilled") {
      const t = tregSettled.value;
      receiptsForLlm = t.receipts;
      for (const line of t.logs) {
        await ctx.runMutation(internal.arenas.recordEvent, {
          arenaId: arena._id,
          partner: "treg",
          message: line,
        });
      }
      if (t.receipts.length > 0 || t.totalCostMicroUsd > 0) {
        await ctx.runMutation(internal.arenas.addReceiptsAndCost, {
          arenaId: arena._id,
          costMicroUsd: t.totalCostMicroUsd,
          receipts: t.receipts,
        });
      }
    } else {
      await ctx.runMutation(internal.arenas.recordEvent, {
        arenaId: arena._id,
        partner: "treg",
        message: `Treg scout error: ${
          tregSettled.reason instanceof Error
            ? tregSettled.reason.message
            : String(tregSettled.reason)
        }`,
      });
    }

    try {
      await ctx.runMutation(internal.arenas.recordEvent, {
        arenaId: arena._id,
        partner: "gemini",
        message: `Synthesizing Round 1 Opening Grill from live page copy & ${receiptsForLlm.length} Treg receipts...`,
      });

      const grill = await generateOpeningGrill({
        url: arena.url,
        hostname: arena.hostname,
        pageHeadline,
        pageSummary,
        receipts: receiptsForLlm,
      });

      let vcAudioStorageId: Id<"_storage"> | undefined;
      const ttsResult = await synthesizeVcVoice(ctx, grill.vcQuestion);
      if (ttsResult.storageId) {
        vcAudioStorageId = ttsResult.storageId;
        await ctx.runMutation(internal.arenas.recordEvent, {
          arenaId: arena._id,
          partner: "assemblyai",
          message: `Generated VC voice (${ttsResult.model ?? "assemblyai-tts-1-1"}, ${
            ttsResult.durationMs ? `${(ttsResult.durationMs / 1000).toFixed(1)}s` : "wav"
          }, ${ttsResult.billedChars ?? grill.vcQuestion.length} chars).`,
        });
      } else {
        await ctx.runMutation(internal.arenas.recordEvent, {
          arenaId: arena._id,
          partner: "assemblyai",
          message: `AssemblyAI TTS unavailable (${ttsResult.error ?? "unknown"}); text question ready.`,
        });
      }

      await ctx.runMutation(internal.arenas.openArenaWithRoundOne, {
        arenaId: arena._id,
        liveViewUrl,
        anchorSessionId: sessionId,
        pageHeadline,
        pageSummary,
        sitePreview,
        vcQuestion: grill.vcQuestion,
        targetWeakness: grill.targetWeakness,
        vcAudioStorageId,
      });
    } catch (err) {
      await ctx.runMutation(internal.arenas.markArenaError, {
        arenaId: arena._id,
        errorMessage: err instanceof Error ? err.message : String(err),
      });
    }
  },
});

export const gradeAndNextRound = internalAction({
  args: {
    arenaId: v.id("arenas"),
    roundNumber: v.number(),
  },
  handler: async (ctx, args) => {
    const bundle = await ctx.runQuery(internal.arenas.getArenaBundleInternal, {
      arenaId: args.arenaId,
    });
    if (!bundle) return;
    const { arena, rounds, receipts } = bundle;

    const activeRound = rounds.find((r) => r.roundNumber === args.roundNumber);
    if (!activeRound?.founderTranscript) return;

    // 1. Query Supermemory for earlier round claims before storing the new claim
    let supermemoryHits: Array<{ id: string; text: string; similarity: number }> = [];
    if (args.roundNumber > 1) {
      const searchRes = await checkPriorClaims(
        arena.slug,
        activeRound.founderTranscript
      );
      if (searchRes.ok) {
        supermemoryHits = searchRes.hits;
        await ctx.runMutation(internal.arenas.recordEvent, {
          arenaId: arena._id,
          partner: "supermemory",
          message: `Retrieved ${supermemoryHits.length} prior claim memories from namespace hotseat_${arena.slug}.`,
        });
      } else if (searchRes.error) {
        await ctx.runMutation(internal.arenas.recordEvent, {
          arenaId: arena._id,
          partner: "supermemory",
          message: searchRes.error,
        });
      }
    }

    try {
      // 2. Grade current defense and generate next round cross-examination (or final verdict)
      const grade = await gradeDefenseAndFollowUp({
        hostname: arena.hostname,
        roundNumber: args.roundNumber,
        currentScore: arena.score,
        vcQuestion: activeRound.vcQuestion,
        founderTranscript: activeRound.founderTranscript,
        priorRounds: rounds,
        supermemoryHits,
        receipts,
      });

      await ctx.runMutation(internal.arenas.recordEvent, {
        arenaId: arena._id,
        partner: "gemini",
        message: `Round ${args.roundNumber} graded (${
          grade.scoreDelta >= 0 ? `+${grade.scoreDelta}` : grade.scoreDelta
        } pts)${grade.contradictionFlag ? " — CONTRADICTION FLAGGED!" : "."}`,
      });

      // 3. Persist this round's claim to Supermemory + synthesize next VC audio in parallel
      const [smWrite, ttsNext] = await Promise.all([
        storeFounderClaim(
          arena.slug,
          args.roundNumber,
          activeRound.vcQuestion,
          activeRound.founderTranscript
        ),
        grade.nextVcQuestion
          ? synthesizeVcVoice(ctx, grade.nextVcQuestion)
          : Promise.resolve(null),
      ]);

      if (smWrite.ok) {
        await ctx.runMutation(internal.arenas.recordEvent, {
          arenaId: arena._id,
          partner: "supermemory",
          message: `Stored Round ${args.roundNumber} claim (${smWrite.docId}, status: ${smWrite.status}).`,
        });
      } else if (smWrite.error) {
        await ctx.runMutation(internal.arenas.recordEvent, {
          arenaId: arena._id,
          partner: "supermemory",
          message: smWrite.error,
        });
      }

      let nextVcAudioStorageId: Id<"_storage"> | undefined;
      if (ttsNext) {
        if (ttsNext.storageId) {
          nextVcAudioStorageId = ttsNext.storageId;
          await ctx.runMutation(internal.arenas.recordEvent, {
            arenaId: arena._id,
            partner: "assemblyai",
            message: `Synthesized Round ${args.roundNumber + 1} VC audio (${
              ttsNext.durationMs ? `${(ttsNext.durationMs / 1000).toFixed(1)}s` : "wav"
            }).`,
          });
        } else {
          await ctx.runMutation(internal.arenas.recordEvent, {
            arenaId: arena._id,
            partner: "assemblyai",
            message: `Round ${args.roundNumber + 1} TTS skipped (${ttsNext.error ?? "error"}).`,
          });
        }
      }

      await ctx.runMutation(internal.arenas.applyRoundGradeAndAdvance, {
        arenaId: arena._id,
        roundNumber: args.roundNumber,
        scoreDelta: grade.scoreDelta,
        judgeNote: grade.judgeNote,
        contradictionFlag: grade.contradictionFlag ?? undefined,
        nextVcQuestion: grade.nextVcQuestion ?? undefined,
        nextTargetWeakness: grade.nextTargetWeakness ?? undefined,
        nextVcAudioStorageId,
        verdict: grade.verdict ?? undefined,
      });
    } catch (err) {
      await ctx.runMutation(internal.arenas.markArenaError, {
        arenaId: arena._id,
        errorMessage: err instanceof Error ? err.message : String(err),
      });
    }
  },
});

export const cleanupAnchorSession = internalAction({
  args: {
    arenaId: v.id("arenas"),
    sessionId: v.string(),
  },
  handler: async (ctx, args) => {
    const closed = await deleteAnchorSession(args.sessionId);
    await ctx.runMutation(internal.arenas.clearAnchorSessionId, {
      arenaId: args.arenaId,
    });
    if (closed) {
      await ctx.runMutation(internal.arenas.recordEvent, {
        arenaId: args.arenaId,
        partner: "anchor",
        message: `Closed Anchor session ${args.sessionId} to preserve credits.`,
      });
    }
  },
});
