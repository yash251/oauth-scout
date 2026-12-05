import { lookup } from "node:dns/promises";
import net from "node:net";

/**
 * Page reader. Every page an agent reads goes through here and is kept as
 * a snapshot, so quotes are later checked against the exact text the agent
 * saw rather than against whatever the model remembers.
 */

export interface PageSnapshot {
  url: string;
  final_url: string;
  ok: boolean;
  status: number | null;
  title: string;
  text: string;
  via: "direct" | "reader" | "none";
  fetched_at: string;
  error: string | null;
}

const UA =
  "Mozilla/5.0 (compatible; OAuthScout/0.1; +research bot that reads public developer docs)";

function isPrivateAddress(ip: string): boolean {
  if (net.isIPv4(ip)) {
    const [a, b] = ip.split(".").map(Number);
    return (
      a === 10 ||
      a === 127 ||
      a === 0 ||
      (a === 169 && b === 254) ||
      (a === 172 && b >= 16 && b <= 31) ||
      (a === 192 && b === 168) ||
      (a === 100 && b >= 64 && b <= 127) ||
      a >= 224
    );
  }
  const v = ip.toLowerCase();
  return v === "::1" || v === "::" || v.startsWith("fc") || v.startsWith("fd") || v.startsWith("fe80") || v.startsWith("::ffff:");
}

/** Reject anything that is not a public http(s) URL. The app and the model both supply URLs. */
export async function assertPublicUrl(raw: string): Promise<URL> {
  let u: URL;
  try {
    u = new URL(raw);
  } catch {
    throw new Error("not a valid URL");
  }
  if (u.protocol !== "https:" && u.protocol !== "http:") throw new Error("only http(s) URLs are allowed");
  const host = u.hostname.replace(/^\[|\]$/g, "");
  if (host === "localhost" || host.endsWith(".local") || host.endsWith(".internal")) {
    throw new Error("private host");
  }
  if (net.isIP(host)) {
    if (isPrivateAddress(host)) throw new Error("private address");
    return u;
  }
  try {
    const addrs = await lookup(host, { all: true });
    if (addrs.length === 0 || addrs.some((a) => isPrivateAddress(a.address))) throw new Error("private address");
  } catch (e) {
    throw new Error(e instanceof Error && e.message === "private address" ? e.message : "host does not resolve");
  }
  return u;
}

const ENTITIES: Record<string, string> = {
  amp: "&",
  lt: "<",
  gt: ">",
  quot: '"',
  apos: "'",
  nbsp: " ",
  mdash: "—",
  ndash: "–",
  hellip: "…",
  rsquo: "’",
  lsquo: "‘",
  rdquo: "”",
  ldquo: "“",
  copy: "©",
  rarr: "→",
};

function decodeEntities(s: string): string {
  return s
    .replace(/&#x([0-9a-f]+);/gi, (_, h) => safeCodePoint(parseInt(h, 16)))
    .replace(/&#(\d+);/g, (_, d) => safeCodePoint(parseInt(d, 10)))
    .replace(/&([a-z]+);/gi, (m, n) => ENTITIES[n.toLowerCase()] ?? m);
}

function safeCodePoint(n: number): string {
  try {
    return String.fromCodePoint(n);
  } catch {
    return "";
  }
}

export function htmlToText(html: string): { title: string; text: string } {
  const titleMatch = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
  const title = titleMatch ? decodeEntities(titleMatch[1]).replace(/\s+/g, " ").trim() : "";
  let s = html
    .replace(/<!--[\s\S]*?-->/g, " ")
    .replace(/<(script|style|noscript|svg|template|iframe)[\s\S]*?<\/\1>/gi, " ")
    .replace(/<head[\s\S]*?<\/head>/i, " ");
  s = s
    .replace(/<li[^>]*>/gi, "\n- ")
    .replace(/<h([1-6])[^>]*>/gi, "\n\n# ")
    .replace(/<\/(p|div|section|article|h[1-6]|li|tr|table|ul|ol|blockquote|pre|header|footer|main|dd|dt)>/gi, "\n")
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<\/(td|th)>/gi, " | ")
    .replace(/<[^>]+>/g, " ");
  s = decodeEntities(s)
    .replace(/[ \t\f\v ]+/g, " ")
    .replace(/ *\n */g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
  return { title, text: s };
}

async function fetchWithTimeout(url: string, init: RequestInit, ms: number): Promise<Response> {
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), ms);
  try {
    return await fetch(url, { ...init, signal: ctl.signal, redirect: "follow" });
  } finally {
    clearTimeout(timer);
  }
}

const MAX_BYTES = 1_500_000;

async function readDirect(u: URL): Promise<PageSnapshot> {
  const fetched_at = new Date().toISOString();
  const res = await fetchWithTimeout(
    u.toString(),
    { headers: { "user-agent": UA, accept: "text/html,application/json,text/plain,text/markdown;q=0.9,*/*;q=0.5" } },
    9000,
  );
  const ctype = res.headers.get("content-type") ?? "";
  const body = (await res.text()).slice(0, MAX_BYTES);
  let title = "";
  let text = body;
  if (ctype.includes("html") || /^\s*<(!doctype|html)/i.test(body)) {
    const parsed = htmlToText(body);
    title = parsed.title;
    text = parsed.text;
  }
  return {
    url: u.toString(),
    final_url: res.url || u.toString(),
    ok: res.ok,
    status: res.status,
    title,
    text,
    via: "direct",
    fetched_at,
    error: res.ok ? null : `HTTP ${res.status}`,
  };
}

