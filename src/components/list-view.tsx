import Link from "next/link";
import type { getList, ListRow } from "@/lib/data";
import { CategoryTile } from "@/components/icon";
import { Bar, Count } from "@/components/progress";
import { FollowButton } from "@/components/follow-button";
import { NotYet } from "@/components/not-yet";
import { Tick } from "@/components/tick";

type List = NonNullable<Awaited<ReturnType<typeof getList>>>;

function Rows({ rows, ranked, quiet }: { rows: ListRow[]; ranked: boolean; quiet?: boolean }) {
  if (!rows.length) return null;
  return (
    <ul className="overflow-hidden rounded-card border border-cl bg-card">
      {rows.map((r) => (
        <li key={r.entityId} className="flex min-h-14 items-center gap-3 border-b border-line px-4 last:border-b-0">
          {ranked && <span className="w-7 shrink-0 text-right text-sm tabular-nums text-mut">{r.rank}</span>}
          <Link href={`/e/${r.entityId}/${r.slug}`} className={`min-w-0 flex-1 py-3 text-base font-medium ${quiet ? "desk:text-mut" : ""}`}>
            <span className="line-clamp-2">{r.name}</span>
          </Link>
          <Tick entityId={r.entityId} done={r.done} logged={r.logged} name={r.name} />
        </li>
      ))}
    </ul>
  );
}

export function ListView({ list, compact }: { list: List; compact?: boolean }) {
  const done = list.rows.filter((r) => r.done);
  const left = list.rows.filter((r) => !r.done);
  return (
    <div>
      <div className="flex items-start gap-3">
        <CategoryTile categoryKey={list.categoryKey} size={compact ? 36 : 44} />
        <div className="min-w-0 flex-1">
          <h1 className={`font-display font-semibold leading-[1.05] tracking-[-0.03em] ${compact ? "text-2xl" : "text-[32px]"}`}>{list.name}</h1>
        </div>
        {list.signedIn && <FollowButton listId={list.id} followed={list.followed} />}
      </div>
      <div className="mt-4 flex items-center gap-3">
        <Count done={list.done} total={list.total} />
      </div>
      <div className="mt-2"><Bar done={list.done} total={list.total} /></div>
      {list.description && <p className="mt-3 text-sm text-mut">{list.description}</p>}

      <div className="mt-5">
        {done.length > 0 ? <Rows rows={done} ranked={list.ranked} quiet /> : (
          <p className="rounded-card border border-cl bg-card px-4 py-4 text-sm text-mut">Nothing ticked yet.</p>
        )}
        {left.length > 0 && <NotYet count={left.length}><Rows rows={left} ranked={list.ranked} /></NotYet>}
      </div>
    </div>
  );
}
