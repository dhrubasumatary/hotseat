"use node";

export interface TregReceiptItem {
  kind: "reddit" | "competitor" | "pricing";
  title: string;
  snippet: string;
  sourceUrl?: string;
  costMicroUsd: number;
  callId?: string;
}

export interface TregScoutResult {
  receipts: TregReceiptItem[];
  totalCostMicroUsd: number;
  logs: string[];
}

interface RawSearchRow {
  title?: string;
  name?: string;
  url?: string;
  link?: string;
  permalink?: string;
  snippet?: string;
  description?: string;
  selftext?: string;
  text?: string;
  subreddit?: string;
  score?: number;
  num_comments?: number;
}

async function callTregEndpoint(
  endpointId: string,
  body: Record<string, unknown>,
  slug: string,
  token: string
): Promise<{
  ok: boolean;
  status: number;
  data: any;
  costMicroUsd: number;
  callId?: string;
  servedBy?: string;
  errorText?: string;
}> {
  let res: Response;
  let rawText = "";
  try {
    res = await fetch(`https://treg.to/call/${endpointId}`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        // Rule: Always send X-Treg-Token; never Authorization: Bearer
        "X-Treg-Token": token,
        "X-Treg-Route-Max-Cost": "0.05",
        "X-Treg-Meta": `app=hotseat,arena=${slug.replace(/[^a-zA-Z0-9._:-]/g, "")}`,
      },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(9000),
    });
    rawText = await res.text();
  } catch (err) {
    return {
      ok: false,
      status: 408,
      data: null,
      costMicroUsd: 0,
      errorText: err instanceof Error ? err.message : "Treg request timed out",
    };
  }

  const costHeader = res.headers.get("x-treg-cost-micro");
  const callId = res.headers.get("x-treg-call-id") ?? undefined;
  const servedByHeader = res.headers.get("x-treg-served-by") ?? undefined;

  let data: any = null;
  try {
    data = rawText ? JSON.parse(rawText) : null;
  } catch {
    data = null;
  }

  const headerCost = costHeader ? Number(costHeader) : NaN;
  const bodyCost =
    typeof data?._treg?.charged_micro === "number"
      ? data._treg.charged_micro
      : 0;
  const costMicroUsd = Number.isFinite(headerCost) ? headerCost : bodyCost;

  if (!res.ok) {
    return {
      ok: false,
      status: res.status,
      data,
      costMicroUsd,
      callId,
      servedBy: servedByHeader ?? data?._treg?.served_by,
      errorText:
        data?.message || data?.detail || data?.error || `HTTP ${res.status}`,
    };
  }

  return {
    ok: true,
    status: res.status,
    data,
    costMicroUsd,
    callId,
    servedBy: servedByHeader ?? data?._treg?.served_by,
  };
}

function extractRows(data: any): RawSearchRow[] {
  if (!data) return [];
  const candidates = [
    data?.output?.results,
    data?.output?.posts,
    data?.output?.items,
    data?.output?.organic_results,
    data?.output?.data,
    data?.data?.results,
    data?.data?.items,
    data?.organic_results,
    data?.raw?.organic_results,
    data?.raw?.results,
    data?.raw?.posts,
    data?.raw?.data?.children?.map((c: any) => c?.data),
    data?.results,
  ];
  for (const arr of candidates) {
    if (Array.isArray(arr) && arr.length > 0) {
      return arr;
    }
  }
  return [];
}

function cleanSnippet(text: string | undefined, fallback: string): string {
  const clean = (text || "")
    .replace(/(?:\.\.\.|…)\s*Read more/gi, "")
    .replace(/\s+/g, " ")
    .trim();
  if (!clean) return fallback;
  return clean.length > 250 ? `${clean.slice(0, 247)}…` : clean;
}

export type TregTier = "tier1" | "tier2" | "all";

export interface TregTierOptions {
  tier?: TregTier;
  needCatSerp?: boolean;
  needCatReddit?: boolean;
}

