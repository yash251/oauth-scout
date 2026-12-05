import Link from "next/link";
import { cache, Suspense } from "react";
import { Library } from "@/components/library";
import { ScoutForm } from "@/components/scout-form";
import { SectionTitle, TierBadge } from "@/components/ui";
import { DIRECTORY_META } from "@/lib/composio";
import { listAll } from "@/lib/store";
import { TIER_META, TIER_ORDER } from "@/lib/types";

const loadAll = cache(listAll);

const EXAMPLES = ["Calendly", "Pipedrive", "Figma", "Asana", "Typeform"];

export default function Home() {
  return (
    <>
      <section className="mx-auto max-w-6xl px-4 pt-10 sm:px-6 sm:pt-14">
        <div className="grid gap-8 lg:grid-cols-12 lg:items-end">
          <div className="lg:col-span-7">
            <h1 className="text-[2.6rem] leading-none font-semibold tracking-[-0.04em] text-ink sm:text-6xl">
              An afternoon,
              <br />
              or a quarter?
            </h1>
            <p className="mt-4 max-w-[48ch] text-base leading-relaxed text-ink-2">
              Before you promise an integration, send an agent down the provider&apos;s OAuth setup and approval path. It tests what it can without an account and reports how long it
              takes, what stands behind each claim, and where you take over.
            </p>
          </div>
          <div className="lg:col-span-5">
            <ScoutForm examples={EXAMPLES} />
          </div>
        </div>
      </section>

      <section id="library" className="mx-auto mt-10 max-w-6xl px-4 sm:mt-12 sm:px-6">
        <h2 className="sr-only">The library</h2>
        <Suspense fallback={<p className="border-t border-ink py-6 text-ink-2">Loading reports…</p>}>
          <LibrarySection />
        </Suspense>
      </section>

      <section id="method" className="mx-auto mt-20 max-w-6xl px-4 sm:px-6">
        <SectionTitle kicker="Method" title="How to read a report">
          A setup guide that is confidently wrong costs more than no guide. So the report is built around what was checked, and by what.
        </SectionTitle>

        <div className="grid gap-x-10 border-t border-rule-2 py-5 lg:grid-cols-12">
          <h3 className="font-semibold tracking-tight text-ink lg:col-span-4">Two clocks, not a difficulty badge</h3>
          <div className="mt-2 lg:col-span-8 lg:mt-0">
            <p className="max-w-[68ch] text-[0.95rem] leading-relaxed text-ink-2">
              “Medium difficulty” hides the only thing that matters for planning. A Google app can take forty minutes of work and eight weeks of waiting. Reports keep hands-on time
              and calendar time apart, and mark two moments: your first working token, and the day any customer can connect.
            </p>
            <p className="mt-3 flex flex-wrap gap-x-6 gap-y-1.5 text-[0.8125rem] text-ink-2">
              <span className="flex items-center gap-2">
                <span aria-hidden className="inline-block h-2.5 w-8 bg-ink" /> your hands-on time
              </span>
              <span className="flex items-center gap-2">
                <span aria-hidden className="hatch inline-block h-2.5 w-8 border border-ink text-ink" /> waiting on someone else
              </span>
            </p>
            <p className="mt-3 text-[0.8125rem] text-ink-3">A model estimates each step. Code adds them up. No model states a total.</p>
          </div>
        </div>

        <div className="grid gap-x-10 border-t border-rule-2 py-5 lg:grid-cols-12">
          <h3 className="font-semibold tracking-tight text-ink lg:col-span-4">A receipt for every claim</h3>
          <div className="mt-2 lg:col-span-8 lg:mt-0">
            <p className="max-w-[68ch] text-[0.95rem] leading-relaxed text-ink-2">The agent writes the sentence. Code decides the mark, by looking for the quoted words on the page it fetched.</p>
            <ul className="mt-3">
              {TIER_ORDER.map((t) => (
                <li key={t} className="grid gap-x-4 border-t border-rule-2 py-2 text-[0.8125rem] leading-snug text-ink-2 sm:grid-cols-[8.5rem_minmax(0,1fr)]">
                  <TierBadge tier={t} />
                  <span>{TIER_META[t].meaning}</span>
                </li>
              ))}
            </ul>
          </div>
        </div>

        <div className="grid gap-x-10 border-t border-rule-2 py-5 lg:grid-cols-12">
          <h3 className="font-semibold tracking-tight text-ink lg:col-span-4">The handoff line</h3>
          <div className="mt-2 max-w-[68ch] space-y-3 text-[0.95rem] leading-relaxed text-ink-2 lg:col-span-8 lg:mt-0">
            <p>
              Every step names who does it: you, an agent, the provider, or each customer&apos;s admin. Where a person has to click, the agent still prepares what they paste: the
              form values, the scope justification, the email to the review team.
            </p>
            <p>
              The agent also attempts the first step itself. It reads the provider&apos;s OAuth metadata, checks the endpoints are alive, and tries to register a client where the
              provider advertises that. Sometimes that works, and the agent can do the whole setup alone.
            </p>
            <p className="text-[0.8125rem] text-ink-3">
              Grounded in Composio&apos;s directory: {DIRECTORY_META.managed} toolkits have a managed OAuth app, {DIRECTORY_META.byo} need your own. Each report says which side you
              are on.
            </p>
          </div>
        </div>

        <div className="grid gap-x-10 border-t border-rule-2 pt-5 lg:grid-cols-12">
          <h3 className="font-semibold tracking-tight text-ink lg:col-span-4">The pipeline, and who decides what</h3>
          <ol className="mt-2 lg:col-span-8 lg:mt-0">
            {[
              ["Plan", "model", "Which hosts to probe, which docs to open, what to search."],
              ["Probe", "code", "Discovery, client registration and endpoint checks against the live servers."],
              ["Read", "model × 3", "Setup, approval and field investigators read pages and record findings."],
              ["Quote gate", "code", "Each quote is looked up on its page. Not there: rejected and sent back once."],
              ["Second check", "model + code", "Claims that drive time or cost get an independent search and a verdict."],
              ["Write", "model", "One editor turns findings into steps, routes and ready-to-paste material."],
              ["Add up", "code", "Clock arithmetic, evidence marks, the corrections log."],
            ].map(([name, who, what], i) => (
              <li key={name} className="grid grid-cols-[1.5rem_minmax(0,1fr)] gap-x-3 border-b border-rule-2 py-2 text-[0.875rem] sm:grid-cols-[1.5rem_7rem_7rem_minmax(0,1fr)]">
                <span className="num font-mono text-[0.8125rem] text-ink-3">{String(i + 1).padStart(2, "0")}</span>
                <span className="font-medium text-ink">{name}</span>
                <span className="stamp pt-[3px] text-ink-3 max-sm:col-start-2">{who}</span>
                <span className="leading-snug text-ink-2 max-sm:col-start-2">{what}</span>
              </li>
            ))}
          </ol>
        </div>
        <p className="mt-4 text-[0.875rem] text-ink-2">
          What the checks caught across the library, and what could not be verified, is on the{" "}
          <Link href="/audit" className="font-medium text-ink underline decoration-rule underline-offset-4 hover:text-accent hover:decoration-accent">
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
        <p className="mt-3 max-w-[92ch] text-[0.8125rem] leading-relaxed text-ink-3">
          {guides.length} reports, {claims} claims. {strong} rest on a live probe or a verified quote from the provider; {rejected} quotes were rejected along the way. Hatched
          bars are waiting on someone else, darker up to the shortest wait found and lighter up to the longest. Times are for the usual production path of each app, produced by the
          same pipeline that runs live.
        </p>
      ) : null}
    </>
  );
}
