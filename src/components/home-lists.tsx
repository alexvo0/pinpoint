"use client";

import { useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { HomeRow } from "@/components/home-row";
import { MORE } from "@/components/more-style";
import { asCategory, headingOf } from "@/lib/categories";
import type { HomeList, HomeNumbers } from "@/lib/data";
import { followedName, listHref, type PartRef } from "@/lib/list-parts";
import { SettleFinished } from "@/components/finished";
import { Badge } from "@/components/profile/pins";
import { isFinished } from "@/lib/total";
import { groupByTheme, type HomeTheme } from "@/lib/home-themes";

/** The menu of a row on a computer may stand out below its card, so the first and last row have the round corners too. */
const CARD = "card [&>li:first-child>div>[data-swipe]]:rounded-t-[17px] [&>li:last-child>div:last-child>[data-swipe]]:rounded-b-[17px] has-[[aria-haspopup=menu][aria-expanded=true]]:overflow-visible";
/** A row: a list, or one part of it when that is all you follow. Several parts stand below the row of their list, which counts them together. */
type Row = { key: string; list: HomeList; part: PartRef | null };
/** From how many lists on Home is in themes. Fewer are one card: they fit on a screen, and the colour of the icons groups them. */
const THEMES_FROM = 9;
/** What a chip narrows your lists down to. */
type Chip = { key: string; name: string; theme: HomeTheme | null; has: (l: HomeList) => boolean };

/**
 * Your lists on Home. In several themes: a row of themes, and everything together under a heading per theme. In only one
 * theme the row shows its categories instead. Finished lists stand at the end as badges (Alex, 30 Dec 2026): Home is for what you still do.
 * Without `numbers` yet, the names stand there already.
 */
export function HomeLists({ lists: all, themes, numbers, pick, part }: {
  lists: HomeList[]; themes: HomeTheme[]; numbers?: HomeNumbers; pick: string | undefined; part: string | null;
}) {
  const sp = useSearchParams();
  const lists = all.filter((l) => l.onHome), off = all.length - lists.length;
  const groups = groupByTheme(lists, themes);
  const several = groups.length > 1;
  const only = several ? null : groups[0]?.theme ?? null;
  const kinds = [...new Set(lists.flatMap((l) => asCategory(l.category) ?? []))];
  const chips: Chip[] = lists.length < THEMES_FROM ? [] : several
    ? groups.flatMap(({ theme: t, ids }) => (t ? [{ key: t.key, name: t.name, theme: t, has: (l: HomeList) => ids.includes(l.id) || l.themes.includes(t.id) }] : []))
    : kinds.length > 1
      ? kinds.map((k) => ({ key: k, name: headingOf(k), theme: only, has: (l: HomeList) => l.category === k })) : [];
  // In the address, so that coming back from a list shows the same lists. Nothing has to be read again for it.
  const chip = chips.find((c) => c.key === sp.get("show")) ?? null;
  const choose = (c: Chip | null) => {
    const q = new URLSearchParams(sp);
    if (c) q.set("show", c.key); else q.delete("show");
    window.history.replaceState(null, "", q.size ? `/?${q}` : "/");
  };

  const count = ({ list: l, part: p }: Row) => numbers
    && ((p ? numbers.lines.get(l.id)?.find((x) => x.id === p.id) : numbers.counts.get(l.id)) ?? { done: 0, total: 0 });
  const isDone = (r: Row) => { const c = count(r); return !!c && isFinished(c, r.list.rule); };
  const seen = chip ? lists.filter(chip.has) : lists;
  // One card keeps the lists of a theme together as well.
  const inThemes = several && !chips.length ? groups.flatMap((g) => seen.filter((l) => g.ids.includes(l.id))) : seen;
  const each = inThemes.map((l): Row => ({ key: l.id, list: l, part: l.parts?.length === 1 ? l.parts[0] : null }));
  const going = each.filter((r) => !isDone(r)), finished = each.filter(isDone);
  const rows = (some: Row[]) => some.map((r) => (
    <HomeRow key={r.key} list={r.list} own={r.part} count={count(r)} lines={r.part ? undefined : numbers?.lines.get(r.list.id)} scope={r.list.parts ? undefined : numbers?.scopes.get(r.list.id)} pick={pick} part={part} only={chip?.key} />
  ));
  const theme = chip?.theme ?? only;
  // Full, and nobody said so yet. Several parts together have no badge of their own.
  const unsaid = numbers ? all.filter((l) => { const c = numbers.counts.get(l.id); return !!c && !c.settled && c.done >= c.total && (l.parts?.length ?? 1) === 1 && isFinished(c, l.rule); }).map((l) => l.id) : [];

  return (
    <>
      {chips.length > 0 && (
        <div role="group" aria-label={several ? "Themes" : "Categories"} className="-mx-4 -mb-0.5 mt-2.5 flex gap-0.5 overflow-x-auto px-4 py-1 [scrollbar-width:none] desk:mx-0 desk:flex-wrap desk:px-0">
          {[null, ...chips].map((c) => (
            <button key={c?.key ?? ""} type="button" aria-pressed={chip === c} onClick={() => choose(c)}
              className={`tap-tall inline-flex min-h-10 shrink-0 items-center whitespace-nowrap rounded-full px-3.5 text-[15px] ${chip === c ? "bg-ink/9 font-semibold text-ink" : "font-medium text-mut hover:text-ink"}`}>
              {c?.name ?? "All"}
            </button>
          ))}
        </div>
      )}
      {!all.length && !chip ? (
        <div className={`${CARD} mt-4 px-4 pb-4 pt-5`}>
          <p className="text-lg font-semibold">What do you like to keep track of?</p>
          <Link href="/start" className="btn mt-4 flex min-h-12 items-center justify-center px-5">Start</Link>
        </div>
      ) : !seen.length ? (
        <p className={`${CARD} mt-4 px-4 py-4 text-sm text-mut`}>
          {chip ? `Lists in ${chip.name} that you follow stand here.` : off ? <>Your lists are all off Home. <Link href="/?edit=1" className="font-medium text-acc">Set up Home</Link></> : "Lists you follow stand here."}
        </p>
      ) : several && chips.length > 0 && !chip ? (
        groups.map((g) => {
          const some = going.filter((r) => g.ids.includes(r.list.id));
          return some.length > 0 && (
            <section key={g.theme?.key ?? ""} aria-label={g.theme?.name ?? "Other lists"} className="mt-4">
              <h2 className="mb-2 text-sm font-medium text-mut">{g.theme?.name ?? "Other lists"}</h2>
              <ul className={CARD}>{rows(some)}</ul>
            </section>
          );
        })
      ) : going.length > 0 && <ul className={`${CARD} mt-4`}>{rows(going)}</ul>}
      {finished.length > 0 && <FinishedCard key={chip?.key} rows={finished.map((r) => ({ key: r.key, href: r.part ? listHref(r.list.slug, r.part) : `/l/${r.list.slug}`, name: followedName(r.list.name, r.list.parts), list: r.list, year: numbers?.counts.get(r.list.id)?.year }))} first={!going.length} />}
      {unsaid.length > 0 && <SettleFinished ids={unsaid} />}
      {/* One way to the next lists. Making one stands at the top of the page. */}
      {all.length > 0 && <Link href={theme ? `/explore?theme=${theme.key}` : "/explore"} className={MORE}>{theme ? `Explore more in ${theme.name}` : "Explore more lists"}</Link>}
    </>
  );
}

/** So many badges stand on Home before "See all". */
const BADGES = 6;
function FinishedCard({ rows, first }: { rows: { key: string; href: string; name: string; list: HomeList; year?: number | null }[]; /** Nothing above it. */ first: boolean }) {
  const [all, setAll] = useState(false);
  return (
    <section aria-label="Finished" className={`card ${first ? "mt-4" : "mt-3"} px-4 pb-4 pt-3.5`}>
      <p className="flex items-center justify-between font-medium">Finished<span className="font-display text-[21px] font-semibold leading-none tracking-[-0.04em]">{rows.length}</span></p>
      <ul className="mt-2.5 grid grid-cols-3 gap-x-2 gap-y-4">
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
