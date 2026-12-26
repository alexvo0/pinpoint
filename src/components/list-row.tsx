import Link from "next/link";
import { Flag } from "@/components/flag";
import { CategoryTile } from "@/components/icon";
import { Unfold } from "@/components/unfold";
import { logDate, momentsLine } from "@/lib/log-lines";
import { Tick } from "@/components/tick";
import { distance } from "@/lib/spot";
import { category } from "@/lib/categories";
import { nameWidth, shortName } from "@/lib/name-width";
import { FreshRow, RowText } from "@/components/row-text";
import type { ListRow, SamePlace } from "@/lib/data";
import type { Way } from "@/lib/ways";

/** What every row of one list needs to know about it. */
export type RowList = { id: string; categoryKey: string | null; ranked: boolean; /** Ranks of three figures or more. */ wide: boolean; byYear: boolean; /** A cut list sends 16 names; a phone shows the first so many. */ few: number | null; /** What the rows have in common. */ same: SamePlace | null; /** What somebody tracks here, when it isn’t the ordinary tick. */ way?: Way | null; /** What a tick here says they saw, on a list of venues. */ saw?: string | null; /** Rows to add: a plus instead of a box. */ plus?: boolean; /** Everything here is yours: no boxes. */ own?: boolean };

/** On a list about one city: what the thing is and its area. A thing outside the city says its own place. */
function hereLine(r: ListRow, list: RowList, same: SamePlace): string | null {
  const [what, area] = same.things[r.entityId] ?? [null, null];
  const label = category(r.categoryKey).label;
  // "History" is enough on a list of museums; among other things it is a "History museum".
  const kind = r.categoryKey === "museum" && what && list.categoryKey !== "museum" && !/museum|house|gate|fort/i.test(what) ? `${what} museum` : what;
  // The category itself only tells things apart on a list with several.
  const is = kind ?? (r.categoryKey !== list.categoryKey || r.categoryKey === "wonder" ? label : null);
  const where = area && area !== r.name ? area : r.place !== same.city && r.place !== same.country ? r.place : null;
  return [is, where].filter(Boolean).join(" \u00b7 ") || null;
}

/** The name on one line: a long one gets a little smaller, and only then is it cut off. */
function Name({ name }: { name: string }) {
  const short = shortName(name);
  const line = (text: string, show: string) => <span className={`truncate font-medium leading-6 ${show}`} style={{ fontSize: `clamp(14px, calc(100cqw / ${nameWidth(text)}), 16px)` }}>{text}</span>;
  return short === name ? line(name, "block") : <>{line(short, "block desk:hidden")}{line(name, "hidden desk:block")}</>;
}

/** One thing on a list. Drawn on the server, and by the page itself when the nearest come first. */
export function Row({ r, list, i, onTicked }: { r: ListRow; list: RowList; i: number; onTicked?: (on: boolean) => void }) {
  const isCountry = list.categoryKey === "country";
  // Below the name: how far, where it is (city, else country), plus the year you logged it; things without a place show their own year when sorted by it.
  const same = list.same;
  const where = isCountry ? null : same?.city ? hereLine(r, list, same) : r.place === same?.country ? null : r.place;
  const place = [where ?? (list.byYear && r.year ? String(r.year) : null), r.logged && r.loggedYear ? String(r.loggedYear) : null]
    .filter(Boolean).join(same?.city ? " · " : ", ");
  // An artist or festival: where and when you saw them says more. Several times fold open below the name.
  const seen = r.moments ?? [], when = momentsLine(seen);
  const sub = when || [r.closed, r.metres != null ? distance(r.metres) : null, place].filter(Boolean).join(" · ") || null;
  const phoneHidden = list.few != null && i >= list.few;
  const inside = (
    <>
      {list.ranked && r.rank != null && <span className={`${list.wide ? "w-7" : "w-5"} shrink-0 text-right text-sm tabular-nums text-mut`}>{r.rank}</span>}
      {list.categoryKey === "artist" ? <CategoryTile categoryKey={r.categoryKey} size={32} />
        : r.country && !(same?.country && !isCountry) && list.categoryKey !== "continent" && <Flag code={r.country} size={isCountry ? 30 : 20} strong={isCountry} />}
      <RowText href={`/e/${r.entityId}/${r.slug}`} entityId={r.entityId} name={r.name} title={<Name name={r.name} />}
        line={sub && <span className={`mt-0.5 text-sm text-mut ${r.closed ? "line-clamp-2" : "block truncate"}`}>{sub}</span>}
        note={r.note && <span className="mt-0.5 block text-sm text-mut [overflow-wrap:anywhere]">{r.note}</span>} />
    </>
  );
  const tick = <Tick entityId={r.entityId} done={r.done} logged={r.logged} name={r.name} rating={r.rating} listId={list.id} via={r.via} way={list.way} saw={list.saw} look={list.plus ? "plus" : list.own ? "none" : "box"} onTicked={onTicked} />;
  const row = "min-h-14 items-center gap-3 px-4";
  if (seen.length > 1) {
    return (
      <FreshRow><li data-id={r.entityId} className={`${phoneHidden ? "hidden desk:block" : ""} border-b border-line last:border-b-0`}>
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
      </li></FreshRow>
    );
  }
  return (
    <FreshRow><li data-id={r.entityId} className={`${phoneHidden ? "hidden desk:flex" : "flex"} ${row} border-b border-line last:border-b-0`}>{inside}{tick}</li></FreshRow>
  );
}
