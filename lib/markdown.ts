import { defaultRoute, fmtCost, fmtDays, fmtMinutes } from "./clocks";
import { composioSnippet } from "./composio-snippet";
import { ARCHETYPE_META, TIER_META, TIER_ORDER, type Finding, type Guide, type StepDraft } from "./types";

/**
 * The same guide as plain Markdown: for pasting into a ticket, and for
 * handing to a coding agent. Evidence tags travel with every claim so the
 * reader (human or model) can tell tested from guessed.
 */

const ACTOR: Record<StepDraft["actor"], string> = {
  you: "YOU",
  agent: "AGENT",
  provider: "PROVIDER (wait)",
  customer_admin: "EACH CUSTOMER'S ADMIN",
};

export function composioLine(g: Guide): string {
  const c = g.composio;
  if (c.status === "managed" && c.slug) return `Composio has a managed OAuth app for ${c.name ?? g.app_name}. You can ship on it today and bring your own app later (branding, your own rate limits, extra scopes).`;
  if (c.status === "managed") return `Composio has managed OAuth apps for related toolkits (${c.related.filter((r) => r.managed).map((r) => r.name).join(", ")}).`;
  if (c.status === "byo") return `Composio has no managed OAuth app for ${c.name ?? g.app_name}. Your own OAuth app is on the critical path.`;
  return `${g.app_name} is not in Composio's OAuth toolkit directory. You would bring your own OAuth app.`;
}

function cite(ids: string[], byId: Map<string, Finding>): string {
  const tags = ids.map((id) => byId.get(id)).filter((f): f is Finding => !!f).map((f) => `${f.id} ${TIER_META[f.tier].short}`);
  return tags.length ? ` [${tags.join(", ")}]` : " [no supporting finding]";
}

