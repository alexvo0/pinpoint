import { LoadingList } from "@/components/loading";
import { Suspense, type ReactNode } from "react";
import { notFound, redirect } from "next/navigation";
import type { Metadata } from "next";
import { getList, getListName, listOpts } from "@/lib/data";
import { listHref, partQuery } from "@/lib/list-parts";
import { OursOrView } from "@/components/open/list-page";
import { ListSoon } from "@/components/open/list-soon";
import { KeptPage, LastPage } from "@/components/last-page";

type Props = PageProps<"/l/[slug]/[part]">;
/** "make%3Aferrari" as we write it ourselves. Something we can't read is no part. */
const keyOf = (raw: string) => { try { return decodeURIComponent(raw); } catch { return ""; } };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { slug, part } = await params;
  return { title: (await getListName(slug, keyOf(part))) ?? "List" };
}

/** A part of a list as a list of its own: "Ferrari cars", "Museums in Amsterdam" (Alex, 25 Dec 2026). */
export default function PartPage({ params, searchParams }: Props) {
  return (
    <main className="mx-auto max-w-[1400px] px-4 pt-6 has-[[data-split]]:max-w-none desk:px-6">
      <Suspense fallback={<LastPage><LoadingList /></LastPage>}>
        <Soon params={params}><KeptPage><PartContent params={params} searchParams={searchParams} /></KeptPage></Soon>
      </Suspense>
    </main>
  );
}

async function Soon({ params, children }: { params: Props["params"]; children: ReactNode }) {
  const { slug, part } = await params;
  return <ListSoon slug={slug} part={keyOf(part)}>{children}</ListSoon>;
}

async function PartContent({ params, searchParams }: Pick<Props, "params" | "searchParams">) {
  const [{ slug, part }, sp] = await Promise.all([params, searchParams]);
  const list = await getList(slug, { ...listOpts(sp), part: undefined, fact: undefined, ...partQuery(keyOf(part)), own: true, soon: true });
  if (!list) notFound();
  // "Grand Slams" is a list by itself.
  if (list.leadsTo) redirect(listHref(list.leadsTo));
  // No such part (any more): the list it was on.
  if (!list.own && !list.failed) redirect(listHref(slug));
  return <OursOrView list={list} save={list.signedIn && sp.save === "1"} />;
}
