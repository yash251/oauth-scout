"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import { fmtCost, fmtDays, fmtMinutes } from "@/lib/clocks";
import { composioSnippet } from "@/lib/composio-snippet";
import { agentPrompt, composioLine, guideToMarkdown } from "@/lib/markdown";
import {
  ARCHETYPE_META,
  TIER_META,
  TIER_ORDER,
  type ClockSpan,
  type Finding,
  type Guide,
  type Probe,
  type StepDraft,
  type Tier,
} from "@/lib/types";
import { hostOfUrl, SectionTitle, TIER_CLASS, TierBadge, TierDot } from "./ui";

/* ------------------------------------------------------------------ *
 * Vocabulary
 * ------------------------------------------------------------------ */

const ACTOR: Record<StepDraft["actor"], { label: string; chip: string; bar: string }> = {
  you: { label: "You", chip: "bg-ink text-paper", bar: "bg-ink" },
  agent: { label: "Agent", chip: "bg-agent text-white", bar: "bg-agent" },
  provider: { label: "Provider", chip: "border border-report text-report", bar: "text-report hatch" },
  customer_admin: { label: "Customer's admin", chip: "bg-admin text-white", bar: "bg-admin" },
};

const NO_CEILING = "No part of this setup can be delegated to an agent.";
const CEILING: { key: Guide["agent_ceiling"]; label: string; blurb: string }[] = [
  { key: "drafts_only", label: "Drafts", blurb: "Console only. The agent prepares every field and text; you paste and click." },
  { key: "config_as_code", label: "Config as code", blurb: "Once you hand it a token, the agent creates and edits the app through an API or manifest." },
  { key: "full", label: "End to end", blurb: "The agent can obtain working client credentials with no human present." },
];

const BASIS: Record<StepDraft["estimate_basis"], string> = {
  documented: "time from a source",
  reported: "time from developer reports",
  estimated: "editor's estimate",
};

const CHECK: Record<Finding["check"]["status"], string> = {
  exact: "Quote found on the page, word for word.",
  near: "Quote found on the page with minor differences.",
  not_found: "Quote not found on the page.",
  unreadable: "The page could not be opened, so the quote is unchecked.",
  no_quote: "A source was named without a usable quote.",
  no_source: "No source. This is the agent's own reasoning.",
  probe: "Recorded by our own HTTP request. No model wrote this.",
};

/* ------------------------------------------------------------------ *
 * Small parts
 * ------------------------------------------------------------------ */

function CopyButton({ text, label = "Copy", className = "" }: { text: string | (() => string); label?: string; className?: string }) {
  const [done, setDone] = useState(false);
  return (
    <button
      type="button"
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(typeof text === "function" ? text() : text);
          setDone(true);
          setTimeout(() => setDone(false), 1600);
        } catch {
          /* clipboard blocked; nothing sensible to do */
        }
      }}
      className={`stamp cursor-pointer rounded border border-rule bg-card px-2.5 py-1.5 text-ink-2 transition-colors hover:border-ink hover:text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink ${className}`}
    >
      <span aria-live="polite">{done ? "Copied" : label}</span>
    </button>
  );
}

function CodeBlock({ title, body, lang }: { title: string; body: string; lang?: string }) {
  return (
    <div className="overflow-hidden rounded-md border border-rule bg-[#211f1a]">
      <div className="flex items-center justify-between gap-3 border-b border-white/10 px-3 py-1.5">
        <span className="stamp truncate text-[#b9b1a0]">
          {title}
          {lang && lang !== "text" ? ` · ${lang}` : ""}
        </span>
        <CopyButton text={body} className="border-white/20 bg-transparent text-[#d8d0bf] hover:border-white hover:text-white" />
      </div>
      <pre className="max-h-96 overflow-auto p-3 font-mono text-[0.8rem] leading-relaxed whitespace-pre-wrap text-[#efe9db]">{body}</pre>
    </div>
  );
}

