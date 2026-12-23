import type { Metadata } from "next";
import { Suspense } from "react";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { CaretLeft } from "@phosphor-icons/react/dist/ssr";
import { getUser } from "@/lib/data";
import { getListStats } from "@/lib/own-lists-data";
import { Bar } from "@/components/progress";
import { secondary } from "@/components/admin/ui";

export const metadata: Metadata = { title: "Followers" };

export default function FollowersPage({ params }: PageProps<"/make/[id]/followers">) {
  return (
    <main className="mx-auto max-w-2xl px-4 pt-6 desk:px-6">
      <Suspense fallback={<div className="h-64 animate-pulse rounded-card bg-card/60" aria-label="Loading" />}><Stats params={params} /></Suspense>
    </main>
  );
}

const n = (v: number) => v.toLocaleString("en");

async function Stats({ params }: Pick<PageProps<"/make/[id]/followers">, "params">) {
  const [{ id }, user] = await Promise.all([params, getUser()]);
  if (!/^\d{1,18}$/.test(id)) notFound();
  if (!user) redirect(`/login?next=/make/${id}/followers`);
  const s = await getListStats(id);
  if (!s) notFound();
  return (
    <>
      <Link href={`/l/${s.slug}`} className={secondary}><CaretLeft size={16} aria-hidden />Back to the list</Link>
      <h1 className="mt-4 font-display text-[32px] font-semibold leading-[1.05] tracking-[-0.03em]">{n(s.followers)} {s.followers === 1 ? "follower" : "followers"}</h1>
      <p className="mt-1 text-mut [overflow-wrap:anywhere]">{s.name}</p>
      {s.enough ? (
        <>
          <h2 className="mb-2 mt-6 text-sm font-medium text-mut">How many did each one</h2>
          <ul className="overflow-hidden rounded-card border border-cl bg-card">
            {s.rows.map((r) => (
              <li key={r.id} className="border-b border-line px-4 py-3 last:border-b-0">
                <div className="mb-2 flex items-baseline justify-between gap-3"><span className="min-w-0 font-medium [overflow-wrap:anywhere]">{r.name}</span><span className="shrink-0 tabular-nums">{n(r.n)}</span></div>
                <Bar done={r.n} total={s.counted} />
              </li>
            ))}
          </ul>
          <p className="mt-3 text-sm text-mut">Private logs, and people who hide their progress on this list, don&rsquo;t count here.</p>
        </>
      ) : <p className="mt-6 rounded-card border border-cl bg-card px-4 py-4 text-mut">From 10 followers you see here how many of them did each thing. Before that you could tell who it was.</p>}
    </>
  );
}
