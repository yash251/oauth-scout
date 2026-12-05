"use client";

import { useSearchParams } from "next/navigation";
import { useEffect, useMemo, useRef, useState } from "react";
import type { StreamEvent } from "@/app/api/generate/route";
import { TIER_ORDER, type ComposioStatus, type Guide, type Lane, type Tier } from "@/lib/types";
import { GuideView } from "./guide-view";
import { ScoutForm } from "./scout-form";
import { hostOfUrl, TierBadge, TierDot } from "./ui";

/**
 * The live run. The investigation is the demo: every search, page, probe,
 * accepted finding and rejected quote appears as it happens, in the lane of
 * the investigator responsible. When the guide arrives it replaces the
 * theatre, and the URL becomes the share link.
 */

interface Item {
  n: number;
  lane: Lane;
  kind: "search" | "read" | "probe" | "finding" | "rejected" | "second" | "note" | "error";
  text: string;
  sub?: string;
  tier?: Tier;
  bad?: boolean;
}

const STAGES: [string, string][] = [
  ["resolve", "Directory"],
  ["plan", "Plan"],
  ["gather", "Probe and search"],
  ["triage", "Triage"],
  ["investigate", "Read"],
  ["followup", "Follow up"],
  ["second", "Second check"],
  ["draft", "Write"],
  ["assemble", "Add up"],
];

const LANES: { key: "setup" | "approval" | "field" | "checks"; title: string; brief: string }[] = [
  { key: "setup", title: "Setup", brief: "How the app is created and a first token obtained. Runs the live probes." },
  { key: "approval", title: "Approval", brief: "What stands between that token and any customer connecting." },
  { key: "field", title: "Field", brief: "What developers report actually happened." },
  { key: "checks", title: "Checks", brief: "Planning, the quote gate, and the second checker." },
];

const laneOf = (l: Lane) => (l === "system" || l === "skeptic" ? "checks" : l);

