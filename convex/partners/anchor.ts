"use node";

export interface SitePreviewData {
  title: string;
  description?: string;
  ogImage?: string;
  faviconUrl?: string;
  subheadlines: string[];
  latencyMs?: number;
  anchorStatus?: string;
}

export interface AnchorScoutResult {
  sessionId?: string;
  liveViewUrl?: string;
  pageHeadline: string;
  pageSummary: string;
  sitePreview: SitePreviewData;
  logs: string[];
}

function decodeHtmlEntities(input: string): string {
  return input
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&#x27;/g, "'")
    .replace(/&nbsp;/g, " ");
}

function resolveAbsoluteUrl(
  candidate: string | undefined,
  baseUrl: string
): string | undefined {
  if (!candidate) return undefined;
  const trimmed = candidate.trim();
  if (!trimmed || trimmed.startsWith("data:")) return undefined;
  try {
    const resolved = new URL(trimmed, baseUrl);
    if (resolved.protocol === "http:" || resolved.protocol === "https:") {
      return resolved.toString();
    }
  } catch {
    return undefined;
  }
  return undefined;
}

function extractMetaContent(html: string, attrName: string, attrVal: string): string {
  const escaped = attrVal.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const r1 = new RegExp(
    `<meta[^>]+${attrName}=["']${escaped}["'][^>]+content=["']([\\s\\S]*?)["']`,
    "i"
  );
  const r2 = new RegExp(
    `<meta[^>]+content=["']([\\s\\S]*?)["'][^>]+${attrName}=["']${escaped}["']`,
    "i"
  );
  const m = html.match(r1) || html.match(r2);
  return m ? decodeHtmlEntities(m[1].replace(/\s+/g, " ").trim()) : "";
}

function extractPageSignals(
  html: string,
  baseUrl: string,
  hostname: string,
  latencyMs: number,
  anchorStatus: string
): {
  headline: string;
  summary: string;
  sitePreview: SitePreviewData;
} {
  const stripTags = (s: string) =>
    decodeHtmlEntities(s.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim());

  const titleMatch = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
  const h1Match = html.match(/<h1[^>]*>([\s\S]*?)<\/h1>/i);

  const title = titleMatch ? stripTags(titleMatch[1]) : hostname;
  const h1 = h1Match ? stripTags(h1Match[1]) : "";
  const metaDesc =
    extractMetaContent(html, "name", "description") ||
    extractMetaContent(html, "property", "og:description");

  const rawOgImage =
    extractMetaContent(html, "property", "og:image") ||
    extractMetaContent(html, "name", "twitter:image");
  const ogImage = resolveAbsoluteUrl(rawOgImage, baseUrl);

  const iconMatch =
    html.match(/<link[^>]+rel=["'][^"']*icon[^"']*["'][^>]+href=["']([^"']+)["']/i) ||
    html.match(/<link[^>]+href=["']([^"']+)["'][^>]+rel=["'][^"']*icon[^"']*["']/i);
  const faviconUrl =
    resolveAbsoluteUrl(iconMatch?.[1], baseUrl) ||
    `https://www.google.com/s2/favicons?domain=${encodeURIComponent(hostname)}&sz=64`;

  // Extract up to 4 clean subheadlines (H2 / H3) for visual site dossier
  const subheadlines: string[] = [];
  const headingMatches = html.matchAll(/<h[23][^>]*>([\s\S]*?)<\/h[23]>/gi);
  for (const m of headingMatches) {
    const clean = stripTags(m[1]);
    if (
      clean.length >= 10 &&
      clean.length <= 120 &&
      clean !== h1 &&
      clean !== title &&
      !subheadlines.includes(clean)
    ) {
      subheadlines.push(clean);
      if (subheadlines.length >= 4) break;
    }
  }

  const headline = (h1 || title || hostname).slice(0, 180);

  const cleanedBody = decodeHtmlEntities(
    html
      .replace(/<script[\s\S]*?<\/script>/gi, " ")
      .replace(/<style[\s\S]*?<\/style>/gi, " ")
      .replace(/<noscript[\s\S]*?<\/noscript>/gi, " ")
      .replace(/<svg[\s\S]*?<\/svg>/gi, " ")
      .replace(/<[^>]+>/g, " ")
      .replace(/\s+/g, " ")
      .trim()
  );

  const parts = [
    title ? `Title: ${title}` : "",
    h1 && h1 !== title ? `H1: ${h1}` : "",
    metaDesc ? `Meta: ${metaDesc}` : "",
    subheadlines.length ? `Subheads: ${subheadlines.join(" | ")}` : "",
    cleanedBody ? `Page Copy: ${cleanedBody.slice(0, 2200)}` : "",
  ].filter(Boolean);

  return {
    headline,
    summary: parts.join("\n").slice(0, 2800) || `Live website at ${hostname}`,
    sitePreview: {
      title: (title || hostname).slice(0, 140),
      description: metaDesc ? metaDesc.slice(0, 240) : undefined,
      ogImage,
      faviconUrl,
      subheadlines,
      latencyMs,
      anchorStatus,
    },
  };
}

export async function createAnchorSession(url: string, apiKey: string): Promise<{
  sessionId?: string;
  liveViewUrl?: string;
  anchorStatus: string;
  note: string;
}> {
  // Rule 3: proxy active + captcha_solver active + headless false + recording false
  const fullConfig = {
    session: {
      initial_url: url,
      recording: { active: false },
      proxy: { active: true, type: "anchor_proxy", country_code: "us" },
      timeout: { max_duration: 10, idle_timeout: 5 },
    },
    browser: {
      headless: { active: false },
      captcha_solver: { active: true },
      adblock: { active: false },
      popup_blocker: { active: false },
    },
  };

  let res = await fetch("https://api.anchorbrowser.io/v1/sessions", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "anchor-api-key": apiKey,
    },
    body: JSON.stringify(fullConfig),
    signal: AbortSignal.timeout(20000),
  });

  // On Free / Starter plans without proxy/captcha add-on, retry headful base session
  if (res.status === 400 || res.status === 402 || res.status === 403) {
    await res.text();
    res = await fetch("https://api.anchorbrowser.io/v1/sessions", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "anchor-api-key": apiKey,
      },
      body: JSON.stringify({
        session: {
          initial_url: url,
          recording: { active: false },
          timeout: { max_duration: 10, idle_timeout: 5 },
        },
        browser: {
          headless: { active: false },
        },
      }),
      signal: AbortSignal.timeout(20000),
    });

    if (res.status === 402) {
      return {
        anchorStatus: "credits_required",
        note: "Anchor live stream unavailable (project credits exhausted); site dossier active.",
      };
    }

    if (!res.ok) {
      return {
        anchorStatus: "unavailable",
        note: `Anchor live stream unavailable (HTTP ${res.status}); site dossier active.`,
      };
    }
  }

  if (!res.ok) {
    return {
      anchorStatus: "unavailable",
      note: `Anchor live stream unavailable (HTTP ${res.status}); site dossier active.`,
    };
  }

  const json = await res.json();
  const data = json?.data ?? json;
  return {
    sessionId: data?.id,
    liveViewUrl: data?.live_view_url,
    anchorStatus: "live_stream",
    note: `Anchor headful browser session ${data?.id ?? "active"} opened for ${url}.`,
  };
}

