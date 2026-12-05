import Link from "next/link";
import { defaultRoute, fmtDays, fmtMinutes } from "@/lib/clocks";
import { ARCHETYPE_META, type Guide, type RouteClock } from "@/lib/types";

/**
 * The library as one ledger table: every app on the same time axis.
 * Waiting is drawn hatched on a log scale (a day and a quarter both have to
 * fit); hands-on effort is a number, because on that axis it would be a dot.
 */

const MAX_DAYS = 365;
const frac = (days: number) => Math.min(100, (Math.log10(1 + days) / Math.log10(1 + MAX_DAYS)) * 100);
const pct = (n: number) => `${n.toFixed(2)}%`;
const TICKS: [number, string][] = [
  [1, "1 d"],
  [7, "1 wk"],
  [30, "1 mo"],
  [90, "3 mo"],
  [365, "1 yr"],
];

const COLS = "md:grid-cols-[8.5rem_10rem_6rem_minmax(0,1fr)_10rem]";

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
    return <p className="border-t border-ink py-6 text-ink-2">No reports yet. Investigate the first app above.</p>;
  }
  return (
    <div className="border-t border-ink">
      <div className={`stamp hidden items-end gap-x-4 border-b border-rule-2 py-2 text-ink-3 md:grid ${COLS}`}>
        <span>App</span>
        <span>Pattern</span>
        <span>First token</span>
        <span>
          <span className="mb-1 block">Waiting until any customer can connect · log scale</span>
          <span className="relative block h-3.5">
            {TICKS.map(([d, label], i) => (
              <span key={d} style={{ left: pct(frac(d)) }} className={`absolute top-0 whitespace-nowrap ${i === TICKS.length - 1 ? "-translate-x-full" : "-translate-x-1/2"}`}>
                {label}
              </span>
            ))}
          </span>
        </span>
        <span />
      </div>
      <ul>
        {rows.map((g) => {
          const c = clockOf(g);
          const wait = c?.total.wait_days ?? { min: 0, max: 0 };
          const lo = frac(wait.min);
          const hi = frac(wait.max);
          return (
            <li key={g.slug}>
              <Link href={`/g/${g.slug}`} className={`group grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-4 gap-y-1.5 border-b border-rule-2 py-3 hover:bg-card ${COLS}`}>
                <span className="flex items-baseline gap-2 font-semibold tracking-tight text-ink group-hover:text-accent">
                  {g.app_name}
                  {g.origin === "live" ? <span className="stamp font-normal text-ink-3">live</span> : null}
                </span>
                <span className="text-[0.8125rem] text-ink-3 max-md:order-3">{ARCHETYPE_META[g.archetype].label}</span>
                <span className="num font-mono text-[0.8125rem] text-ink max-md:order-4 max-md:text-right">
                  {c?.first_token ? fmtMinutes(c.first_token.hands_on_min) : "—"}
                  <span className="text-ink-3 md:hidden"> to a token</span>
                </span>
                <span aria-hidden className="relative block h-2.5 bg-[linear-gradient(var(--color-rule-2),var(--color-rule-2))] bg-[length:100%_1px] bg-center bg-no-repeat max-md:order-5 max-md:col-span-2">
                  {TICKS.slice(0, -1).map(([d]) => (
                    <span key={d} style={{ left: pct(frac(d)) }} className="absolute -inset-y-1 w-px bg-rule-2" />
                  ))}
                  {wait.max > 0 ? (
                    <>
                      <span style={{ width: pct(lo) }} className="hatch absolute inset-y-0 left-0 border border-ink text-ink" />
                      {hi > lo ? <span style={{ left: pct(lo), width: pct(hi - lo) }} className="hatch-soft absolute inset-y-0 border border-l-0 border-ink-3 text-ink-2" /> : null}
                    </>
                  ) : (
                    <span className="absolute -inset-y-[3px] left-0 w-[3px] bg-ink" />
                  )}
                </span>
                <span className="num text-right font-mono text-[0.8125rem] whitespace-nowrap text-ink max-md:order-2">{wait.max > 0 ? fmtDays(wait) : "no wait"}</span>
              </Link>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
