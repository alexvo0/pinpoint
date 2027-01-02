"use client";

import { startTransition, useEffect, useOptimistic, useState, type ReactNode } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { CaretDown } from "@phosphor-icons/react";
import { setHomeLayout } from "@/app/actions";
import { CategoryTile } from "@/components/icon";
import { HomeRow } from "@/components/home-row";
import { MORE } from "@/components/more-style";
import { asCategory, headingOf } from "@/lib/categories";
import type { HomeList, HomeNumbers } from "@/lib/data";
import { followedName, listHref, type PartRef } from "@/lib/list-parts";
import { showToast } from "@/components/toast";
import { SettleFinished } from "@/components/finished";
import { Badge } from "@/components/profile/pins";
import { isFinished } from "@/lib/total";
import { keepSide, sideRows } from "@/lib/side";
import { groupByTheme, themesAs, THEMES_FROM, type HomeLayout, type HomeTheme } from "@/lib/home-themes";
import { themeLook } from "@/lib/theme-look";

/** The menu of a row on a computer may stand out below its card, so the first and last row have the round corners too. */
const CARD = "card desk:-mx-4 [&>li:first-child>div>[data-swipe]]:rounded-t-[17px] [&>li:last-child>div:last-child>[data-swipe]]:rounded-b-[17px] has-[[aria-haspopup=menu][aria-expanded=true]]:overflow-visible";
/** A row: a list, or one part of it when that is all you follow. Several parts stand below the row of their list, which counts them together. */
type Row = { key: string; list: HomeList; part: PartRef | null };
/** What a chip narrows your lists down to. */
export type Chip = { key: string; name: string; theme: HomeTheme | null; has: (l: HomeList) => boolean };

/** What the lists on Home can be narrowed down to: pills above them on a computer, the menu of the title on a phone. In the address as `?show=`, with commas between several. */
export function homeChips(all: HomeList[], themes: HomeTheme[], layout: HomeLayout): Chip[] {
  const lists = all.filter((l) => l.onHome), groups = groupByTheme(lists, themes), kinds = [...new Set(lists.flatMap((l) => asCategory(l.category) ?? []))];
  // Folded themes do the same.
  if (lists.length < THEMES_FROM || (groups.length > 1 && themesAs(layout) === "folded")) return [];
  if (groups.length > 1) return groups.flatMap(({ theme: t, ids }) => (t ? [{ key: t.key, name: t.name, theme: t, has: (l: HomeList) => ids.includes(l.id) || l.themes.includes(t.id) }] : []));
  return kinds.length > 1 ? kinds.map((k) => ({ key: k, name: headingOf(k), theme: groups[0]?.theme ?? null, has: (l: HomeList) => l.category === k })) : [];
}
export const chosenIn = (chips: Chip[], show: string | null) => { const keys = show?.split(",") ?? []; return chips.filter((c) => keys.includes(c.key)); };
/** Nothing has to be read again for it, and coming back from a list shows the same lists. */
export function showChips(sp: URLSearchParams, keys: string[]) {
  const q = new URLSearchParams(sp);
  if (keys.length) q.set("show", keys.join(",")); else q.delete("show");
  window.history.replaceState(null, "", q.size ? `/?${q}` : "/");
}

/**
 * Your lists on Home. In several themes: a row of themes, and everything together under a heading per theme. In only one
 * theme the row shows its categories instead. Under Arrange somebody chooses headings, folded themes or none. What they moved to Other lists is folded below it, and finished lists stand at the end as badges (Alex, 30 Dec 2026): Home is for what you still do.
 * Without `numbers` yet, the names stand there already.
 */
