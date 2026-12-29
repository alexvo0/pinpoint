import { LoadingList } from "@/components/loading";
import { Suspense } from "react";
import type { Metadata } from "next";
import { getListName } from "@/lib/data";
import { ListPage, listMeta } from "@/components/open/list-page";
import { KeptPage, LastPage } from "@/components/last-page";

export async function generateMetadata({ params }: PageProps<"/l/[slug]">): Promise<Metadata> {
  const { slug } = await params;
  return listMeta(slug, () => getListName(slug));
}

export default function Page({ params, searchParams }: PageProps<"/l/[slug]">) {
  return (
    <main className="mx-auto max-w-[1400px] px-4 pt-6 desk:px-6">
      <Suspense fallback={<LastPage><LoadingList /></LastPage>}>
        <KeptPage><Content params={params} searchParams={searchParams} /></KeptPage>
      </Suspense>
    </main>
  );
}
async function Content({ params, searchParams }: Pick<PageProps<"/l/[slug]">, "params" | "searchParams">) {
  const [{ slug }, sp] = await Promise.all([params, searchParams]);
  return <ListPage slug={slug} sp={sp} at={`/l/${slug}`} />;
}
