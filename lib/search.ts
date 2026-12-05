/**
 * Web search, run by our code rather than by the model.
 *
 *   TAVILY_API_KEY set  -> Tavily: general web search (free tier, no card).
 *   otherwise           -> keyless mode: the public Hacker News and Stack
 *                          Overflow search APIs. Enough to find developer
 *                          field reports; official docs then come from the
 *                          URLs the planner proposes and the links
 *                          investigators ask to follow.
 *
 * A search hit is only a lead. Nothing in a hit can be quoted; a page has
 * to be read through lib/web.ts before a claim can cite it.
 */

export interface SearchHit {
  title: string;
  url: string;
  snippet: string;
}

export interface SearchResult {
  query: string;
  hits: SearchHit[];
  backend: SearchBackend;
  error: string | null;
}

export type SearchBackend = "tavily" | "keyless";

export function searchBackend(): SearchBackend {
  return process.env.TAVILY_API_KEY?.trim() ? "tavily" : "keyless";
}

async function timed(url: string, init: RequestInit, ms: number): Promise<Response> {
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), ms);
  try {
    return await fetch(url, { ...init, signal: ctl.signal });
  } finally {
    clearTimeout(timer);
  }
}

async function tavily(query: string, n: number, domains: string[]): Promise<SearchHit[]> {
  const res = await timed(
    "https://api.tavily.com/search",
    {
      method: "POST",
      headers: { "content-type": "application/json", authorization: `Bearer ${process.env.TAVILY_API_KEY}` },
      body: JSON.stringify({ query, max_results: n, search_depth: "basic", ...(domains.length ? { include_domains: domains } : {}) }),
    },
    15_000,
  );
  if (!res.ok) throw new Error(`Tavily HTTP ${res.status}`);
  const data = (await res.json()) as { results?: { title?: string; url?: string; content?: string }[] };
  return (data.results ?? [])
    .filter((r) => r.url)
    .map((r) => ({ title: r.title ?? "", url: r.url as string, snippet: (r.content ?? "").slice(0, 300) }));
}

const strip = (html: string) =>
  html
    .replace(/<[^>]+>/g, " ")
    .replace(/&#x27;|&#39;/g, "'")
    .replace(/&quot;/g, '"')
    .replace(/&amp;/g, "&")
    .replace(/&gt;/g, ">")
    .replace(/&lt;/g, "<")
    .replace(/\s+/g, " ")
    .trim();

async function hackerNews(query: string, n: number): Promise<SearchHit[]> {
  const url = `https://hn.algolia.com/api/v1/search?query=${encodeURIComponent(query)}&optionalWords=${encodeURIComponent(query)}&tags=(story,comment)&hitsPerPage=${n}`;
  const res = await timed(url, {}, 10_000);
  if (!res.ok) return [];
  const data = (await res.json()) as {
    hits?: { objectID: string; title?: string | null; story_title?: string | null; story_id?: number | null; comment_text?: string | null }[];
  };
  return (data.hits ?? []).map((h) => ({
    title: `Hacker News: ${h.title ?? h.story_title ?? "discussion"}`,
    url: `https://news.ycombinator.com/item?id=${h.story_id ?? h.objectID}`,
    snippet: strip(h.comment_text ?? "").slice(0, 300),
  }));
}

async function stackOverflow(query: string, n: number): Promise<SearchHit[]> {
  const url = `https://api.stackexchange.com/2.3/search/advanced?order=desc&sort=relevance&site=stackoverflow&pagesize=${n}&q=${encodeURIComponent(query)}`;
  const res = await timed(url, {}, 10_000);
  if (!res.ok) return [];
  const data = (await res.json()) as { items?: { title?: string; link?: string }[] };
  return (data.items ?? []).filter((i) => i.link).map((i) => ({ title: `Stack Overflow: ${strip(i.title ?? "")}`, url: i.link as string, snippet: "" }));
}

/** These APIs match words rather than meaning, so a long natural-language query returns nothing. */
function keywords(query: string): string {
  const stop = new Set(["how", "long", "does", "did", "take", "took", "what", "the", "for", "and", "with", "from", "that", "this", "site", "reddit", "forum", "experience", "developer", "developers", "com", "are", "was", "can", "you", "your", "get", "getting"]);
  return query
    .toLowerCase()
    .replace(/site:\S+/g, " ")
    .split(/[^a-z0-9.]+/)
    .filter((w) => w.length > 2 && !stop.has(w))
    .slice(0, 5)
    .join(" ");
}

/**
 * `domains` restricts the search to those sites (the provider's own docs).
 * Only Tavily can do that; if the restricted search finds nothing, it is
 * retried on the open web.
 */
export async function webSearch(query: string, n = 6, domains: string[] = []): Promise<SearchResult> {
  const backend = searchBackend();
  try {
    let hits: SearchHit[];
    if (backend === "tavily") {
      hits = await tavily(query, n, domains);
      if (hits.length === 0 && domains.length) hits = await tavily(query, n, []);
    } else {
      const q = keywords(query);
      const [hn, so] = await Promise.all([hackerNews(q, 4).catch(() => []), stackOverflow(q, 3).catch(() => [])]);
      hits = [...so, ...hn];
    }
    const seen = new Set<string>();
    return {
      query,
      backend,
      error: null,
      hits: hits.filter((h) => {
        const k = h.url.replace(/#.*$/, "").replace(/\/$/, "");
        return seen.has(k) ? false : (seen.add(k), true);
      }),
    };
  } catch (e) {
    return { query, hits: [], backend, error: e instanceof Error ? e.message : "search failed" };
  }
}
