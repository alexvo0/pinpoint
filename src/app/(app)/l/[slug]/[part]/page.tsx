import { Suspense } from "react";
import { notFound, redirect } from "next/navigation";
import type { Metadata } from "next";
import { getList, getListName, listOpts } from "@/lib/data";
import { listHref, partQuery } from "@/lib/list-parts";
import { ListView } from "@/components/list-view";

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
    <main className="mx-auto max-w-6xl px-4 pt-6 desk:px-6">
      <Suspense fallback={<div className="h-64 animate-pulse rounded-card bg-card/60" aria-label="Loading" />}>
        <PartContent params={params} searchParams={searchParams} />
      </Suspense>
    </main>
  );
}

async function PartContent({ params, searchParams }: Pick<Props, "params" | "searchParams">) {
  const [{ slug, part }, sp] = await Promise.all([params, searchParams]);
  const list = await getList(slug, { ...listOpts(sp), part: undefined, fact: undefined, ...partQuery(keyOf(part)), own: true });
  if (!list) notFound();
  // No such part (any more): the list it was on.
  if (!list.own && !list.failed) redirect(listHref(slug));
  return <ListView list={list} />;
}
