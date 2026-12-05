import Link from "next/link";
import { cache, Suspense } from "react";
import { clockOf, Library, sortByWait } from "@/components/library";
import { ScoutForm } from "@/components/scout-form";
import { SectionTitle, TierBadge } from "@/components/ui";
import { fmtDays, fmtMinutes } from "@/lib/clocks";
import { DIRECTORY_META } from "@/lib/composio";
import { listAll } from "@/lib/store";
import { TIER_META, TIER_ORDER, type Guide } from "@/lib/types";

const loadAll = cache(listAll);

const EXAMPLES = ["Calendly", "Pipedrive", "Figma", "Asana", "Typeform"];

export default function Home() {
  return (
    <>
      <section className="mx-auto max-w-6xl px-4 pt-12 pb-4 sm:px-6 sm:pt-20">
        <p className="stamp text-ink-3">Field reports on OAuth app setup and approval</p>
        <h1 className="mt-3 max-w-4xl font-display text-5xl leading-[1.02] font-semibold tracking-tight text-ink sm:text-7xl">
          An afternoon, <span className="italic text-signal">or a quarter?</span>
        </h1>
        <p className="mt-5 max-w-2xl text-lg leading-relaxed text-ink-2">
          Before you promise an integration, send a scout. An agent walks the provider&apos;s OAuth setup and approval path, tests what it can without an account, and comes back
          with a map: your effort, their wait, what an agent can do for you, and a receipt for every claim.
        </p>
        <div className="mt-8 max-w-2xl">
          <ScoutForm examples={EXAMPLES} />
        </div>
        <Suspense fallback={<div className="mt-12 h-40" />}>
          <Contrast />
        </Suspense>
      </section>

      <section id="library" className="mx-auto mt-16 max-w-6xl px-4 sm:px-6">
        <SectionTitle kicker="The library" title="Same question, very different answers">
          Every report on one time axis, sorted by how long you wait before any customer can connect. Solid means your effort; hatched means waiting on someone else. Each was
          produced by the same pipeline that runs live.
        </SectionTitle>
        <Suspense fallback={<p className="text-ink-2">Loading reports…</p>}>
          <LibrarySection />
        </Suspense>
      </section>

      <section id="method" className="mx-auto mt-20 max-w-6xl px-4 sm:px-6">
        <SectionTitle kicker="Method" title="How to read a report">
          A setup guide that is confidently wrong costs more than no guide. So the report is built around what was checked, and by what.
        </SectionTitle>
        <div className="grid gap-4 lg:grid-cols-3">
          <div className="rounded-lg border border-rule bg-card p-5">
            <h3 className="font-display text-xl font-semibold text-ink">Two clocks, not a difficulty badge</h3>
            <p className="mt-2 text-[0.95rem] leading-relaxed text-ink-2">
              “Medium difficulty” hides the only thing that matters for planning. A Google app can take forty minutes of work and eight weeks of waiting. Reports keep hands-on
              time and calendar time apart, and mark two moments: your first working token, and the day any customer can connect.
            </p>
            <div className="mt-4 space-y-1.5 text-sm text-ink-2">
              <p className="flex items-center gap-2">
                <span aria-hidden className="inline-block h-3 w-8 rounded-[2px] bg-ink" /> your hands-on time
              </p>
              <p className="flex items-center gap-2">
                <span aria-hidden className="hatch inline-block h-3 w-8 rounded-[2px] border border-report text-report" /> waiting on the provider
              </p>
            </div>
            <p className="mt-3 text-sm text-ink-3">A model estimates each step. Code adds them up. No model states a total.</p>
          </div>

          <div className="rounded-lg border border-rule bg-card p-5">
            <h3 className="font-display text-xl font-semibold text-ink">A receipt for every claim</h3>
            <p className="mt-2 text-[0.95rem] leading-relaxed text-ink-2">The agent writes the sentence. Code decides the tag, by looking for the quoted words on the page it fetched.</p>
            <ul className="mt-3 space-y-2">
              {TIER_ORDER.map((t) => (
                <li key={t} className="text-sm leading-snug text-ink-2">
                  <TierBadge tier={t} />
                  <span className="mt-0.5 block">{TIER_META[t].meaning}</span>
                </li>
              ))}
            </ul>
          </div>

          <div className="rounded-lg border border-rule bg-card p-5">
            <h3 className="font-display text-xl font-semibold text-ink">The handoff line</h3>
            <p className="mt-2 text-[0.95rem] leading-relaxed text-ink-2">
              Every step names who does it: you, an agent, the provider, or each customer&apos;s admin. Where a person has to click, the agent still prepares what they paste: the
              form values, the scope justification, the email to the review team.
            </p>
            <p className="mt-3 text-[0.95rem] leading-relaxed text-ink-2">
              The scout also attempts the first step itself. It reads the provider&apos;s OAuth metadata, checks the endpoints are alive, and tries to register a client where the
              provider advertises that. Sometimes that works, and the agent can do the whole setup alone.
            </p>
            <p className="mt-3 text-sm text-ink-3">
              Grounded in Composio&apos;s directory: {DIRECTORY_META.managed} toolkits have a managed OAuth app, {DIRECTORY_META.byo} need your own. Each report says which side
              you are on.
            </p>
          </div>
        </div>

        <ol className="mt-4 grid gap-px overflow-hidden rounded-lg border border-rule bg-rule text-sm sm:grid-cols-2 lg:grid-cols-7">
          {[
            ["Plan", "model", "Which hosts to probe, which docs to open, what to search."],
            ["Probe", "code", "Discovery, client registration and endpoint checks against the live servers."],
            ["Read", "model × 3", "Setup, approval and field investigators read pages and record findings."],
            ["Quote gate", "code", "Each quote is looked up on its page. Not there: rejected and sent back once."],
            ["Second check", "model + code", "Claims that drive time or cost get an independent search and a verdict."],
            ["Write", "model", "One editor turns findings into steps, routes and ready-to-paste material."],
            ["Add up", "code", "Clock arithmetic, evidence tags, the corrections log."],
          ].map(([name, who, what], i) => (
            <li key={name} className="bg-card p-4">
              <p className="stamp text-ink-3">
                {i + 1} · {who}
              </p>
              <p className="mt-1 font-semibold text-ink">{name}</p>
              <p className="mt-1 leading-snug text-ink-2">{what}</p>
            </li>
          ))}
        </ol>
        <p className="mt-4 text-sm text-ink-2">
          What the checks caught across the library, and what could not be verified, is on the{" "}
          <Link href="/audit" className="font-medium text-ink underline decoration-rule underline-offset-4 hover:decoration-ink">
            audit page
          </Link>
          .
        </p>
      </section>
    </>
  );
}

