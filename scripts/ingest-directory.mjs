/**
 * Rebuild data/composio-directory.json from Composio's public
 * "Managed OAuth apps" page.
 *
 *   node scripts/ingest-directory.mjs            # fetch the live page
 *   node scripts/ingest-directory.mjs --offline  # re-parse the saved copy
 *
 * The page has two tables: toolkits where Composio provides the OAuth app,
 * and toolkits where you must bring your own. Rows look like
 *   | [Gmail](/toolkits/gmail.md) | `GMAIL` |
 */
import { readFile, writeFile } from "node:fs/promises";

const SOURCE = "https://docs.composio.dev/toolkits/managed-auth.md";
const RAW = new URL("../data/composio-managed-auth.md", import.meta.url);
const OUT = new URL("../data/composio-directory.json", import.meta.url);

let markdown;
if (process.argv.includes("--offline")) {
  markdown = await readFile(RAW, "utf8");
} else {
  const res = await fetch(SOURCE);
  if (!res.ok) throw new Error(`${SOURCE} answered ${res.status}`);
  markdown = await res.text();
  await writeFile(RAW, markdown);
}

const toolkits = [];
let managed = null; // which table we are in
for (const line of markdown.split("\n")) {
  if (/^#{1,4}\s/.test(line)) {
    const heading = line.toLowerCase();
    if (heading.includes("bring your own") || heading.includes("your own oauth")) managed = false;
    else if (heading.includes("managed oauth available") || heading.includes("composio-managed")) managed = true;
    continue;
  }
  const row = line.match(/^\|\s*\[([^\]]+)\]\((\/toolkits\/[^)]+?)(?:\.md)?\)\s*\|\s*`([^`]+)`\s*\|/);
  if (row && managed !== null) {
    toolkits.push({ name: row[1], slug: row[3], managed, url: `https://docs.composio.dev${row[2]}` });
  }
}

if (toolkits.length < 100) throw new Error(`Only ${toolkits.length} toolkits parsed. The page layout has probably changed; check the headings.`);

await writeFile(OUT, JSON.stringify({ source: SOURCE, fetched_at: new Date().toISOString().slice(0, 10), toolkits }));
const n = toolkits.filter((t) => t.managed).length;
console.log(`${toolkits.length} OAuth toolkits: ${n} with a Composio-managed app, ${toolkits.length - n} bring-your-own.`);
