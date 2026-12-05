import { computeClocks, defaultRoute, reconcileHeadline } from "../clocks";
import { lookupComposio } from "../composio";
import { callJson, llmConfig, type JsonCall, type LLMConfig, type Usage } from "../llm";
import { probeOAuthServer } from "../probes";
import { searchBackend, webSearch, type SearchHit } from "../search";
import {
  GuideDraft,
  slugify,
  type ComposioStatus,
  type Correction,
  type Finding,
  type Guide,
  type Lane,
  type LogLine,
  type Probe,
  type Tier,
  type TraceEvent,
} from "../types";
import { checkQuote, hostOf, MIN_QUOTE_CHARS, officialDomains, sourceTypeForUrl } from "../verify";
import { excerpt, PageCache } from "../web";
import {
  editorSystem,
  editorUser,
  Extraction,
  extractSystem,
  extractUser,
  laneFocus,
  Plan,
  planSystem,
  planUser,
  roundTwoUser,
  SkepticPlan,
  skepticPlanSystem,
  skepticSystem,
  skepticUser,
  Triage,
  triageSystem,
  triageUser,
  Verdicts,
  type InvestigatorLane,
  type PageForModel,
} from "./prompts";

/**
 * The pipeline. Agents make the judgement calls; code does everything
 * that can be checked mechanically.
 *
 *   resolve      code   Composio directory lookup
 *   plan         model  which auth hosts to probe, which docs to open, what to search
 *   gather       code   probes + searches + seed pages, all in parallel
 *   triage       model  which search results are worth reading
 *   investigate  model  three lanes read their pages and record findings
 *                code   every quote is checked against the page it cites
 *   follow up    model  each lane gets one more round: its own follow-ups
 *                       fetched, and any rejected quote handed back to fix
 *   second check model  the claims that drive time and cost get an
 *                       independent search and a verdict
 *   draft        model  one structured call: findings in, guide out
 *   assemble     code   tiers, clock arithmetic, corrections log
 *
 * It is a bounded workflow rather than a free-roaming agent on purpose:
 * about a dozen model calls, so it finishes while someone is watching and
 * fits inside a free-tier quota. The adaptivity that matters (what to
 * search, what to read, what to chase next) is still the model's call.
 */

const ALLOW_REGISTRATION = process.env.SCOUT_DCR_ATTEMPT !== "0";
const LANES: InvestigatorLane[] = ["setup", "approval", "field"];
const PAGE_BUDGET = 7500;

export type Emit = (e: TraceEvent) => void;
type DistributiveOmit<T, K extends PropertyKey> = T extends unknown ? Omit<T, K> : never;

interface Rejection {
  lane: InvestigatorLane;
  text: string;
  source_url: string;
  quote: string;
  overlap: number;
}

class Run {
  readonly started = Date.now();
  readonly pages = new PageCache();
  readonly findings: Finding[] = [];
  readonly probes: Probe[] = [];
  readonly corrections: Correction[] = [];
  readonly log: LogLine[] = [];
  readonly gaps: { lane: string; text: string }[] = [];
  readonly usage: Usage = { input: 0, output: 0, calls: 0 };
  /** the provider's own domains; decides which sources may be called official */
  official: string[] = [];
  searches = 0;
  rejected = 0;
  private f = 0;
  private p = 0;

  constructor(
    readonly cfg: LLMConfig,
    private readonly sink: Emit,
  ) {}

  nextFindingId = () => `f${++this.f}`;
  nextProbeId = () => `p${++this.p}`;
  ms = () => Date.now() - this.started;

  emit(lane: Lane, e: DistributiveOmit<TraceEvent, "ms" | "lane">): void {
    const event = { ...e, ms: this.ms(), lane } as TraceEvent;
    const line = toLogLine(event);
    if (line) this.log.push(line);
    try {
      this.sink(event);
    } catch {
      /* a closed stream must not stop the run */
    }
  }

  onWait = (lane: Lane) => (ms: number, why: string) => {
    if (ms > 1500) this.emit(lane, { t: "note", text: `Waiting ${Math.round(ms / 1000)}s: ${why}.` });
  };
}

