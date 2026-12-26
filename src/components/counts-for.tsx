import Link from "next/link";
import { AddToList } from "@/components/add-to-list";
import { FollowRow } from "@/components/follow-plus";
import { CategoryTile } from "@/components/icon";
import { CountRing, OfTotal } from "@/components/progress";
import { countWord } from "@/lib/categories";
import { doneText } from "@/lib/total";
import type { ListSummary } from "@/lib/data";

/** Below your log: the lists this thing counts for. From near to far (src/lib/counts-for.ts): yours with your count, a few others with a plus. */
export function CountsFor({ entityId, signedIn, lists }: { entityId: string; signedIn: boolean; lists: (ListSummary & { follows: boolean })[] }) {
  if (!lists.length) return <section className="mt-6"><AddToList entityId={entityId} signedIn={signedIn} /></section>;
  const row = (l: ListSummary & { follows: boolean }) => (
    <Link href={`/l/${l.slug}`} className="flex min-h-[62px] min-w-0 flex-1 items-center gap-3.5">
      <CategoryTile categoryKey={l.categoryKey} look={l.look} />
      <span className="min-w-0 flex-1 py-2">
        <span className="line-clamp-2 font-medium leading-snug">{l.name}</span>
        {l.follows ? <OfTotal done={l.done} total={l.total} rule={l.rule} categoryKey={l.categoryKey} word={l.word} />
          : <span className="block text-sm text-mut">{l.done > 0 ? doneText(l, l.rule, countWord(l.categoryKey, l.word)) : `List of ${l.total.toLocaleString("en")}`}</span>}
      </span>
      {l.follows && <CountRing done={l.done} total={l.total} rule={l.rule} categoryKey={l.categoryKey} look={l.look} />}
    </Link>
  );
  return (
    <section className="mt-6">
      <div className="mb-2 flex items-center justify-between gap-3">
        <h2 className="text-sm font-medium text-mut">Counts for</h2>
        <AddToList entityId={entityId} signedIn={signedIn} small />
      </div>
      <ul className="overflow-hidden rounded-card border border-cl bg-card">
        {lists.map((l) => l.follows
          ? <li key={l.id} className="flex border-b border-line px-4 last:border-b-0">{row(l)}</li>
          : <FollowRow key={l.id} listId={l.id} name={l.name} long={l.total > 4000}>{row(l)}</FollowRow>)}
      </ul>
    </section>
  );
}
