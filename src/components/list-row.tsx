import Link from "next/link";
import { Flag } from "@/components/flag";
import { CategoryTile } from "@/components/icon";
import { ThingPhoto, Tip } from "@/components/list-photos";
import { WhichOne } from "@/components/make/which-one";
import { Unfold } from "@/components/unfold";
import { logDate, momentsLine } from "@/lib/log-lines";
import { Tick } from "@/components/tick";
import { MyColumn, RowPeople } from "@/components/together";
import { distance } from "@/lib/spot";
import { category, countWord } from "@/lib/categories";
import { fitName, shortName } from "@/lib/name-width";
import { PullRow, RowHeart } from "@/components/later";
import { FreshRow, RowText } from "@/components/row-text";
import type { ListRow, SamePlace } from "@/lib/data";
import type { Way } from "@/lib/ways";

/** What every row of one list needs to know about it. */
export type RowList = { /** The list is finished: a thin glow around the rows, in this colour. */ glow?: string; id: string; /** The name in its address: which chain it is about. */ slug?: string; categoryKey: string | null; ranked: boolean; /** Ranks of three figures or more. */ wide: boolean; byYear: boolean; /** A cut list sends 16 names; a phone shows the first so many. */ few: number | null; /** What the rows have in common. */ same: SamePlace | null; /** What somebody tracks here, when it isn’t the ordinary tick. */ way?: Way | null; /** What a tick here says they saw, on a list of venues. */ saw?: string | null; /** A list of races people take part in: of which sport. */ sport?: string | null; /** Rows to add: a plus instead of a box. */ plus?: boolean; /** Everything here is yours: no boxes. */ own?: boolean; /** What lost its star can be added too. */ past?: boolean; /** These rows did: adding one says that it had it when they went. */ had?: boolean; /** What its maker shows with the things, by thing. */ photos?: Record<string, string[]> | null; /** A visual list: large photos. */ guide?: boolean; /** The page of who comes in by a link: the number beside the name, the box on the corner of the photo. */ letter?: boolean; /** You made it: names that could be several things. */ which?: string[]; /** What a tick means on this list, "visited", when its category doesn’t say it. */ word?: string | null; /** Signed in, on the page of the list itself: a row opens in its place on a computer. */ opens?: boolean; /** Signed in, so a row can be pulled aside to save it for later. */ later?: boolean; /** Signed in, so a ticked row can be pulled aside to take the log off. */ pull?: boolean; /** For who doesn’t follow it yet: what the maker says goes before where it is. */ open?: boolean };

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

/** The box around the rows: one card, or on a visual list loose large ones, in columns where there is room. */
export const rowsClass = (guide?: boolean) => (guide ? "grid grid-cols-[repeat(auto-fill,minmax(min(100%,330px),1fr))] items-start gap-x-5 gap-y-8" : "overflow-hidden rounded-card border border-edge bg-card");

export const rowsStyle = (glow?: string) => (glow ? { borderWidth: 1.5, borderColor: `color-mix(in srgb, ${glow} 75%, transparent)`, boxShadow: `0 0 26px color-mix(in srgb, ${glow} 34%, transparent)` } : undefined);

/** The name on one line: a long one gets a little smaller, and only then is it cut off. */
function Name({ name }: { name: string }) {
  const short = shortName(name);
  const line = (text: string, show: string) => <span className={`truncate font-medium leading-5 ${show}`} style={{ fontSize: fitName(text) }}>{text}</span>;
  return short === name ? line(name, "block") : <>{line(short, "block desk:hidden")}{line(name, "hidden desk:block")}</>;
}