async function fetchRenderedHtml(
  url: string,
  apiKey?: string
): Promise<{ html: string; via: string; latencyMs: number }> {
  // Fast path: direct HTTP fetch (5s timeout) so Round 1 launches in ~3-5s
  const directStart = Date.now();
  try {
    const res = await fetch(url, {
      headers: {
        "User-Agent":
          "Mozilla/5.0 (compatible; HotseatBot/2.0; +https://hotseat-tan.vercel.app)",
        Accept: "text/html,application/xhtml+xml",
      },
      signal: AbortSignal.timeout(5000),
    });
    if (res.ok) {
      const html = await res.text();
      const hasUsefulBody =
        html.length > 200 && /<title[^>]*>[\s\S]*?<\/title>/i.test(html);
      if (hasUsefulBody) {
        return {
          html,
          via: "fast HTTP fetch",
          latencyMs: Date.now() - directStart,
        };
      }
    }
  } catch {
    // Fall back to Anchor Web Unlocker
  }

  if (!apiKey) {
    return { html: "", via: "none", latencyMs: Date.now() - directStart };
  }

  const unlockerStart = Date.now();
  try {
    const res = await fetch("https://api.anchorbrowser.io/v1/tools/fetch/webpage", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "anchor-api-key": apiKey,
      },
      body: JSON.stringify({
        url,
        options: { return_partial_on_timeout: true },
      }),
      signal: AbortSignal.timeout(12000),
    });
    if (res.ok) {
      const ct = (res.headers.get("content-type") ?? "").toLowerCase();
      let html = "";
      if (ct.includes("application/json")) {
        try {
          const parsed = (await res.json()) as {
            html?: string;
            content?: string;
            data?: { html?: string; content?: string };
          };
          html =
            parsed?.data?.html ||
            parsed?.data?.content ||
            parsed?.html ||
            parsed?.content ||
            "";
        } catch {
          html = "";
        }
      } else {
        html = await res.text();
      }
      if (html && html.length > 80) {
        return {
          html,
          via: "Anchor Web Unlocker",
          latencyMs: Date.now() - unlockerStart,
        };
      }
    }
  } catch {
    // Fallback below
  }

  return { html: "", via: "none", latencyMs: Date.now() - directStart };
}

