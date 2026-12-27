import type { Metadata } from "next";
import { Suspense } from "react";
import Link from "next/link";
import { redirect } from "next/navigation";
import { LinkBreak } from "@phosphor-icons/react/dist/ssr";
import { getUser } from "@/lib/data";
import { listMap, pointsMap } from "@/lib/geo";
import { getShared } from "@/lib/own-lists-data";
import { Flag } from "@/components/flag";
import { CategoryTile } from "@/components/icon";
import { JoinButton } from "@/components/join-button";
import { StillMap } from "@/components/list-map";

export async function generateMetadata({ params }: PageProps<"/s/[code]">): Promise<Metadata> {
  const list = await getShared((await params).code);
  // A secret link: search engines stay out, and other sites don't hear where somebody came from.
  return { title: list?.name ?? "Shared list", robots: { index: false, follow: false }, referrer: "no-referrer" };
}

export default function SharedPage({ params }: PageProps<"/s/[code]">) {
  return (
    <main className="mx-auto max-w-2xl px-4 pt-6 desk:px-6">
      <Suspense fallback={<div className="h-64 animate-pulse rounded-card bg-card/60" aria-label="Loading" />}><Shared params={params} /></Suspense>
    </main>
  );
}

/** A list through its secret link, also without an account. */
async function Shared({ params }: Pick<PageProps<"/s/[code]">, "params">) {
  const { code } = await params;
  const [list, user] = await Promise.all([getShared(code), getUser()]);
  if (!list) return (
    <div className="grid justify-items-center gap-3 pt-24 text-center">
      <LinkBreak size={40} className="text-mut" aria-hidden />
      <h1 className="font-display text-[28px] font-semibold tracking-[-0.03em]">This link is off</h1>
      <p className="text-mut">Ask whoever sent it for a new one.</p>
    </div>
  );
  if (list.mine || list.joined) redirect(`/l/${list.slug}`);
  const { rows, total } = list.page, { points, count } = list.points;
  const map = list.category === "country" ? listMap(rows.map((r) => ({ done: false, country: r.country })), { aspect: 1.6 })
    : count >= 2 && count > total / 2 ? pointsMap(points, 1.6) : null;
  const ranked = list.numbers && rows.some((r) => r.rank != null);
  return (
    <>
      <div className="flex items-start gap-3">
        <CategoryTile categoryKey={list.category} look={list} size={44} />
        <div className="min-w-0 flex-1">
          <h1 className="font-display text-[28px] font-semibold leading-[1.05] tracking-[-0.03em] hyphens-auto [overflow-wrap:anywhere] desk:text-[32px]">{list.name}</h1>
          <p className="mt-1.5 text-sm text-mut">{list.by ? `By ${list.by}, ` : ""}{total.toLocaleString("en")} {total === 1 ? "thing" : "things"}</p>
        </div>
      </div>
      {list.description && <p className="mt-3 text-sm text-mut">{list.description}</p>}
      <JoinButton code={code} canAdd={list.can_add} signedIn={!!user} />
      {map && <div className="mt-4 aspect-[3/2] overflow-hidden rounded-map border border-cl bg-[var(--sea)]"><StillMap map={map} label={list.name} /></div>}
      <ul className="mt-4 overflow-hidden rounded-card border border-cl bg-card">
        {rows.map((r) => (
          <li key={r.id} className="flex min-h-14 items-center gap-3 border-b border-line px-4 last:border-b-0">
            {ranked && <span className="w-7 shrink-0 text-right text-sm tabular-nums text-mut">{r.rank}</span>}
            {r.country && <Flag code={r.country} size={20} />}
            <span className="min-w-0 flex-1 py-3"><span className="line-clamp-2 font-medium">{r.name}</span>
              {r.place && list.category !== "country" && <span className="mt-0.5 block truncate text-sm text-mut">{r.place}</span>}
              {r.note && <span className="mt-0.5 block text-sm text-mut [overflow-wrap:anywhere]">{r.note}</span>}</span>
          </li>
        ))}
        {!rows.length && <li className="px-4 py-6 text-center text-sm text-mut">Nothing on it yet</li>}
        {total > rows.length && <li className="px-4 py-3 text-sm text-mut">And {(total - rows.length).toLocaleString("en")} more. Follow the list to see them all</li>}
      </ul>
      {!user && <p className="mt-4 text-center text-sm text-mut"><Link href="/explore" className="font-medium text-acc">See more lists</Link></p>}
    </>
  );
}
