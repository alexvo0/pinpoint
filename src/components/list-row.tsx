import Link from "next/link";
import { Flag } from "@/components/flag";
import { Tick } from "@/components/tick";
import { distance } from "@/lib/spot";
import type { ListRow } from "@/lib/data";

/** What every row of one list needs to know about it. */
export type RowList = { id: string; categoryKey: string | null; ranked: boolean; byYear: boolean; /** A cut list sends 16 names; a phone shows the first so many. */ few: number | null };

/** One thing on a list. Drawn on the server, and by the page itself when the nearest come first. */
export function Row({ r, list, i, onTicked }: { r: ListRow; list: RowList; i: number; onTicked?: (on: boolean) => void }) {
  const isCountry = list.categoryKey === "country";
  // Below the name: how far, where it is (city, else country), plus the year you logged it; things without a place show their own year when sorted by it.
  const where = isCountry ? null : r.place;
  const spot = where ?? (list.byYear && r.year ? String(r.year) : null), logged = r.logged && r.loggedYear ? String(r.loggedYear) : null;
  const line = (at: string | null) => [r.closed, r.metres != null ? distance(r.metres) : null, [at, logged].filter(Boolean).join(", ")].filter(Boolean).join(" · ") || null;
  const sub = line(spot);
  // When it closed and how far it is leave no room for the city on a phone, and the distance says enough.
  const short = r.closed && r.metres != null && where ? line(null) : null;
  const phoneHidden = list.few != null && i >= list.few;
  return (
    <li data-id={r.entityId} className={`${phoneHidden ? "hidden desk:flex" : "flex"} min-h-14 items-center gap-3 border-b border-line px-4 last:border-b-0`}>
      {list.ranked && r.rank != null && <span className="w-7 shrink-0 text-right text-sm tabular-nums text-mut">{r.rank}</span>}
      {r.country && list.categoryKey !== "continent" && <Flag code={r.country} size={isCountry ? 30 : 20} strong={isCountry} />}
      <Link href={`/e/${r.entityId}/${r.slug}`} className="min-w-0 flex-1 py-3">
        <span className="line-clamp-2 text-base font-medium">{r.name}</span>
        {short && <span className="mt-0.5 block truncate text-sm text-mut desk:hidden">{short}</span>}
        {sub && <span className={`mt-0.5 truncate text-sm text-mut ${short ? "hidden desk:block" : "block"}`}>{sub}</span>}
        {r.note && <span className="mt-0.5 block text-sm text-mut [overflow-wrap:anywhere]">{r.note}</span>}
      </Link>
      <Tick entityId={r.entityId} done={r.done} logged={r.logged} name={r.name} rating={r.rating} listId={list.id} via={r.via} onTicked={onTicked} />
    </li>
  );
}