export function guideToMarkdown(g: Guide, origin = ""): string {
  const byId = new Map(g.findings.map((f) => [f.id, f]));
  const steps = new Map(g.steps.map((s) => [s.id, s]));
  const def = defaultRoute(g);
  const L: string[] = [];

  L.push(`# ${g.app_name}: OAuth app setup and approval`, "", `> ${g.headline}`, "");
  L.push(`- **Pattern:** ${ARCHETYPE_META[g.archetype].label}. ${ARCHETYPE_META[g.archetype].blurb}`);
  L.push(`- **Composio:** ${composioLine(g)}`);
  L.push(`- **Who sets it up:** ${g.who_sets_up_note}`);
  L.push(`- **Agent vs you:** ${g.agent_summary}`);
  L.push(`- **Biggest risk:** ${g.biggest_risk}`);
  L.push(
    `- **Investigated:** ${g.generated_at.slice(0, 10)} by OAuth Scout (${g.model}); ${g.run.pages_read} pages read, ${g.run.probes} live probes, ${g.run.rejected_quotes} quotes rejected.`,
  );
  if (origin) L.push(`- **Report:** ${origin}/g/${g.slug}`);

  L.push("", "## Time", "", "| Route | First working token | Any customer can connect | Cost |", "| --- | --- | --- | --- |");
  for (const r of g.routes) {
    const c = g.clocks.find((x) => x.route_id === r.id);
    if (!c) continue;
    const first = c.first_token ? `${fmtMinutes(c.first_token.hands_on_min)} hands-on, ${fmtDays(c.first_token.wait_days)}` : "not marked";
    L.push(
      `| ${r.label}${r.id === def?.id ? " (default)" : ""} | ${first} | ${fmtMinutes(c.total.hands_on_min)} hands-on, ${fmtDays(c.total.wait_days)} | ${fmtCost(c.total.cost_usd)} |`,
    );
  }
  L.push("", "Hands-on and waiting are separate numbers. Totals are added up by code from the per-step estimates below.");

  for (const r of g.routes) {
    L.push("", `## Route: ${r.label}${r.id === def?.id ? " (default)" : ""}`, "", `${r.when} Outcome: ${r.outcome}`, "");
    r.step_ids.forEach((id, i) => {
      const s = steps.get(id);
      if (!s) return;
      const time = [
        s.hands_on_minutes.max > 0 ? `${fmtMinutes(s.hands_on_minutes)} hands-on` : "",
        s.wait_days.max > 0 ? `wait ${fmtDays(s.wait_days)}` : "",
        s.cost_usd.max > 0 ? `${fmtCost(s.cost_usd)}${s.cost_usd.note ? ` (${s.cost_usd.note})` : ""}` : "",
      ]
        .filter(Boolean)
        .join(", ");
      L.push(`### ${i + 1}. ${s.title}`, "", `**${ACTOR[s.actor]}**${time ? ` · ${time} (${s.estimate_basis})` : ""}${cite(s.finding_ids, byId)}`, "", s.detail);
      if (s.milestone === "first_token") L.push("", "*Milestone: first working token.*");
      if (s.milestone === "production") L.push("", "*Milestone: any customer can connect.*");
      if (s.agent_assist) L.push("", `Agent can help: ${s.agent_assist}`);
      if (s.artifact.format !== "none" && s.artifact.body.trim()) {
        L.push("", `${s.artifact.title}:`, "", "```" + (s.artifact.format === "text" ? "" : s.artifact.format), s.artifact.body.trim(), "```");
      }
      for (const b of s.blockers) L.push("", `- If you see: ${b.symptom}`, `  Fix: ${b.fix}`);
      L.push("");
    });
  }

  if (g.composio.status !== "managed" || !g.composio.slug) {
    L.push("## Plug the credentials into Composio", "", "```ts", composioSnippet(g.composio.slug, g.app_name), "```", "");
  }

  if (g.nuances.length) {
    L.push("## Things that bite later", "");
    for (const n of g.nuances) L.push(`- **${n.title}.** ${n.detail}${cite(n.finding_ids, byId)}`);
    L.push("");
  }
  if (g.unknowns.length) {
    L.push("## What this report could not establish", "");
    for (const u of g.unknowns) L.push(`- **${u.question}** ${u.why_it_matters} To find out: ${u.how_to_find_out}`);
    L.push("");
  }
  if (g.probes.length) {
    L.push("## What we tested ourselves", "");
    for (const p of g.probes) L.push(`- \`${p.method} ${p.target}\` -> ${p.status ?? "no response"}. ${p.summary}`);
    L.push("");
  }
  if (g.corrections.length) {
    L.push("## Caught and corrected during the investigation", "");
    for (const c of g.corrections) L.push(`- (${c.kind.replace(/_/g, " ")}) ${c.what} ${c.detail}`);
    L.push("");
  }

  L.push("## Evidence", "");
  for (const tier of TIER_ORDER) {
    const list = g.findings.filter((f) => f.tier === tier);
    if (!list.length) continue;
    L.push(`### ${TIER_META[tier].label} (${list.length})`, "", `${TIER_META[tier].meaning}`, "");
    for (const f of list) {
      const src = f.source ? ` Source: ${f.source.url}${f.source.quote ? ` — "${f.source.quote.replace(/\s+/g, " ").slice(0, 300)}"` : ""}` : "";
      const second = f.second ? ` Second check: ${f.second.verdict}. ${f.second.note}` : "";
      L.push(`- **${f.id}** ${f.text}${src}${second}`);
    }
    L.push("");
  }
  return L.join("\n");
}

/** A prompt that turns the report into work for a coding agent, with the handoff points spelled out. */
export function agentPrompt(g: Guide, origin = ""): string {
  return `You are helping me set up my own OAuth app for ${g.app_name} so my users can connect it through Composio.

Below is a field report from OAuth Scout. Work through the default route.
- Steps marked AGENT: do them yourself.
- Steps marked YOU or EACH CUSTOMER'S ADMIN: prepare everything you can (fill in the artifact with my real values, ask me for any value you lack), then stop and tell me exactly what to click. Wait for me to confirm before continuing.
- Steps marked PROVIDER: nothing to do but wait. Tell me what to do in the meantime.
- Every claim carries an evidence tag. Trust TESTED and DOC. Treat REPORT as likely. Verify anything tagged INFERRED or UNVERIFIED against the provider's docs before relying on it, and tell me if it turns out wrong.
- Never ask me to paste a client secret into this chat. Tell me which environment variable to put it in.

${guideToMarkdown(g, origin)}`;
}
