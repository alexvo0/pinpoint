import Link from "next/link";
import { AddToList } from "@/components/add-to-list";
import { FollowRow } from "@/components/follow-plus";
import { CategoryTile } from "@/components/icon";
import { CountRing, OfTotal } from "@/components/progress";
import { FitName } from "@/components/fit-name";
import { sizeText } from "@/lib/explore";
import type { ListSummary } from "@/lib/data";

type Shown = ListSummary & { follows: boolean; /** Why it counts there, when that isn't plain: "It had a star when you went". */ why?: string | null };
/** Below your log: the lists this thing counts for. From near to far (src/lib/counts-for.ts): yours with your count, a few others with a plus. */
export function CountsFor({ entityId, signedIn, lists }: { entityId: string; signedIn: boolean; lists: Shown[] }) {
  if (!lists.length) return <section className="mt-6"><AddToList entityId={entityId} signedIn={signedIn} /></section>;
  const row = (l: Shown) => (
    <Link href={`/l/${l.slug}`} className="flex min-h-[62px] min-w-0 flex-1 items-center gap-3.5">
      <CategoryTile categoryKey={l.categoryKey} look={l.look} />
      <span className="min-w-0 flex-1 py-2">
        <FitName name={l.name} />
        {l.why ? <span className="block text-sm text-mut">{l.why}</span> : l.follows ? <OfTotal done={l.done} total={l.total} rule={l.rule} categoryKey={l.categoryKey} word={l.word} />
          : sizeText(l) && <span className="block text-sm text-mut">{sizeText(l)}</span>}
      </span>
      {l.follows && <CountRing done={l.done} total={l.total} rule={l.rule} categoryKey={l.categoryKey} look={l.look} />}
    </Link>
  );
  return (
    <section className="mt-6">
      <div className="mb-2 flex items-center justify-between gap-3">
        <h2 className="heading">Counts for</h2>
        <AddToList entityId={entityId} signedIn={signedIn} small />
      </div>
      <ul className="overflow-hidden rounded-card border border-edge bg-card">
        {lists.map((l) => l.follows
          ? <li key={l.id} className="flex border-b border-line px-4 last:border-b-0">{row(l)}</li>
          : <FollowRow key={l.id} listId={l.id} name={l.name} long={!l.catalogue && l.total > 4000}>{row(l)}</FollowRow>)}
      </ul>
    </section>
  );
}
