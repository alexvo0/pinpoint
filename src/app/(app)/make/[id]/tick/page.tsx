import type { Metadata } from "next";
import { Suspense } from "react";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { countWord } from "@/lib/categories";
import { getList, getUser } from "@/lib/data";
import { getOwnList } from "@/lib/own-lists-data";
import { Flag } from "@/components/flag";
import { ShowMore } from "@/components/list-controls";
import { Tick } from "@/components/tick";

export const metadata: Metadata = { title: "Tick what you have done" };

/** Right after making a list: tick what you have, then on to the list. */
export default function TickPage({ params, searchParams }: PageProps<"/make/[id]/tick">) {
  return (
    <main className="mx-auto max-w-2xl px-4 pt-6 desk:px-6">
      <Suspense fallback={<div className="h-64 animate-pulse rounded-card bg-card/60" aria-label="Loading" />}><Ticks params={params} searchParams={searchParams} /></Suspense>
    </main>
  );
}

async function Ticks({ params, searchParams }: Pick<PageProps<"/make/[id]/tick">, "params" | "searchParams">) {
  const [{ id }, sp, user] = await Promise.all([params, searchParams, getUser()]);
  if (!/^\d{1,18}$/.test(id)) notFound();
  if (!user) redirect(`/login?next=/make/${id}/tick`);
  const own = await getOwnList(id, null, 0);
  if (!own || own.role !== "maker") notFound();
  const from = Math.max(0, Math.floor(Number(sp.from)) || 0);
  const list = await getList(own.slug, { all: true, ...(from ? { from } : {}) });
  if (!list) notFound();
  return (
    <>
      <h1 className="font-display text-[32px] font-semibold leading-[1.05] tracking-[-0.03em]">Tick what you have done</h1>
      <p className="mt-2 text-mut [overflow-wrap:anywhere]">{own.name}, <b className="font-semibold text-ink">{list.done.toLocaleString("en")}</b> of {list.total.toLocaleString("en")} {countWord(list.categoryKey, list.word)}</p>
      <ul className="mt-5 overflow-hidden rounded-card border border-cl bg-card">
        {list.rows.map((r) => (
          <li key={r.entityId} className="flex min-h-14 items-center gap-3 border-b border-line px-4 last:border-b-0">
            {r.country && <Flag code={r.country} size={20} />}
            <span className="min-w-0 flex-1 py-3"><span className="line-clamp-2 font-medium">{r.name}</span>{r.place && <span className="block truncate text-sm text-mut">{r.place}</span>}</span>
            <Tick entityId={r.entityId} done={r.done} logged={r.logged} name={r.name} rating={r.rating} listId={list.id} via={r.via} />
          </li>
        ))}
      </ul>
      {list.more != null && <ShowMore from={list.more} />}
      <div className="sticky bottom-24 z-10 mt-5 desk:bottom-6">
        <Link href={`/l/${own.slug}`} replace className="btn flex min-h-12 items-center justify-center px-5 shadow-xl">{list.done ? "Go to your list" : "None yet, go to your list"}</Link>
      </div>
    </>
  );
}