export function HomeLists({ lists: all, themes, layout, numbers }: {
  lists: HomeList[]; themes: HomeTheme[]; layout: HomeLayout; numbers?: HomeNumbers;
}) {
  const sp = useSearchParams();
  // The left column of a computer has the same lists, so it asks nothing here.
  useEffect(() => { if (numbers && all.length) keepSide(sideRows(all, themes, layout, numbers.counts)); }, [all, themes, layout, numbers]);
  const lists = all.filter((l) => l.onHome);
  const groups = groupByTheme(lists, themes);
  const several = groups.length > 1;
  const as = several ? themesAs(layout) : "none";
  const only = several ? null : groups[0]?.theme ?? null;
  const chips = homeChips(all, themes, layout), chosen = chosenIn(chips, sp.get("show"));
  // With several chosen only what stands under all of them alike, such as Explore, goes without a theme.
  const chip = chosen.length === 1 ? chosen[0] : null;

  const count = ({ list: l, part: p }: Row) => numbers
    && ((p ? numbers.lines.get(l.id)?.find((x) => x.id === p.id) : numbers.counts.get(l.id)) ?? { done: 0, total: 0 });
  const isDone = (r: Row) => { const c = count(r); return !!c && isFinished(c, r.list.rule); };
  const narrowed = (some: HomeList[]) => (chosen.length ? some.filter((l) => chosen.some((c) => c.has(l))) : some), seen = narrowed(lists);
  // One card keeps the lists of a theme together as well, until somebody chose an order without themes.
  const inThemes = several && layout.themes === null && !chips.length ? groups.flatMap((g) => seen.filter((l) => g.ids.includes(l.id))) : seen;
  const row = (l: HomeList): Row => ({ key: l.id, list: l, part: l.parts?.length === 1 ? l.parts[0] : null }), each = inThemes.map(row);
  const others = narrowed(all.filter((l) => !l.onHome)).map(row);
  const going = each.filter((r) => !isDone(r)), finished = each.filter(isDone);
  const rows = (some: Row[]) => some.map((r) => (
    <HomeRow key={r.key} list={r.list} own={r.part} count={count(r)} lines={r.part ? undefined : numbers?.lines.get(r.list.id)} scope={r.list.parts ? undefined : numbers?.scopes.get(r.list.id)} />
  ));
  const theme = chip?.theme ?? only;
  // Full, and nobody said so yet. Several parts together have no badge of their own.
  const unsaid = numbers ? all.filter((l) => { const c = numbers.counts.get(l.id); return !!c && !c.settled && c.done >= c.total && (l.parts?.length ?? 1) === 1 && isFinished(c, l.rule); }).map((l) => l.id) : [];

  return (
    <>
      {chips.length > 0 && (
        <div role="group" aria-label={several ? "Themes" : "Categories"} className="-mb-0.5 mt-2.5 hidden gap-0.5 py-1 desk:flex desk:flex-wrap">
          {[null, ...chips].map((c) => (
            <button key={c?.key ?? ""} type="button" aria-pressed={c ? chosen.includes(c) : !chosen.length} onClick={() => showChips(sp, c ? [c.key] : [])}
              className={`tap-tall inline-flex min-h-10 shrink-0 items-center whitespace-nowrap rounded-full px-3.5 text-[15px] ${(c ? chosen.includes(c) : !chosen.length) ? "bg-ink/9 font-semibold text-ink" : "font-medium text-mut hover:text-ink"}`}>
              {c?.name ?? "All"}
            </button>
          ))}
        </div>
      )}
      {!all.length ? (
        <div className={`${CARD} mt-4 px-4 pb-4 pt-5`}>
          <p className="text-lg font-semibold">What do you like to keep track of?</p>
          <Link href="/start" className="btn mt-4 flex min-h-12 items-center justify-center px-5">Start</Link>
        </div>
      ) : !seen.length ? (!others.length && (
        <p className={`${CARD} mt-4 px-4 py-4 text-sm text-mut`}>{chip ? `Lists in ${chip.name} that you follow stand here.` : "Lists you follow stand here."}</p>
      )) : as === "folded" ? (
        <Folded open={layout.open} groups={groups.map((g) => { const some = going.filter((r) => g.ids.includes(r.list.id)); return { theme: g.theme, n: some.length, rows: rows(some) }; }).filter((g) => g.n > 0)} />
      ) : as === "headings" && !chosen.length ? (
        groups.map((g) => {
          const some = going.filter((r) => g.ids.includes(r.list.id));
          return some.length > 0 && (
            <section key={g.theme?.key ?? ""} aria-label={g.theme?.name ?? "No theme"} className="mt-4">
              <h2 className="mb-2 text-sm font-medium text-mut">{g.theme?.name ?? "No theme"}</h2>
              <ul className={CARD}>{rows(some)}</ul>
            </section>
          );
        })
      ) : going.length > 0 && <ul className={`${CARD} mt-4`}>{rows(going)}</ul>}
      {others.length > 0 && <OtherLists n={others.length} first={!going.length} open={layout.open} rows={others.map((r) => <HomeRow key={r.key} small list={r.list} own={r.part} count={count(r)} />)} />}
      {finished.length > 0 && <FinishedCard key={sp.get("show")} rows={finished.map((r) => ({ key: r.key, href: r.part ? listHref(r.list.slug, r.part) : `/l/${r.list.slug}`, name: followedName(r.list.name, r.list.parts), list: r.list, year: numbers?.counts.get(r.list.id)?.year }))} first={!going.length && !others.length} />}
      {unsaid.length > 0 && <SettleFinished ids={unsaid} />}
      {/* One way to the next lists. Making one stands at the top of the page. */}
      {all.length > 0 && <Link href={theme ? `/explore?theme=${theme.key}` : "/explore"} className={MORE}>{theme ? `Explore more in ${theme.name}` : "Explore more lists"}</Link>}
    </>
  );
}