export function buildContextKeywords(
  hostname: string,
  sitePreview: SitePreviewData
): string {
  const stop = new Set([
    "the", "and", "for", "with", "that", "this", "from", "your", "you", "are",
    "our", "was", "has", "have", "all", "can", "who", "free", "start", "more",
    "home", "welcome", "app", "web", "new", "best", "get", "now", "use", "into",
    "about", "chat", "talk", "talks", "build", "make", "helps", "help",
  ]);
  const raw = [
    sitePreview.title,
    sitePreview.description ?? "",
    ...sitePreview.subheadlines.slice(0, 2),
  ].join(" ");
  const brand = hostname.split(".")[0].toLowerCase();
  const words = raw
    .replace(/[^\p{L}\p{N}\s-]/gu, " ")
    .split(/\s+/)
    .map((w) => w.trim().toLowerCase())
    .filter((w) => w.length >= 3 && w.length <= 24 && !stop.has(w) && w !== brand && /^[a-z0-9-]+$/i.test(w));
  const unique: string[] = [];
  for (const w of words) {
    if (!unique.includes(w)) {
      unique.push(w);
      if (unique.length >= 4) break;
    }
  }
  return unique.join(" ");
}

export async function scrapeTargetPage(
  url: string,
  hostname: string
): Promise<{
  pageHeadline: string;
  pageSummary: string;
  sitePreview: SitePreviewData;
  contextKeywords: string;
  logs: string[];
}> {
  const apiKey = process.env.ANCHORBROWSER_API_KEY;
  const pageResult = await fetchRenderedHtml(url, apiKey);

  const signals = pageResult.html
    ? extractPageSignals(
        pageResult.html,
        url,
        hostname,
        pageResult.latencyMs,
        apiKey ? "scouting" : "dossier_only"
      )
    : {
        headline: hostname,
        summary: `Target website: ${url}`,
        sitePreview: {
          title: hostname,
          faviconUrl: `https://www.google.com/s2/favicons?domain=${encodeURIComponent(
            hostname
          )}&sz=64`,
          subheadlines: [],
          latencyMs: pageResult.latencyMs,
          anchorStatus: apiKey ? "scouting" : "dossier_only",
        },
      };

  const contextKeywords = buildContextKeywords(hostname, signals.sitePreview);
  const logs = [
    pageResult.via !== "none"
      ? `Extracted site claims via ${pageResult.via} (${pageResult.latencyMs}ms): "${signals.headline}".`
      : `Could not extract HTML body directly for ${hostname}.`,
  ];

  return {
    pageHeadline: signals.headline,
    pageSummary: signals.summary,
    sitePreview: signals.sitePreview,
    contextKeywords,
    logs,
  };
}

export async function openAnchorSessionAndScrape(
  url: string,
  hostname: string
): Promise<AnchorScoutResult> {
  const apiKey = process.env.ANCHORBROWSER_API_KEY;
  if (!apiKey) {
    throw new Error("ANCHORBROWSER_API_KEY environment variable is not configured.");
  }

  const [sessionResult, scraped] = await Promise.all([
    createAnchorSession(url, apiKey),
    scrapeTargetPage(url, hostname),
  ]);

  return {
    sessionId: sessionResult.sessionId,
    liveViewUrl: sessionResult.liveViewUrl,
    pageHeadline: scraped.pageHeadline,
    pageSummary: scraped.pageSummary,
    sitePreview: {
      ...scraped.sitePreview,
      anchorStatus: sessionResult.anchorStatus,
    },
    logs: [sessionResult.note, ...scraped.logs],
  };
}

export async function deleteAnchorSession(sessionId: string): Promise<boolean> {
  const apiKey = process.env.ANCHORBROWSER_API_KEY;
  if (!apiKey || !sessionId) return false;
  try {
    const res = await fetch(
      `https://api.anchorbrowser.io/v1/sessions/${encodeURIComponent(sessionId)}`,
      {
      method: "DELETE",
      headers: {
        "anchor-api-key": apiKey,
      },
      signal: AbortSignal.timeout(10000),
    });
    return res.ok || res.status === 404;
  } catch {
    return false;
  }
}