function toLogLine(e: TraceEvent): LogLine | null {
  const base = { ms: e.ms, lane: e.lane };
  switch (e.t) {
    case "stage":
      return { ...base, kind: "stage", text: e.label };
    case "search":
      return { ...base, kind: "search", text: e.query };
    case "read":
      return { ...base, kind: "read", text: e.title || e.url, url: e.url, ok: e.ok };
    case "probe":
      return { ...base, kind: "probe", text: e.probe.summary, url: e.probe.target, ok: e.probe.ok };
    case "finding":
      return { ...base, kind: "finding", text: `${e.finding.id} ${e.finding.text}`, ok: true };
    case "rejected":
      return { ...base, kind: "rejected", text: `${e.reason}: ${e.text}`, ok: false };
    case "second":
      return { ...base, kind: "second", text: `${e.finding_id} ${e.verdict}: ${e.note}` };
    case "note":
      return { ...base, kind: "note", text: e.text };
    case "error":
      return { ...base, kind: "error", text: e.message, ok: false };
    default:
      return null;
  }
}

// Editor models that failed recently, shared across runs in this process, so one slow model costs one run its patience, not every run.
const benched = new Map<string, number>();

/**
 * The two judgement calls go to the editor models, best first, each on a short leash; a free-tier
 * model that is slow or out of quota today must not hold up someone watching the run. If none
 * answers, the worker model does the job rather than failing the run.
 */
async function callEditorial<T>(run: Run, lane: Lane, patienceMs: number, call: Omit<JsonCall<T>, "model" | "usage" | "onWait">): Promise<{ value: T; model: string }> {
  const { cfg } = run;
  const shared = { ...call, usage: run.usage, onWait: run.onWait(lane) };
  for (const model of cfg.editorModels) {
    if ((benched.get(model) ?? 0) > Date.now()) continue;
    try {
      return { value: await callJson(cfg, { ...shared, model, attempts: 1, timeoutMs: patienceMs }), model };
    } catch (e) {
      const why = e instanceof Error ? e.message : "error";
      benched.set(model, Date.now() + (/quota/i.test(why) ? 60 : 10) * 60_000);
      run.emit(lane, { t: "note", text: `${model} did not answer (${why.slice(0, 90)}). Trying the next model.` });
    }
  }
  return { value: await callJson(cfg, { ...shared, model: cfg.model }), model: cfg.model };
}

/* ------------------------------------------------------------------ *
 * Code-side steps
 * ------------------------------------------------------------------ */

/**
 * `speculative` is for hosts we guessed rather than were told about (a hosted MCP server at mcp.<domain>):
 * if nothing answers there, say nothing instead of recording a non-finding.
 */
async function runProbe(run: Run, host: string, speculative = false): Promise<void> {
  const result = await probeOAuthServer(host, run.nextProbeId, ALLOW_REGISTRATION);
  if (speculative && !result.probes.some((p) => p.kind === "discovery" && p.ok)) return;
  for (const probe of result.probes) {
    run.probes.push(probe);
    run.emit("setup", { t: "probe", probe });
    if (probe.kind === "registration" && probe.facts.outcome === "missing") {
      run.corrections.push({
        kind: "dead_endpoint",
        what: `Advertised registration endpoint ${probe.target}`,
        detail: `The provider's own metadata lists it, but it returned HTTP ${probe.status} when called. Caught by probing rather than trusting the metadata.`,
      });
    }
  }
  for (const s of result.statements) {
    const finding: Finding = {
      id: run.nextFindingId(),
      by: "setup",
      text: s.text,
      kind: s.kind,
      source: null,
      probe_id: s.probe_id,
      tier: "probed",
      check: { status: "probe", score: null, checked_at: new Date().toISOString() },
      second: null,
    };
    run.findings.push(finding);
    run.emit("setup", { t: "finding", finding });
  }
}

async function runSearch(run: Run, lane: Lane, query: string, officialOnly = false): Promise<SearchHit[]> {
  run.searches++;
  run.emit(lane, { t: "search", query: officialOnly && run.official.length ? `${query}  [${run.official.slice(0, 3).join(", ")} only]` : query });
  const result = await webSearch(query, 6, officialOnly ? run.official.slice(0, 6) : []);
  if (result.error) run.emit(lane, { t: "error", message: `Search failed (${result.backend}): ${result.error}` });
  else run.emit(lane, { t: "results", items: result.hits.slice(0, 5).map((h) => ({ title: h.title, url: h.url })) });
  return result.hits;
}

