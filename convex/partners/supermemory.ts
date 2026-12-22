"use node";

export interface SupermemoryHit {
  id: string;
  text: string;
  similarity: number;
}

function getNamespace(slug: string): string {
  return `hotseat_${slug.replace(/[^a-zA-Z0-9_-]/g, "")}`;
}

export async function storeFounderClaim(
  slug: string,
  roundNumber: number,
  vcQuestion: string,
  transcript: string
): Promise<{
  ok: boolean;
  docId?: string;
  status: "indexed" | "queued" | "failed";
  error?: string;
}> {
  const apiKey = process.env.SUPERMEMORY_API_KEY;
  if (!apiKey) {
    return {
      ok: false,
      status: "failed",
      error: "SUPERMEMORY_API_KEY not configured",
    };
  }

  const namespace = getNamespace(slug);
  const docId = `${slug}_r${roundNumber}`;
  const content = [
    `Hotseat Arena: ${slug}`,
    `Round: ${roundNumber}`,
    `VC Question: ${vcQuestion}`,
    `Founder Defense Claim: ${transcript}`,
  ].join("\n");

  let data: { id?: string; status?: string };
  try {
    const res = await fetch(`https://api.supermemory.ai/ns/${namespace}/document`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${apiKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        content,
        id: docId,
        metadata: {
          slug,
          round: roundNumber,
          role: "founder_defense",
        },
        dreaming: "instant",
      }),
      signal: AbortSignal.timeout(12000),
    });

    if (!res.ok) {
      const errText = await res.text();
      return {
        ok: false,
        status: "failed",
        error: `Supermemory write failed (${res.status}): ${errText.slice(0, 180)}`,
      };
    }

    data = (await res.json()) as { id?: string; status?: string };
  } catch (err) {
    return {
      ok: false,
      status: "failed",
      error: `Supermemory write error: ${
        err instanceof Error ? err.message : String(err)
      }`,
    };
  }

  const DONE_STATES = new Set(["done", "indexed", "completed", "ready"]);
  let finalStatus: "indexed" | "queued" | "failed" = DONE_STATES.has(
    String(data.status ?? "").toLowerCase()
  )
    ? "indexed"
    : "queued";

  // Briefly poll so Round 2 search immediately sees Round 1 memories if user submits quickly
  if (roundNumber < 3 && data.id && finalStatus !== "indexed") {
    const deadline = Date.now() + 4500;
    while (Date.now() < deadline) {
      try {
        const pollRes = await fetch(
          `https://api.supermemory.ai/ns/${namespace}/document/${encodeURIComponent(
            data.id
          )}`,
          {
            headers: { Authorization: `Bearer ${apiKey}` },
            signal: AbortSignal.timeout(4000),
          }
        );
        if (pollRes.ok) {
          const doc = await pollRes.json();
          const st = String(doc?.system?.status ?? doc?.status ?? "").toLowerCase();
          if (DONE_STATES.has(st)) {
            finalStatus = "indexed";
            break;
          }
          if (st === "failed" || st === "error") {
            finalStatus = "failed";
            break;
          }
        }
      } catch {
        break;
      }
      await new Promise((r) => setTimeout(r, 700));
    }
  }

  return { ok: finalStatus !== "failed", docId: data.id ?? docId, status: finalStatus };
}

async function runSupermemorySearch(
  namespace: string,
  apiKey: string,
  queryText: string
): Promise<{ ok: boolean; hits: SupermemoryHit[]; error?: string }> {
  try {
    const res = await fetch(`https://api.supermemory.ai/ns/${namespace}/search`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${apiKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        query: queryText,
        searchMode: "hybrid",
        limit: 6,
        threshold: 0.1,
      }),
      signal: AbortSignal.timeout(10000),
    });

    if (!res.ok) {
      const errText = await res.text();
      return {
        ok: false,
        hits: [],
        error: `Supermemory search failed (${res.status}): ${errText.slice(0, 180)}`,
      };
    }

    const data = (await res.json()) as {
      results?: Array<{
        id?: string;
        memory?: string;
        chunk?: string;
        similarity?: number;
      }>;
    };

    const hits: SupermemoryHit[] = (data.results ?? [])
      .map((r) => ({
        id: r.id ?? "mem",
        text: (r.memory || r.chunk || "").trim(),
        similarity: typeof r.similarity === "number" ? r.similarity : 0,
      }))
      .filter((r) => r.text.length > 0);

    return { ok: true, hits };
  } catch (err) {
    return {
      ok: false,
      hits: [],
      error: `Supermemory search error: ${
        err instanceof Error ? err.message : String(err)
      }`,
    };
  }
}

export async function checkPriorClaims(
  slug: string,
  vcQuestion: string,
  latestTranscript: string
): Promise<{ ok: boolean; hits: SupermemoryHit[]; error?: string }> {
  const apiKey = process.env.SUPERMEMORY_API_KEY;
  if (!apiKey) {
    return { ok: false, hits: [], error: "SUPERMEMORY_API_KEY not configured" };
  }

  const namespace = getNamespace(slug);
  const queryText = `${vcQuestion}\n${latestTranscript}`.slice(0, 1200);
  const first = await runSupermemorySearch(namespace, apiKey, queryText);
  if (first.ok && first.hits.length === 0) {
    await new Promise((r) => setTimeout(r, 1200));
    return runSupermemorySearch(namespace, apiKey, queryText);
  }
  return first;
}
