import { Suspense } from "react";
import Link from "next/link";
import { getExploreLists } from "@/lib/data";
import { CategoryTile } from "@/components/icon";
import { FollowButton } from "@/components/follow-button";

export const metadata = { title: "Explore" };

export default function Explore() {
  return (
    <main className="mx-auto max-w-3xl px-4 pt-6 desk:px-6">
      <h1 className="font-display text-[32px] font-semibold leading-[1.05] tracking-[-0.03em]">Explore</h1>
      <Suspense fallback={<div className="mt-5 h-64 animate-pulse rounded-card bg-card/60" aria-label="Loading" />}>
        <ExploreLists />
      </Suspense>
    </main>
  );
}

async function ExploreLists() {
  const lists = await getExploreLists();
  if (!lists.length) return <p className="mt-5 text-sm text-mut">The lists arrive soon.</p>;
  return (
    <ul className="mt-5 overflow-hidden rounded-card border border-cl bg-card">
      {lists.map((l) => (
        <li key={l.id} className="flex min-h-[62px] items-center gap-3.5 border-b border-line px-4 last:border-b-0">
          <CategoryTile categoryKey={l.categoryKey} />
          <Link href={`/l/${l.slug}`} className="min-w-0 flex-1 py-3">
            <span className="block truncate text-base font-medium">{l.name}</span>
            <span className="text-sm text-mut">{l.done > 0 ? `${l.done} of ${l.total}` : l.total}</span>
          </Link>
          <FollowButton listId={l.id} followed={l.followed} />
        </li>
      ))}
    </ul>
  );
}