async function readFor(run: Run, lane: Lane, url: string, focus: string): Promise<PageForModel | null> {
  const fresh = !run.pages.has(url);
  const snap = await run.pages.read(url);
  if (fresh) run.emit(lane, { t: "read", url, ok: snap.ok, chars: snap.text.length, via: snap.via, title: snap.title });
  if (!snap.ok || snap.text.length < 200) return null;
  return { url, title: snap.title, text: excerpt(snap.text, focus, PAGE_BUDGET) };
}

/** The gate. Returns the accepted finding, or a rejection to hand back to the model. */
async function admit(
  run: Run,
  lane: InvestigatorLane,
  raw: Extraction["findings"][number],
): Promise<{ finding: Finding } | { rejection: Rejection } | null> {
  const text = raw.text.trim();
  if (text.length < 12) return null;
  if (run.findings.some((f) => f.text.toLowerCase() === text.toLowerCase())) return null;
  const checked_at = new Date().toISOString();
  const url = raw.source_url.trim();
  const quote = raw.quote.trim();

  if (raw.source_type === "none" || !url) {
    return {
      finding: {
        id: run.nextFindingId(),
        by: lane,
        text,
        kind: raw.kind,
        source: null,
        probe_id: null,
        tier: "inferred",
        check: { status: "no_source", score: null, checked_at },
        second: null,
      },
    };
  }

  const snap = await run.pages.read(url);
  const type = sourceTypeForUrl(url, raw.source_type, run.official);
  let tier: Tier;
  let status: Finding["check"]["status"];
  let score: number | null = null;

  if (!snap.ok || snap.text.length < 80) {
    // We could not open the page, so we cannot vouch for the quote. Keep the lead; label it honestly.
    tier = "cited";
    status = "unreadable";
  } else if (quote.length < MIN_QUOTE_CHARS) {
    tier = "cited";
    status = "no_quote";
  } else {
    const check = checkQuote(quote, snap.text);
    score = check.score;
    if (check.status === "not_found") {
      return { rejection: { lane, text, source_url: url, quote, overlap: check.score } };
    }
    status = check.status;
    tier = type === "official" ? "quoted" : "reported";
  }
  return {
    finding: {
      id: run.nextFindingId(),
      by: lane,
      text,
      kind: raw.kind,
      source: { url, title: snap.title, quote, type },
      probe_id: null,
      tier,
      check: { status, score, checked_at },
      second: null,
    },
  };
}

async function admitAll(run: Run, lane: InvestigatorLane, raws: Extraction["findings"], finalRound: boolean): Promise<Rejection[]> {
  const rejections: Rejection[] = [];
  for (const raw of raws.slice(0, 30)) {
    const result = await admit(run, lane, raw);
    if (!result) continue;
    if ("finding" in result) {
      run.findings.push(result.finding);
      run.emit(lane, { t: "finding", finding: result.finding });
    } else {
      const r = result.rejection;
      rejections.push(r);
      run.rejected++;
      const pct = Math.round(r.overlap * 100);
      run.emit(lane, { t: "rejected", text: r.text, reason: `quote not on page (${pct}% overlap)` });
      run.corrections.push({
        kind: "quote_rejected",
        what: r.text,
        detail: `Attributed to ${r.source_url} with the quote “${r.quote.slice(0, 180)}”, which is not on that page (${pct}% word overlap). ${
          finalRound ? "The agent had already been given one chance to fix it, so the claim was dropped." : "Sent back to the agent to correct or withdraw."
        }`,
      });
    }
  }
  return rejections;
}

/* ------------------------------------------------------------------ *
 * Entry point
 * ------------------------------------------------------------------ */

