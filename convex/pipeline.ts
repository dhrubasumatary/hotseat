"use node";

import { v } from "convex/values";
import { internal } from "./_generated/api";
import { internalAction } from "./_generated/server";
import {
  createAnchorSession,
  deleteAnchorSession,
  scrapeTargetPage,
} from "./partners/anchor";
import { synthesizeVcVoice } from "./partners/assemblyai";
import {
  generateOpeningGrill,
  gradeDefenseAndFollowUp,
} from "./partners/llm";
import { checkPriorClaims, storeFounderClaim } from "./partners/supermemory";
import { scoutTargetReceipts } from "./partners/treg";

const ANCHOR_MAX_HOLD_MS = 8 * 60 * 1000;

export const synthesizeAndAttachRoundAudio = internalAction({
  args: {
    arenaId: v.id("arenas"),
    roundNumber: v.number(),
    vcQuestion: v.string(),
  },
  handler: async (ctx, args): Promise<void> => {
    try {
      const ttsResult = await synthesizeVcVoice(ctx, args.vcQuestion);
      if (ttsResult.storageId) {
        await ctx.runMutation(internal.arenas.attachRoundAudio, {
          arenaId: args.arenaId,
          roundNumber: args.roundNumber,
          vcAudioStorageId: ttsResult.storageId,
        });
        await ctx.runMutation(internal.arenas.recordEvent, {
          arenaId: args.arenaId,
          partner: "assemblyai",
          message: `Generated Round ${args.roundNumber} VC voice (${
            ttsResult.model ?? "assemblyai-tts-1-1"
          }, ${
            ttsResult.durationMs
              ? `${(ttsResult.durationMs / 1000).toFixed(1)}s`
              : "wav"
          }, ${ttsResult.billedChars ?? args.vcQuestion.length} chars).`,
        });
      } else {
        await ctx.runMutation(internal.arenas.recordEvent, {
          arenaId: args.arenaId,
          partner: "assemblyai",
          message: `Round ${args.roundNumber} TTS skipped (${
            ttsResult.error ?? "unavailable"
          }); text question ready.`,
        });
      }
    } catch (err) {
      await ctx
        .runMutation(internal.arenas.recordEvent, {
          arenaId: args.arenaId,
          partner: "assemblyai",
          message: `Round ${args.roundNumber} TTS error (${
            err instanceof Error ? err.message : String(err)
          }); text question ready.`,
        })
        .catch(() => {});
    }
  },
});

export const startAnchorLiveSession = internalAction({
  args: {
    arenaId: v.id("arenas"),
    url: v.string(),
    hostname: v.string(),
  },
  handler: async (ctx, args) => {
    const apiKey = process.env.ANCHORBROWSER_API_KEY;
    if (!apiKey) {
      await ctx.runMutation(internal.arenas.attachAnchorSession, {
        arenaId: args.arenaId,
        anchorStatus: "dossier_only",
      });
      await ctx.runMutation(internal.arenas.recordEvent, {
        arenaId: args.arenaId,
        partner: "anchor",
        message: "Anchor live browser key not configured; using extracted site dossier.",
      });
      return;
    }

    try {
      const sessionResult = await createAnchorSession(args.url, apiKey);
      const attached = await ctx.runMutation(internal.arenas.attachAnchorSession, {
        arenaId: args.arenaId,
        sessionId: sessionResult.sessionId,
        liveViewUrl: sessionResult.liveViewUrl,
        anchorStatus: sessionResult.anchorStatus,
      });
      await ctx.runMutation(internal.arenas.recordEvent, {
        arenaId: args.arenaId,
        partner: "anchor",
        message: sessionResult.note,
      });

      if (sessionResult.sessionId) {
        if (attached.shouldCloseImmediately) {
          await deleteAnchorSession(sessionResult.sessionId);
          return;
        }
        await ctx.scheduler.runAfter(
          ANCHOR_MAX_HOLD_MS,
          internal.pipeline.cleanupAnchorSession,
          { arenaId: args.arenaId, sessionId: sessionResult.sessionId }
        );
      }
    } catch (err) {
      await ctx.runMutation(internal.arenas.attachAnchorSession, {
        arenaId: args.arenaId,
        anchorStatus: "unavailable",
      });
      await ctx.runMutation(internal.arenas.recordEvent, {
        arenaId: args.arenaId,
        partner: "anchor",
        message: `Anchor live session error: ${
          err instanceof Error ? err.message : String(err)
        }`,
      });
    }
  },
});

