import { z } from "zod";

/* ------------------------------------------------------------------ *
 * Evidence model
 *
 * A Finding is one atomic claim about a provider. The model writes the
 * text; CODE assigns the tier. That split is the whole point: a claim
 * can only be called "quoted" if the quote was found on the page we
 * fetched, and only "probed" if our own HTTP request produced it.
 * ------------------------------------------------------------------ */

export type Tier = "probed" | "quoted" | "reported" | "cited" | "inferred";

export const TIER_ORDER: Tier[] = ["probed", "quoted", "reported", "cited", "inferred"];

export const TIER_META: Record<Tier, { label: string; short: string; meaning: string }> = {
  probed: {
    label: "Tested",
    short: "TESTED",
    meaning: "Our code made the request and recorded the response. No model wrote this.",
  },
  quoted: {
    label: "Documented",
    short: "DOC",
    meaning: "Official source. The quoted sentence was found on the live page when we fetched it.",
  },
  reported: {
    label: "Reported",
    short: "REPORT",
    meaning: "Community or third-party source, quote found on the page. Real experience, not policy.",
  },
  cited: {
    label: "Unverified",
    short: "UNVERIFIED",
    meaning: "A source was named but we could not match the quote on the page. Treat as a lead.",
  },
  inferred: {
    label: "Inferred",
    short: "INFERRED",
    meaning: "The agent's own reasoning. No source. Check before you rely on it.",
  },
};

export const FindingKind = z.enum([
  "setup",
  "requirement",
  "limit",
  "timeline",
  "cost",
  "gotcha",
  "automation",
  "endpoint",
]);
export type FindingKind = z.infer<typeof FindingKind>;

export type Lane = "setup" | "approval" | "field" | "skeptic" | "system";

export interface FindingSource {
  url: string;
  title: string;
  quote: string;
  type: "official" | "community" | "third_party";
}

export interface SecondCheck {
  verdict: "confirmed" | "disputed" | "unconfirmed";
  note: string;
  url: string | null;
  quote: string | null;
  quote_ok: boolean;
}

export interface Finding {
  id: string;
  by: Lane;
  text: string;
  kind: FindingKind;
  source: FindingSource | null;
  probe_id: string | null;
  tier: Tier;
  check: {
    status: "exact" | "near" | "not_found" | "unreadable" | "no_quote" | "no_source" | "probe";
    score: number | null;
    checked_at: string;
  };
  second: SecondCheck | null;
}

export interface Probe {
  id: string;
  kind: "discovery" | "registration" | "endpoint";
  target: string;
  method: "GET" | "POST";
  at: string;
  status: number | null;
  ok: boolean;
  summary: string;
  facts: Record<string, string>;
  raw: string;
}

/* ------------------------------------------------------------------ *
 * Guide draft: what the editor model returns. No nullable fields so
 * the structured-output schema stays simple; empty string / zero
 * range means "not applicable" and is normalised in code.
 * ------------------------------------------------------------------ */

const Range = z.object({ min: z.number(), max: z.number() });

export const Archetype = z.enum([
  "instant",
  "user_cap",
  "scope_review",
  "listing_review",
  "partner_gate",
  "per_tenant",
  "unknown",
]);
export type Archetype = z.infer<typeof Archetype>;

export const ARCHETYPE_META: Record<Archetype, { label: string; blurb: string }> = {
  instant: { label: "Open door", blurb: "Self-serve. Credentials in minutes, no review." },
  user_cap: { label: "Capped until reviewed", blurb: "Works today for a few users. Review lifts the cap." },
  scope_review: { label: "Scope-gated review", blurb: "What you ask for decides how long you wait." },
  listing_review: { label: "Listing review", blurb: "Other accounts can't install until the provider approves the app." },
  partner_gate: { label: "Partner gate", blurb: "You apply, pay or partner before you get credentials at all." },
  per_tenant: { label: "Per-customer app", blurb: "Each customer's admin creates the app in their own instance." },
  unknown: { label: "Unclear", blurb: "The agent could not classify this one." },
};

export const StepActor = z.enum(["you", "agent", "provider", "customer_admin"]);
export type StepActor = z.infer<typeof StepActor>;

export const StepDraft = z.object({
  id: z.string().describe("s1, s2, ... unique"),
  title: z.string().describe("Imperative, under 9 words"),
  actor: StepActor.describe(
    "agent = an AI agent can do the whole step with no human. you = a human must (login, 2FA, payment, legal attestation, recording a video). provider = waiting on the provider. customer_admin = each end-customer's admin must do it in their own instance.",
  ),
  detail: z.string().describe("2-4 sentences. Exactly what to do and where. Name the console page, the field, the value."),
  hands_on_minutes: Range.describe("Active human/agent effort for this step. 0/0 for pure waiting steps."),
  wait_days: Range.describe("Calendar days this step spends waiting on someone else. Only steps whose actor is provider or customer_admin carry it. 0/0 otherwise."),
  cost_usd: z.object({ min: z.number(), max: z.number(), note: z.string() }).describe("0/0 and empty note if free."),
  estimate_basis: z
    .enum(["documented", "reported", "estimated"])
    .describe("documented = a cited finding states the number. reported = community finding. estimated = your judgement."),
  agent_assist: z
    .string()
    .describe("If actor is 'you' but an agent can prepare part of it (draft the text, generate the config), say what. Else empty."),
  artifact: z
    .object({
      title: z.string(),
      format: z.enum(["text", "json", "yaml", "bash", "markdown", "none"]),
      body: z.string(),
    })
    .describe(
      "Ready-to-use material an agent produced for this step: an app manifest, a scope-justification draft, a demo-video shot list, an email to the provider, a curl command. format 'none' and empty strings if nothing useful.",
    ),
  blockers: z
    .array(z.object({ symptom: z.string(), fix: z.string() }))
    .describe("Things that commonly go wrong at this step: the error text or rejection reason, and the fix. 0-3 items."),
  finding_ids: z.array(z.string()).describe("IDs of findings that support this step. Empty only if nothing supports it."),
  milestone: z
    .enum(["none", "first_token", "production"])
    .describe("first_token = after this step the developer can complete an OAuth flow with a real account. production = after this step arbitrary end users can connect."),
});
export type StepDraft = z.infer<typeof StepDraft>;