export async function runScout(query: string, sink: Emit): Promise<Guide> {
  const cfg = llmConfig();
  const input = query.trim().replace(/\s+/g, " ").slice(0, 80);
  const run = new Run(cfg, sink);
  const today = new Date().toISOString().slice(0, 10);

  /* resolve */
  run.emit("system", { t: "stage", stage: "resolve", label: "Checking Composio's managed-auth directory" });
  const composio: ComposioStatus = lookupComposio(input);
  run.emit("system", { t: "composio", composio });

  const backend = searchBackend();

  /* plan */
  run.emit("system", { t: "stage", stage: "plan", label: "Planning the investigation" });
  const plan = await callJson(cfg, {
    model: cfg.model,
    name: "plan",
    system: planSystem(today, backend === "tavily"),
    user: planUser(input, composio),
    schema: Plan,
    effort: "low",
    maxTokens: 4000,
    usage: run.usage,
    onWait: run.onWait("system"),
  });
  const app = plan.app_name.trim() || input;
  const hosts = [...new Set(plan.auth_hosts.map((h) => h.trim()).filter(Boolean))].slice(0, 3);
  const queries = plan.queries.filter((q) => q.q.trim()).slice(0, 9);
  run.official = officialDomains(plan.official_domains, hosts);
  run.emit("system", {
    t: "note",
    text: `Plan: probe ${hosts.length} auth host${hosts.length === 1 ? "" : "s"}, run ${queries.length} searches, open ${plan.seed_urls.length} known docs pages.`,
  });

  /* gather */
  run.emit("system", { t: "stage", stage: "gather", label: "Probing live endpoints and searching" });
  const seeds: { url: string; lane: InvestigatorLane }[] = plan.seed_urls
    .filter((s) => /^https?:\/\//.test(s.url))
    .slice(0, backend === "tavily" ? 6 : 8);
  if (composio.toolkit_url) seeds.unshift({ url: `${composio.toolkit_url}.md`, lane: "setup" });

  const hitsByLane: Record<InvestigatorLane, SearchHit[]> = { setup: [], approval: [], field: [] };
  // Hosted MCP servers are where providers have started to allow self-serve client registration, so always look for one.
  const named = new Set(hosts.map((h) => hostOf(h)));
  const mcpGuesses = run.official
    .slice(0, 2)
    .map((d) => `mcp.${d}`)
    .filter((h) => !named.has(h));

  await Promise.all([
    ...hosts.map((h) => runProbe(run, h).catch(() => undefined)),
    ...mcpGuesses.map((h) => runProbe(run, `https://${h}`, true).catch(() => undefined)),
    ...queries.map(async (q, i) => {
      // Setup questions are answered by the provider's docs, so search only there. Approval gets one
      // docs-only search and the rest on the open web; field reports live on the open web by definition.
      const firstOfLane = queries.findIndex((x) => x.lane === q.lane) === i;
      const officialOnly = q.lane === "setup" || (q.lane === "approval" && firstOfLane);
      hitsByLane[q.lane].push(...(await runSearch(run, q.lane, q.q, officialOnly)));
    }),
    ...seeds.map((s) => readFor(run, s.lane, s.url, laneFocus(s.lane))),
  ]);

  /* triage */
  const pageUrls: Record<InvestigatorLane, string[]> = { setup: [], approval: [], field: [] };
  for (const s of seeds) pageUrls[s.lane].push(s.url);
  const anyHits = LANES.some((l) => hitsByLane[l].length > 0);
  if (anyHits) {
    run.emit("system", { t: "stage", stage: "triage", label: "Choosing which pages are worth reading" });
    const dedup = (hits: SearchHit[]) => {
      const seen = new Set<string>();
      return hits.filter((h) => (seen.has(h.url) ? false : (seen.add(h.url), true))).slice(0, 14);
    };
    const offered = { setup: dedup(hitsByLane.setup), approval: dedup(hitsByLane.approval), field: dedup(hitsByLane.field) };
    const offeredUrls = new Set(LANES.flatMap((l) => offered[l].map((h) => h.url)));
    try {
      const triage = await callJson(cfg, {
        model: cfg.model,
        name: "triage",
        system: triageSystem(),
        user: triageUser(app, offered),
        schema: Triage,
        effort: "low",
        maxTokens: 4000,
        usage: run.usage,
        onWait: run.onWait("system"),
      });
      for (const pick of triage.picks.slice(0, 10)) {
        if (offeredUrls.has(pick.url) && pageUrls[pick.lane].length < 6) pageUrls[pick.lane].push(pick.url);
      }
    } catch {
      // Triage is an optimisation. Without it, read the top results of each lane.
      for (const l of LANES) pageUrls[l].push(...offered[l].slice(0, 3).map((h) => h.url));
    }
  }

  /* investigate: round one */
  run.emit("system", { t: "stage", stage: "investigate", label: "Three investigators reading and recording findings" });
  const laneState = await Promise.all(
    LANES.map(async (lane) => {
      const urls = [...new Set(pageUrls[lane])].slice(0, 6);
      const pages = (await Promise.all(urls.map((u) => readFor(run, lane, u, laneFocus(lane))))).filter((p): p is PageForModel => !!p);
      const probeLines = lane === "setup" ? run.findings.filter((f) => f.tier === "probed").map((f) => `- ${f.text}`) : [];
      if (pages.length === 0 && probeLines.length === 0) {
        run.gaps.push({ lane, text: "No readable pages were found for this lane." });
        return { lane, pages, extraction: null as Extraction | null, rejections: [] as Rejection[] };
      }
      try {
        const extraction = await callJson(cfg, {
          model: cfg.model,
          name: `findings_${lane}`,
          system: extractSystem(app, lane, today),
          user: extractUser(pages, probeLines),
          schema: Extraction,
          effort: "low",
          maxTokens: 12000,
          usage: run.usage,
          onWait: run.onWait(lane),
        });
        const rejections = await admitAll(run, lane, extraction.findings, false);
        return { lane, pages, extraction, rejections };
      } catch (e) {
        run.emit(lane, { t: "error", message: e instanceof Error ? e.message : "This investigator failed." });
        return { lane, pages, extraction: null as Extraction | null, rejections: [] as Rejection[] };
      }
    }),
  );

  /* follow up: round two */
  const needsRoundTwo = laneState.some((s) => s.extraction && (s.extraction.follow_ups.length > 0 || s.rejections.length > 0));
  if (needsRoundTwo) {
    run.emit("system", { t: "stage", stage: "followup", label: "Chasing follow-ups and returning rejected quotes" });
    await Promise.all(
      laneState.map(async (s) => {
        const { lane, extraction } = s;
        if (!extraction) return;
        const newUrls: string[] = [];
        await Promise.all(
          extraction.follow_ups.slice(0, 3).map(async (fu) => {
            const value = fu.value.trim();
            if (!value) return;
            if (fu.action === "read" && /^https?:\/\//.test(value)) {
              if (!run.pages.has(value)) newUrls.push(value);
            } else {
              const hits = await runSearch(run, lane, value);
              newUrls.push(...hits.filter((h) => !run.pages.has(h.url)).slice(0, 2).map((h) => h.url));
            }
          }),
        );
        const fresh = (await Promise.all([...new Set(newUrls)].slice(0, 5).map((u) => readFor(run, lane, u, laneFocus(lane))))).filter(
          (p): p is PageForModel => !!p,
        );
        // Give the agent the page again, trimmed around its own failed quote, so it can find the real sentence.
        const retryPages = (
          await Promise.all(
            [...new Map(s.rejections.map((r) => [r.source_url, r])).values()].map(async (r) => {
              const snap = await run.pages.read(r.source_url);
              return snap.ok ? { url: r.source_url, title: snap.title, text: excerpt(snap.text, `${r.quote} ${r.text}`, PAGE_BUDGET) } : null;
            }),
          )
        ).filter((p): p is PageForModel => !!p);

        if (fresh.length === 0 && s.rejections.length === 0) {
          run.gaps.push({ lane, text: extraction.could_not_find });
          return;
        }
        try {
          const second = await callJson(cfg, {
            model: cfg.model,
            name: `findings_${lane}_2`,
            system: extractSystem(app, lane, today),
            user: roundTwoUser(
              [...retryPages, ...fresh],
              run.findings.filter((f) => f.by === lane).map((f) => f.text),
              s.rejections,
            ),
            schema: Extraction,
            effort: "low",
            maxTokens: 12000,
            usage: run.usage,
            onWait: run.onWait(lane),
          });
          await admitAll(run, lane, second.findings, true);
          run.gaps.push({ lane, text: second.could_not_find || extraction.could_not_find });
        } catch (e) {
          run.emit(lane, { t: "error", message: e instanceof Error ? e.message : "Follow-up failed." });
          run.gaps.push({ lane, text: extraction.could_not_find });
        }
      }),
    );
  } else {
    for (const s of laneState) if (s.extraction) run.gaps.push({ lane: s.lane, text: s.extraction.could_not_find });
  }

  if (run.findings.length === 0) {
    throw new Error("The investigation came back with nothing. Check the app name, the search backend, and the model quota.");
  }

  /* second check: before drafting, so the editor never builds on a claim its own checker disputed */
  const stakes = run.findings
    .filter((f) => (f.kind === "timeline" || f.kind === "cost" || f.kind === "limit") && f.tier !== "probed")
    .sort((a, b) => rank(a) - rank(b))
    .slice(0, 4);
  if (stakes.length) {
    run.emit("system", {
      t: "stage",
      stage: "second",
      label: `A second checker tries to break the ${stakes.length} claim${stakes.length === 1 ? "" : "s"} that drive time and cost`,
    });
    await secondCheck(run, app, stakes, today).catch((e) => {
      run.emit("skeptic", { t: "error", message: e instanceof Error ? e.message : "The second check failed." });
    });
  }

  /* draft */
  run.emit("system", { t: "stage", stage: "draft", label: "Writing the guide from the findings" });
  const { value: drafted, model: writer } = await callEditorial(run, "system", 75_000, {
    name: "guide",
    system: editorSystem(today),
    user: editorUser(app, composio, run.findings, run.probes, run.gaps),
    schema: GuideDraft,
    effort: "low",
    maxTokens: 32000,
  });

  /* assemble */
  run.emit("system", { t: "stage", stage: "assemble", label: "Assembling: evidence tiers, clocks, corrections" });
  const draft = tidy(drafted, new Set(run.findings.map((f) => f.id)));
  const clocks = computeClocks(draft);
  // The writing model words the headline; the totals are added up by code. Where they disagree, code wins and says so.
  const usual = defaultRoute(draft);
  const fix = reconcileHeadline(draft.headline, clocks.find((c) => c.route_id === usual?.id)?.first_token?.hands_on_min);
  if (fix) {
    draft.headline = fix.headline;
    run.corrections.push({
      kind: "headline_corrected",
      what: `The headline gave “${fix.said}” for a first working token`,
      detail: `The steps on the usual route add up to ${fix.computed} of hands-on time, so the headline was changed to match. Totals are computed by code, not by the writing model.`,
    });
  }
  const slug = slugify(draft.app_name || app) || slugify(input) || "app";

  const guide: Guide = {
    ...draft,
    slug,
    query: input,
    origin: "live",
    generated_at: new Date().toISOString(),
    model: writer === cfg.model ? cfg.model : `${cfg.model} + ${writer}`,
    run: {
      duration_ms: run.ms(),
      searches: run.searches,
      pages_read: run.pages.size,
      probes: run.probes.length,
      input_tokens: run.usage.input,
      output_tokens: run.usage.output,
      rejected_quotes: run.rejected,
      model_calls: run.usage.calls,
      search_backend: backend,
    },
    composio,
    findings: run.findings,
    probes: run.probes,
    clocks,
    corrections: run.corrections,
    log: run.log,
  };
  run.emit("system", { t: "done", slug });
  return guide;
}

async function secondCheck(run: Run, app: string, stakes: Finding[], today: string): Promise<void> {
  const { cfg } = run;
  const plan = await callJson(cfg, {
    model: cfg.model,
    name: "second_check_plan",
    system: skepticPlanSystem(app),
    user: stakes.map((f) => `- ${f.id}: ${f.text}`).join("\n"),
    schema: SkepticPlan,
    effort: "low",
    maxTokens: 3000,
    usage: run.usage,
    onWait: run.onWait("skeptic"),
  });
  const original = new Set(stakes.map((f) => f.source?.url).filter(Boolean) as string[]);
  const urls: string[] = [];
  await Promise.all(
    plan.checks.slice(0, 4).map(async (c) => {
      if (!c.query.trim()) return;
      const hits = await runSearch(run, "skeptic", c.query);
      urls.push(...hits.filter((h) => !original.has(h.url)).slice(0, 2).map((h) => h.url));
    }),
  );
  const focus = stakes.map((f) => f.text).join(" ");
  const pages = (await Promise.all([...new Set(urls)].slice(0, 7).map((u) => readFor(run, "skeptic", u, focus)))).filter(
    (p): p is PageForModel => !!p,
  );
  if (pages.length === 0) return;

  const { value: result } = await callEditorial(run, "skeptic", 40_000, {
    name: "second_check",
    system: skepticSystem(app, today),
    user: skepticUser(stakes, pages),
    schema: Verdicts,
    effort: "low",
    maxTokens: 6000,
  });

  for (const v of result.verdicts) {
    const finding = stakes.find((f) => f.id === v.finding_id);
    if (!finding || finding.second) continue;
    const url = v.source_url.trim();
    const quote = v.quote.trim();
    let verdict = v.verdict;
    let quote_ok = false;
    if (url && quote.length >= MIN_QUOTE_CHARS) {
      const snap = await run.pages.read(url);
      quote_ok = snap.ok && checkQuote(quote, snap.text).status !== "not_found";
    }
    // A confirmation or dispute that cannot be quoted does not count. Same rule as for findings.
    if (verdict !== "unconfirmed" && !quote_ok) verdict = "unconfirmed";
    if (verdict === "confirmed" && finding.source && url === finding.source.url) verdict = "unconfirmed";
    finding.second = {
      verdict,
      note: verdict === v.verdict ? v.note.trim() : `${v.note.trim()} (downgraded to unconfirmed: the supporting quote could not be matched on an independent page)`,
      url: url || null,
      quote: quote || null,
      quote_ok,
    };
    run.emit("skeptic", { t: "second", finding_id: finding.id, verdict, note: finding.second.note });
    if (verdict === "disputed") {
      run.corrections.push({
        kind: "disputed",
        what: finding.text,
        detail: `An independent check disagreed: ${v.note.trim()}${url ? ` (${url})` : ""}`,
      });
    }
  }
}

/** Repair references so a slightly sloppy draft can never produce a broken page. */
function tidy(draft: GuideDraft, findingIds: Set<string>): GuideDraft {
  const seen = new Set<string>();
  const steps = draft.steps
    .filter((s) => (seen.has(s.id) ? false : (seen.add(s.id), true)))
    .map((s) => ({ ...s, finding_ids: [...new Set(s.finding_ids)].filter((id) => findingIds.has(id)) }));
  const stepIds = new Set(steps.map((s) => s.id));
  let routes = draft.routes
    .map((r) => ({ ...r, step_ids: r.step_ids.filter((id) => stepIds.has(id)) }))
    .filter((r) => r.step_ids.length > 0);
  if (routes.length === 0 && steps.length > 0) {
    routes = [{ id: "r1", label: "Standard path", when: "The only path found.", step_ids: steps.map((s) => s.id), is_default: true, outcome: "" }];
  }
  const firstDefault = routes.findIndex((r) => r.is_default);
  routes = routes.map((r, i) => ({ ...r, is_default: i === (firstDefault === -1 ? 0 : firstDefault) }));

  // The usual route must be one on which any customer can connect: that is the question being asked.
  // If the editor picked an internal or capped route while a production route exists, take the shortest production route instead.
  const byStep = new Map(steps.map((s) => [s.id, s]));
  const reachesProduction = (r: (typeof routes)[number]) => r.step_ids.some((id) => byStep.get(id)?.milestone === "production");
  const chosen = routes.find((r) => r.is_default);
  if (chosen && !reachesProduction(chosen)) {
    const length = (r: (typeof routes)[number]) =>
      r.step_ids.reduce((sum, id) => sum + (byStep.get(id)?.wait_days.max ?? 0) * 10_000 + (byStep.get(id)?.hands_on_minutes.max ?? 0), 0);
    const best = routes.filter(reachesProduction).sort((a, b) => length(a) - length(b))[0];
    if (best) routes = routes.map((r) => ({ ...r, is_default: r.id === best.id }));
  }
  const nuances = draft.nuances.map((n) => ({ ...n, finding_ids: n.finding_ids.filter((id) => findingIds.has(id)) }));
  return { ...draft, steps, routes, nuances };
}

function rank(f: Finding): number {
  const kind = f.kind === "timeline" ? 0 : f.kind === "cost" ? 1 : 2;
  const weak = f.tier === "inferred" || f.tier === "cited" ? 0 : f.tier === "reported" ? 1 : 2;
  return kind * 3 + weak;
}