export const scoutAndOpenArena = internalAction({
  args: { arenaId: v.id("arenas") },
  handler: async (ctx, args) => {
    try {
      const bundle = await ctx.runQuery(internal.arenas.getArenaBundleInternal, {
        arenaId: args.arenaId,
      });
      if (!bundle) return;
      const { arena } = bundle;

      // Decouple slow headful Anchor browser startup into its own async action
      await ctx.scheduler.runAfter(0, internal.pipeline.startAnchorLiveSession, {
        arenaId: arena._id,
        url: arena.url,
        hostname: arena.hostname,
      });

      await ctx.runMutation(internal.arenas.recordEvent, {
        arenaId: arena._id,
        partner: "anchor",
        message: `Extracting ${arena.hostname} (fast HTTP → Anchor Web Unlocker fallback) & spawning live browser...`,
      });
      await ctx.runMutation(internal.arenas.recordEvent, {
        arenaId: arena._id,
        partner: "treg",
        message: `Querying Reddit & competitor SERP via X-Treg-Token...`,
      });

      // Parallel fast scrape (<=5s HTTP) + Tier-1 Treg search (~3.5s) to cut startup latency
      const scrapePromise = scrapeTargetPage(arena.url, arena.hostname).then(
        async (scraped) => {
          // Stream sitePreview immediately so the Loading Ammo montage updates live
          await ctx
            .runMutation(internal.arenas.saveSitePreview, {
              arenaId: arena._id,
              pageHeadline: scraped.pageHeadline,
              sitePreview: scraped.sitePreview,
            })
            .catch(() => {});
          return scraped;
        }
      );

      const [scrapedSettled, tregSettled] = await Promise.allSettled([
        scrapePromise,
        scoutTargetReceipts(arena.hostname, arena.slug, undefined, { tier: "tier1" }),
      ]);

      let pageHeadline = arena.hostname;
      let pageSummary = `Target URL: ${arena.url}`;
      let contextKeywords = "";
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

      if (scrapedSettled.status === "fulfilled") {
        const scraped = scrapedSettled.value;
        pageHeadline = scraped.pageHeadline;
        pageSummary = scraped.pageSummary;
        sitePreview = scraped.sitePreview;
        contextKeywords = scraped.contextKeywords;
        for (const line of scraped.logs) {
          await ctx.runMutation(internal.arenas.recordEvent, {
            arenaId: arena._id,
            partner: "anchor",
            message: line,
          });
        }
      } else {
        await ctx.runMutation(internal.arenas.recordEvent, {
          arenaId: arena._id,
          partner: "anchor",
          message: `Page scrape error: ${
            scrapedSettled.reason instanceof Error
              ? scrapedSettled.reason.message
              : String(scrapedSettled.reason)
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
      let totalTregCost = 0;

      if (tregSettled.status === "fulfilled") {
        const t = tregSettled.value;
        receiptsForLlm = t.receipts;
        totalTregCost = t.totalCostMicroUsd;
        for (const line of t.logs) {
          await ctx.runMutation(internal.arenas.recordEvent, {
            arenaId: arena._id,
            partner: "treg",
            message: line,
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

      // Stream Tier-1 receipts live into the Loading Ammo montage before Tier-2/Gemini
      const seenKeys = new Set<string>();
      const dedupeReceipts = (
        rows: typeof receiptsForLlm
      ): typeof receiptsForLlm => {
        const out: typeof receiptsForLlm = [];
        for (const r of rows) {
          const key = (r.sourceUrl || r.title).trim().toLowerCase();
          if (key && seenKeys.has(key)) continue;
          if (key) seenKeys.add(key);
          out.push(r);
        }
        return out;
      };

      receiptsForLlm = dedupeReceipts(receiptsForLlm);
      if (receiptsForLlm.length > 0 || totalTregCost > 0) {
        await ctx.runMutation(internal.arenas.addReceiptsAndCost, {
          arenaId: arena._id,
          costMicroUsd: totalTregCost,
          receipts: receiptsForLlm,
        });
      }

      // Run Tier-2 category fallback ONLY (never re-runs Tier-1!) when < 2 hits or 0 Reddit rows
      const needCatSerp = receiptsForLlm.length < 2;
      const needCatReddit = !receiptsForLlm.some((r) => r.kind === "reddit");
      if ((needCatSerp || needCatReddit) && contextKeywords) {
        try {
          const fallback = await scoutTargetReceipts(
            arena.hostname,
            arena.slug,
            contextKeywords,
            { tier: "tier2", needCatSerp, needCatReddit }
          );
          const freshTier2 = dedupeReceipts(fallback.receipts);
          if (freshTier2.length > 0 || fallback.totalCostMicroUsd > 0) {
            receiptsForLlm = [...receiptsForLlm, ...freshTier2];
            await ctx.runMutation(internal.arenas.addReceiptsAndCost, {
              arenaId: arena._id,
              costMicroUsd: fallback.totalCostMicroUsd,
              receipts: freshTier2,
            });
          }
          for (const line of fallback.logs) {
            await ctx.runMutation(internal.arenas.recordEvent, {
              arenaId: arena._id,
              partner: "treg",
              message: line,
            });
          }
        } catch {
          // Non-fatal
        }
      }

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
        persona: arena.persona,
      });

      // Open Round 1 immediately and synthesize TTS-1.1 asynchronously
      await ctx.runMutation(internal.arenas.openArenaWithRoundOne, {
        arenaId: arena._id,
        pageHeadline,
        pageSummary,
        sitePreview,
        vcQuestion: grill.vcQuestion,
        targetWeakness: grill.targetWeakness,
      });

      await ctx.scheduler.runAfter(
        0,
        internal.pipeline.synthesizeAndAttachRoundAudio,
        {
          arenaId: arena._id,
          roundNumber: 1,
          vcQuestion: grill.vcQuestion,
        }
      );
    } catch (err) {
      await ctx.runMutation(internal.arenas.markArenaError, {
        arenaId: args.arenaId,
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
    try {
      const bundle = await ctx.runQuery(internal.arenas.getArenaBundleInternal, {
        arenaId: args.arenaId,
      });
      if (!bundle) return;
      const { arena, rounds, receipts } = bundle;

      const activeRound = rounds.find((r) => r.roundNumber === args.roundNumber);
      if (!activeRound?.founderTranscript || activeRound.judgeNote) return;

      // 1. Query Supermemory for earlier round claims before storing the new claim
      let supermemoryHits: Array<{ id: string; text: string; similarity: number }> = [];
      if (args.roundNumber > 1) {
        try {
          const searchRes = await checkPriorClaims(
            arena.slug,
            activeRound.vcQuestion,
            activeRound.founderTranscript
          );
          if (searchRes.ok) {
            const currentDocPrefix = `${arena.slug}_r${args.roundNumber}`;
            supermemoryHits = searchRes.hits.filter(
              (h) => !h.id.startsWith(currentDocPrefix)
            );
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
        } catch (err) {
          await ctx.runMutation(internal.arenas.recordEvent, {
            arenaId: arena._id,
            partner: "supermemory",
            message: `Supermemory lookup fallback: ${
              err instanceof Error ? err.message : String(err)
            }`,
          });
        }
      }

      // 2. Grade current defense AND persist claim to Supermemory in parallel
      const [grade, smWrite] = await Promise.all([
        gradeDefenseAndFollowUp({
          hostname: arena.hostname,
          roundNumber: args.roundNumber,
          currentScore: arena.score,
          vcQuestion: activeRound.vcQuestion,
          founderTranscript: activeRound.founderTranscript,
          priorRounds: rounds,
          supermemoryHits,
          receipts,
          persona: arena.persona,
        }),
        storeFounderClaim(
          arena.slug,
          args.roundNumber,
          activeRound.vcQuestion,
          activeRound.founderTranscript
        ).catch((err) => ({
          ok: false,
          docId: undefined,
          status: "failed" as const,
          error: `Supermemory write error: ${
            err instanceof Error ? err.message : String(err)
          }`,
        })),
      ]);

      await ctx.runMutation(internal.arenas.recordEvent, {
        arenaId: arena._id,
        partner: "gemini",
        message: `Round ${args.roundNumber} graded (${
          grade.scoreDelta >= 0 ? `+${grade.scoreDelta}` : grade.scoreDelta
        } pts)${grade.contradictionFlag ? " — CONTRADICTION FLAGGED!" : "."}`,
      });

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

      const supermemoryStatus: "indexed" | "queued" | "failed" = smWrite.status;

      // 3. Advance round immediately so Verdict Beat & Round N+1 appear without waiting for TTS
      await ctx.runMutation(internal.arenas.applyRoundGradeAndAdvance, {
        arenaId: arena._id,
        roundNumber: args.roundNumber,
        scoreDelta: grade.scoreDelta,
        judgeNote: grade.judgeNote,
        shortPunchline: grade.shortPunchline ?? undefined,
        contradictionFlag: grade.contradictionFlag ?? undefined,
        supermemoryStatus,
        nextVcQuestion: grade.nextVcQuestion ?? undefined,
        nextTargetWeakness: grade.nextTargetWeakness ?? undefined,
        nextVcAudioStorageId: undefined,
        verdict: grade.verdict ?? undefined,
      });

      // 4. Synthesize reaction + next question as one continuous spoken turn
      if (args.roundNumber < 3 && grade.nextVcQuestion) {
        const spokenTurn = `${grade.judgeNote} ${grade.nextVcQuestion}`
          .replace(/\s+/g, " ")
          .trim();
        await ctx.scheduler.runAfter(
          0,
          internal.pipeline.synthesizeAndAttachRoundAudio,
          {
            arenaId: arena._id,
            roundNumber: args.roundNumber + 1,
            vcQuestion: spokenTurn,
          }
        );
      }
    } catch (err) {
      await ctx.runMutation(internal.arenas.markArenaError, {
        arenaId: args.arenaId,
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