export function ScoutRun() {
  const params = useSearchParams();
  // Captured once: the URL is rewritten to the share link when the report lands.
  const [request] = useState(() => ({ q: (params.get("q") ?? "").trim().slice(0, 80), force: params.get("force") === "1" }));
  const [items, setItems] = useState<Item[]>([]);
  const [stage, setStage] = useState<{ stage: string; label: string } | null>(null);
  const [composio, setComposio] = useState<ComposioStatus | null>(null);
  const [result, setResult] = useState<{ guide: Guide; cached: boolean } | null>(null);
  const [fatal, setFatal] = useState("");
  const [elapsed, setElapsed] = useState(0);
  const [attempt, setAttempt] = useState(0);
  const started = useRef<string>("");
  const startedAt = useRef(0);
  const counter = useRef(0);
  const scrollers = useRef<Record<string, HTMLOListElement | null>>({});

  useEffect(() => {
    if (!request.q) return;
    const key = `${request.q}#${attempt}`;
    if (started.current === key) return; // React strict mode runs effects twice; one investigation is enough
    started.current = key;
    startedAt.current = Date.now();
    const push = (item: Omit<Item, "n">) => setItems((list) => [...list, { ...item, n: ++counter.current }]);
    let finished = false;

    const handle = (e: StreamEvent) => {
      switch (e.t) {
        case "ping":
        case "results":
        case "draft":
        case "done":
          return;
        case "stage":
          return setStage({ stage: e.stage, label: e.label });
        case "composio":
          return setComposio(e.composio);
        case "search":
          return push({ lane: e.lane, kind: "search", text: e.query });
        case "read":
          return push({ lane: e.lane, kind: "read", text: hostOfUrl(e.url), sub: e.ok ? e.title : "could not be read", bad: !e.ok });
        case "probe":
          return push({ lane: e.lane, kind: "probe", text: e.probe.summary, sub: `${e.probe.method} ${hostOfUrl(e.probe.target)} → ${e.probe.status ?? "no response"}` });
        case "finding":
          return push({ lane: e.lane, kind: "finding", text: e.finding.text, tier: e.finding.tier });
        case "rejected":
          return push({ lane: e.lane, kind: "rejected", text: e.text, sub: e.reason, bad: true });
        case "second":
          return push({ lane: e.lane, kind: "second", text: e.note, sub: `${e.finding_id}: ${e.verdict}`, bad: e.verdict === "disputed" });
        case "note":
          return push({ lane: e.lane, kind: "note", text: e.text });
        case "error":
          return push({ lane: e.lane, kind: "error", text: e.message, bad: true });
        case "fatal":
          finished = true;
          return setFatal(e.message);
        case "guide":
          finished = true;
          setResult({ guide: e.guide, cached: e.cached });
          window.history.replaceState(null, "", `/g/${e.guide.slug}`);
          window.scrollTo({ top: 0 });
          return;
      }
    };

    (async () => {
      try {
        const res = await fetch("/api/generate", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ query: request.q, force: request.force || attempt > 0 }),
        });
        if (!res.ok || !res.body) {
          const data = (await res.json().catch(() => ({}))) as { error?: string };
          throw new Error(data.error ?? `The server answered ${res.status}.`);
        }
        const reader = res.body.getReader();
        const decoder = new TextDecoder();
        let buffer = "";
        for (;;) {
          const { done, value } = await reader.read();
          if (done) break;
          buffer += decoder.decode(value, { stream: true });
          let cut: number;
          while ((cut = buffer.indexOf("\n\n")) !== -1) {
            const frame = buffer.slice(0, cut);
            buffer = buffer.slice(cut + 2);
            for (const line of frame.split("\n")) {
              if (!line.startsWith("data: ")) continue;
              try {
                handle(JSON.parse(line.slice(6)) as StreamEvent);
              } catch {
                /* a malformed frame is not worth failing the run for */
              }
            }
          }
        }
        if (!finished) setFatal("The connection closed before the report was finished. The investigation may still complete on the server; try again in a minute.");
      } catch (e) {
        setFatal(e instanceof Error ? e.message : "The investigation could not start.");
      }
    })();
  }, [request, attempt]);

  // The clock is its own effect so that it survives React re-running effects in development.
  const running = !!request.q && !result && !fatal;
  useEffect(() => {
    if (!running) return;
    const tick = setInterval(() => setElapsed(startedAt.current ? Date.now() - startedAt.current : 0), 500);
    return () => clearInterval(tick);
  }, [running, attempt]);

  useEffect(() => {
    for (const el of Object.values(scrollers.current)) if (el) el.scrollTop = el.scrollHeight;
  }, [items.length]);

  const stats = useMemo(() => {
    const findings = items.filter((i) => i.kind === "finding");
    return {
      searches: items.filter((i) => i.kind === "search").length,
      pages: items.filter((i) => i.kind === "read" && !i.bad).length,
      probes: items.filter((i) => i.kind === "probe").length,
      rejected: items.filter((i) => i.kind === "rejected").length,
      tiers: TIER_ORDER.map((t) => [t, findings.filter((f) => f.tier === t).length] as [Tier, number]).filter(([, n]) => n > 0),
    };
  }, [items]);

  if (!request.q) {
    return (
      <div className="mx-auto max-w-xl px-4 py-14 sm:px-6">
        <h1 className="text-4xl leading-none font-semibold tracking-[-0.04em] text-ink">Which app?</h1>
        <p className="mt-2 mb-6 text-ink-2">Give an app name or a website and an agent will investigate its OAuth app setup and approval path.</p>
        <ScoutForm autoFocus />
      </div>
    );
  }

  if (result) return <GuideView guide={result.guide} cached={result.cached} />;

  const stageIndex = stage ? STAGES.findIndex(([k]) => k === stage.stage) : -1;
  return (
    <div className="mx-auto max-w-6xl px-4 pt-5 pb-10 sm:px-6">
      <p className="stamp num border-b border-rule-2 pb-3 text-ink-3">Live investigation · {Math.floor(elapsed / 1000)}s</p>
      <h1 className="mt-6 text-4xl leading-none font-semibold tracking-[-0.04em] text-ink sm:text-5xl">Investigating {request.q}</h1>
      <p className="mt-2 max-w-2xl text-ink-2" aria-live="polite">
        {fatal ? "Stopped." : (stage?.label ?? "Starting")}
        {!fatal ? "…" : ""} {composio ? <ComposioNote c={composio} /> : null}
      </p>

      {fatal ? (
        <div role="alert" className="mt-6 border-l-2 border-signal bg-card p-5">
          <p className="font-medium text-ink">The investigation did not finish.</p>
          <p className="mt-1 text-[0.95rem] text-ink-2">{fatal}</p>
          <button
            type="button"
            onClick={() => {
              setFatal("");
              setItems([]);
              setStage(null);
              setElapsed(0);
              setAttempt((a) => a + 1);
            }}
            className="mt-4 h-11 cursor-pointer rounded-xs bg-accent px-4 text-sm font-medium text-white hover:bg-[#1e40af]"
          >
            Try again
          </button>
        </div>
      ) : (
        <>
          <ol className="mt-6 flex flex-wrap gap-1.5" aria-label="Progress">
            {STAGES.map(([k, label], i) => (
              <li
                key={k}
                className={`stamp flex items-center gap-1.5 rounded-xs border px-2 py-1 ${
                  i < stageIndex ? "border-ink bg-ink text-paper" : i === stageIndex ? "border-accent text-accent" : "border-rule text-ink-3"
                }`}
              >
                {i === stageIndex ? <span className="size-1.5 rounded-full bg-accent motion-safe:animate-pulse" /> : null}
                {label}
              </li>
            ))}
          </ol>
          <div className="relative mt-3 h-px overflow-hidden bg-rule-2">
            <div className="sweep absolute inset-y-0 w-1/4 bg-accent" />
          </div>
        </>
      )}

      <dl className="mt-6 flex flex-wrap gap-x-10 gap-y-3 border-t border-ink pt-3 text-[0.8125rem] text-ink-3">
        {[
          ["Searches", stats.searches],
          ["Pages read", stats.pages],
          ["Live probes", stats.probes],
          ["Quotes rejected", stats.rejected],
        ].map(([label, n]) => (
          <div key={label}>
            <dd className="num text-[1.75rem] leading-none font-semibold tracking-[-0.04em] text-ink">{n}</dd>
            <dt className="mt-1">{label}</dt>
          </div>
        ))}
        <div>
          <dd className="flex min-h-6 flex-wrap items-center gap-x-3 gap-y-1">
            {stats.tiers.length ? stats.tiers.map(([t, n]) => <TierBadge key={t} tier={t} count={n} />) : <span className="text-ink-3">none yet</span>}
          </dd>
          <dt className="mt-1">Findings, tagged by code</dt>
        </div>
      </dl>

      <div className="mt-6 grid gap-x-6 gap-y-6 md:grid-cols-2 xl:grid-cols-4">
        {LANES.map((lane) => {
          const mine = items.filter((i) => laneOf(i.lane) === lane.key);
          return (
            <section key={lane.key} className="flex flex-col border-t border-ink" aria-label={`${lane.title} investigator`}>
              <header className="border-b border-rule-2 py-2.5">
                <h2 className="font-semibold text-ink">{lane.title}</h2>
                <p className="text-xs leading-snug text-ink-3">{lane.brief}</p>
              </header>
              <ol
                ref={(el) => {
                  scrollers.current[lane.key] = el;
                }}
                className="h-80 space-y-2 overflow-y-auto py-3 pr-2 text-[0.8125rem] leading-snug"
              >
                {mine.length === 0 ? <li className="text-ink-3">Waiting…</li> : null}
                {mine.map((i) => (
                  <li key={i.n} className="rise">
                    <Line item={i} />
                  </li>
                ))}
              </ol>
            </section>
          );
        })}
      </div>
      <p className="mt-4 max-w-3xl text-sm text-ink-3">
        A finding is only tagged Documented or Reported after code has found its quote on the page it cites. A quote that is not there is rejected, shown here, and sent back once.
        This usually takes one to two minutes on a free model tier.
      </p>
    </div>
  );
}

