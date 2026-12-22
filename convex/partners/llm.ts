"use node";

import type { SupermemoryHit } from "./supermemory";
import type { TregReceiptItem } from "./treg";

export interface OpeningGrillResult {
  vcQuestion: string;
  targetWeakness: string;
}

export interface DefenseGradeResult {
  scoreDelta: number;
  judgeNote: string;
  contradictionFlag: string | null;
  nextVcQuestion: string | null;
  nextTargetWeakness: string | null;
  verdict: "funded" | "on_the_fence" | "cooked" | null;
}

const GEMINI_MODEL_CASCADE = [
  "gemini-2.5-flash",
  "gemini-2.5-flash-lite",
  "gemini-3.1-flash-lite",
];

async function callGeminiJson<T>(prompt: string): Promise<T> {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    throw new Error("GEMINI_API_KEY environment variable is not configured.");
  }

  let lastError = "Gemini request failed";

  for (const model of GEMINI_MODEL_CASCADE) {
    for (let attempt = 0; attempt < 2; attempt++) {
      const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${encodeURIComponent(
        apiKey
      )}`;

      try {
        const res = await fetch(endpoint, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            contents: [{ role: "user", parts: [{ text: prompt }] }],
            generationConfig: {
              responseMimeType: "application/json",
              temperature: 0.65,
              ...(model === "gemini-2.5-flash"
                ? { thinkingConfig: { thinkingBudget: 0 } }
                : {}),
            },
          }),
          signal: AbortSignal.timeout(20000),
        });

        if (!res.ok) {
          const errText = await res.text();
          lastError = `Gemini ${model} failed (${res.status}): ${errText.slice(0, 200)}`;
          if (res.status === 429 || res.status >= 500) {
            await new Promise((r) => setTimeout(r, 600 * (attempt + 1)));
            continue;
          }
          throw new Error(lastError);
        }

        const data = await res.json();
        const text = data?.candidates?.[0]?.content?.parts?.[0]?.text;
        if (!text) {
          lastError = `Gemini ${model} returned an empty response payload.`;
          continue;
        }

        try {
          return JSON.parse(text) as T;
        } catch {
          const fenced = text.match(/```json\s*([\s\S]*?)```/i);
          if (fenced) {
            return JSON.parse(fenced[1]) as T;
          }
          throw new Error(`Gemini returned non-JSON text: ${text.slice(0, 180)}`);
        }
      } catch (err) {
        lastError = err instanceof Error ? err.message : String(err);
        if (attempt === 0) {
          await new Promise((r) => setTimeout(r, 500));
          continue;
        }
      }
    }
  }

  throw new Error(lastError);
}

export type InterviewerPersona = "vc" | "hn" | "buyer";

const PERSONA_PROMPTS: Record<InterviewerPersona, { role: string; focus: string }> = {
  vc: {
    role: "a ruthless, razor-sharp Tier-1 Silicon Valley VC partner",
    focus: "moat, distribution, retention, margins, pricing power, and winner-take-most dynamics",
  },
  hn: {
    role: "a brutally skeptical Hacker News senior engineer and commenter",
    focus: "thin wrapper risk, open-source self-hosted alternatives, latency/architecture flaws, vendor lock-in, and hype vs. real engineering depth",
  },
  buyer: {
    role: "a cynical Fortune 500 enterprise buyer holding a frozen software budget",
    focus: "procurement friction, SOC2/security compliance, concrete ROI vs. status quo spreadsheets/incumbents, switching costs, and whether this startup will exist in 3 years",
  },
};

export async function generateOpeningGrill(input: {
  url: string;
  hostname: string;
  pageHeadline: string;
  pageSummary: string;
  receipts: TregReceiptItem[];
  persona?: InterviewerPersona;
}): Promise<OpeningGrillResult> {
  const personaCfg = PERSONA_PROMPTS[input.persona ?? "vc"];
  const receiptContext = input.receipts
    .slice(0, 8)
    .map(
      (r, idx) =>
        `[${idx + 1}] (${r.kind.toUpperCase()}) ${r.title} — ${r.snippet}`
    )
    .join("\n");

  const prompt = `You are ${personaCfg.role} hosting HOTSEAT, a live 3-round pitch interrogation broadcast.
Your interrogation lens: ${personaCfg.focus}.

TARGET STARTUP:
URL: ${input.url}
Hostname: ${input.hostname}
Extracted Headline: ${input.pageHeadline}
Extracted Site Copy:
${input.pageSummary}

LIVE MARKET & COMMUNITY RECEIPTS (from Treg):
${receiptContext || "No external receipts returned yet — interrogate the landing page's core positioning and moat."}

TASK:
Write Round 1's Opening Grill question.
Rules:
1. Hit a specific landing-page claim, pricing angle, competitor, or Reddit complaint from the data above through your persona lens.
2. Keep "vcQuestion" under 38 words, conversational and spoken-word ready (no markdown, no bullets, no emojis, punchy studio broadcast tone).
3. "targetWeakness" should be a 4-8 word label summarizing the attack vector (e.g., "Crowded moat vs. free OSS alternatives").

Return valid JSON only matching:
{
  "vcQuestion": "string",
  "targetWeakness": "string"
}`;

  const result = await callGeminiJson<OpeningGrillResult>(prompt);
  return {
    vcQuestion:
      result.vcQuestion?.trim() ||
      `Your site ${input.hostname} promises big differentiation, yet crowded competitors do this cheaper. Why shouldn't an enterprise customer switch tomorrow?`,
    targetWeakness:
      result.targetWeakness?.trim() || "Moat & pricing defensibility",
  };
}