function FindingCard({ f, probes }: { f: Finding; probes: Map<string, Probe> }) {
  const probe = f.probe_id ? probes.get(f.probe_id) : undefined;
  return (
    <li id={`finding-${f.id}`} className={`rounded-md border-l-2 bg-card px-3.5 py-3 ${TIER_CLASS[f.tier].border}`}>
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <span className="font-mono text-xs text-ink-3">{f.id}</span>
        <TierBadge tier={f.tier} />
        <span className="stamp text-ink-3">{f.kind}</span>
        {f.second ? <SecondBadge verdict={f.second.verdict} /> : null}
      </div>
      <p className="mt-1.5 text-[0.95rem] leading-relaxed text-ink">{f.text}</p>
      {f.source ? (
        <div className="mt-2 text-sm text-ink-2">
          {f.source.quote ? <p className="prose-quote italic">“{f.source.quote}”</p> : null}
          <p className="mt-1.5">
            <a href={f.source.url} target="_blank" rel="noreferrer" className="break-all underline decoration-rule underline-offset-4 hover:text-ink">
              {hostOfUrl(f.source.url)}
            </a>
            <span className="text-ink-3">
              {" "}
              · {f.source.type === "official" ? "official source" : f.source.type === "community" ? "community" : "third party"} · {CHECK[f.check.status]}
            </span>
          </p>
        </div>
      ) : (
        <p className="mt-1.5 text-sm text-ink-3">
          {probe ? (
            <>
              <span className="font-mono text-xs">
                {probe.method} {probe.target} → {probe.status ?? "no response"}
              </span>
              {" · "}
            </>
          ) : null}
          {CHECK[f.check.status]}
        </p>
      )}
      {f.second ? (
        <p className="mt-2 text-sm text-ink-2">
          <span className="font-medium">Second check:</span> {f.second.note}
          {f.second.url && f.second.quote_ok ? (
            <>
              {" "}
              <a href={f.second.url} target="_blank" rel="noreferrer" className="underline decoration-rule underline-offset-4 hover:text-ink">
                {hostOfUrl(f.second.url)}
              </a>
            </>
          ) : null}
        </p>
      ) : null}
    </li>
  );
}

function SecondBadge({ verdict }: { verdict: "confirmed" | "disputed" | "unconfirmed" }) {
  const cls = verdict === "confirmed" ? "text-tested" : verdict === "disputed" ? "text-signal" : "text-ink-3";
  const label = verdict === "confirmed" ? "✓ independently confirmed" : verdict === "disputed" ? "! disputed by second check" : "second check: unconfirmed";
  return <span className={`stamp ${cls}`}>{label}</span>;
}

function tierCounts(findings: Finding[]): [Tier, number][] {
  return TIER_ORDER.map((t) => [t, findings.filter((f) => f.tier === t).length] as [Tier, number]).filter(([, n]) => n > 0);
}

/* ------------------------------------------------------------------ *
 * The two clocks
 * ------------------------------------------------------------------ */

function ClockTile({ kicker, span, missing, showCost }: { kicker: string; span: ClockSpan | null; missing: string; showCost?: boolean }) {
  return (
    <div className="flex-1 p-5 sm:p-6">
      <p className="stamp text-ink-3">{kicker}</p>
      {span ? (
        <dl className="mt-3 space-y-3">
          <div>
            <dd className="font-display text-3xl leading-none font-semibold tracking-tight text-ink sm:text-4xl">{fmtMinutes(span.hands_on_min)}</dd>
            <dt className="mt-1.5 flex items-center gap-2 text-sm text-ink-2">
              <span aria-hidden className="inline-block h-2.5 w-5 rounded-[2px] bg-ink" />
              of your hands-on time
            </dt>
          </div>
          <div>
            <dd className={`font-display text-3xl leading-none font-semibold tracking-tight sm:text-4xl ${span.wait_days.max > 0 ? "text-report" : "text-ink"}`}>
              {fmtDays(span.wait_days)}
            </dd>
            <dt className="mt-1.5 flex items-center gap-2 text-sm text-ink-2">
              <span aria-hidden className="hatch inline-block h-2.5 w-5 rounded-[2px] border border-report text-report" />
              waiting on someone else
            </dt>
          </div>
          {showCost ? (
            <div className="text-sm text-ink-2">
              Fees found: <span className="font-medium text-ink">{fmtCost(span.cost_usd)}</span>
            </div>
          ) : null}
        </dl>
      ) : (
        <p className="mt-3 text-sm text-ink-2">{missing}</p>
      )}
    </div>
  );
}

