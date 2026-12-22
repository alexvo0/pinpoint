import { Suspense } from "react";
import { notFound } from "next/navigation";
import { getList } from "@/lib/data";
import { ListView } from "@/components/list-view";

export default function ListPage({ params }: PageProps<"/l/[slug]">) {
  return (
    <main className="mx-auto max-w-3xl px-4 pt-6 desk:px-6">
      <Suspense fallback={<div className="h-64 animate-pulse rounded-card bg-card/60" aria-label="Loading" />}>
        <ListContent params={params} />
      </Suspense>
    </main>
  );
}

async function ListContent({ params }: { params: PageProps<"/l/[slug]">["params"] }) {
  const { slug } = await params;
  const list = await getList(slug);
  if (!list) notFound();
  return <ListView list={list} />;
}
