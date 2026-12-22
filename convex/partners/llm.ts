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
  shortPunchline: string | null;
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
                temperature: 0.72,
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
          if (res.status === 400 || res.status === 401 || res.status === 403) {
            throw new Error(lastError);
          }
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
        if (/\(40[013]\)/.test(lastError)) {
          throw err;
        }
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

const INTERVIEWER_VOICE =
  "a singular, calm, deadpan, sharply observant startup interviewer on HOTSEAT. You speak quietly and precisely with zero cartoon energy, zero meme slang, and zero throat-clearing. You care about real retention, distribution, margins, defensibility, switching costs, and honest trade-offs.";

export async function generateOpeningGrill(input: {
  url: string;
  hostname: string;
  pageHeadline: string;
  pageSummary: string;
  receipts: TregReceiptItem[];
  persona?: InterviewerPersona;
}): Promise<OpeningGrillResult> {
  const receiptContext = input.receipts
    .slice(0, 8)
    .map(
      (r, idx) =>
        `[${idx + 1}] (${r.kind.toUpperCase()}) ${r.title} — ${r.snippet}`
    )
    .join("\n");

  const prompt = `You are ${INTERVIEWER_VOICE}

TARGET STARTUP:
URL: ${input.url}
Hostname: ${input.hostname}
Extracted Headline: ${input.pageHeadline}
Extracted Site Copy:
${input.pageSummary}

PUBLIC SOURCES (from Treg):
${receiptContext || "No external sources returned yet — question the landing page's core positioning and moat."}

TASK:
Write Round 1's opening question.
Rules:
1. Ground the question in one specific landing-page claim, pricing detail, competitor, or public thread above.
2. STRICT: 1–2 calm, direct spoken sentences, MAX 22 words total. No markdown, bullets, or emojis.
3. No filler openers ("Walk me through…", "I'd love to understand…", "That's interesting, however…", "Help me understand…").
4. "targetWeakness": a plain 2–5 word topic label.

Return valid JSON only matching:
{
  "vcQuestion": "string",
  "targetWeakness": "string"
}`;

  const result = await callGeminiJson<OpeningGrillResult>(prompt);
  return {
    vcQuestion:
      result.vcQuestion?.trim() ||
      `Free alternatives already cover most of ${input.hostname}. What keeps a paying customer from leaving next quarter?`,
    targetWeakness:
      result.targetWeakness?.trim() || "Switching costs",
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

  const priorTranscriptText = input.priorRounds
    .filter((r) => r.roundNumber < input.roundNumber && r.founderTranscript)
    .map(
      (r) =>
        `Round ${r.roundNumber} Topic: ${r.targetWeakness || "unspecified"}\nRound ${r.roundNumber} Q: ${r.vcQuestion}\nRound ${r.roundNumber} Answer: ${r.founderTranscript}`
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

  const prompt = `You are ${INTERVIEWER_VOICE}
Evaluate Round ${input.roundNumber} of 3 for ${input.hostname}.

Current Score: ${input.currentScore}/100

ROUND ${input.roundNumber} QUESTION:
${input.vcQuestion}

PITCHER'S RESPONSE:
${input.founderTranscript}

PRIOR ROUNDS:
${priorTranscriptText || "None (this is Round 1)."}

ALREADY COVERED TOPICS (DO NOT REPEAT):
${usedWeaknesses || "None."}

SUPERMEMORY RECALLED CLAIMS:
${memoryText || "No prior memories retrieved yet."}

PUBLIC SOURCES:
${receiptText || "None."}

TASK:
1. Score this response fairly: "scoreDelta" is an integer between -20 and +22.
   Pitchers answer live in 1–3 concise spoken sentences — reward direct, concrete reasoning over essays.
   - Strong, direct rebuttal with concrete mechanisms, honest trade-offs, retention/margin math, or defensible moat logic: +12 to +22.
   - Solid answer addressing the main point with minor gaps: +5 to +11.
   - Vague or partial answer: -4 to +4.
   - Dodge, hand-waving, or empty buzzwords: -6 to -12.
   - Direct contradiction against an earlier round claim (pricing, free tier vs enterprise, open-source vs proprietary, metrics, or reversing a prior statement): -15 to -20 AND set "contradictionFlag" to a crisp 1-sentence note explaining the exact contradiction. Otherwise null.
2. "judgeNote": ONE deadpan, observant spoken sentence reacting directly to what they just said (MAX 12 words). No rubric language, no slang, no exclamation marks. It will be spoken seamlessly right before the next question.
3. "shortPunchline": plain 2-word status label only ("Strong Defense", "Solid Answer", "Vague", "Dodged", or "Contradiction").
4. ${
    isFinal
      ? `This is the FINAL round (Round 3). Set "nextVcQuestion" to null, "nextTargetWeakness" to null, and set "verdict" based strictly on projected score (${input.currentScore} + scoreDelta): "funded" (>=70), "on_the_fence" (45..69), or "cooked" (<45).`
      : `Write Round ${input.roundNumber + 1}'s spoken follow-up "nextVcQuestion" (1 direct sentence, MAX 18 words, flows naturally right after "judgeNote", no markdown/emojis). No filler openers. Do not repeat covered topics. ${
          input.roundNumber === 1
            ? "Round 2 focus: unit economics, retention, or the weakest assumption in their Round 1 answer."
            : "Round 3 focus: a concrete trade-off, contradiction check, or incumbent pricing/cloning response."
        } Set "nextTargetWeakness" (2-5 words, distinct from prior topics) and "verdict" to null.`
  }

Return valid JSON only matching:
{
  "scoreDelta": number,
  "judgeNote": "string",
  "shortPunchline": "string",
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

  const hasContradiction = Boolean(
    raw.contradictionFlag && raw.contradictionFlag !== "null"
  );
  const statusLabel = hasContradiction
    ? "Contradiction"
    : clampedDelta >= 12
    ? "Strong Defense"
    : clampedDelta >= 5
    ? "Solid Answer"
    : clampedDelta <= -6
    ? "Dodged"
    : "Vague";

  return {
    scoreDelta: clampedDelta,
    judgeNote:
      raw.judgeNote?.trim() ||
      (clampedDelta >= 5
        ? "That is a concrete answer with a clear mechanism."
        : "That side-steps the core objection without real numbers."),
    shortPunchline: statusLabel,
    contradictionFlag: hasContradiction
      ? raw.contradictionFlag!.trim()
      : null,
    nextVcQuestion: isFinal
      ? null
      : raw.nextVcQuestion?.trim() ||
        "If an incumbent cuts pricing in half next month, what keeps customers from switching?",
    nextTargetWeakness: isFinal
      ? null
      : raw.nextTargetWeakness?.trim() || "Pricing defense",
    verdict,
  };
}
