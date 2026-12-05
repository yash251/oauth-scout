/**
 * Run the pipeline from the terminal.
 *
 *   pnpm scout "Xero"              -> saves to .data/guides (the live store)
 *   pnpm scout "Xero" --library    -> saves to data/library (ships with the repo)
 *
 * The library is built with exactly the code path the web app uses. There is
 * no hand-written guide anywhere in this repo.
 */
import { promises as fs } from "node:fs";
import path from "node:path";
import { runScout } from "../lib/agent/run";
import { fmtDays, fmtMinutes } from "../lib/clocks";
import { saveGuide } from "../lib/store";
import type { TraceEvent } from "../lib/types";

const args = process.argv.slice(2);
const toLibrary = args.includes("--library");
const quiet = args.includes("--quiet");
const query = args.filter((a) => !a.startsWith("--")).join(" ");

if (!query) {
  console.error('usage: pnpm scout "<app name or website>" [--library] [--quiet]');
  process.exit(1);
}

const C = { dim: "\x1b[2m", red: "\x1b[31m", green: "\x1b[32m", yellow: "\x1b[33m", cyan: "\x1b[36m", off: "\x1b[0m" };

function print(e: TraceEvent): void {
  if (quiet) return;
  const t = `${C.dim}${(e.ms / 1000).toFixed(1).padStart(6)}s ${e.lane.padEnd(8)}${C.off}`;
  switch (e.t) {
    case "stage":
      console.log(`\n${t} ${C.cyan}== ${e.label}${C.off}`);
      break;
    case "composio":
      console.log(`${t} composio: ${e.composio.status}${e.composio.slug ? ` (${e.composio.slug})` : ""}`);
      break;
    case "search":
      console.log(`${t} search  ${e.query}`);
      break;
    case "read":
      console.log(`${t} read    ${e.ok ? "" : C.red + "FAILED " + C.off}${e.url} ${C.dim}${e.chars} chars via ${e.via}${C.off}`);
      break;
    case "probe":
      console.log(`${t} ${C.green}probe${C.off}   ${e.probe.summary}`);
      break;
    case "finding":
      console.log(`${t} ${C.green}+${e.finding.tier.padEnd(8)}${C.off} ${e.finding.id} ${e.finding.text.slice(0, 150)}`);
      break;
    case "rejected":
      console.log(`${t} ${C.red}rejected${C.off} ${e.reason} :: ${e.text.slice(0, 120)}`);
      break;
    case "second":
      console.log(`${t} ${C.yellow}second${C.off}  ${e.finding_id} ${e.verdict}: ${e.note.slice(0, 140)}`);
      break;
    case "note":
      console.log(`${t} ${C.dim}note    ${e.text.slice(0, 200)}${C.off}`);
      break;
    case "error":
      console.log(`${t} ${C.red}error   ${e.message}${C.off}`);
      break;
    default:
      break;
  }
}

async function main(): Promise<void> {
const guide = await runScout(query, print);

if (toLibrary) {
  const dir = path.join(process.cwd(), "data", "library");
  await fs.mkdir(dir, { recursive: true });
  await fs.writeFile(path.join(dir, `${guide.slug}.json`), JSON.stringify({ ...guide, origin: "library" }, null, 1));
} else {
  await saveGuide(guide);
}

const tiers = guide.findings.reduce<Record<string, number>>((acc, f) => ((acc[f.tier] = (acc[f.tier] ?? 0) + 1), acc), {});
const route = guide.routes.find((r) => r.is_default) ?? guide.routes[0];
const clock = guide.clocks.find((c) => c.route_id === route?.id);
console.log(`\n${C.cyan}${guide.app_name}${C.off}  /g/${guide.slug}  (${toLibrary ? "library" : "live store"})`);
console.log(guide.headline);
if (clock) {
  console.log(
    `default route "${route.label}": hands-on ${fmtMinutes(clock.total.hands_on_min)}, waiting ${fmtDays(clock.total.wait_days)}` +
      (clock.first_token ? `; first token after ${fmtMinutes(clock.first_token.hands_on_min)} hands-on, ${fmtDays(clock.first_token.wait_days)}` : ""),
  );
}
console.log(
  `evidence: ${JSON.stringify(tiers)}  rejected quotes: ${guide.run.rejected_quotes}  corrections: ${guide.corrections.length}`,
);
console.log(
  `run: ${(guide.run.duration_ms / 1000).toFixed(0)}s, ${guide.run.searches} searches, ${guide.run.pages_read} pages, ${guide.run.probes} probes, ${guide.run.model_calls} model calls, ${guide.run.input_tokens} in / ${guide.run.output_tokens} out tokens`,
);
}

main().catch((e) => {
  console.error(`\n${C.red}${e instanceof Error ? e.message : e}${C.off}`);
  process.exit(1);
});