function ComposioNote({ c }: { c: ComposioStatus }) {
  if (c.status === "managed" && c.slug) return <span className="text-tested">Composio already has a managed OAuth app for this one.</span>;
  if (c.status === "byo") return <span className="text-ink">Composio has no managed app here: your own is on the critical path.</span>;
  if (c.status === "not_listed") return <span>Not in Composio&apos;s OAuth directory.</span>;
  return null;
}

function Line({ item }: { item: Item }) {
  switch (item.kind) {
    case "search":
      return (
        <p className="text-ink-2">
          <span className="stamp mr-1.5 text-ink-3">search</span>
          {item.text}
        </p>
      );
    case "read":
      return (
        <p className={item.bad ? "text-ink-3 line-through decoration-rule" : "text-ink-2"}>
          <span className="stamp mr-1.5 text-ink-3">read</span>
          <span className="font-mono text-xs">{item.text}</span>
          {item.sub && !item.bad ? <span className="block truncate text-xs text-ink-3">{item.sub}</span> : null}
        </p>
      );
    case "probe":
      return (
        <p className="border-l-2 border-ink py-0.5 pl-2 text-ink">
          <span className="stamp mr-1.5 text-ink">probe</span>
          {item.text}
          <span className="block font-mono text-xs break-all text-ink-3">{item.sub}</span>
        </p>
      );
    case "finding":
      return (
        <p className="flex gap-2 text-ink">
          <TierDot tier={item.tier ?? "inferred"} className="mt-1.5" />
          <span>{item.text}</span>
        </p>
      );
    case "rejected":
      return (
        <p className="border-l-2 border-dashed border-ink-3 py-0.5 pl-2 text-ink-2">
          <span className="stamp mr-1.5 text-ink">rejected · {item.sub}</span>
          <span className="line-through decoration-ink-3">{item.text}</span>
        </p>
      );
    case "second":
      return (
        <p className={`border-l-2 py-0.5 pl-2 ${item.bad ? "border-ink" : "border-rule"} text-ink`}>
          <span className={`stamp mr-1.5 ${item.bad ? "text-ink" : "text-ink-3"}`}>{item.sub}</span>
          {item.text}
        </p>
      );
    case "error":
      return <p className="text-signal">{item.text}</p>;
    default:
      return <p className="text-ink-3">{item.text}</p>;
  }
}