/** Many developer portals are client-rendered. A public reader service renders them to text. */
async function readViaReader(u: URL): Promise<PageSnapshot> {
  const fetched_at = new Date().toISOString();
  const res = await fetchWithTimeout(
    `https://r.jina.ai/${u.toString()}`,
    { headers: { "user-agent": UA, accept: "text/plain", "x-return-format": "markdown" } },
    16000,
  );
  const body = (await res.text()).slice(0, MAX_BYTES);
  const title = body.match(/^Title:\s*(.+)$/m)?.[1]?.trim() ?? "";
  const text = body.replace(/^Title:.*\n/m, "").replace(/^URL Source:.*\n/m, "").replace(/^Markdown Content:\s*\n/m, "");
  return {
    url: u.toString(),
    final_url: u.toString(),
    ok: res.ok && text.trim().length > 200,
    status: res.status,
    title,
    text,
    via: "reader",
    fetched_at,
    error: res.ok ? null : `reader HTTP ${res.status}`,
  };
}

export class PageCache {
  private pages = new Map<string, Promise<PageSnapshot>>();

  static key(url: string): string {
    try {
      const u = new URL(url);
      u.hash = "";
      return u.toString().replace(/\/$/, "");
    } catch {
      return url;
    }
  }

  has(url: string): boolean {
    return this.pages.has(PageCache.key(url));
  }

  get size(): number {
    return this.pages.size;
  }

  read(url: string): Promise<PageSnapshot> {
    const key = PageCache.key(url);
    const hit = this.pages.get(key);
    if (hit) return hit;
    const p = this.fetch(url);
    this.pages.set(key, p);
    return p;
  }

  private async fetch(url: string): Promise<PageSnapshot> {
    const fetched_at = new Date().toISOString();
    let u: URL;
    try {
      u = await assertPublicUrl(url);
    } catch (e) {
      return fail(url, fetched_at, e);
    }
    let direct: PageSnapshot | null = null;
    try {
      direct = await readDirect(u);
    } catch (e) {
      direct = fail(url, fetched_at, e);
    }
    const thin = !direct.ok || direct.text.length < 700 || looksLikeJsShell(direct.text);
    if (!thin) return direct;
    try {
      const viaReader = await readViaReader(u);
      if (viaReader.ok && viaReader.text.length > direct.text.length) return viaReader;
    } catch {
      /* fall through to the direct result */
    }
    return direct;
  }
}

function looksLikeJsShell(text: string): boolean {
  const t = text.toLowerCase();
  return (
    t.length < 2500 &&
    (t.includes("enable javascript") || t.includes("javascript is required") || t.includes("you need to enable javascript"))
  );
}

function fail(url: string, fetched_at: string, e: unknown): PageSnapshot {
  const msg = e instanceof Error ? (e.name === "AbortError" ? "timed out" : e.message) : String(e);
  return { url, final_url: url, ok: false, status: null, title: "", text: "", via: "none", fetched_at, error: msg };
}

/**
 * Cut a long page down to what the agent asked about. Keeps the opening
 * (for orientation) plus the paragraphs that mention the focus terms.
 */
export function excerpt(text: string, focus: string, budget = 9000): string {
  if (text.length <= budget) return text;
  const terms = focus
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((w) => w.length > 2);
  // Some pages arrive as one enormous paragraph. Break those down so a single block can never swallow the budget.
  const paras = text
    .split(/\n{2,}|\n(?=# )/)
    .flatMap((p) => (p.length > 1500 ? p.split(/\n/) : [p]))
    .flatMap((p) => (p.length > 1500 ? (p.match(/[\s\S]{1,900}(?:[.!?](?=\s)|$)|[\s\S]{1,900}/g) ?? [p]) : [p]))
    .filter((p) => p.trim().length > 0);
  const head: string[] = [];
  let used = 0;
  let i = 0;
  while (i < paras.length && used < 1400) {
    head.push(paras[i]);
    used += paras[i].length + 2;
    i++;
  }
  const rest = paras.slice(i).map((p, idx) => {
    const low = p.toLowerCase();
    let score = 0;
    for (const t of terms) if (low.includes(t)) score += 1 + Math.min(3, low.split(t).length - 2) * 0.3;
    if (/\b(day|week|month|hour|approval|review|verif|limit|\$|fee|require)/.test(low)) score += 0.4;
    return { p, idx, score };
  });
  const picked = new Set<number>();
  for (const r of [...rest].sort((a, b) => b.score - a.score)) {
    if (used + r.p.length > budget) continue;
    if (r.score <= 0 && picked.size > 0) break;
    picked.add(r.idx);
    used += r.p.length + 2;
  }
  const body: string[] = [];
  let last = -1;
  for (const r of rest) {
    if (!picked.has(r.idx)) continue;
    if (r.idx !== last + 1) body.push("[…]");
    body.push(r.p);
    last = r.idx;
  }
  const note = `[… page is ${text.length} characters; shown: the opening and the parts most relevant to this brief]`;
  return `${[...head, ...body].join("\n\n").slice(0, budget + 600)}\n\n${note}`;
}