export async function scoutTargetReceipts(
  hostname: string,
  slug: string,
  contextKeywords?: string,
  options: TregTierOptions | boolean = { tier: "all" }
): Promise<TregScoutResult> {
  const token = process.env.TREG_TOKEN;
  if (!token) {
    throw new Error("TREG_TOKEN environment variable is not configured.");
  }

  const resolvedOpts: TregTierOptions =
    typeof options === "boolean"
      ? { tier: options ? "all" : "tier1" }
      : options;
  const tier: TregTier = resolvedOpts.tier ?? "all";

  // Strip common subdomain prefixes so app.linear.app searches "linear", not "app"
  const strippedHost = hostname
    .toLowerCase()
    .replace(/^(?:www|app|docs|api|blog|mail)\./i, "");
  const brand = strippedHost.split(".")[0] || hostname.split(".")[0] || hostname;
  const brandNeedle = brand.toLowerCase();
  const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const hostLower = strippedHost.toLowerCase();
  const brandBoundaryRe =
    brandNeedle.length >= 2
      ? new RegExp(`(?:^|[^a-z0-9])${esc(brandNeedle)}(?:$|[^a-z0-9])`, "i")
      : null;
  const matchesTarget = (text: string) => {
    if (!text) return false;
    const low = text.toLowerCase();
    if (low.includes(hostLower) || low.includes(hostname.toLowerCase())) return true;
    return brandBoundaryRe ? brandBoundaryRe.test(text) : false;
  };
  const logs: string[] = [];
  const receipts: TregReceiptItem[] = [];
  let totalCostMicroUsd = 0;

  if (tier === "tier1" || tier === "all") {
  // Fan out 2 parallel calls: Reddit searched by brand + grouped Google competitor/review SERP
  const [redditRes, competitorRes] = await Promise.all([
    callTregEndpoint(
      "treg.reddit.search.posts",
      { q: brand, sort: "relevance" },
      slug,
      token
    ),
    callTregEndpoint(
      "treg.google.serp.organic",
      {
        q: `("${hostname}" OR "${brand}") (review OR pricing OR alternatives OR competitor)`,
        limit: 6,
      },
      slug,
      token
    ),
  ]);

  totalCostMicroUsd += redditRes.costMicroUsd + competitorRes.costMicroUsd;

  if (redditRes.ok) {
    const rawRows = extractRows(redditRes.data);

    // Strict relevance filter: word-boundary brand/hostname match on title or body (never subreddit alone)
    const relevantRows = rawRows.filter((row) => {
      const titleText = (row.title || row.name || "").trim();
      const bodyText = (
        row.selftext ||
        row.snippet ||
        row.description ||
        row.text ||
        ""
      ).trim();
      if (!matchesTarget(`${titleText} ${bodyText}`)) return false;
      // Drop empty-body posts unless title itself is substantive and names the target
      if (!bodyText) {
        return titleText.length >= 18 && matchesTarget(titleText);
      }
      return true;
    });
    const rows = relevantRows.slice(0, 4);
    logs.push(
      `Reddit lookup via ${redditRes.servedBy ?? "treg"} returned ${rows.length} relevant posts (${rawRows.length} scanned, $${(
        redditRes.costMicroUsd / 1_000_000
      ).toFixed(5)}).`
    );
    const perRowCost =
      rows.length > 0 ? Math.round(redditRes.costMicroUsd / rows.length) : 0;
    for (const row of rows) {
      const rawTitle = (row.title || row.name || "").trim();
      const rawBody = (row.selftext || row.snippet || row.description || row.text || "").trim();
      const title = cleanSnippet(rawTitle, `Reddit thread mentioning ${hostname}`);
      const snippet = rawBody
        ? cleanSnippet(
            row.subreddit ? `r/${row.subreddit} — ${rawBody}` : rawBody,
            title
          )
        : title;
      const rawUrl = row.url || row.link;
      const sourceUrl =
        rawUrl && rawUrl.startsWith("http")
          ? rawUrl
          : row.permalink
          ? `https://www.reddit.com${row.permalink}`
          : undefined;
      receipts.push({
        kind: "reddit",
        title,
        snippet,
        sourceUrl,
        costMicroUsd: perRowCost,
        callId: redditRes.callId,
      });
    }
  } else {
    logs.push(`Reddit call returned ${redditRes.status}: ${redditRes.errorText}`);
  }

  // If native Reddit search returned 0 rows, run a quick site:reddit.com Google SERP fallback
  if (receipts.filter((r) => r.kind === "reddit").length === 0) {
    const redditSerp = await callTregEndpoint(
      "treg.google.serp.organic",
      { q: `site:reddit.com "${brand}" OR "${hostname}"`, limit: 4 },
      slug,
      token
    );
    totalCostMicroUsd += redditSerp.costMicroUsd;
    if (redditSerp.ok) {
      const rows = extractRows(redditSerp.data)
        .filter((row) => {
          const titleText = (row.title || row.name || "").trim();
          const bodyText = (row.snippet || row.description || row.text || "").trim();
          if (!matchesTarget(`${titleText} ${bodyText}`)) return false;
          return Boolean(bodyText || titleText.length >= 18);
        })
        .slice(0, 3);
      logs.push(
        `Reddit SERP fallback via ${redditSerp.servedBy ?? "treg"} found ${rows.length} threads ($${(
          redditSerp.costMicroUsd / 1_000_000
        ).toFixed(5)}).`
      );
      const perRowCost =
        rows.length > 0 ? Math.round(redditSerp.costMicroUsd / rows.length) : 0;
      for (const row of rows) {
        const rawTitle = (row.title || row.name || "").trim();
        const rawBody = (row.snippet || row.description || row.text || "").trim();
        const title = cleanSnippet(rawTitle, rawBody);
        const snippet = rawBody ? cleanSnippet(rawBody, title) : title;
        receipts.push({
          kind: "reddit",
          title,
          snippet,
          sourceUrl: row.url || row.link,
          costMicroUsd: perRowCost,
          callId: redditSerp.callId,
        });
      }
    } else {
      logs.push(`Reddit SERP fallback ${redditSerp.status}: ${redditSerp.errorText}`);
    }
  }

  if (competitorRes.ok) {
    const rows = extractRows(competitorRes.data).slice(0, 5);
    logs.push(
      `Competitor & pricing SERP via ${competitorRes.servedBy ?? "treg"} returned ${rows.length} hits ($${(
        competitorRes.costMicroUsd / 1_000_000
      ).toFixed(5)}).`
    );
    const perRowCost =
      rows.length > 0 ? Math.round(competitorRes.costMicroUsd / rows.length) : 0;
    for (const row of rows) {
      const title = cleanSnippet(row.title || row.name, `${brand} market landscape`);
      const snippet = cleanSnippet(
        row.snippet || row.description || row.text,
        `Market alternative / review result for ${hostname}`
      );
      const isPricing = /pricing|cost|expensive|free tier|plan/i.test(
        `${title} ${snippet}`
      );
      receipts.push({
        kind: isPricing ? "pricing" : "competitor",
        title,
        snippet,
        sourceUrl: row.url || row.link,
        costMicroUsd: perRowCost,
        callId: competitorRes.callId,
      });
    }
  } else {
    logs.push(
      `Competitor SERP returned ${competitorRes.status}: ${competitorRes.errorText}`
    );
  }
  } // end tier1 / all

  // Tier-2 Category Fallback: runs ONLY Tier-2 calls (never re-bills Tier-1)
  const cleanKeywords = (contextKeywords || "").trim();
  const needCatSerp =
    tier === "tier2"
      ? resolvedOpts.needCatSerp ?? true
      : receipts.length < 2;
  const needCatReddit =
    tier === "tier2"
      ? resolvedOpts.needCatReddit ?? true
      : !receipts.some((r) => r.kind === "reddit");

  if ((tier === "tier2" || tier === "all") && cleanKeywords && (needCatSerp || needCatReddit)) {
    const [catSerp, catReddit] = await Promise.all([
      needCatSerp
        ? callTregEndpoint(
            "treg.google.serp.organic",
            { q: `${cleanKeywords} competitors pricing alternatives`, limit: 5 },
            slug,
            token
          )
        : Promise.resolve(null),
      needCatReddit
        ? callTregEndpoint(
            "treg.google.serp.organic",
            { q: `site:reddit.com ${cleanKeywords}`, limit: 4 },
            slug,
            token
          )
        : Promise.resolve(null),
    ]);
    if (catSerp) totalCostMicroUsd += catSerp.costMicroUsd;
    if (catReddit) totalCostMicroUsd += catReddit.costMicroUsd;

    if (catSerp?.ok) {
      const rows = extractRows(catSerp.data).slice(0, 4);
      logs.push(
        `Tier-2 category SERP (${cleanKeywords}) returned ${rows.length} hits ($${(
          catSerp.costMicroUsd / 1_000_000
        ).toFixed(5)}).`
      );
      const perRowCost =
        rows.length > 0 ? Math.round(catSerp.costMicroUsd / rows.length) : 0;
      for (const row of rows) {
        const title = cleanSnippet(row.title || row.name, `${cleanKeywords} competitor`);
        const snippet = cleanSnippet(
          row.snippet || row.description || row.text,
          `Category landscape result for ${cleanKeywords}`
        );
        const isPricing = /pricing|cost|expensive|free tier|plan/i.test(
          `${title} ${snippet}`
        );
        receipts.push({
          kind: isPricing ? "pricing" : "competitor",
          title,
          snippet,
          sourceUrl: row.url || row.link,
          costMicroUsd: perRowCost,
          callId: catSerp.callId,
        });
      }
    } else if (catSerp) {
      logs.push(`Tier-2 category SERP ${catSerp.status}: ${catSerp.errorText}`);
    }

    if (catReddit?.ok) {
      const rows = extractRows(catReddit.data)
        .filter((row) => {
          const titleText = (row.title || row.name || "").trim();
          const bodyText = (row.snippet || row.description || row.text || "").trim();
          return Boolean(bodyText || titleText.length >= 18);
        })
        .slice(0, 3);
      logs.push(
        `Tier-2 category Reddit (${cleanKeywords}) returned ${rows.length} threads ($${(
          catReddit.costMicroUsd / 1_000_000
        ).toFixed(5)}).`
      );
      const perRowCost =
        rows.length > 0 ? Math.round(catReddit.costMicroUsd / rows.length) : 0;
      for (const row of rows) {
        const rawTitle = (row.title || row.name || "").trim();
        const rawBody = (row.snippet || row.description || row.text || "").trim();
        const title = cleanSnippet(rawTitle, rawBody);
        const snippet = rawBody ? cleanSnippet(rawBody, title) : title;
        receipts.push({
          kind: "reddit",
          title,
          snippet,
          sourceUrl: row.url || row.link,
          costMicroUsd: perRowCost,
          callId: catReddit.callId,
        });
      }
    } else if (catReddit) {
      logs.push(`Tier-2 category Reddit ${catReddit.status}: ${catReddit.errorText}`);
    }
  }

  return { receipts, totalCostMicroUsd, logs };
}
