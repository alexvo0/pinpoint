import { Suspense } from "react";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getListName } from "@/lib/data";
import { getListAt, getOpen } from "@/lib/own-lists-data";
import { ListPage, listMeta } from "@/components/open/list-page";

// A list somebody made, at the address they share: /lotte/l/europe-by-camper. Its older addresses lead here too.
type Props = PageProps<"/[username]/l/[address]">;

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { username, address } = await params, slug = await getListAt(username, address);
  return slug ? listMeta(slug, () => getListName(slug)) : { title: "List" };
}

export default function Page({ params, searchParams }: Props) {
  return (
    <main className="mx-auto max-w-6xl px-4 pt-4 desk:px-6 desk:pt-6">
      <Suspense fallback={<div className="h-64 animate-pulse rounded-card bg-card/60" aria-label="Loading" />}>
        <Content params={params} searchParams={searchParams} />
      </Suspense>
    </main>
  );
}
async function Content({ params, searchParams }: Pick<Props, "params" | "searchParams">) {
  const [{ username, address }, sp] = await Promise.all([params, searchParams]);
  const slug = await getListAt(username, address);
  if (!slug) notFound();
  // An older address: the page behind it is the same, so nobody is sent on twice.
  return <ListPage slug={slug} sp={sp} at={(await getOpen(slug))?.path ?? `/${username}/l/${address}`} />;
}
