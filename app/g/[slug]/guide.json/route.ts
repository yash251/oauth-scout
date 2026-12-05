import { getGuide } from "@/lib/store";

/** The full report, evidence and investigation log included, as JSON. */
export async function GET(_req: Request, { params }: { params: Promise<{ slug: string }> }): Promise<Response> {
  const { slug } = await params;
  const guide = await getGuide(slug);
  if (!guide) return Response.json({ error: "Report not found." }, { status: 404 });
  return Response.json(guide);
}
