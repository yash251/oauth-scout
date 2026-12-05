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
    <Suspense fallback={<p className="mx-auto max-w-6xl px-4 py-16 text-ink-2 sm:px-6">Opening the report…</p>}>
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
        <h1 className="text-3xl leading-tight font-semibold tracking-[-0.03em] text-ink">No report for “{slug}” yet</h1>
        <p className="mt-2 text-ink-2">Nobody has investigated this one, or the report has expired from temporary storage.</p>
        <Link href={`/scout?q=${encodeURIComponent(slug.replace(/-/g, " "))}`} className="mt-6 inline-flex h-11 items-center rounded-xs bg-accent px-5 font-medium text-white hover:bg-[#1e40af]">
          Investigate it now
        </Link>
      </div>
    );
  }
  return <GuideView guide={guide} cached />;
}