function Runway({ steps }: { steps: StepDraft[] }) {
  const effort = steps.map((s, i) => ({ s, i, v: s.hands_on_minutes.max })).filter((x) => x.v > 0);
  const waits = steps.map((s, i) => ({ s, i, v: s.wait_days.max })).filter((x) => x.v > 0);
  const eTotal = effort.reduce((a, x) => a + x.v, 0);
  const wTotal = waits.reduce((a, x) => a + x.v, 0);
  if (eTotal === 0 && wTotal === 0) return null;
  return (
    <div className="space-y-3 border-t border-rule px-5 py-4 sm:px-6" role="img" aria-label="Where the time goes, step by step">
      {eTotal > 0 ? (
        <div>
          <p className="stamp mb-1.5 text-ink-3">Hands-on, by step</p>
          <div className="flex h-7 gap-0.5 overflow-hidden rounded">
            {effort.map(({ s, i, v }) => (
              <div
                key={s.id}
                title={`${i + 1}. ${s.title}: ${fmtMinutes(s.hands_on_minutes)} (${ACTOR[s.actor].label})`}
                style={{ flexGrow: Math.max(v, eTotal * 0.05) }}
                className={`flex min-w-5 basis-0 items-center justify-center font-mono text-[0.7rem] text-white ${ACTOR[s.actor].bar}`}
              >
                {i + 1}
              </div>
            ))}
          </div>
        </div>
      ) : null}
      {wTotal > 0 ? (
        <div>
          <p className="stamp mb-1.5 text-ink-3">Waiting, by step</p>
          <div className="flex h-7 gap-0.5 overflow-hidden rounded">
            {waits.map(({ s, i, v }) => (
              <div
                key={s.id}
                title={`${i + 1}. ${s.title}: ${fmtDays(s.wait_days)}`}
                style={{ flexGrow: Math.max(v, wTotal * 0.05) }}
                className="hatch flex min-w-5 basis-0 items-center justify-center border border-report font-mono text-[0.7rem] text-report"
              >
                <span className="rounded-sm bg-card px-1">{i + 1}</span>
              </div>
            ))}
          </div>
        </div>
      ) : null}
      <ul className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-ink-2">
        {(["you", "agent", "customer_admin"] as const)
          .filter((a) => steps.some((s) => s.actor === a))
          .map((a) => (
            <li key={a} className="flex items-center gap-1.5">
              <span aria-hidden className={`inline-block size-2.5 rounded-[2px] ${ACTOR[a].bar}`} />
              {ACTOR[a].label}
            </li>
          ))}
        {wTotal > 0 ? (
          <li className="flex items-center gap-1.5">
            <span aria-hidden className="hatch inline-block size-2.5 rounded-[2px] border border-report text-report" />
            Waiting
          </li>
        ) : null}
        <li className="text-ink-3">Numbers are step numbers below. Bars within a row are to scale; the two rows are not.</li>
      </ul>
    </div>
  );
}

/* ------------------------------------------------------------------ *
 * Stuck helper
 * ------------------------------------------------------------------ */

interface Unstuck {
  diagnosis: string;
  step_id: string;
  do_next: string[];
  reply_draft: string;
  finding_ids: string[];
  grounded: "report" | "partly" | "general";
}

function Stuck({ guide }: { guide: Guide }) {
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [answer, setAnswer] = useState<Unstuck | null>(null);

  async function ask() {
    setBusy(true);
    setError("");
    setAnswer(null);
    try {
      const res = await fetch("/api/unstick", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ slug: guide.slug, text }) });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Could not answer.");
      setAnswer(data as Unstuck);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not answer.");
    } finally {
      setBusy(false);
    }
  }

  const step = answer ? guide.steps.find((s) => s.id === answer.step_id) : undefined;
  return (
    <div className="rounded-lg border border-rule bg-card p-5">
      <label htmlFor="stuck" className="block text-sm font-medium text-ink">
        Paste the error message or the reviewer&apos;s email
      </label>
      <p className="mt-0.5 text-sm text-ink-3">Remove any secrets first. The answer is checked against this report&apos;s findings and says when it goes beyond them.</p>
      <textarea
        id="stuck"
        value={text}
        onChange={(e) => setText(e.target.value)}
        rows={3}
        placeholder={`e.g. "redirect_uri did not match any configured URIs"`}
        className="mt-3 w-full rounded-md border border-rule bg-paper px-3 py-2 font-mono text-sm text-ink placeholder:text-ink-3 focus:border-ink focus:outline-none"
      />
      <div className="mt-3 flex items-center gap-3">
        <button
          type="button"
          disabled={busy || text.trim().length < 8}
          onClick={ask}
          className="cursor-pointer rounded-md bg-ink px-4 py-2 text-sm font-medium text-paper transition-opacity hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-40"
        >
          {busy ? "Reading the report…" : "What does this mean?"}
        </button>
        {error ? (
          <p role="alert" className="text-sm text-signal">
            {error}
          </p>
        ) : null}
      </div>
      {answer ? (
        <div className="rise mt-5 space-y-3 border-t border-rule pt-4 text-[0.95rem] leading-relaxed" aria-live="polite">
          <p className="stamp text-ink-3">
            {answer.grounded === "report" ? "Answer from this report's findings" : answer.grounded === "partly" ? "Partly from this report, partly general knowledge" : "Not covered by this report: general OAuth knowledge, unverified"}
          </p>
          <p className="text-ink">{answer.diagnosis}</p>
          {step ? (
            <p className="text-sm text-ink-2">
              Relates to step: <span className="font-medium text-ink">{step.title}</span>
            </p>
          ) : null}
          <ol className="list-decimal space-y-1 pl-5 text-ink">
            {answer.do_next.map((d, i) => (
              <li key={i}>{d}</li>
            ))}
          </ol>
          {answer.reply_draft ? <CodeBlock title="Draft reply" body={answer.reply_draft} /> : null}
          {answer.finding_ids.length ? <p className="font-mono text-xs text-ink-3">Based on {answer.finding_ids.join(", ")}</p> : null}
        </div>
      ) : null}
    </div>
  );
}

