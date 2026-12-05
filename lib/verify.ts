/**
 * Quote verification. Deterministic, no model involved.
 *
 * An agent that says "the docs say X" must hand over the sentence. We look
 * for that sentence in the snapshot of the page. Found -> the claim earns a
 * "quoted"/"reported" tier. Not found -> the agent is told so and has to fix
 * the quote, drop the source, or downgrade the claim.
 */

export type QuoteStatus = "exact" | "near" | "not_found";

export interface QuoteCheck {
  status: QuoteStatus;
  /** share of the quote's 4-word shingles present on the page, 0..1 */
  score: number;
}

export function normalize(s: string): string {
  return s
    .normalize("NFKC")
    .toLowerCase()
    .replace(/[‘’‚′]/g, "'")
    .replace(/[“”„″]/g, '"')
    .replace(/[‐-―−]/g, "-")
    .replace(/…/g, "...")
    .replace(/[​-‍﻿]/g, "")
    .replace(/\[([^\]]+)\]\([^)]*\)/g, "$1") // markdown links -> their text
    .replace(/[*_`#>|\\]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function words(s: string): string[] {
  return normalize(s)
    .replace(/[^a-z0-9$%'.-]+/g, " ")
    .split(" ")
    .map((w) => w.replace(/^[.'-]+|[.'-]+$/g, ""))
    .filter(Boolean);
}

function shingles(ws: string[], n: number): string[] {
  const out: string[] = [];
  for (let i = 0; i + n <= ws.length; i++) out.push(ws.slice(i, i + n).join(" "));
  return out;
}

export const MIN_QUOTE_CHARS = 20;

export function checkQuote(quote: string, pageText: string): QuoteCheck {
  const q = normalize(quote);
  if (q.length < MIN_QUOTE_CHARS) return { status: "not_found", score: 0 };
  const page = normalize(pageText);
  if (page.includes(q)) return { status: "exact", score: 1 };

  // Agents sometimes join two sentences with an ellipsis. Accept if every part is present verbatim.
  const parts = q.split(/\s*\.\.\.\s*/).filter((p) => p.length >= 12);
  if (parts.length > 1 && parts.every((p) => page.includes(p))) return { status: "exact", score: 1 };

  const qw = words(quote);
  if (qw.length < 5) return { status: "not_found", score: 0 };
  const n = 4;
  const pageSet = new Set(shingles(words(pageText), n));
  const qs = shingles(qw, n);
  const hit = qs.filter((s) => pageSet.has(s)).length;
  const score = qs.length ? hit / qs.length : 0;
  // 0.8: tolerates a dropped footnote marker or a line-break hyphen, not a paraphrase.
  return { status: score >= 0.8 ? "near" : "not_found", score: Math.round(score * 100) / 100 };
}

const SHARED_HOSTS = [
  "reddit.com",
  "stackoverflow.com",
  "stackexchange.com",
  "news.ycombinator.com",
  "github.com",
  "github.io",
  "medium.com",
  "dev.to",
  "x.com",
  "twitter.com",
  "quora.com",
  "hashnode.dev",
  "substack.com",
  "youtube.com",
  "indiehackers.com",
  "wordpress.com",
  "blogspot.com",
  "notion.site",
];

const onDomain = (host: string, domain: string) => host === domain || host.endsWith("." + domain);

export function hostOf(raw: string): string {
  try {
    return new URL(raw.includes("://") ? raw : `https://${raw}`).hostname.toLowerCase().replace(/^www\./, "");
  } catch {
    return "";
  }
}

/** "login.xero.com" -> "xero.com". Good enough for the handful of two-part public suffixes we meet. */
export function registrable(host: string): string {
  const parts = host.split(".").filter(Boolean);
  if (parts.length <= 2) return parts.join(".");
  const twoPart = parts[parts.length - 1].length === 2 && ["co", "com", "org", "net", "gov", "ac"].includes(parts[parts.length - 2]);
  return parts.slice(twoPart ? -3 : -2).join(".");
}

/**
 * The provider's own domains, for deciding which sources count as official.
 * Built from the planner's list and the auth hosts we probed. When the
 * provider is itself a platform anyone can publish on (GitHub, Reddit, X),
 * its domain is listed here but only its documentation hosts count as
 * official; see sourceTypeForUrl.
 */
export function officialDomains(declared: string[], authHosts: string[]): string[] {
  const out = new Set<string>();
  for (const raw of [...declared.slice(0, 8), ...authHosts]) {
    const host = hostOf(raw.trim());
    if (!host || !host.includes(".")) continue;
    out.add(registrable(host));
  }
  return [...out];
}

/**
 * Who is speaking on this page? Decided by the URL, never by the model:
 * "official" needs the provider's own domain (or Composio's docs for the
 * toolkit). A model calling a vendor blog official does not make it so.
 */
export function sourceTypeForUrl(
  url: string,
  declared: "official" | "community" | "third_party",
  official: string[],
): "official" | "community" | "third_party" {
  const host = hostOf(url);
  if (!host) return declared === "official" ? "third_party" : declared;
  const shared = SHARED_HOSTS.find((s) => onDomain(host, s));
  if (shared) {
    // On a platform anyone can publish on, only the platform's own documentation hosts speak for it,
    // and only when the platform is the provider being investigated. github.com/<anyone>/issues never does.
    const providerIsPlatform = official.some((d) => d === shared);
    const docsHost = /^(docs|developer|developers|dev|help|support|learn)\./.test(host);
    return providerIsPlatform && docsHost ? "official" : "community";
  }
  // Provider-run forums are still users talking, not policy.
  if (/^(community|forum|forums|discuss|devforum|answers)\./.test(host) || /\/(community|forum)[^/]*\//.test(url)) return "community";
  if (official.some((d) => onDomain(host, d)) || onDomain(host, "composio.dev")) return "official";
  return declared === "community" ? "community" : "third_party";
}
