import { z } from "zod";

/**
 * Model access, deliberately boring.
 *
 * Every model call in this project is "here is text, give me JSON that
 * matches this schema". No tool-calling protocol, no provider SDK. That
 * keeps the pipeline runnable on any OpenAI-compatible endpoint, including
 * free tiers, and it means nothing about a guide's trustworthiness depends
 * on which model wrote it: quotes are checked by code either way.
 *
 * Configure with either
 *   GEMINI_API_KEY                      (free key from aistudio.google.com/apikey)
 * or
 *   LLM_API_KEY + LLM_BASE_URL          (any OpenAI-compatible endpoint)
 * plus optional SCOUT_MODEL / SCOUT_EDITOR_MODEL / SCOUT_RPM.
 *
 * Two roles. The worker model does the many small calls (plan, triage,
 * extraction) and has to be fast and generously rate-limited. The editor
 * model does the two calls where judgement shows (the second-check verdict
 * and the write-up). SCOUT_EDITOR_MODEL may list several, best first; one
 * that is rate-limited, slow or missing is skipped for a while, and if none
 * is left the worker takes over. The guide records which model wrote it.
 */

const GEMINI_BASE = "https://generativelanguage.googleapis.com/v1beta/openai";

export interface LLMConfig {
  provider: "gemini" | "openai-compatible";
  baseUrl: string;
  apiKey: string;
  /** used for planning, triage, extraction, second check: many calls, needs quota */
  model: string;
  /**
   * used twice per guide (second-check verdict, final write-up): the strongest models the key allows,
   * best first. Each is tried in turn; if none answers in time the worker model does the job.
   */
  editorModels: string[];
  rpm: number;
}

export class ConfigError extends Error {}

export function llmConfig(): LLMConfig {
  const gemini = process.env.GEMINI_API_KEY?.trim();
  const generic = process.env.LLM_API_KEY?.trim();
  const baseUrl = (process.env.LLM_BASE_URL?.trim() || (gemini ? GEMINI_BASE : "")).replace(/\/+$/, "");
  const apiKey = generic || gemini || "";
  if (!apiKey || !baseUrl) {
    throw new ConfigError(
      "No model key configured. Set GEMINI_API_KEY (free at aistudio.google.com/apikey), or LLM_API_KEY and LLM_BASE_URL for any OpenAI-compatible endpoint.",
    );
  }
  const provider = baseUrl.includes("generativelanguage.googleapis.com") ? "gemini" : "openai-compatible";
  const model = process.env.SCOUT_MODEL?.trim() || (provider === "gemini" ? "gemini-3.5-flash-lite" : "gpt-5-mini");
  return {
    provider,
    baseUrl,
    apiKey,
    model,
    editorModels: (process.env.SCOUT_EDITOR_MODEL?.trim() || (provider === "gemini" && !process.env.SCOUT_MODEL?.trim() ? "gemini-4-hydrogen,gemini-3.6-flash" : ""))
      .split(",")
      .map((m) => m.trim())
      .filter((m) => m && m !== model),
    rpm: Math.max(1, Number(process.env.SCOUT_RPM) || 12),
  };
}

export function hasModelKey(): boolean {
  return !!(process.env.GEMINI_API_KEY?.trim() || (process.env.LLM_API_KEY?.trim() && process.env.LLM_BASE_URL?.trim()));
}

/* ---------- client-side rate limiter: free tiers are counted per minute, per model ---------- */

const starts = new Map<string, number[]>();

