import { promises as fs } from "node:fs";
import path from "node:path";

/**
 * Checks that happen outside the pipeline, kept as plain JSON in the repo so
 * anyone can add to them with a pull request.
 *
 *  - spot-checks.json : a claim from a report, re-read against the primary
 *    source by a reviewer that is not part of the pipeline.
 *  - field-tests.json : a person followed a report with a real developer
 *    account and recorded what happened. Empty until someone does.
 */

export interface SpotCheck {
  slug: string;
  app: string;
  finding_id: string;
  claim: string;
  verdict: "holds" | "partly" | "wrong" | "could_not_verify";
  note: string;
  source_url: string;
  /** how it was checked, e.g. "read the provider's page" */
  method: string;
  checked_on: string;
  /** who or what did the check */
  checker: string;
}

export interface FieldTest {
  slug: string;
  app: string;
  date: string;
  by: string;
  /** how far the attempt got, e.g. "first working token" */
  reached: string;
  actual_minutes: number;
  /** what the report predicted for the same stretch */
  predicted: string;
  matched: string[];
  differed: string[];
}

async function load<T>(name: string): Promise<T[]> {
  try {
    const data = JSON.parse(await fs.readFile(path.join(process.cwd(), "data", "audit", name), "utf8"));
    return Array.isArray(data) ? (data as T[]) : [];
  } catch {
    return [];
  }
}

export const loadSpotChecks = () => load<SpotCheck>("spot-checks.json");
export const loadFieldTests = () => load<FieldTest>("field-tests.json");
