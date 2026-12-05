import { agentPrompt, guideToMarkdown } from "@/lib/markdown";
import { getGuide } from "@/lib/store";

/** The report as Markdown. `?for=agent` wraps it in a prompt for a coding agent. */
export async function GET(req: Request, { params }: { params: Promise<{ slug: string }> }): Promise<Response> {
  const { slug } = await params;
  const guide = await getGuide(slug);
  if (!guide) return new Response("Report not found.\n", { status: 404 });
  const url = new URL(req.url);
  const body = url.searchParams.get("for") === "agent" ? agentPrompt(guide, url.origin) : guideToMarkdown(guide, url.origin);
  return new Response(body, { headers: { "content-type": "text/markdown; charset=utf-8" } });
}