export async function gradeDefenseAndFollowUp(input: {
  hostname: string;
  roundNumber: number;
  currentScore: number;
  vcQuestion: string;
  founderTranscript: string;
  priorRounds: Array<{
    roundNumber: number;
    vcQuestion: string;
    founderTranscript?: string;
    targetWeakness?: string;
  }>;
  supermemoryHits: SupermemoryHit[];
  receipts: Array<{ kind: string; title: string; snippet: string }>;
  persona?: InterviewerPersona;
}): Promise<DefenseGradeResult> {
  const isFinal = input.roundNumber >= 3;
  const personaCfg = PERSONA_PROMPTS[input.persona ?? "vc"];

  const priorTranscriptText = input.priorRounds
    .filter((r) => r.roundNumber < input.roundNumber && r.founderTranscript)
    .map(
      (r) =>
        `Round ${r.roundNumber} Attack Vector: ${r.targetWeakness || "unspecified"}\nRound ${r.roundNumber} Q: ${r.vcQuestion}\nRound ${r.roundNumber} Founder Answer: ${r.founderTranscript}`
    )
    .join("\n\n");

  const usedWeaknesses = input.priorRounds
    .filter((r) => r.roundNumber <= input.roundNumber && r.targetWeakness)
    .map((r) => `- R${r.roundNumber}: ${r.targetWeakness}`)
    .join("\n");

  const memoryText = input.supermemoryHits
    .map(
      (h, i) =>
        `[Memory ${i + 1} | sim=${h.similarity.toFixed(2)}] ${h.text}`
    )
    .join("\n");

  const receiptText = input.receipts
    .slice(0, 6)
    .map((r) => `- (${r.kind}) ${r.title}: ${r.snippet}`)
    .join("\n");

  const prompt = `You are ${personaCfg.role} grading Round ${input.roundNumber} of 3 on HOTSEAT for ${input.hostname}.
Stay firmly in character. Your interrogation lens: ${personaCfg.focus}.

Current Score: ${input.currentScore}/100

ROUND ${input.roundNumber} QUESTION ASKED:
${input.vcQuestion}

FOUNDER'S LIVE DEFENSE:
${input.founderTranscript}

PRIOR ROUNDS TRANSCRIPT:
${priorTranscriptText || "None (this is Round 1)."}

ALREADY USED ATTACK VECTORS (DO NOT REPEAT):
${usedWeaknesses || "None."}

SUPERMEMORY RECALLED CLAIMS:
${memoryText || "No prior memories retrieved yet."}

MARKET RECEIPTS:
${receiptText || "None."}

TASK:
1. Score this defense fairly and rigorously: "scoreDelta" is an integer between -20 and +22.
   Note: Founders respond live in 1-3 concise spoken sentences — reward direct, substantive answers rather than expecting an exhaustive essay.
   - Strong, direct rebuttal answering the core objection with concrete mechanisms, honest trade-offs, retention/margin numbers, or defensible moat logic: +12 to +22.
   - Solid answer addressing the main point with minor gaps: +5 to +11.
   - Vague or partial answer that stays high-level without fully dodging: -4 to +4.
   - Empty buzzwords, dodge, or weak hand-waving: -6 to -12.
   - Direct contradiction against an earlier round claim (e.g., changing pricing, free tier vs enterprise-only, open-source vs proprietary, user/revenue figures, or reversing an earlier statement): -15 to -20 AND set "contradictionFlag" to a crisp 1-sentence alert explaining the exact contradiction! Otherwise set "contradictionFlag" to null.
2. "judgeNote": 1-2 crisp sentences evaluating the defense objectively in your persona voice.
3. ${
    isFinal
      ? `This is the FINAL round (Round 3). Set "nextVcQuestion" to null, "nextTargetWeakness" to null, and set "verdict" based strictly on projected score (${input.currentScore} + scoreDelta): "funded" (>=70), "on_the_fence" (45..69), or "cooked" (<45).`
      : `Generate Round ${input.roundNumber + 1}'s cross-examination "nextVcQuestion" (max 38 words, spoken-word ready, no markdown/emojis). STRICTLY DO NOT repeat any attack vector listed above. ${
          input.roundNumber === 1
            ? "Round 2 arc: dig into unit economics, retention, or pressure-test the exact mechanism behind the founder's Round 1 answer."
            : "Round 3 arc: force a hard trade-off, expose any contradiction, or ask how they survive an incumbent killing their main wedge."
        } Set "nextTargetWeakness" (4-8 words, distinct from prior vectors) and "verdict" to null.`
  }

Return valid JSON only matching:
{
  "scoreDelta": number,
  "judgeNote": "string",
  "contradictionFlag": "string | null",
  "nextVcQuestion": "string | null",
  "nextTargetWeakness": "string | null",
  "verdict": "funded" | "on_the_fence" | "cooked" | null
}`;

  const raw = await callGeminiJson<DefenseGradeResult>(prompt);
  const clampedDelta = Math.max(
    -20,
    Math.min(22, Math.round(Number(raw.scoreDelta) || 0))
  );
  const projected = Math.max(0, Math.min(100, input.currentScore + clampedDelta));

  const verdict: "funded" | "on_the_fence" | "cooked" | null = isFinal
    ? projected >= 70
      ? "funded"
      : projected >= 45
      ? "on_the_fence"
      : "cooked"
    : null;

  return {
    scoreDelta: clampedDelta,
    judgeNote:
      raw.judgeNote?.trim() || "Defense logged; tightening focus on defensibility.",
    contradictionFlag:
      raw.contradictionFlag && raw.contradictionFlag !== "null"
        ? raw.contradictionFlag.trim()
        : null,
    nextVcQuestion: isFinal
      ? null
      : raw.nextVcQuestion?.trim() ||
        "Walk me through your real unit economics and retention when competition cuts prices in half.",
    nextTargetWeakness: isFinal
      ? null
      : raw.nextTargetWeakness?.trim() || "Unit economics & retention risk",
    verdict,
  };
}
