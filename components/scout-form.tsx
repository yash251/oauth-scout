"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";

export function ScoutForm({ examples = [], initial = "", autoFocus = false }: { examples?: string[]; initial?: string; autoFocus?: boolean }) {
  const router = useRouter();
  const [value, setValue] = useState(initial);
  const go = (q: string) => {
    const query = q.trim();
    if (query.length >= 2) router.push(`/scout?q=${encodeURIComponent(query)}`);
  };
  return (
    <div>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          go(value);
        }}
        className="flex flex-col"
      >
        <label htmlFor="app" className="mb-1.5 text-[0.8125rem] font-medium text-ink">
          App name or website
        </label>
        <input
          id="app"
          name="app"
          value={value}
          onChange={(e) => setValue(e.target.value)}
          maxLength={80}
          autoFocus={autoFocus}
          autoComplete="off"
          spellCheck={false}
          placeholder="e.g. Calendly or pipedrive.com"
          className="h-11 w-full rounded-xs border border-ink bg-card px-3 text-base text-ink placeholder:text-ink-3"
        />
        <button
          type="submit"
          className="mt-2 flex h-11 cursor-pointer items-center justify-between rounded-xs bg-accent px-3.5 text-[0.95rem] font-medium text-white hover:bg-[#1e40af] active:translate-y-px"
        >
          <span>Investigate</span>
          <span className="font-mono text-xs opacity-85">1–2 min</span>
        </button>
      </form>
      {examples.length ? (
        <p className="mt-2 flex flex-wrap items-center gap-x-3 text-[0.8125rem] text-ink-3">
          <span>Not in the library yet:</span>
          {examples.map((e) => (
            <button key={e} type="button" onClick={() => go(e)} className="cursor-pointer py-2.5 text-ink-2 underline decoration-rule underline-offset-4 hover:text-accent hover:decoration-accent">
              {e}
            </button>
          ))}
        </p>
      ) : null}
    </div>
  );
}
