import Link from "next/link";
import { defaultRoute, fmtDays, fmtMinutes } from "@/lib/clocks";
import { ARCHETYPE_META, type Guide, type RouteClock } from "@/lib/types";

/**
 * The library as one comparative chart: every app on the same time axis.
 * Waiting is drawn hatched on a log scale (a day and a quarter both have to
 * fit); hands-on effort is given as text because on that axis it is a dot.
 */

const MAX_DAYS = 365;
const pos = (days: number) => `${Math.min(100, (Math.log10(1 + days) / Math.log10(1 + MAX_DAYS)) * 100).toFixed(2)}%`;
const TICKS: [number, string][] = [
  [1, "1 day"],
  [7, "1 week"],
  [30, "1 month"],
  [90, "3 months"],
  [365, "1 year"],
];

export function clockOf(g: Guide): RouteClock | undefined {
  const route = defaultRoute(g);
  return g.clocks.find((c) => c.route_id === route?.id);
}

export function sortByWait(guides: Guide[]): Guide[] {
  const key = (g: Guide) => {
    const c = clockOf(g);
    return c ? c.total.wait_days.max * 10_000 + c.total.hands_on_min.max : Number.MAX_SAFE_INTEGER;
  };
  return [...guides].sort((a, b) => key(a) - key(b));
}

export function Library({ guides }: { guides: Guide[] }) {
  const rows = sortByWait(guides);
  if (rows.length === 0) {
    return <p className="rounded-lg border border-dashed border-ink-3 p-6 text-ink-2">No reports yet. Send the first scout above.</p>;
  }
  return (
    <div className="overflow-hidden rounded-lg border border-ink bg-card">
      <div className="hidden grid-cols-[15rem_1fr] border-b border-rule md:grid">
        <div className="stamp self-end px-5 py-2.5 text-ink-3">App · pattern</div>
        <div className="border-l border-rule">
          <p className="stamp px-3 pt-2.5 text-ink-3">Waiting on others until any customer can connect (log scale)</p>
          <div className="relative h-7">
            {TICKS.map(([d, label]) => (
              <span key={d} style={{ left: pos(d) }} className="stamp absolute top-1.5 -translate-x-full border-r border-rule pr-1.5 whitespace-nowrap text-ink-3">
                {label}
              </span>
            ))}
          </div>
        </div>
      </div>
      <ul className="divide-y divide-rule-2">
        {rows.map((g) => {
          const c = clockOf(g);
          const wait = c?.total.wait_days ?? { min: 0, max: 0 };
          const managed = g.composio.status === "managed" && !!g.composio.slug;
          return (
            <li key={g.slug}>
              <Link href={`/g/${g.slug}`} className="group grid transition-colors hover:bg-paper md:grid-cols-[15rem_1fr]">
                <div className="px-5 pt-4 pb-1 md:py-4">
                  <p className="flex items-baseline gap-2">
                    <span className="font-display text-xl font-semibold tracking-tight text-ink group-hover:underline group-hover:decoration-rule group-hover:underline-offset-4">
                      {g.app_name}
                    </span>
                    {g.origin === "live" ? <span className="stamp text-signal">live run</span> : null}
                  </p>
                  <p className="mt-0.5 text-sm text-ink-2">{ARCHETYPE_META[g.archetype].label}</p>
                  <p className={`stamp mt-1.5 ${managed ? "text-tested" : "text-ink-3"}`}>
                    {managed ? "● Composio managed app" : g.composio.status === "byo" ? "○ Bring your own app" : g.composio.status === "managed" ? "◐ Related managed apps" : "○ Not in directory"}
                  </p>
                </div>
                <div className="relative px-5 pt-1 pb-4 md:border-l md:border-rule md:px-0 md:py-4">
                  <div className="relative h-7 md:mx-0">
                    {TICKS.map(([d]) => (
                      <span key={d} aria-hidden style={{ left: pos(d) }} className="absolute inset-y-0 w-px bg-rule-2 max-md:hidden" />
                    ))}
                    {wait.max > 0 ? (
                      <>
                        <span aria-hidden style={{ width: pos(wait.max) }} className="hatch-soft absolute inset-y-0.5 left-0 rounded-r border border-l-0 border-report/50 text-report" />
                        <span aria-hidden style={{ width: pos(wait.min) }} className="hatch absolute inset-y-0.5 left-0 rounded-r border border-l-0 border-report text-report" />
                      </>
                    ) : (
                      <span aria-hidden className="absolute inset-y-0.5 left-0 w-2 rounded-r bg-tested" />
                    )}
                    <span
                      style={{ left: wait.max > 0 ? `min(${pos(wait.max)}, calc(100% - 11rem))` : "0.5rem" }}
                      className={`absolute top-1/2 ml-2 -translate-y-1/2 rounded-sm bg-card px-1.5 text-sm font-medium whitespace-nowrap ${wait.max > 0 ? "text-report" : "text-tested"}`}
                    >
                      {wait.max > 0 ? fmtDays(wait) : "no wait"}
                    </span>
                  </div>
                  <p className="mt-1.5 flex flex-wrap gap-x-4 text-sm text-ink-2 md:px-3">
                    {c?.first_token ? (
                      <span>
                        First token after <span className="font-medium text-ink">{fmtMinutes(c.first_token.hands_on_min)}</span> hands-on
                      </span>
                    ) : null}
                    {c ? (
                      <span>
                        All in: <span className="font-medium text-ink">{fmtMinutes(c.total.hands_on_min)}</span> hands-on
                      </span>
                    ) : null}
                    <span className="text-ink-3">{g.findings.length} claims</span>
                  </p>
                </div>
              </Link>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
