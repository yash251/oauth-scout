import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { clockOf } from "@/components/library";
import { hostOfUrl, SectionTitle, TIER_CLASS, TierBadge } from "@/components/ui";
import { loadFieldTests, loadSpotChecks, type SpotCheck } from "@/lib/audit";
import { listAll } from "@/lib/store";
import { TIER_META, TIER_ORDER, type Guide, type Tier } from "@/lib/types";

export const metadata: Metadata = {
  title: "Audit",
  description: "What OAuth Scout's checks caught, what an independent review of a sample found, and what could not be verified.",
};

export default function AuditPage() {
  return (
    <div className="mx-auto max-w-6xl px-4 pt-10 sm:px-6 sm:pt-16">
      <p className="stamp text-ink-3">Audit</p>
      <h1 className="mt-2 max-w-3xl text-4xl leading-[1.02] font-semibold tracking-[-0.04em] text-ink sm:text-5xl">What was checked, what was wrong, what is still open</h1>
      <p className="mt-4 max-w-2xl text-lg leading-relaxed text-ink-2">
        Three layers of checking, from most to least automatic. The numbers on this page are computed from the stored reports each time it loads.
      </p>
      <Suspense fallback={<p className="mt-10 text-ink-2">Adding up the evidence…</p>}>
        <Audit />
      </Suspense>
    </div>
  );
}

/** Darker means stronger evidence. Hatching is reserved for waiting, so it is not used here. */
const TIER_BAR: Record<Tier, string> = {
  probed: "bg-[#18181b]",
  quoted: "bg-[#52525b]",
  reported: "bg-[#a1a1aa]",
  cited: "bg-[#d4d4d8]",
  inferred: "border border-l-0 border-rule bg-card",
};

const VERDICT: Record<SpotCheck["verdict"], { label: string; cls: string }> = {
  holds: { label: "Holds", cls: "border border-ink bg-ink text-paper" },
  partly: { label: "Partly right", cls: "border border-ink text-ink" },
  wrong: { label: "Wrong", cls: "border border-signal bg-signal text-white" },
  could_not_verify: { label: "Could not verify", cls: "border border-dashed border-ink-3 text-ink-2" },
};

