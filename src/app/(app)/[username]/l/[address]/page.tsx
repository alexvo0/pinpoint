import { LoadingList } from "@/components/loading";
import { Suspense, type ReactNode } from "react";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getListName } from "@/lib/data";
import { getListAt } from "@/lib/own-lists-data";
import { ListPage, listMeta } from "@/components/open/list-page";
import { ListSoon } from "@/components/open/list-soon";
import { KeptPage, LastPage } from "@/components/last-page";

// A list somebody made, at the address they share: /lotte/l/europe-by-camper. Its older addresses lead here too.
type Props = PageProps<"/[username]/l/[address]">;

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { username, address } = await params, slug = await getListAt(username, address);
  return slug ? listMeta(slug, () => getListName(slug)) : { title: "List" };
}

export default function Page({ params, searchParams }: Props) {
  return (
    <main className="mx-auto max-w-[1400px] px-4 pt-4 has-[[data-split]]:max-w-none desk:px-6 desk:pt-6">
      <Suspense fallback={<LastPage><LoadingList /></LastPage>}>
        <Soon params={params}><KeptPage><Content params={params} searchParams={searchParams} /></KeptPage></Soon>
      </Suspense>
    </main>
  );
}
async function Soon({ params, children }: { params: Props["params"]; children: ReactNode }) {
  const { username, address } = await params, slug = await getListAt(username, address);
  return slug ? <ListSoon slug={slug}>{children}</ListSoon> : children;
}
async function Content({ params, searchParams }: Pick<Props, "params" | "searchParams">) {
  const [{ username, address }, sp] = await Promise.all([params, searchParams]);
  const slug = await getListAt(username, address);
  if (!slug) notFound();
  // Also at an older address of it: the page behind it is the same, so nobody is sent on twice.
  return <ListPage slug={slug} sp={sp} />;
}