async function acquire(model: string, rpm: number, onWait?: (ms: number) => void): Promise<void> {
  for (;;) {
    const now = Date.now();
    const recent = (starts.get(model) ?? []).filter((t) => now - t < 60_000);
    if (recent.length < rpm) {
      recent.push(now);
      starts.set(model, recent);
      return;
    }
    const wait = 60_000 - (now - recent[0]) + 150;
    onWait?.(wait);
    await sleep(wait);
  }
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/* ---------- the one call ---------- */

export interface Usage {
  input: number;
  output: number;
  calls: number;
}

export interface JsonCall<T> {
  model: string;
  system: string;
  user: string;
  schema: z.ZodType<T>;
  name: string;
  effort?: "minimal" | "low" | "medium" | "high";
  maxTokens?: number;
  usage?: Usage;
  /** how many tries before giving up; lower it when the caller has a fallback model */
  attempts?: number;
  /** give up on a single request after this long (default 150s) */
  timeoutMs?: number;
  onWait?: (ms: number, why: string) => void;
}

export class ModelError extends Error {
  constructor(
    message: string,
    readonly status: number | null,
  ) {
    super(message);
  }
}

// Remember, per model, which optional request features the endpoint refused.
const noSchema = new Set<string>();
const noEffort = new Set<string>();

function stripFences(s: string): string {
  const t = s.trim();
  const fenced = t.match(/^```(?:json)?\s*([\s\S]*?)\s*```$/);
  if (fenced) return fenced[1];
  const first = t.indexOf("{");
  const last = t.lastIndexOf("}");
  return first > 0 && last > first ? t.slice(first, last + 1) : t;
}

function retryAfterMs(res: Response, body: string): number {
  const header = Number(res.headers.get("retry-after"));
  if (Number.isFinite(header) && header > 0) return header * 1000;
  const m = body.match(/retry(?:Delay| in)["':\s]*([\d.]+)\s*s/i);
  return m ? Number(m[1]) * 1000 : 8000;
}

export async function callJson<T>(cfg: LLMConfig, call: JsonCall<T>): Promise<T> {
  const jsonSchema = z.toJSONSchema(call.schema, { target: "draft-7" }) as Record<string, unknown>;
  delete jsonSchema.$schema;
  const messages: { role: string; content: string }[] = [
    { role: "system", content: call.system },
    { role: "user", content: call.user },
  ];

  let lastError = "";
  const attempts = call.attempts ?? 5;
  for (let attempt = 0; attempt < attempts; attempt++) {
    const useSchema = !noSchema.has(call.model);
    const body: Record<string, unknown> = {
      model: call.model,
      messages: useSchema
        ? messages
        : [
            {
              role: "system",
              content: `${call.system}\n\nRespond with one JSON object and nothing else. It must validate against this JSON Schema:\n${JSON.stringify(jsonSchema)}`,
            },
            ...messages.slice(1),
          ],
      max_tokens: call.maxTokens ?? 8000,
      response_format: useSchema
        ? { type: "json_schema", json_schema: { name: call.name, schema: jsonSchema, strict: true } }
        : { type: "json_object" },
    };
    if (call.effort && !noEffort.has(call.model)) body.reasoning_effort = call.effort;

    await acquire(call.model, cfg.rpm, (ms) => call.onWait?.(ms, "pacing requests to stay inside the model's per-minute limit"));

    let res: Response;
    let text: string;
    try {
      const ctl = new AbortController();
      const timer = setTimeout(() => ctl.abort(), call.timeoutMs ?? 150_000);
      try {
        res = await fetch(`${cfg.baseUrl}/chat/completions`, {
          method: "POST",
          headers: { "content-type": "application/json", authorization: `Bearer ${cfg.apiKey}` },
          body: JSON.stringify(body),
          signal: ctl.signal,
        });
        text = await res.text();
      } finally {
        clearTimeout(timer);
      }
    } catch (e) {
      lastError = e instanceof Error && e.name === "AbortError" ? "model request timed out" : "could not reach the model API";
      if (attempt < attempts - 1) await sleep(1500);
      continue;
    }

    if (res.status === 401 || res.status === 403) {
      throw new ModelError("The model API rejected the key. Check GEMINI_API_KEY / LLM_API_KEY.", res.status);
    }
    if (res.status === 429) {
      if (/per ?day|daily|RequestsPerDay|PerDay/i.test(text)) {
        throw new ModelError(`Daily free-tier quota for ${call.model} is used up. It resets at midnight Pacific; or set SCOUT_MODEL to another model.`, 429);
      }
      lastError = "rate limited";
      if (attempt === attempts - 1) break;
      const wait = Math.min(retryAfterMs(res, text), 45_000);
      call.onWait?.(wait, "rate limited by the model API");
      await sleep(wait);
      continue;
    }
    if (res.status === 400 || res.status === 422) {
      // Not every endpoint accepts every optional field. Drop them one at a time and try again.
      if (body.reasoning_effort && /reasoning|effort|thinking/i.test(text)) {
        noEffort.add(call.model);
        continue;
      }
      if (useSchema) {
        noSchema.add(call.model);
        continue;
      }
      if (body.reasoning_effort) {
        noEffort.add(call.model);
        continue;
      }
      throw new ModelError(`The model API refused the request (400): ${text.slice(0, 300)}`, res.status);
    }
    if (res.status === 404) {
      throw new ModelError(`Model "${call.model}" was not found at ${cfg.baseUrl}. Set SCOUT_MODEL to a model your key can use.`, 404);
    }
    if (!res.ok) {
      lastError = `model API returned HTTP ${res.status}`;
      await sleep(2000 * (attempt + 1));
      continue;
    }

    let content = "";
    try {
      const data = JSON.parse(text) as {
        choices?: { message?: { content?: string | null }; finish_reason?: string }[];
        usage?: { prompt_tokens?: number; completion_tokens?: number };
      };
      content = data.choices?.[0]?.message?.content ?? "";
      if (call.usage) {
        call.usage.input += data.usage?.prompt_tokens ?? 0;
        call.usage.output += data.usage?.completion_tokens ?? 0;
        call.usage.calls += 1;
      }
    } catch {
      lastError = "model API returned something that is not JSON";
      continue;
    }

    try {
      return call.schema.parse(JSON.parse(stripFences(content)));
    } catch (e) {
      // Show the model its own mistake once; a second failure falls through to the outer retry.
      const problem = e instanceof z.ZodError ? z.prettifyError(e).slice(0, 900) : "The reply was not valid JSON.";
      lastError = `model output did not match the ${call.name} schema`;
      if (messages.length < 4 && content) {
        messages.push({ role: "assistant", content: content.slice(0, 20_000) });
        messages.push({ role: "user", content: `That did not validate:\n${problem}\nReturn the corrected, complete JSON object only.` });
      }
    }
  }
  throw new ModelError(`Model call "${call.name}" failed: ${lastError || "unknown error"}.`, null);
}
