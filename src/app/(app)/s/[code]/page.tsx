import { LoadingList } from "@/components/loading";
import type { Metadata } from "next";
import { Suspense } from "react";
import { redirect } from "next/navigation";
import { LinkBreak } from "@phosphor-icons/react/dist/ssr";
import { getUser } from "@/lib/data";
import { getShared } from "@/lib/own-lists-data";
import { openMeta } from "@/components/open/list-page";
import { SaveNow } from "@/components/open/open-ticking";
import { OpenView } from "@/components/open/open-view";

export async function generateMetadata({ params }: PageProps<"/s/[code]">): Promise<Metadata> {
  const { code } = await params, list = await getShared(code);
  // A secret link: search engines stay out, and other sites don't hear where somebody came from.
  return { ...(list ? openMeta(list, `/s/${code}/picture`) : { title: "Shared list" }), robots: { index: false, follow: false }, referrer: "no-referrer" };
}

export default function SharedPage({ params, searchParams }: PageProps<"/s/[code]">) {
  return (
    <main className="mx-auto max-w-[1400px] px-4 pt-4 has-[[data-split]]:max-w-none desk:px-6 desk:pt-6">
      <Suspense fallback={<LoadingList />}><Shared params={params} searchParams={searchParams} /></Suspense>
    </main>
  );
}

/** A list through its secret link, also without an account. */
async function Shared({ params, searchParams }: Pick<PageProps<"/s/[code]">, "params" | "searchParams">) {
  const [{ code }, sp] = await Promise.all([params, searchParams]);
  const [list, user] = await Promise.all([getShared(code), getUser()]);
  if (!list) return (
    <div className="grid justify-items-center gap-3 pt-24 text-center">
      <LinkBreak size={40} className="text-mut" aria-hidden />
      <h1 className="font-display text-[28px] font-semibold tracking-[-0.03em]">This link is off</h1>
      <p className="text-mut">Ask whoever sent it for a new one.</p>
    </div>
  );
  if (user && sp.save === "1" && !list.mine) return <SaveNow list={{ id: list.id, name: list.name, code }} />;
  if (list.mine || list.joined) redirect(`/l/${list.slug}`);
  return <OpenView list={list} code={code} signedIn={!!user} />;
}
