import Link from "next/link";
import { AddToList } from "@/components/add-to-list";
import { FollowRow } from "@/components/follow-plus";
import { CategoryTile } from "@/components/icon";
import { CountRing, OfTotal } from "@/components/progress";
import { countWord } from "@/lib/categories";
import { doneText } from "@/lib/total";
import type { ListSummary } from "@/lib/data";

/** Below your log: the lists this thing counts for. Yours first, from near to far (src/lib/counts-for.ts), then a few to follow. */
export function CountsFor({ entityId, signedIn, lists, more }: { entityId: string; signedIn: boolean; lists: ListSummary[]; more: ListSummary[] }) {
  if (!lists.length && !more.length) return <section className="mt-6"><AddToList entityId={entityId} signedIn={signedIn} /></section>;
  const row = (l: ListSummary, follows: boolean) => (
    <Link href={`/l/${l.slug}`} className="flex min-h-[62px] min-w-0 flex-1 items-center gap-3.5">
      <CategoryTile categoryKey={l.categoryKey} look={l.look} />
      <span className="min-w-0 flex-1 py-2">
        <span className="line-clamp-2 font-medium leading-snug">{l.name}</span>
        {follows ? <OfTotal done={l.done} total={l.total} rule={l.rule} categoryKey={l.categoryKey} word={l.word} />
          : <span className="block text-sm text-mut">{l.done > 0 ? doneText(l, l.rule, countWord(l.categoryKey, l.word)) : `List of ${l.total.toLocaleString("en")}`}</span>}
      </span>
      {follows && <CountRing done={l.done} total={l.total} rule={l.rule} categoryKey={l.categoryKey} look={l.look} />}
    </Link>
  );
  return (
    <section className="mt-6">
      <div className="mb-2 flex items-center justify-between gap-3">
        <h2 className="text-sm font-medium text-mut">Counts for</h2>
        <AddToList entityId={entityId} signedIn={signedIn} small />
      </div>
      <ul className="overflow-hidden rounded-card border border-cl bg-card">
        {lists.map((l) => <li key={l.id} className="flex border-b border-line px-4 last:border-b-0">{row(l, true)}</li>)}
        {more.map((l) => <FollowRow key={l.id} listId={l.id} name={l.name} long={l.total > 4000}>{row(l, false)}</FollowRow>)}
      </ul>
    </section>
  );
}
