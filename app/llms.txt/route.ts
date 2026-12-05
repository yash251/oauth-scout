import { listAll } from "@/lib/store";

/** An index for agents: every report, with its Markdown URL. */
export async function GET(req: Request): Promise<Response> {
  const origin = new URL(req.url).origin;
  const guides = await listAll();
  const lines = [
    "# OAuth Scout",
    "",
    "> Field reports on what it takes to set up an OAuth app with a provider and get it approved: hands-on effort, calendar wait, what an agent can do, and the evidence for each claim.",
    "",
    "Every claim carries an evidence tag: TESTED (our HTTP probe), DOC (official page, quote verified), REPORT (community or third party, quote verified), UNVERIFIED, INFERRED.",
    "",
    "## Reports",
    "",
    ...guides.map((g) => `- [${g.app_name}](${origin}/g/${g.slug}/guide.md): ${g.headline}`),
    "",
    "## For agents",
    "",
    `- Append ?for=agent to a report's guide.md URL for a version wrapped in working instructions.`,
    `- JSON with the full evidence ledger: ${origin}/g/<slug>/guide.json`,
    "",
  ];
  return new Response(lines.join("\n"), { headers: { "content-type": "text/plain; charset=utf-8" } });
}
