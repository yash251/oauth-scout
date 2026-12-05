/**
 * Choose the claims worth re-checking by hand: the ones a developer would
 * plan around. For each library report, up to two findings about time, cost
 * or limits, preferring those that a waiting or paid step actually cites.
 *
 *   node scripts/pick-spot-checks.mjs > sample.json
 */
import { readdirSync, readFileSync } from "node:fs";

const dir = new URL("../data/library/", import.meta.url);
const sample = [];
for (const name of readdirSync(dir).filter((n) => n.endsWith(".json")).sort()) {
  const g = JSON.parse(readFileSync(new URL(name, dir), "utf8"));
  const weight = new Map();
  for (const s of g.steps) {
    const stakes = (s.wait_days.max > 0 ? 3 : 0) + (s.cost_usd.max > 0 ? 3 : 0);
    for (const id of s.finding_ids) weight.set(id, (weight.get(id) ?? 0) + stakes);
  }
  const picked = g.findings
    .filter((f) => f.source && ["timeline", "cost", "limit", "requirement"].includes(f.kind))
    .map((f) => ({ f, w: (weight.get(f.id) ?? 0) + (f.kind === "timeline" ? 2 : f.kind === "cost" ? 2 : f.kind === "limit" ? 1 : 0) }))
    .sort((a, b) => b.w - a.w)
    .slice(0, 2);
  for (const { f } of picked) {
    sample.push({ slug: g.slug, app: g.app_name, finding_id: f.id, tier: f.tier, claim: f.text, cited_url: f.source.url, cited_quote: f.source.quote });
  }
}
console.log(JSON.stringify(sample, null, 1));
