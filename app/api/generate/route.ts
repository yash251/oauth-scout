import { runScout } from "@/lib/agent/run";
import { hasModelKey } from "@/lib/llm";
import { getGuide, saveGuide } from "@/lib/store";
import { slugify, type Guide, type TraceEvent } from "@/lib/types";

/**
 * POST { query, force? } -> a server-sent event stream of the investigation,
 * ending with the finished guide.
 *
 * The finished guide travels in the stream as well as being saved, so the
 * browser can show it even when the instance that generated it has no
 * durable storage.
 */

export const maxDuration = 300;

export type StreamEvent =
  | TraceEvent
  | { t: "guide"; guide: Guide; cached: boolean }
  | { t: "fatal"; message: string }
  | { t: "ping" };

const MAX_CONCURRENT = Number(process.env.SCOUT_MAX_CONCURRENT) || 2;
const DAILY_CAP = Number(process.env.SCOUT_DAILY_CAP) || 80;
const FRESH_MS = 7 * 24 * 3600 * 1000;

// Per-instance guards. Enough to stop a public demo from burning a free quota by accident; not a rate limiter.
let active = 0;
const day = { key: "", runs: 0 };

export async function POST(req: Request): Promise<Response> {
  let body: { query?: unknown; force?: unknown };
  try {
    body = await req.json();
  } catch {
    return Response.json({ error: "Send JSON: { query }" }, { status: 400 });
  }
  const query = typeof body.query === "string" ? body.query.replace(/[\u0000-\u001f<>]/g, " ").replace(/\s+/g, " ").trim().slice(0, 80) : "";
  const force = body.force === true;
  if (query.length < 2) return Response.json({ error: "Give an app name or website." }, { status: 400 });

  const encoder = new TextEncoder();
  let closed = false;
  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      const send = (e: StreamEvent) => {
        if (closed) return;
        try {
          controller.enqueue(encoder.encode(`data: ${JSON.stringify(e)}\n\n`));
        } catch {
          closed = true;
        }
      };
      const ping = setInterval(() => send({ t: "ping" }), 15_000);
      try {
        if (!force) {
          const existing = await getGuide(slugify(query));
          if (existing && (existing.origin === "library" || Date.now() - Date.parse(existing.generated_at) < FRESH_MS)) {
            send({ t: "guide", guide: existing, cached: true });
            return;
          }
        }
        if (!hasModelKey()) {
          send({ t: "fatal", message: "This deployment has no model key, so it can show library reports but not run new investigations. See the README." });
          return;
        }
        const today = new Date().toISOString().slice(0, 10);
        if (day.key !== today) Object.assign(day, { key: today, runs: 0 });
        if (day.runs >= DAILY_CAP) {
          send({ t: "fatal", message: "Today's live-investigation budget for this demo is used up. Library reports still work." });
          return;
        }
        if (active >= MAX_CONCURRENT) {
          send({ t: "fatal", message: "Two investigations are already running on this instance. Try again in a minute." });
          return;
        }
        active++;
        day.runs++;
        try {
          const guide = await runScout(query, (e) => send(e.t === "probe" ? { ...e, probe: { ...e.probe, raw: "" } } : e));
          await saveGuide(guide).catch(() => undefined);
          send({ t: "guide", guide, cached: false });
        } finally {
          active--;
        }
      } catch (e) {
        send({ t: "fatal", message: e instanceof Error ? e.message : "The investigation failed." });
      } finally {
        clearInterval(ping);
        closed = true;
        try {
          controller.close();
        } catch {
          /* already closed by the client */
        }
      }
    },
    cancel() {
      // The reader went away. The run carries on and still saves its guide.
      closed = true;
    },
  });

  return new Response(stream, {
    headers: {
      "content-type": "text/event-stream; charset=utf-8",
      "cache-control": "no-cache, no-transform",
      "x-accel-buffering": "no",
    },
  });
}
