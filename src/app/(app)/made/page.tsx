import type { Metadata } from "next";
import { Suspense } from "react";
import Link from "next/link";
import { redirect } from "next/navigation";
import { ListPlus } from "@phosphor-icons/react/dist/ssr";
import { BackButton } from "@/components/back-button";
import { KeptPage, LastPage } from "@/components/last-page";
import { LoadingRows } from "@/components/loading";
import { MadeTable } from "@/components/made-table";
import { getUser } from "@/lib/data";
import { getMade } from "@/lib/own-lists-data";

export const metadata: Metadata = { title: "Made by you" };

/** What you look after: every list you made, who sees it, and what there is to do (Alex, 2 Jan 2027). Your own counts stand on Home. */
export default function MadePage() {
  return (
    <main className="on-sheet on-sheet-wide mx-auto max-w-[1240px] px-4 pt-5 desk:px-9 desk:pt-8">
      <div className="flex items-center justify-between gap-3">
        <BackButton />
        <h1 className="page-title min-w-0 flex-1">Made by you</h1>
        <Link href="/make" className="btn inline-flex min-h-11! shrink-0 items-center gap-2 px-4.5 text-[15px]!"><ListPlus size={19} weight="bold" aria-hidden /><span className="sr-only desk:not-sr-only">New list</span></Link>
      </div>
      <Suspense fallback={<LastPage><LoadingRows rows={4} className="mt-6" /></LastPage>}><KeptPage><Content /></KeptPage></Suspense>
    </main>
  );
}

async function Content() {
  const [user, lists] = await Promise.all([getUser(), getMade()]);
  if (!user) redirect("/login?next=/made");
  if (!lists) return <p className="py-10 text-center text-mut">This didn&rsquo;t load. Reload to try again.</p>;
  return lists.length ? <MadeTable lists={lists} /> : <p className="pt-24 text-center text-mut">Nothing made yet</p>;
}
