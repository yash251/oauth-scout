import type { Metadata } from "next";
import { Suspense } from "react";
import { ScoutRun } from "@/components/scout-run";

export const metadata: Metadata = { title: "Live investigation" };

export default function ScoutPage() {
  return (
    <Suspense fallback={<p className="mx-auto max-w-6xl px-4 py-16 text-ink-2 sm:px-6">Starting the investigation…</p>}>
      <ScoutRun />
    </Suspense>
  );
}
