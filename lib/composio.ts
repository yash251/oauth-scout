import directory from "@/data/composio-directory.json";
import type { ComposioStatus } from "./types";

/**
 * Composio's public "Managed OAuth apps" directory, parsed from
 * https://docs.composio.dev/toolkits/managed-auth.md (see scripts/ingest-directory.mjs).
 *
 * It answers the first question a Composio developer has before any
 * provider research: do I even need my own OAuth app yet?
 *   managed    -> Composio already has an approved app; ship today, bring your own later.
 *   byo        -> no managed app; your own OAuth app is on the critical path.
 *   not_listed -> not an OAuth toolkit in Composio's catalog (or not in it at all).
 */

interface Toolkit {
  name: string;
  slug: string;
  managed: boolean;
  url: string;
}

const TOOLKITS = (directory as { toolkits: Toolkit[] }).toolkits;
export const DIRECTORY_META = {
  source: (directory as { source: string }).source,
  fetched_at: (directory as { fetched_at: string }).fetched_at,
  managed: TOOLKITS.filter((t) => t.managed).length,
  byo: TOOLKITS.filter((t) => !t.managed).length,
};

export { COMPOSIO_REDIRECT_URI, composioSnippet } from "./composio-snippet";

const key = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, "");

function fromHost(query: string): string {
  const q = query.trim();
  if (!/[./]/.test(q)) return q;
  try {
    const host = new URL(/^https?:\/\//.test(q) ? q : `https://${q}`).hostname.replace(/^(www|developers?|api|app|docs)\./, "");
    return host.split(".")[0];
  } catch {
    return q;
  }
}

export function lookupComposio(query: string): ComposioStatus {
  const q = key(fromHost(query));
  if (!q) return { status: "not_listed", slug: null, name: null, toolkit_url: null, related: [] };

  const plain = TOOLKITS.filter((t) => !/_MCP$/.test(t.slug));
  const exact = plain.find((t) => key(t.name) === q || key(t.slug) === q);
  const related = plain
    .filter((t) => t !== exact && (key(t.name).startsWith(q) || key(t.slug).startsWith(q)) && q.length >= 4)
    .slice(0, 8)
    .map(({ name, slug, managed }) => ({ name, slug, managed }));

  if (exact) {
    return {
      status: exact.managed ? "managed" : "byo",
      slug: exact.slug,
      name: exact.name,
      toolkit_url: exact.url,
      related,
    };
  }
  // "Google" has no toolkit of its own but a family of them; report the family rather than guess one.
  if (related.length > 0) {
    const allManaged = related.every((r) => r.managed);
    const anyManaged = related.some((r) => r.managed);
    return {
      status: allManaged || anyManaged ? "managed" : "byo",
      slug: null,
      name: null,
      toolkit_url: null,
      related,
    };
  }
  return { status: "not_listed", slug: null, name: null, toolkit_url: null, related: [] };
}