/* ------------------------------------------------------------------ *
 * The report
 * ------------------------------------------------------------------ */

export function GuideView({ guide, cached = false }: { guide: Guide; cached?: boolean }) {
  const g = guide;
  const def = g.routes.find((r) => r.is_default) ?? g.routes[0];
  const [routeId, setRouteId] = useState(def?.id ?? "");
  const [open, setOpen] = useState<Record<string, boolean>>({});
  const [tier, setTier] = useState<Tier | "all">("all");

  const byId = useMemo(() => new Map(g.findings.map((f) => [f.id, f])), [g.findings]);
  const probes = useMemo(() => new Map(g.probes.map((p) => [p.id, p])), [g.probes]);
  const route = g.routes.find((r) => r.id === routeId) ?? def;
  const clock = g.clocks.find((c) => c.route_id === route?.id);
  const steps = useMemo(() => {
    const m = new Map(g.steps.map((s) => [s.id, s]));
    return (route?.step_ids ?? []).map((id) => m.get(id)).filter((s): s is StepDraft => !!s);
  }, [g.steps, route]);

  const counts = tierCounts(g.findings);
  const ceilingIndex = CEILING.findIndex((c) => c.key === g.agent_ceiling); // -1 when the agent can do nothing
  const date = g.generated_at.slice(0, 10);
  const managed = g.composio.status === "managed" && !!g.composio.slug;
  const origin = typeof window === "undefined" ? "" : window.location.origin;
  const ledger = tier === "all" ? g.findings : g.findings.filter((f) => f.tier === tier);
  const secondChecked = g.findings.filter((f) => f.second);

  return (
    <article className="mx-auto max-w-5xl px-4 pb-10 sm:px-6">
      {/* ---------- masthead ---------- */}
      <header className="pt-8 sm:pt-12">
        <p className="stamp flex flex-wrap gap-x-3 gap-y-1 text-ink-3">
          <span>Field report</span>
          <span>Investigated {date}</span>
          <span>{g.origin === "library" ? "Library" : "Live run"}</span>
          <span>
            {g.run.pages_read} pages · {g.run.probes} probes · {Math.round(g.run.duration_ms / 1000)}s
          </span>
        </p>
        <div className="mt-3 flex flex-wrap items-end justify-between gap-x-6 gap-y-3">
          <h1 className="font-display text-4xl font-semibold tracking-tight text-ink sm:text-5xl">{g.app_name}</h1>
          <div className="flex flex-wrap gap-2">
            <CopyButton text={() => `${window.location.origin}/g/${g.slug}`} label="Copy link" />
            <CopyButton text={() => guideToMarkdown(g, origin)} label="Copy as Markdown" />
            <CopyButton text={() => agentPrompt(g, origin)} label="Hand to your agent" className="border-agent text-agent hover:border-agent hover:text-agent" />
          </div>
        </div>
        <p className="mt-2 max-w-3xl text-ink-2">{g.one_liner}</p>

        {cached ? (
          <p className="mt-4 rounded-md border border-rule bg-card px-3.5 py-2.5 text-sm text-ink-2">
            This is the saved report from {date}. Provider programmes change.{" "}
            <Link href={`/scout?q=${encodeURIComponent(g.app_name)}&force=1`} className="font-medium text-ink underline decoration-rule underline-offset-4 hover:decoration-ink">
              Run the investigation again, live
            </Link>
            .
          </p>
        ) : null}

        <p className="mt-7 max-w-4xl font-display text-2xl leading-snug font-medium tracking-tight text-ink sm:text-[1.9rem]">{g.headline}</p>

        <div className="mt-5 flex flex-wrap items-center gap-x-5 gap-y-2 text-sm">
          <span className="inline-flex items-center gap-2 rounded-full border border-ink px-3 py-1 font-medium text-ink">
            {ARCHETYPE_META[g.archetype].label}
            <span className="font-normal text-ink-2">{ARCHETYPE_META[g.archetype].blurb}</span>
          </span>
          {g.supports_oauth === "no" ? <span className="font-medium text-signal">No third-party OAuth found</span> : null}
          <span className="flex flex-wrap gap-x-3 gap-y-1">
            {counts.map(([t, n]) => (
              <TierBadge key={t} tier={t} count={n} />
            ))}
          </span>
        </div>
      </header>

      {/* ---------- two clocks ---------- */}
      <section className="mt-9" aria-labelledby="clocks">
        <h2 id="clocks" className="sr-only">
          How long it takes
        </h2>
        {g.routes.length > 1 ? (
          <div role="tablist" aria-label="Which path are you on?" className="flex flex-wrap gap-2">
            {g.routes.map((r) => (
              <button
                key={r.id}
                role="tab"
                type="button"
                aria-selected={r.id === route?.id}
                onClick={() => setRouteId(r.id)}
                className={`cursor-pointer rounded-t-md border border-b-0 px-3.5 py-2 text-sm transition-colors ${
                  r.id === route?.id ? "border-ink bg-ink text-paper" : "border-rule bg-card text-ink-2 hover:border-ink hover:text-ink"
                }`}
              >
                {r.label}
                {r.is_default ? <span className="ml-1.5 opacity-70">· usual</span> : null}
              </button>
            ))}
          </div>
        ) : null}
        <div className={`overflow-hidden rounded-lg border border-ink bg-card ${g.routes.length > 1 ? "rounded-tl-none" : ""}`}>
          {route ? (
            <p className="border-b border-rule px-5 py-3 text-sm text-ink-2 sm:px-6">
              <span className="font-medium text-ink">{route.when}</span> {route.outcome}
            </p>
          ) : null}
          <div className="flex flex-col divide-y divide-rule sm:flex-row sm:divide-x sm:divide-y-0">
            <ClockTile kicker="Until your first working token" span={clock?.first_token ?? null} missing="The report does not mark a first-token step on this path." />
            <ClockTile kicker="Until any customer can connect" span={clock?.total ?? null} missing="No steps on this path." showCost />
          </div>
          <Runway steps={steps} />
          {clock ? (
            <p className="border-t border-rule px-5 py-2.5 text-xs text-ink-3 sm:px-6">
              Totals are added up by code from the steps below, never stated by a model. {Math.round(clock.grounded * 100)}% of this path&apos;s time estimates rest on a
              source; the rest are the editor&apos;s estimates and are marked as such.
            </p>
          ) : null}
        </div>
      </section>

      {/* ---------- handoff + composio ---------- */}
      <section className="mt-6 grid gap-4 lg:grid-cols-5">
        <div className="rounded-lg border border-rule bg-card p-5 lg:col-span-3">
          <p className="stamp text-ink-3">The handoff line: how far an agent gets alone</p>
          <ol className="mt-3 grid grid-cols-3 gap-1" aria-label={`Agent reach: ${CEILING[ceilingIndex]?.label ?? "nothing"}`}>
            {CEILING.map((c, i) => (
              <li key={c.key} className="text-center">
                <div className={`h-2 rounded-sm ${i <= ceilingIndex ? "bg-agent" : "bg-rule-2"}`} />
                <span className={`mt-1.5 block text-xs ${i === ceilingIndex ? "font-semibold text-agent" : "text-ink-3"}`}>{c.label}</span>
              </li>
            ))}
          </ol>
          <p className="mt-3 text-sm text-ink-2">{CEILING[ceilingIndex]?.blurb ?? NO_CEILING}</p>
          <p className="mt-2 text-[0.95rem] leading-relaxed text-ink">{g.agent_summary}</p>
          {clock && clock.total.agent_min.max > 0 ? (
            <p className="mt-2 text-sm text-ink-2">
              On this path: {fmtMinutes(clock.total.agent_min)} the agent can do unattended, {fmtMinutes(clock.total.human_min)} needs a person.
            </p>
          ) : null}
          <p className="mt-3 text-sm text-ink-2">
            <span className="font-medium text-ink">Who does the setup:</span> {g.who_sets_up_note}
          </p>
        </div>
        <div className="rounded-lg border border-signal/40 bg-card p-5 lg:col-span-2">
          <p className="stamp text-signal">Most likely to cost you weeks</p>
          <p className="mt-2 text-[0.95rem] leading-relaxed text-ink">{g.biggest_risk}</p>
        </div>
      </section>

      <section className="mt-4 rounded-lg border border-rule bg-card p-5">
        <div className="flex flex-wrap items-center gap-3">
          <p className="stamp text-ink-3">On Composio</p>
          <span className={`stamp rounded-full px-2.5 py-1 ${managed ? "bg-tested text-white" : g.composio.status === "byo" ? "bg-ink text-paper" : "border border-rule text-ink-2"}`}>
            {managed ? "Managed OAuth app available" : g.composio.status === "byo" ? "Bring your own OAuth app" : g.composio.status === "managed" ? "Related managed apps" : "Not in the directory"}
          </span>
          {g.composio.toolkit_url ? (
            <a href={g.composio.toolkit_url} target="_blank" rel="noreferrer" className="text-sm text-ink-2 underline decoration-rule underline-offset-4 hover:text-ink">
              Toolkit page
            </a>
          ) : null}
        </div>
        <p className="mt-2 text-[0.95rem] leading-relaxed text-ink">{composioLine(g)}</p>
        {managed ? (
          <p className="mt-1 text-sm text-ink-2">So the clocks above are the cost of owning the app yourself, not of shipping. Start the long waits now if you will want your own.</p>
        ) : (
          <div className="mt-3">
            <CodeBlock title="Plug your credentials into Composio" lang="ts" body={composioSnippet(g.composio.slug, g.app_name)} />
          </div>
        )}
      </section>

      {/* ---------- steps ---------- */}
      <section className="mt-12" aria-labelledby="steps">
        <SectionTitle kicker={route ? `Path: ${route.label}` : "Path"} title="Step by step">
          <span id="steps">Each step says who does it, how long it takes, and what stands behind it. Open the receipts before you rely on a number.</span>
        </SectionTitle>
        <ol className="space-y-3">
          {steps.map((s, i) => {
            const cited = s.finding_ids.map((id) => byId.get(id)).filter((f): f is Finding => !!f);
            const stepCounts = tierCounts(cited);
            const isOpen = !!open[s.id];
            const hasArtifact = s.artifact.format !== "none" && s.artifact.body.trim().length > 0;
            return (
              <li key={s.id} className="rounded-lg border border-rule bg-card">
                <div className="p-4 sm:p-5">
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
                    <span className="font-display text-xl font-semibold text-ink-3">{i + 1}</span>
                    <span className={`stamp rounded-full px-2.5 py-1 ${ACTOR[s.actor].chip}`}>{ACTOR[s.actor].label}</span>
                    <h3 className="text-lg font-semibold tracking-tight text-ink">{s.title}</h3>
                    {s.milestone !== "none" ? (
                      <span className="stamp rounded-full border border-tested px-2.5 py-1 text-tested">{s.milestone === "first_token" ? "⚑ First working token" : "⚑ Any customer can connect"}</span>
                    ) : null}
                  </div>
                  <p className="mt-1.5 flex flex-wrap gap-x-3 text-sm text-ink-2">
                    {s.hands_on_minutes.max > 0 ? <span className="font-medium text-ink">{fmtMinutes(s.hands_on_minutes)} hands-on</span> : null}
                    {s.wait_days.max > 0 ? <span className="font-medium text-report">wait {fmtDays(s.wait_days)}</span> : null}
                    {s.cost_usd.max > 0 ? (
                      <span className="font-medium text-ink">
                        {fmtCost(s.cost_usd)}
                        {s.cost_usd.note ? ` (${s.cost_usd.note})` : ""}
                      </span>
                    ) : s.cost_usd.note ? (
                      <span>{s.cost_usd.note}</span>
                    ) : null}
                    <span className="text-ink-3">{BASIS[s.estimate_basis]}</span>
                  </p>
                  <p className="mt-3 max-w-3xl text-[0.95rem] leading-relaxed text-ink">{s.detail}</p>
                  {s.agent_assist ? (
                    <p className="mt-2 max-w-3xl text-sm leading-relaxed text-ink-2">
                      <span className="font-medium text-agent">An agent can prepare this:</span> {s.agent_assist}
                    </p>
                  ) : null}
                  {hasArtifact ? (
                    <div className="mt-3">
                      <CodeBlock title={s.artifact.title || "Ready to paste"} lang={s.artifact.format} body={s.artifact.body.trim()} />
                    </div>
                  ) : null}
                  {s.blockers.length ? (
                    <ul className="mt-3 space-y-2">
                      {s.blockers.map((b, k) => (
                        <li key={k} className="rounded-md border border-rule-2 bg-paper px-3 py-2 text-sm">
                          <span className="font-medium text-signal">If you see:</span> <span className="text-ink">{b.symptom}</span>
                          <br />
                          <span className="font-medium text-ink">Fix:</span> <span className="text-ink-2">{b.fix}</span>
                        </li>
                      ))}
                    </ul>
                  ) : null}
                </div>
                <div className="border-t border-rule-2 px-4 py-2.5 sm:px-5">
                  {cited.length ? (
                    <button
                      type="button"
                      aria-expanded={isOpen}
                      onClick={() => setOpen((o) => ({ ...o, [s.id]: !o[s.id] }))}
                      className="flex w-full cursor-pointer flex-wrap items-center gap-x-4 gap-y-1 text-left text-sm text-ink-2 hover:text-ink"
                    >
                      <span className="font-medium">{isOpen ? "Hide receipts" : "Show receipts"}</span>
                      {stepCounts.map(([t, n]) => (
                        <TierBadge key={t} tier={t} count={n} />
                      ))}
                    </button>
                  ) : (
                    <p className="flex items-center gap-2 text-sm text-ink-3">
                      <TierDot tier="inferred" /> No finding supports this step. Treat it as the editor&apos;s judgement.
                    </p>
                  )}
                  {isOpen ? (
                    <ul className="rise mt-3 mb-2 space-y-2">
                      {cited.map((f) => (
                        <FindingCard key={f.id} f={f} probes={probes} />
                      ))}
                    </ul>
                  ) : null}
                </div>
              </li>
            );
          })}
        </ol>
      </section>

      {/* ---------- nuances ---------- */}
      {g.nuances.length ? (
        <section className="mt-12">
          <SectionTitle kicker="After the token works" title="Things that bite later" />
          <ul className="grid gap-3 sm:grid-cols-2">
            {g.nuances.map((n, i) => {
              const cited = n.finding_ids.map((id) => byId.get(id)).filter((f): f is Finding => !!f);
              return (
                <li key={i} className="rounded-lg border border-rule bg-card p-4">
                  <h3 className="font-semibold text-ink">{n.title}</h3>
                  <p className="mt-1 text-[0.93rem] leading-relaxed text-ink-2">{n.detail}</p>
                  <p className="mt-2 flex flex-wrap gap-x-3 gap-y-1">
                    {cited.length ? (
                      cited.map((f) => (
                        <a key={f.id} href={`#finding-${f.id}`} onClick={() => setTier("all")} className="inline-flex items-center gap-1.5 font-mono text-xs text-ink-3 hover:text-ink">
                          <TierDot tier={f.tier} />
                          {f.id}
                        </a>
                      ))
                    ) : (
                      <span className="inline-flex items-center gap-1.5 text-xs text-ink-3">
                        <TierDot tier="inferred" /> no supporting finding
                      </span>
                    )}
                  </p>
                </li>
              );
            })}
          </ul>
        </section>
      ) : null}

      {/* ---------- unknowns ---------- */}
      <section className="mt-12">
        <SectionTitle kicker="Honest gaps" title="What this report could not establish">
          Nothing below was verified. Each comes with the way to find out.
        </SectionTitle>
        {g.unknowns.length ? (
          <ul className="space-y-2">
            {g.unknowns.map((u, i) => (
              <li key={i} className="rounded-lg border border-dashed border-ink-3 bg-card/60 p-4">
                <h3 className="font-semibold text-ink">{u.question}</h3>
                <p className="mt-1 text-[0.93rem] leading-relaxed text-ink-2">{u.why_it_matters}</p>
                <p className="mt-1 text-[0.93rem] leading-relaxed text-ink-2">
                  <span className="font-medium text-ink">To find out:</span> {u.how_to_find_out}
                </p>
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-sm text-ink-2">The editor listed none. That is unusual; read the evidence ledger with that in mind.</p>
        )}
      </section>

      {/* ---------- probes ---------- */}
      {g.probes.length ? (
        <section className="mt-12">
          <SectionTitle kicker="Setup attempts" title="What we tested ourselves">
            Requests our code sent to the provider&apos;s live OAuth endpoints, without an account. No model wrote these results.
          </SectionTitle>
          <ul className="space-y-2">
            {g.probes.map((p) => (
              <li key={p.id} className="rounded-lg border border-rule bg-card">
                <details>
                  <summary className="flex cursor-pointer flex-wrap items-center gap-x-3 gap-y-1 px-4 py-3">
                    <span className={`stamp rounded px-1.5 py-0.5 text-white ${p.ok ? "bg-tested" : "bg-ink-3"}`}>{p.status ?? "—"}</span>
                    <span className="font-mono text-xs break-all text-ink-2">
                      {p.method} {p.target}
                    </span>
                    <span className="w-full text-[0.93rem] text-ink sm:w-auto">{p.summary}</span>
                  </summary>
                  {p.raw ? <pre className="max-h-64 overflow-auto border-t border-rule-2 px-4 py-3 font-mono text-xs whitespace-pre-wrap text-ink-2">{p.raw}</pre> : null}
                </details>
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      {/* ---------- corrections ---------- */}
      <section className="mt-12">
        <SectionTitle kicker="Checks during this run" title="Caught and corrected">
          {g.run.rejected_quotes} quote{g.run.rejected_quotes === 1 ? "" : "s"} failed the page check. {secondChecked.length} claim{secondChecked.length === 1 ? "" : "s"} about time,
          cost or limits went to an independent second check: {secondChecked.filter((f) => f.second?.verdict === "confirmed").length} confirmed,{" "}
          {secondChecked.filter((f) => f.second?.verdict === "disputed").length} disputed, {secondChecked.filter((f) => f.second?.verdict === "unconfirmed").length} could not be
          settled.
        </SectionTitle>
        {g.corrections.length ? (
          <ul className="space-y-2">
            {g.corrections.map((c, i) => (
              <li key={i} className="rounded-lg border border-rule bg-card p-4 text-[0.93rem] leading-relaxed">
                <p className="stamp text-signal">{c.kind.replace(/_/g, " ")}</p>
                <p className="mt-1 font-medium text-ink">{c.what}</p>
                <p className="mt-1 text-ink-2">{c.detail}</p>
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-sm text-ink-2">Nothing needed correcting in this run. Every quote the agents offered was on the page they named.</p>
        )}
      </section>

      {/* ---------- ledger ---------- */}
      <section className="mt-12" aria-labelledby="ledger">
        <SectionTitle kicker="Receipts" title="Evidence ledger">
          <span id="ledger">Every claim the report rests on. The model writes the sentence; code decides the tag by checking the quote against the page.</span>
        </SectionTitle>
        <div className="mb-3 flex flex-wrap gap-2" role="group" aria-label="Filter by evidence">
          <button
            type="button"
            aria-pressed={tier === "all"}
            onClick={() => setTier("all")}
            className={`cursor-pointer rounded-full border px-3 py-1 text-sm ${tier === "all" ? "border-ink bg-ink text-paper" : "border-rule bg-card text-ink-2 hover:border-ink"}`}
          >
            All {g.findings.length}
          </button>
          {counts.map(([t, n]) => (
            <button
              key={t}
              type="button"
              aria-pressed={tier === t}
              onClick={() => setTier(t)}
              title={TIER_META[t].meaning}
              className={`flex cursor-pointer items-center gap-1.5 rounded-full border px-3 py-1 text-sm ${tier === t ? "border-ink bg-ink text-paper" : "border-rule bg-card text-ink-2 hover:border-ink"}`}
            >
              <TierDot tier={t} className={tier === t ? "border-paper" : ""} />
              {TIER_META[t].label} {n}
            </button>
          ))}
        </div>
        {tier !== "all" ? <p className="mb-3 text-sm text-ink-2">{TIER_META[tier].meaning}</p> : null}
        <ul className="space-y-2">
          {ledger.map((f) => (
            <FindingCard key={f.id} f={f} probes={probes} />
          ))}
        </ul>
      </section>

      {/* ---------- stuck ---------- */}
      <section className="mt-12">
        <SectionTitle kicker="When it goes wrong" title="Stuck on a step?" />
        <Stuck guide={g} />
      </section>

      {/* ---------- log + exports ---------- */}
      <section className="mt-12">
        <SectionTitle kicker="How this report was made" title="Investigation log">
          {g.run.searches} searches ({g.run.search_backend === "tavily" ? "web" : "Hacker News and Stack Overflow only"}), {g.run.pages_read} pages read, {g.run.probes} live probes,{" "}
          {g.run.model_calls} model calls on {g.model}, {Math.round(g.run.duration_ms / 1000)} seconds.
        </SectionTitle>
        <details className="rounded-lg border border-rule bg-card">
          <summary className="cursor-pointer px-4 py-3 text-sm font-medium text-ink">Show all {g.log.length} events</summary>
          <ol className="max-h-[28rem] overflow-auto border-t border-rule-2 px-4 py-3 font-mono text-xs leading-relaxed">
            {g.log.map((l, i) => (
              <li key={i} className={`flex gap-3 ${l.kind === "stage" ? "mt-2 font-semibold text-ink" : l.kind === "rejected" || l.kind === "error" ? "text-signal" : "text-ink-2"}`}>
                <span className="w-12 shrink-0 text-right text-ink-3">{(l.ms / 1000).toFixed(1)}s</span>
                <span className="w-16 shrink-0 text-ink-3">{l.lane}</span>
                <span className="w-16 shrink-0">{l.kind}</span>
                <span className="min-w-0 break-words">{l.url && l.kind === "read" ? `${hostOfUrl(l.url)} · ${l.text}` : l.text}</span>
              </li>
            ))}
          </ol>
        </details>
        <p className="mt-4 flex flex-wrap gap-x-5 gap-y-2 text-sm text-ink-2">
          <a href={`/g/${g.slug}/guide.md`} className="underline decoration-rule underline-offset-4 hover:text-ink">
            Markdown
          </a>
          <a href={`/g/${g.slug}/guide.json`} className="underline decoration-rule underline-offset-4 hover:text-ink">
            JSON with full evidence
          </a>
          <a href={`/g/${g.slug}/guide.md?for=agent`} className="underline decoration-rule underline-offset-4 hover:text-ink">
            Agent-ready prompt
          </a>
          <Link href={`/scout?q=${encodeURIComponent(g.app_name)}&force=1`} className="underline decoration-rule underline-offset-4 hover:text-ink">
            Re-run this investigation
          </Link>
        </p>
      </section>
    </article>
  );
}
