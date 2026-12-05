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
        className="flex flex-col gap-2 sm:flex-row"
      >
        <label htmlFor="app" className="sr-only">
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
          placeholder="App name or website, e.g. Calendly or pipedrive.com"
          className="h-13 w-full min-w-0 shrink-0 rounded-md sm:w-auto sm:flex-1 sm:shrink border border-ink bg-card px-4 text-base text-ink placeholder:text-ink-3 focus:outline-2 focus:outline-offset-2 focus:outline-ink"
        />
        <button
          type="submit"
          disabled={value.trim().length < 2}
          className="h-13 shrink-0 cursor-pointer rounded-md bg-ink px-6 text-base font-medium whitespace-nowrap text-paper transition-opacity hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-40"
        >
          Send the scout
        </button>
      </form>
      {examples.length ? (
        <p className="mt-3 flex flex-wrap items-center gap-x-2 gap-y-2 text-sm text-ink-2">
          <span>Not in the library yet:</span>
          {examples.map((e) => (
            <button
              key={e}
              type="button"
              onClick={() => go(e)}
              className="cursor-pointer rounded-full border border-rule bg-card px-3 py-1 text-ink-2 transition-colors hover:border-ink hover:text-ink"
            >
              {e}
            </button>
          ))}
        </p>
      ) : null}
    </div>
  );
}
