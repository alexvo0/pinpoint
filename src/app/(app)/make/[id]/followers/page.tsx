import type { Metadata } from "next";
import { Suspense } from "react";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { CaretLeft } from "@phosphor-icons/react/dist/ssr";
import { getUser } from "@/lib/data";
import { getListStats } from "@/lib/own-lists-data";
import { Bar } from "@/components/progress";
import { secondary } from "@/components/admin/ui";

export const metadata: Metadata = { title: "How it’s doing" };

export default function FollowersPage({ params }: PageProps<"/make/[id]/followers">) {
  return (
    <main className="mx-auto max-w-2xl px-4 pt-6 desk:px-6">
      <Suspense fallback={<div className="h-64 animate-pulse rounded-card bg-card/60" aria-label="Loading" />}><Stats params={params} /></Suspense>
    </main>
  );
}

const Num = ({ n, what }: { n: string; what: string }) => <div className="flex flex-col-reverse justify-end rounded-card border border-cl bg-card px-4 py-3.5"><dt className="text-sm text-mut">{what}</dt><dd className="font-display text-[32px] font-semibold leading-tight tracking-[-0.03em]">{n}</dd></div>;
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
      <p className="mt-5 text-mut [overflow-wrap:anywhere]">{s.name}</p>
      <h1 className="font-display text-[32px] font-semibold leading-[1.05] tracking-[-0.03em]">How it’s doing</h1>
      <h2 className="mb-2 mt-5 text-sm font-medium text-mut">Last 7 days</h2>
      <dl className="grid grid-cols-2 gap-2.5">
        <Num n={n(s.opened)} what="opened it" /><Num n={n(s.ticked)} what="ticked without an account" />
        <Num n={n(s.new)} what={s.new === 1 ? "new follower" : "new followers"} /><Num n={s.average === null ? "–" : s.average.toLocaleString("en")} what="done by each follower" />
      </dl>
      <h2 className="mb-2 mt-6 font-display text-xl font-semibold tracking-[-0.02em]">{n(s.followers)} {s.followers === 1 ? "follower" : "followers"}</h2>
      {s.enough ? (
        <>
          <ul className="overflow-hidden rounded-card border border-cl bg-card">
            {s.rows.map((r) => (
              <li key={r.id} className="border-b border-line px-4 py-3 last:border-b-0">
                <div className="mb-2 flex items-baseline justify-between gap-3"><span className="min-w-0 font-medium [overflow-wrap:anywhere]">{r.name}</span><span className="shrink-0 tabular-nums text-mut">{Math.round((r.n / s.counted) * 100)}%</span></div>
                <Bar done={r.n} total={s.counted} />
              </li>
            ))}
          </ul>
          <p className="mt-3 text-sm text-mut">Private logs, and people who hide their progress on this list, don&rsquo;t count here.</p>
        </>
      ) : <p className="rounded-card border border-cl bg-card px-4 py-4 text-mut">From 10 followers you see here what they did most. Before that you could tell who it was.</p>}
    </>
  );
}
