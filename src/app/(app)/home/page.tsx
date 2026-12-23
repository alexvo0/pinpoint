import type { Metadata } from "next";
import { Suspense } from "react";
import Link from "next/link";
import { redirect } from "next/navigation";
import { HomeSetup } from "@/components/home-setup";
import { Back } from "@/components/profile/back";
import { getHomeLists, getUser, usedThemes } from "@/lib/data";

export const metadata: Metadata = { title: "Set up Home" };

export default function HomeSetupPage() {
  return (
    <main className="mx-auto max-w-2xl px-4 pt-5 desk:px-6">
      <Back href="/" label="Back to Home" />
      <h1 className="mt-4 px-1 font-display text-[32px] font-semibold leading-[1.05] tracking-[-0.03em]">Set up Home</h1>
      <Suspense fallback={<div className="mt-4 h-64 animate-pulse rounded-card bg-card/60" aria-label="Loading" />}><Content /></Suspense>
    </main>
  );
}

async function Content() {
  const [user, { lists, themes }, used] = await Promise.all([getUser(), getHomeLists(), usedThemes()]);
  if (!user) redirect("/login?next=/home");
  if (!lists.length) {
    return <p className="mt-4 rounded-card border border-cl bg-card px-4 py-4 text-sm text-mut">You follow no lists yet. <Link href="/explore" className="font-medium text-acc">Find one in Explore</Link>.</p>;
  }
  // A theme without a single list is of no use here, unless you have it already.
  const mine = new Set(lists.flatMap((l) => l.themes));
  return <HomeSetup lists={lists} themes={themes.filter((t) => t.shown || mine.has(t.id) || used.has(t.id))} />;
}