export const RouteDraft = z.object({
  id: z.string().describe("r1, r2, ..."),
  label: z.string().describe("Under 6 words, e.g. 'Public app, sensitive scopes'"),
  when: z.string().describe("One sentence: who should take this route."),
  step_ids: z.array(z.string()).describe("Ordered step ids on this route."),
  is_default: z.boolean().describe("True for exactly one route: the one most agent builders need."),
  outcome: z.string().describe("What you have at the end of this route, including any limits that remain."),
});
export type RouteDraft = z.infer<typeof RouteDraft>;

export const GuideDraft = z.object({
  app_name: z.string(),
  website: z.string().describe("Provider's main developer-portal URL, or empty."),
  one_liner: z.string().describe("One sentence: what 'an OAuth app' is called at this provider and where it lives."),
  supports_oauth: z
    .enum(["yes", "no", "unclear"])
    .describe("no = the provider does not offer OAuth to third-party apps (API keys only)."),
  archetype: Archetype,
  headline: z
    .string()
    .describe("The verdict in one or two plain sentences a developer would repeat to their manager. Lead with time."),
  who_sets_up: z.enum(["you_once", "each_customer", "depends"]),
  who_sets_up_note: z.string(),
  agent_ceiling: z
    .enum(["full", "config_as_code", "drafts_only", "none"])
    .describe(
      "How far an agent can take setup without a human. full = can obtain working client credentials alone (e.g. open dynamic client registration). config_as_code = can create/configure the app via manifest/CLI/API once a human supplies a token. drafts_only = console-only, agent prepares text and config for the human to paste. none.",
    ),
  agent_summary: z.string().describe("Two sentences: what the agent does, and exactly where the human takes over."),
  biggest_risk: z.string().describe("The single thing most likely to cost this developer weeks."),
  steps: z.array(StepDraft),
  routes: z.array(RouteDraft),
  nuances: z
    .array(z.object({ title: z.string(), detail: z.string(), finding_ids: z.array(z.string()) }))
    .describe("Things that bite later: token expiry in test mode, rate limits by app status, exact-match redirect URIs, annual re-verification. 2-6 items."),
  unknowns: z
    .array(z.object({ question: z.string(), why_it_matters: z.string(), how_to_find_out: z.string() }))
    .describe("What the investigation could NOT establish. Be honest; an empty list is rarely true."),
});
export type GuideDraft = z.infer<typeof GuideDraft>;

/* ------------------------------------------------------------------ *
 * Stored guide
 * ------------------------------------------------------------------ */

export interface ClockSpan {
  hands_on_min: { min: number; max: number };
  wait_days: { min: number; max: number };
  cost_usd: { min: number; max: number };
  agent_min: { min: number; max: number };
  human_min: { min: number; max: number };
}

export interface RouteClock {
  route_id: string;
  first_token: ClockSpan | null;
  total: ClockSpan;
  /** share of the route's numbers that are documented/reported rather than estimated, 0..1 */
  grounded: number;
}

export interface ComposioStatus {
  status: "managed" | "byo" | "not_listed";
  slug: string | null;
  name: string | null;
  toolkit_url: string | null;
  related: { name: string; slug: string; managed: boolean }[];
}

export type TraceEvent = { ms: number; lane: Lane } & (
  | { t: "stage"; stage: string; label: string }
  | { t: "search"; query: string }
  | { t: "results"; items: { title: string; url: string }[] }
  | { t: "read"; url: string; ok: boolean; chars: number; via: string; title: string }
  | { t: "probe"; probe: Probe }
  | { t: "finding"; finding: Finding }
  | { t: "rejected"; text: string; reason: string }
  | { t: "second"; finding_id: string; verdict: SecondCheck["verdict"]; note: string }
  | { t: "note"; text: string }
  | { t: "composio"; composio: ComposioStatus }
  | { t: "draft"; chars: number }
  | { t: "done"; slug: string }
  | { t: "error"; message: string }
);

/** One line of the stored investigation log (a trimmed TraceEvent). */
export interface LogLine {
  ms: number;
  lane: Lane;
  kind: "stage" | "search" | "read" | "probe" | "finding" | "rejected" | "second" | "note" | "error";
  text: string;
  url?: string;
  ok?: boolean;
}

export interface Correction {
  kind: "quote_rejected" | "disputed" | "dead_endpoint" | "headline_corrected" | "field_test";
  what: string;
  detail: string;
}

export interface Guide extends GuideDraft {
  slug: string;
  query: string;
  origin: "library" | "live";
  generated_at: string;
  model: string;
  run: {
    duration_ms: number;
    searches: number;
    pages_read: number;
    probes: number;
    input_tokens: number;
    output_tokens: number;
    rejected_quotes: number;
    model_calls: number;
    search_backend: "tavily" | "keyless";
  };
  composio: ComposioStatus;
  findings: Finding[];
  probes: Probe[];
  clocks: RouteClock[];
  corrections: Correction[];
  log: LogLine[];
}

export function slugify(s: string): string {
  return s
    .toLowerCase()
    .replace(/https?:\/\//, "")
    .replace(/^www\./, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 48);
}
