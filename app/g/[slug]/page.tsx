import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { GuideView } from "@/components/guide-view";
import { getGuide } from "@/lib/store";

type Props = { params: Promise<{ slug: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { slug } = await params;
  const guide = await getGuide(slug);
  if (!guide) return { title: "Report not found" };
  return { title: `${guide.app_name}: OAuth app setup and approval`, description: guide.headline };
}

export default function GuidePage({ params }: Props) {
  return (
    <Suspense fallback={<p className="mx-auto max-w-5xl px-4 py-16 text-ink-2 sm:px-6">Opening the report…</p>}>
      <Report params={params} />
    </Suspense>
  );
}

async function Report({ params }: Props) {
  const { slug } = await params;
  const guide = await getGuide(slug);
  if (!guide) {
    return (
      <div className="mx-auto max-w-3xl px-4 py-20 sm:px-6">
        <h1 className="font-display text-3xl font-semibold tracking-tight text-ink">No report for “{slug}” yet</h1>
        <p className="mt-2 text-ink-2">Nobody has sent a scout to this one, or the report has expired from temporary storage.</p>
        <Link href={`/scout?q=${encodeURIComponent(slug.replace(/-/g, " "))}`} className="mt-6 inline-block rounded-md bg-ink px-5 py-2.5 font-medium text-paper hover:opacity-90">
          Investigate it now
        </Link>
      </div>
    );
  }
  return <GuideView guide={guide} cached />;
}