/** One thing on a list. Drawn on the server, and by the page itself when the nearest come first. */
export function Row({ r, list, i, onTicked }: { r: ListRow; list: RowList; i: number; onTicked?: (on: boolean) => void }) {
  const isCountry = list.categoryKey === "country";
  // Below the name: how far, where it is (city, else country), plus the year you logged it; things without a place show their own year when sorted by it.
  const same = list.same;
  const where = isCountry ? null : same?.city ? hereLine(r, list, same) : r.place === same?.country ? null : r.place;
  // A race says which series it is in instead; the flag and the map still tell where it is.
  const place = [r.said ?? (where === r.name && r.local ? null : where), r.said ? null : r.local, !where && !r.said && list.byYear && r.year ? String(r.year) : null, r.extra, r.done && r.logged && r.loggedYear ? String(r.loggedYear) : null]
    .filter(Boolean).join(" · ");
  // An artist or festival: where and when you saw them says more. Several times fold open below the name.
  const seen = r.moments ?? [], when = momentsLine(seen);
  const sub = list.open && r.note && !r.closed ? null : when || [r.closed, r.metres != null ? distance(r.metres) : null, place].filter(Boolean).join(" · ") || null;
  const phoneHidden = list.few != null && i >= list.few;
  const href = `/e/${r.entityId}/${r.slug}`, photos = list.photos?.[r.entityId], ask = !!list.which?.includes(r.entityId);
  // A tip that doesn't fit on two lines unfolds by itself, so it stands outside the link.
  const long = !!r.note && r.note.length > (list.open ? 50 : 70);
  const tile = list.photos ? <span className="my-3 shrink-0"><CategoryTile categoryKey={r.categoryKey} size={56} /></span> : <CategoryTile categoryKey={r.categoryKey} size={32} />;
  const inside = (
    <>
      {list.ranked && r.rank != null && <span className={`${list.wide ? "w-7" : "w-5"} shrink-0 text-right text-sm tabular-nums text-mut`}>{r.rank}</span>}
      {photos ? <ThingPhoto photos={photos} name={r.name} tip={r.note} href={href} /> : list.photos && !isCountry ? tile
        : list.categoryKey === "artist" ? tile
        : r.country && !(same?.country && !isCountry) && list.categoryKey !== "continent" && <Flag code={r.country} size={isCountry ? 30 : 20} strong={isCountry} />}
      <RowText href={href} entityId={r.entityId} name={r.name} title={<Name name={r.name} />}
        line={sub && <span className={`text-sm leading-[18px] text-mut ${r.closed ? "line-clamp-2" : "block truncate"}`}>{sub}</span>}
        note={r.note && !long && <span className="block text-sm leading-[18px] text-mut [overflow-wrap:anywhere]">{r.note}</span>}
        below={(long || ask) && <>{long && <Tip text={r.note!} />}{ask && <WhichOne listId={list.id} id={r.entityId} name={r.name} />}</>} />
    </>
  );
  const tick = (look: "pill" | "box" | "plus" | "none") => <Tick entityId={r.entityId} done={r.done} logged={r.logged} name={r.name} rating={r.rating} full={!!r.loggedYear || seen.length > 1} listId={list.id} via={r.via} way={list.way} saw={list.saw} had={list.had} look={look} pill={countWord(list.categoryKey ?? r.categoryKey, list.word)} onTicked={onTicked} />;
  // Adding happens in a pop-up, so the details unfold there.
  const below = list.plus ? { id: r.entityId, name: r.name } : undefined;
  // On a computer the row opens where it stands, beside the map.
  const opens = list.opens && !list.plus ? { listId: list.id, id: r.entityId, name: r.name, href, yours: r.logged && list.way !== "spotted" } : undefined;
  const box = tick(list.plus ? "plus" : list.own ? "none" : "box");
  const row = `min-h-14 items-center gap-3 ${list.open && list.photos ? "pl-2.5 pr-4" : "px-4"}`;
  if (list.guide) {
    const line = [r.closed, r.metres != null ? distance(r.metres) : null, list.open ? r.said ?? r.place : place].filter(Boolean).join(" · ");
    return (
      <FreshRow below={below}><li data-id={r.entityId} data-where={where ?? undefined} className={phoneHidden ? "hidden desk:block" : ""}>
        <div className="relative overflow-hidden rounded-map">
          {photos ? <ThingPhoto large photos={photos} name={r.name} tip={r.note} href={href} /> : <span className="flex aspect-[3/2] items-center justify-center bg-segb"><CategoryTile categoryKey={r.categoryKey} size={72} /></span>}
          {!list.letter && list.ranked && r.rank != null && <span className="pointer-events-none absolute left-3 top-3 grid h-9 min-w-9 place-items-center rounded-full bg-white px-2 font-display text-base font-semibold text-[#17181C]">{r.rank}</span>}
          {list.letter ? <span className="absolute right-3 top-3 grid size-11 place-items-center [--card:rgb(255_255_255/.85)] [--ring:#fff]">{tick("box")}</span> : <span className="absolute bottom-3 right-3">{tick("pill")}</span>}
        </div>
        <RowText large href={href} entityId={r.entityId} name={r.name} title={<span className={`font-display font-semibold leading-tight tracking-[-0.02em] [overflow-wrap:anywhere] text-[23px] ${list.letter ? "flex gap-3" : "block"}`}>{list.letter && list.ranked && r.rank != null && <span className="text-[19px] leading-[1.45] text-mut">{r.rank}</span>}{r.name}</span>}
          line={line && <span className="mt-1 flex items-center gap-1.5 text-[15px] text-mut">{r.country && <Flag code={r.country} size={16} />}<span className="truncate">{line}</span></span>}
          note={r.note && <span className="mt-1.5 block [overflow-wrap:anywhere]">{r.note}</span>} below={<><RowPeople id={r.entityId} />{ask && <WhichOne listId={list.id} id={r.entityId} name={r.name} />}</>} />
      </li></FreshRow>
    );
  }
  // Pulled aside: to the right for later, to the left to take your log off.
  const pull = { on: !!list.pull && !list.plus, save: !!list.later, id: r.entityId, name: r.name, wished: r.wished, done: r.done, through: r.done && !r.logged, way: list.way ?? null };
  if (seen.length > 1) {
    return (
      <FreshRow below={below} opens={opens}><li data-id={r.entityId} data-where={where ?? undefined} className={`${phoneHidden ? "hidden desk:block" : ""} border-b border-line last:border-b-0`}>
        <PullRow {...pull} className="">
        <Unfold className={`flex ${row}`} label={`Each time you logged ${r.name}`} head={inside} tail={<><RowPeople id={r.entityId} /><MyColumn>{box}</MyColumn></>}>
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
        </PullRow>
      </li></FreshRow>
    );
  }
  return (
    <FreshRow below={below} opens={opens}><li data-id={r.entityId} data-where={where ?? undefined} className={`${phoneHidden ? "hidden desk:block" : ""} border-b border-line last:border-b-0`}>
      <PullRow {...pull} className={`flex ${row}`}>{inside}<RowPeople id={r.entityId} /><MyColumn>{pull.on && pull.save && !list.own && <RowHeart id={r.entityId} done={r.done} />}{box}</MyColumn></PullRow>
    </li></FreshRow>
  );
}
