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
): Promise<{ ok: boolean; docId?: string; status?: string; error?: string }> {
  const apiKey = process.env.SUPERMEMORY_API_KEY;
  if (!apiKey) {
    return { ok: false, error: "SUPERMEMORY_API_KEY not configured" };
  }

  const namespace = getNamespace(slug);
  const docId = `${slug}_r${roundNumber}`;
  const content = [
    `Hotseat Arena: ${slug}`,
    `Round: ${roundNumber}`,
    `VC Question: ${vcQuestion}`,
    `Founder Defense Claim: ${transcript}`,
  ].join("\n");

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
    signal: AbortSignal.timeout(15000),
  });

  if (!res.ok) {
    const errText = await res.text();
    return {
      ok: false,
      error: `Supermemory write failed (${res.status}): ${errText.slice(0, 180)}`,
    };
  }

  const data = (await res.json()) as { id?: string; status?: string };

  // Briefly poll so Round 2 search immediately sees Round 1 memories if user submits quickly
  if (roundNumber < 3 && data.id) {
    const deadline = Date.now() + 3500;
    while (Date.now() < deadline) {
      try {
        const pollRes = await fetch(
          `https://api.supermemory.ai/ns/${namespace}/document/${encodeURIComponent(
            data.id
          )}`,
          {
            headers: { Authorization: `Bearer ${apiKey}` },
            signal: AbortSignal.timeout(5000),
          }
        );
        if (pollRes.ok) {
          const doc = await pollRes.json();
          if (doc?.system?.status === "done" || doc?.system?.status === "failed") {
            break;
          }
        }
      } catch {
        break;
      }
      await new Promise((r) => setTimeout(r, 700));
    }
  }

  return { ok: true, docId: data.id ?? docId, status: data.status ?? "queued" };
}

export async function checkPriorClaims(
  slug: string,
  latestTranscript: string
): Promise<{ ok: boolean; hits: SupermemoryHit[]; error?: string }> {
  const apiKey = process.env.SUPERMEMORY_API_KEY;
  if (!apiKey) {
    return { ok: false, hits: [], error: "SUPERMEMORY_API_KEY not configured" };
  }

  const namespace = getNamespace(slug);
  const res = await fetch(`https://api.supermemory.ai/ns/${namespace}/search`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${apiKey}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      query: latestTranscript,
      searchMode: "hybrid",
      limit: 6,
      threshold: 0.2,
    }),
    signal: AbortSignal.timeout(15000),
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
}