async function Audit() {
  const [guides, spot, field] = await Promise.all([listAll(), loadSpotChecks(), loadFieldTests()]);
  const findings = guides.flatMap((g) => g.findings);
  const total = findings.length;
  const byTier = TIER_ORDER.map((t) => [t, findings.filter((f) => f.tier === t).length] as [Tier, number]);
  const rejected = guides.reduce((n, g) => n + g.run.rejected_quotes, 0);
  const seconds = findings.filter((f) => f.second);
  const sv = (v: string) => seconds.filter((f) => f.second?.verdict === v).length;
  const probes = guides.flatMap((g) => g.probes);
  const corrections = guides.flatMap((g) => g.corrections.map((c) => ({ ...c, app: g.app_name, slug: g.slug })));
  const unknowns = guides.reduce((n, g) => n + g.unknowns.length, 0);
  const spotCount = (v: SpotCheck["verdict"]) => spot.filter((s) => s.verdict === v).length;
  // How did the pipeline's own tag do? Join each spot check back to the claim it checked.
  const tierOf = (s: SpotCheck) => guides.find((g) => g.slug === s.slug)?.findings.find((f) => f.id === s.finding_id && f.text === s.claim)?.tier;
  const byTag = (["quoted", "reported"] as const).map((t) => {
    const mine = spot.filter((s) => tierOf(s) === t);
    return { t, checked: mine.length, held: mine.filter((s) => s.verdict === "holds").length };
  });

  return (
    <>
      {/* ---------- layer 1 ---------- */}
      <section className="mt-12">
        <SectionTitle kicker="Layer 1 · code, every claim, every run" title="The quote gate and the live probes">
          A claim that cites a source must hand over the sentence. Code looks for it on the page. Found on the provider&apos;s own domain: Documented. Found elsewhere: Reported.
          Not found: rejected, returned to the agent once, then dropped.
        </SectionTitle>
        <dl className="grid grid-cols-2 gap-x-8 border-t border-rule-2 md:grid-cols-5">
          {[
            [guides.length, "reports"],
            [total, "claims kept"],
            [rejected, "quotes rejected by code"],
            [probes.length, "live probes run"],
            [unknowns, "open questions listed"],
          ].map(([n, label]) => (
            <div key={label} className="border-b border-rule-2 py-3">
              <dd className="num text-[2rem] leading-none font-semibold tracking-[-0.04em] text-ink">{n}</dd>
              <dt className="mt-1 text-[0.8125rem] text-ink-3">{label}</dt>
            </div>
          ))}
        </dl>

        {total > 0 ? (
          <div className="mt-8">
            <p className="stamp text-ink-3">What stands behind the {total} claims</p>
            <div className="mt-2 flex h-4 overflow-hidden" role="img" aria-label={byTier.map(([t, n]) => `${TIER_META[t].label}: ${n}`).join(", ")}>
              {byTier
                .filter(([, n]) => n > 0)
                .map(([t, n]) => (
                  <span key={t} style={{ width: `${(n / total) * 100}%` }} className={TIER_BAR[t]} />
                ))}
            </div>
            <ul className="mt-3 grid gap-x-6 gap-y-2 sm:grid-cols-2 lg:grid-cols-5">
              {byTier.map(([t, n]) => (
                <li key={t} className="text-sm text-ink-2">
                  <TierBadge tier={t} count={n} />
                  <span className="block text-xs leading-snug text-ink-3">
                    {Math.round((n / total) * 100)}% · {TIER_META[t].meaning}
                  </span>
                </li>
              ))}
            </ul>
          </div>
        ) : null}

        <div className="mt-8 overflow-x-auto border-t border-ink">
          <table className="w-full min-w-[46rem] text-left text-sm">
            <thead>
              <tr className="stamp border-b border-rule-2 text-ink-3">
                <th className="py-2.5 pr-4 font-normal">Report</th>
                {TIER_ORDER.map((t) => (
                  <th key={t} className="px-2 py-2.5 text-right font-normal">
                    {TIER_META[t].label}
                  </th>
                ))}
                <th className="px-2 py-2.5 text-right font-normal">Rejected</th>
                <th className="px-2 py-2.5 text-right font-normal">2nd check</th>
                <th className="px-4 py-2.5 text-right font-normal">Times sourced</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-rule-2">
              {guides.map((g) => (
                <Row key={g.slug} g={g} />
              ))}
            </tbody>
          </table>
        </div>
        <p className="mt-2 text-sm text-ink-3">
          “2nd check” reads confirmed / disputed / unsettled. “Times sourced” is the share of time estimates on the usual path that come from a source rather than the
          editor&apos;s judgement.
        </p>
      </section>

      {/* ---------- layer 2 ---------- */}
      <section className="mt-14">
        <SectionTitle kicker="Layer 2 · a second agent, the claims that matter" title="Second check and corrections">
          The claims that drive time, cost and limits get an independent search. A confirmation or dispute only counts if it comes with a quote that code finds on a different
          page. Of {seconds.length} claims checked: {sv("confirmed")} confirmed, {sv("disputed")} disputed, {sv("unconfirmed")} could not be settled.
        </SectionTitle>
        {corrections.length ? (
          <ul className="space-y-4">
            {corrections.map((c, i) => (
              <li key={i} className="border-t border-rule-2 pt-3 text-[0.93rem] leading-relaxed">
                <p className="stamp flex flex-wrap gap-x-3 text-ink">
                  <span>{c.kind.replace(/_/g, " ")}</span>
                  <Link href={`/g/${c.slug}`} className="text-ink-3 hover:text-ink">
                    {c.app}
                  </Link>
                </p>
                <p className="mt-1 font-medium text-ink">{c.what}</p>
                <p className="mt-1 text-ink-2">{c.detail}</p>
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-sm text-ink-2">No corrections recorded in the stored reports.</p>
        )}
      </section>

      {/* ---------- layer 3 ---------- */}
      <section className="mt-14">
        <SectionTitle kicker="Layer 3 · outside the pipeline" title="Spot checks against the provider's own pages">
          A sample of claims re-read against the primary source by a reviewer that is not part of the pipeline. This is where the pipeline&apos;s blind spots show: a quote can
          be on the page and the claim still be wrong, out of date, or about a different product tier.
        </SectionTitle>
        {spot.length ? (
          <>
            <p className="mb-3 text-sm text-ink-2">
              {spot.length} claims checked: {spotCount("holds")} hold, {spotCount("partly")} partly right, {spotCount("wrong")} wrong, {spotCount("could_not_verify")} could not be
              verified.
              {byTag
                .filter((b) => b.checked > 0)
                .map((b) => ` Of ${b.checked} the pipeline had tagged ${TIER_META[b.t].label}, ${b.held} held.`)
                .join("")}{" "}
              The sample is the claims a developer would plan around: the ones a waiting or paid step cites (scripts/pick-spot-checks.mjs).
            </p>
            <ul className="space-y-4">
              {spot.map((s, i) => (
                <li key={i} className="border-t border-rule-2 pt-3 text-[0.93rem] leading-relaxed">
                  <p className="flex flex-wrap items-center gap-x-3 gap-y-1">
                    <span className={`stamp rounded-xs px-1.5 py-px ${VERDICT[s.verdict].cls}`}>{VERDICT[s.verdict].label}</span>
                    <Link href={`/g/${s.slug}`} className="stamp text-ink-3 hover:text-ink">
                      {s.app}
                      {s.finding_id ? ` · ${s.finding_id}` : ""}
                    </Link>
                    <span className="stamp text-ink-3">
                      {s.checked_on} · {s.checker}
                    </span>
                  </p>
                  <p className="mt-2 font-medium text-ink">{s.claim}</p>
                  <p className="mt-1 text-ink-2">{s.note}</p>
                  {s.source_url ? (
                    <p className="mt-1 text-sm">
                      <a href={s.source_url} target="_blank" rel="noreferrer" className="text-ink-2 underline decoration-rule underline-offset-4 hover:text-ink">
                        {hostOfUrl(s.source_url)}
                      </a>
                      <span className="text-ink-3"> · {s.method}</span>
                    </p>
                  ) : (
                    <p className="mt-1 text-sm text-ink-3">{s.method}</p>
                  )}
                </li>
              ))}
            </ul>
          </>
        ) : (
          <p className="border-l border-dashed border-ink-3 py-1 pl-4 text-sm text-ink-2">No spot checks recorded yet. They live in data/audit/spot-checks.json.</p>
        )}
      </section>

      {field.length ? (
        <section className="mt-14">
          <SectionTitle kicker="Layer 3 · a person, a real account" title="Setup attempts by hand">
            Someone followed a report with a real developer account and wrote down where it matched and where it did not.
          </SectionTitle>
          <ul className="space-y-4">
            {field.map((t, i) => (
              <li key={i} className="border-t border-rule-2 pt-3 text-[0.93rem] leading-relaxed">
                <p className="stamp text-ink-3">
                  <Link href={`/g/${t.slug}`} className="hover:text-ink">
                    {t.app}
                  </Link>{" "}
                  · {t.date} · {t.by} · got to: {t.reached}
                </p>
                <p className="mt-1 text-ink">
                  Took {t.actual_minutes} min hands-on; the report said {t.predicted}.
                </p>
                {t.matched.length ? <p className="mt-1 text-ink-2">Matched: {t.matched.join("; ")}</p> : null}
                {t.differed.length ? <p className="mt-1 text-ink-2">Differed: {t.differed.join("; ")}</p> : null}
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      <section className="mt-14">
        <SectionTitle kicker="Limits" title="What none of this proves" />
        <ul className="max-w-3xl list-disc space-y-2 pl-5 text-[0.95rem] leading-relaxed text-ink-2">
          <li>A verified quote proves the page says it. It does not prove the page is current, or that the sentence applies to your scopes, plan or region.</li>
          <li>Approval timelines are the provider&apos;s stated numbers or developers&apos; reports. No approval was completed for these reports, and none was attempted.</li>
          <li>Probes are unauthenticated. They establish what the OAuth server advertises and accepts, not what a logged-in console shows.</li>
          <li>Hands-on minutes are the editor model&apos;s estimates unless a step says otherwise. Only the arithmetic is exact.</li>
          <li>“Official” means the page is on a domain the planner attributed to the provider. A wrong attribution would promote a third-party page.</li>
        </ul>
      </section>
    </>
  );
}

function Row({ g }: { g: Guide }) {
  const n = (t: Tier) => g.findings.filter((f) => f.tier === t).length;
  const s = (v: string) => g.findings.filter((f) => f.second?.verdict === v).length;
  const c = clockOf(g);
  return (
    <tr>
      <td className="py-2.5 pr-4">
        <Link href={`/g/${g.slug}`} className="font-medium text-ink underline decoration-rule underline-offset-4 hover:text-accent hover:decoration-accent">
          {g.app_name}
        </Link>
        <span className="ml-2 text-xs text-ink-3">{g.generated_at.slice(0, 10)}</span>
      </td>
      {TIER_ORDER.map((t) => (
        <td key={t} className={`px-2 py-2.5 text-right font-mono ${n(t) ? TIER_CLASS[t].text : "text-ink-3"}`}>
          {n(t) || "·"}
        </td>
      ))}
      <td className={`px-2 py-2.5 text-right font-mono ${g.run.rejected_quotes ? "font-semibold text-ink" : "text-ink-3"}`}>{g.run.rejected_quotes || "·"}</td>
      <td className="px-2 py-2.5 text-right font-mono text-ink-2">
        {s("confirmed")}/{s("disputed")}/{s("unconfirmed")}
      </td>
      <td className="px-4 py-2.5 text-right font-mono text-ink-2">{c ? `${Math.round(c.grounded * 100)}%` : "·"}</td>
    </tr>
  );
}
