import type { ClockSpan, Guide, GuideDraft, RouteClock, StepDraft } from "./types";

/**
 * Time arithmetic is done here, in code, from per-step estimates. A model
 * is good at "this form takes about ten minutes" and bad at adding twelve
 * ranges, so it never gets to state a total.
 */

const zero = (): ClockSpan => ({
  hands_on_min: { min: 0, max: 0 },
  wait_days: { min: 0, max: 0 },
  cost_usd: { min: 0, max: 0 },
  agent_min: { min: 0, max: 0 },
  human_min: { min: 0, max: 0 },
});

function add(span: ClockSpan, s: StepDraft): void {
  const h = fix(s.hands_on_minutes);
  const w = fix(s.wait_days);
  const c = fix(s.cost_usd);
  span.hands_on_min.min += h.min;
  span.hands_on_min.max += h.max;
  span.wait_days.min += w.min;
  span.wait_days.max += w.max;
  span.cost_usd.min += c.min;
  span.cost_usd.max += c.max;
  const bucket = s.actor === "agent" ? span.agent_min : span.human_min;
  bucket.min += h.min;
  bucket.max += h.max;
}

function fix(r: { min: number; max: number }): { min: number; max: number } {
  const min = Math.max(0, Number.isFinite(r.min) ? r.min : 0);
  const max = Math.max(min, Number.isFinite(r.max) ? r.max : min);
  return { min, max };
}

export function computeClocks(draft: Pick<GuideDraft, "steps" | "routes">): RouteClock[] {
  const byId = new Map(draft.steps.map((s) => [s.id, s]));
  return draft.routes.map((route) => {
    const steps = route.step_ids.map((id) => byId.get(id)).filter((s): s is StepDraft => !!s);
    const total = zero();
    let first: ClockSpan | null = null;
    let numbered = 0;
    let grounded = 0;
    for (const s of steps) {
      add(total, s);
      const hasNumber = s.hands_on_minutes.max > 0 || s.wait_days.max > 0;
      if (hasNumber) {
        numbered++;
        if (s.estimate_basis !== "estimated") grounded++;
      }
      if (!first && s.milestone === "first_token") first = structuredClone(total);
    }
    return { route_id: route.id, first_token: first, total, grounded: numbered ? grounded / numbered : 0 };
  });
}

export function defaultRoute(g: Pick<Guide, "routes">) {
  return g.routes.find((r) => r.is_default) ?? g.routes[0];
}

/* ---------- formatting ---------- */

function plural(n: number, unit: string): string {
  return `${n} ${unit}${n === 1 ? "" : "s"}`;
}

function oneMinutes(m: number): { n: number; unit: string } {
  if (m < 90) return { n: Math.max(1, Math.round(m / 5) * 5 || Math.round(m)), unit: "min" };
  const h = m / 60;
  if (h < 12) return { n: Math.round(h * 2) / 2, unit: "hr" };
  return { n: Math.round(h / 8), unit: "work day" };
}

export function fmtMinutes(r: { min: number; max: number }): string {
  if (r.max <= 0) return "none";
  const a = oneMinutes(r.min);
  const b = oneMinutes(r.max);
  if (r.min <= 0) return `up to ${b.unit === "min" ? `${b.n} min` : plural(b.n, b.unit)}`;
  if (a.unit === b.unit) {
    if (a.n === b.n) return a.unit === "min" ? `~${a.n} min` : `~${plural(a.n, a.unit)}`;
    return a.unit === "min" ? `${a.n}–${b.n} min` : `${a.n}–${plural(b.n, b.unit)}`;
  }
  const A = a.unit === "min" ? `${a.n} min` : plural(a.n, a.unit);
  const B = b.unit === "min" ? `${b.n} min` : plural(b.n, b.unit);
  return `${A} – ${B}`;
}

function oneDays(d: number): { n: number; unit: string } {
  if (d < 1) return { n: Math.max(1, Math.round(d * 24)), unit: "hour" };
  if (d < 14) return { n: Math.round(d), unit: "day" };
  if (d < 84) return { n: Math.round(d / 7), unit: "week" };
  return { n: Math.round(d / 30), unit: "month" };
}

export function fmtDays(r: { min: number; max: number }): string {
  if (r.max <= 0) return "no wait";
  const a = oneDays(r.min);
  const b = oneDays(r.max);
  if (r.min <= 0) return `up to ${plural(b.n, b.unit)}`;
  if (a.unit === b.unit) return a.n === b.n ? `~${plural(a.n, a.unit)}` : `${a.n}–${plural(b.n, b.unit)}`;
  return `${plural(a.n, a.unit)} – ${plural(b.n, b.unit)}`;
}

export function fmtCost(r: { min: number; max: number }): string {
  if (r.max <= 0) return "free";
  const f = (n: number) => (n >= 1000 ? `$${(n / 1000).toFixed(n % 1000 === 0 ? 0 : 1)}k` : `$${Math.round(n)}`);
  if (r.min <= 0) return `up to ${f(r.max)}`;
  return r.min === r.max ? f(r.min) : `${f(r.min)}–${f(r.max)}`;
}

/** The single phrase for "how long until this works": the larger of effort and waiting. */
export function fmtElapsed(span: ClockSpan): string {
  if (span.wait_days.max > 0) return fmtDays(span.wait_days);
  return fmtMinutes(span.hands_on_min);
}
