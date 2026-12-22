import { Suspense } from "react";
import { notFound } from "next/navigation";
import { getList, listOpts } from "@/lib/data";
import { ListView } from "@/components/list-view";

export default function ListPage({ params, searchParams }: PageProps<"/l/[slug]">) {
  return (
    <main className="mx-auto max-w-3xl px-4 pt-6 desk:px-6">
      <Suspense fallback={<div className="h-64 animate-pulse rounded-card bg-card/60" aria-label="Loading" />}>
        <ListContent params={params} searchParams={searchParams} />
      </Suspense>
    </main>
  );
}

async function ListContent({ params, searchParams }: { params: PageProps<"/l/[slug]">["params"]; searchParams: PageProps<"/l/[slug]">["searchParams"] }) {
  const [{ slug }, sp] = await Promise.all([params, searchParams]);
  const list = await getList(slug, listOpts(sp));
  if (!list) notFound();
  return <ListView list={list} />;
}
