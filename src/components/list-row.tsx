import Link from "next/link";
import { Flag } from "@/components/flag";
import { CategoryTile } from "@/components/icon";
import { Unfold } from "@/components/unfold";
import { logDate, momentsLine } from "@/lib/log-lines";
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
  const place = [where ?? (list.byYear && r.year ? String(r.year) : null), r.logged && r.loggedYear ? String(r.loggedYear) : null]
    .filter(Boolean).join(", ");
  // An artist or festival: where and when you saw them says more. Several times fold open below the name.
  const seen = r.moments ?? [], when = momentsLine(seen);
  const sub = when || [r.closed, r.metres != null ? distance(r.metres) : null, place].filter(Boolean).join(" · ") || null;
  const phoneHidden = list.few != null && i >= list.few;
  const inside = (
    <>
      {list.ranked && r.rank != null && <span className="w-7 shrink-0 text-right text-sm tabular-nums text-mut">{r.rank}</span>}
      {list.categoryKey === "artist" ? <CategoryTile categoryKey={r.categoryKey} size={32} />
        : r.country && list.categoryKey !== "continent" && <Flag code={r.country} size={isCountry ? 30 : 20} strong={isCountry} />}
      <Link href={`/e/${r.entityId}/${r.slug}`} className="min-w-0 flex-1 py-3">
        <span className="line-clamp-2 text-base font-medium">{r.name}</span>
        {sub && <span className={`mt-0.5 text-sm text-mut ${r.closed ? "line-clamp-2" : "block truncate"}`}>{sub}</span>}
        {r.note && <span className="mt-0.5 block text-sm text-mut [overflow-wrap:anywhere]">{r.note}</span>}
      </Link>
    </>
  );
  const tick = <Tick entityId={r.entityId} done={r.done} logged={r.logged} name={r.name} rating={r.rating} listId={list.id} via={r.via} onTicked={onTicked} />;
  const row = "min-h-14 items-center gap-3 px-4";
  if (seen.length > 1) {
    return (
      <li data-id={r.entityId} className={`${phoneHidden ? "hidden desk:block" : ""} border-b border-line last:border-b-0`}>
        <Unfold className={`flex ${row}`} label={`Each time you logged ${r.name}`} head={inside} tail={tick}>
          <ul className="border-t border-line bg-bg py-1.5 pl-[60px] pr-4 text-[15px]">
            {seen.map((m) => (
              <li key={m.id}>
                <Link href={`/e/${r.entityId}/${r.slug}?log=${m.id}`} className="flex min-h-11 items-center gap-4">
                  <span className="w-[86px] shrink-0 text-mut">{logDate(m) || "No date"}</span>
                  <span className="min-w-0 flex-1 truncate">{[m.venue, m.acts.join(", ")].filter(Boolean).join(", ")}</span>
                </Link>
              </li>
            ))}
          </ul>
        </Unfold>
      </li>
    );
  }
  return (
    <li data-id={r.entityId} className={`${phoneHidden ? "hidden desk:flex" : "flex"} ${row} border-b border-line last:border-b-0`}>{inside}{tick}</li>
  );
}
