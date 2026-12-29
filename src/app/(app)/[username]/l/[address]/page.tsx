import { LoadingList } from "@/components/loading";
import { Suspense } from "react";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getListName } from "@/lib/data";
import { getListAt, getOpen } from "@/lib/own-lists-data";
import { ListPage, listMeta } from "@/components/open/list-page";
import { KeptPage, LastPage } from "@/components/last-page";

// A list somebody made, at the address they share: /lotte/l/europe-by-camper. Its older addresses lead here too.
type Props = PageProps<"/[username]/l/[address]">;

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { username, address } = await params, slug = await getListAt(username, address);
  return slug ? listMeta(slug, () => getListName(slug)) : { title: "List" };
}

export default function Page({ params, searchParams }: Props) {
  return (
    <main className="mx-auto max-w-[1400px] px-4 pt-4 desk:px-6 desk:pt-6">
      <Suspense fallback={<LastPage><LoadingList /></LastPage>}>
        <KeptPage><Content params={params} searchParams={searchParams} /></KeptPage>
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