async function LibrarySection() {
  const guides = await loadAll();
  const claims = guides.reduce((n, g) => n + g.findings.length, 0);
  const strong = guides.reduce((n, g) => n + g.findings.filter((f) => f.tier === "probed" || f.tier === "quoted").length, 0);
  const rejected = guides.reduce((n, g) => n + g.run.rejected_quotes, 0);
  return (
    <>
      <Library guides={guides} />
      {guides.length ? (
        <p className="mt-3 text-sm text-ink-3">
          {guides.length} reports, {claims} claims. {strong} rest on a live probe or a verified quote from the provider; {rejected} quotes were rejected along the way. Times are
          for the usual production path of each app.
        </p>
      ) : null}
    </>
  );
}

/** The headline's two answers, taken from whatever is in the library right now. */
async function Contrast() {
  const guides = sortByWait(await loadAll()).filter((g) => clockOf(g));
  if (guides.length < 2) return <div className="mt-12" />;
  const quick = guides[0];
  const slow = guides[guides.length - 1];
  return (
    <div className="mt-12 grid gap-4 sm:grid-cols-2">
      <Specimen g={quick} label="An afternoon" />
      <Specimen g={slow} label="A quarter" />
    </div>
  );
}

function Specimen({ g, label }: { g: Guide; label: string }) {
  const c = clockOf(g);
  if (!c) return null;
  const waits = c.total.wait_days.max > 0;
  return (
    <Link href={`/g/${g.slug}`} className="group block rounded-lg border border-ink bg-card p-5 transition-transform hover:-translate-y-0.5">
      <p className="stamp flex justify-between text-ink-3">
        <span>{label}</span>
        <span>Report →</span>
      </p>
      <p className="mt-2 font-display text-2xl font-semibold tracking-tight text-ink">{g.app_name}</p>
      <div className="mt-3 flex h-3 overflow-hidden rounded-sm">
        <span className="bg-ink" style={{ width: waits ? "9%" : "100%" }} />
        {waits ? <span className="hatch flex-1 border border-l-0 border-report text-report" /> : null}
      </div>
      <p className="mt-2.5 text-[0.95rem] text-ink-2">
        <span className="font-medium text-ink">{fmtMinutes(c.total.hands_on_min)}</span> of your time,{" "}
        <span className={`font-medium ${waits ? "text-report" : "text-tested"}`}>{waits ? `${fmtDays(c.total.wait_days)} of waiting` : "no waiting"}</span>
      </p>
      <p className="mt-1.5 line-clamp-2 text-sm leading-snug text-ink-3">{g.headline}</p>
    </Link>
  );
}