/** What somebody follows without using it much, folded at the bottom (Alex, 2 Jan 2027). Left open, it is open next time. Its key among the open themes. */
const OTHER = "other-lists";
function OtherLists({ n, first, rows, open: now }: { n: number; /** Nothing above it. */ first: boolean; rows: ReactNode; open: string[] }) {
  const [open, flip] = useOpen(now), on = open.includes(OTHER);
  return (
    <section aria-label="Other lists" className={`${CARD} ${first ? "mt-4" : "mt-3"} [&_li:last-child>div:last-child>[data-swipe]]:rounded-b-[17px]`}>
      <h2><button type="button" aria-expanded={on} onClick={() => flip(OTHER)} className="flex min-h-[62px] w-full items-center gap-3 px-4 text-left">
        <span className="flex-1 text-base font-medium">Other lists</span>
        <span className="text-[15px] tabular-nums text-mut">{n}</span>
        <CaretDown size={17} className={`shrink-0 text-mut ${on ? "rotate-180" : ""}`} aria-hidden />
      </button></h2>
      {on && <ul className="border-t border-line">{rows}</ul>}
    </section>
  );
}

/** What is open on Home, kept on every device. */
function useOpen(now: string[]) {
  const [open, setOpen] = useOptimistic(now);
  const flip = (key: string) => startTransition(async () => {
    const next = open.includes(key) ? open.filter((k) => k !== key) : [...open, key];
    setOpen(next);
    if (!(await setHomeLayout({ open: next }).catch(() => ({ ok: false }))).ok) showToast({ title: "That didn\u2019t work", line: "Try again in a moment" });
  });
  return [open, flip] as const;
}

/** Every theme a row that opens; what you open stays open next time, on every device. */
function Folded({ groups, open: now }: { groups: { theme: HomeTheme | null; n: number; rows: ReactNode }[]; open: string[] }) {
  const [open, flip] = useOpen(now);
  return (
    <div className="mt-4 grid gap-2.5">
      {groups.map(({ theme, n, rows }) => {
        const key = theme?.key ?? "", name = theme?.name ?? "No theme", on = open.includes(key), [icon, hue] = themeLook(key);
        return (
          <section key={key} aria-label={name} className="card [&_li:last-child>div:last-child>[data-swipe]]:rounded-b-[17px] has-[[aria-haspopup=menu][aria-expanded=true]]:overflow-visible">
            <h2><button type="button" aria-expanded={on} onClick={() => flip(key)} className="flex min-h-[66px] w-full items-center gap-3 px-4 text-left">
              <CategoryTile categoryKey={null} look={{ icon, hue }} />
              <span className="min-w-0 flex-1 leading-snug"><span className="block font-semibold">{name}</span><span className="block text-sm text-mut">{n} {n === 1 ? "list" : "lists"}</span></span>
              <CaretDown size={17} className={`shrink-0 text-mut ${on ? "rotate-180" : ""}`} aria-hidden />
            </button></h2>
            {on && <ul className="border-t border-line">{rows}</ul>}
          </section>
        );
      })}
    </div>
  );
}

/** So many badges stand on Home before "See all". */
const BADGES = 6;
function FinishedCard({ rows, first }: { rows: { key: string; href: string; name: string; list: HomeList; year?: number | null }[]; /** Nothing above it. */ first: boolean }) {
  const [all, setAll] = useState(false);
  return (
    <section aria-label="Finished" className={`card desk:-mx-4 ${first ? "mt-4" : "mt-3"} px-4 pb-4 pt-3.5`}>
      <p className="flex items-center justify-between font-medium">Finished<span className="font-display text-[21px] font-semibold leading-none tracking-[-0.04em]">{rows.length}</span></p>
      <ul className="mt-2.5 grid grid-cols-3 gap-x-2 gap-y-4 desk:grid-cols-6">
        {(all ? rows : rows.slice(0, BADGES)).map((r) => (
          <li key={r.key}><Link href={r.href} className="flex flex-col items-center rounded-tile text-center text-[13px] leading-tight">
            <Badge categoryKey={r.list.categoryKey} look={r.list.look} size={58} year={r.year} />
            <span className="mt-2 line-clamp-2 max-w-full font-medium break-words">{r.name}</span>
          </Link></li>
        ))}
      </ul>
      {rows.length > BADGES && !all && <button type="button" onClick={() => setAll(true)} className="-mb-2 mt-2 min-h-11 w-full text-[15px] font-medium text-acc">See all</button>}
    </section>
  );
}
