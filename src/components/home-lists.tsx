"use client";

import type { ReactNode } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { CaretDown, CaretRight, Compass, Plus, SlidersHorizontal, Trophy } from "@phosphor-icons/react";
import { HomeRow } from "@/components/home-row";
import { plural } from "@/lib/categories";
import type { HomeList, HomeNumbers } from "@/lib/data";
import type { PartRef } from "@/lib/list-parts";
import { groupByTheme, type HomeTheme } from "@/lib/home-themes";

const CARD = "overflow-hidden rounded-card border border-cl bg-card";
const cap = (t: string) => t.charAt(0).toUpperCase() + t.slice(1);
/** A row: a whole list, or one part of it when that is what you follow. */
type Row = { key: string; list: HomeList; part: PartRef | null };
/** What a chip narrows your lists down to. */
type Chip = { key: string; name: string; theme: HomeTheme | null; has: (l: HomeList) => boolean };

/**
 * Your lists on Home. In several themes: a row of themes, and everything together under a heading per theme. In only one
 * theme the row shows its categories instead. Finished lists are folded away at the end: Home is for what you still do.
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
  const kinds = [...new Set(lists.flatMap((l) => l.category ?? []))];
  const chips: Chip[] = several
    ? groups.flatMap(({ theme: t, ids }) => (t ? [{ key: t.key, name: t.name, theme: t, has: (l: HomeList) => ids.includes(l.id) || l.themes.includes(t.id) }] : []))
    : kinds.length > 1 && lists.length > 2
      ? kinds.map((k) => ({ key: k, name: cap(plural(k, 2)), theme: only, has: (l: HomeList) => l.category === k })) : [];
  // In the address, so that coming back from a list shows the same lists. Nothing has to be read again for it.
  const chip = chips.find((c) => c.key === sp.get("show")) ?? null;
  const choose = (c: Chip | null) => {
    const q = new URLSearchParams(sp);
    if (c) q.set("show", c.key); else q.delete("show");
    window.history.replaceState(null, "", q.size ? `/?${q}` : "/");
  };

  const count = ({ list: l, part: p }: Row) => numbers
    && ((p ? numbers.lines.get(l.id)?.find((x) => x.id === p.id) : numbers.counts.get(l.id)) ?? { done: 0, total: 0 });
  const isDone = (r: Row) => { const c = count(r); return !!c && c.total > 0 && c.done >= c.total; };
  const seen = chip ? lists.filter(chip.has) : lists;
  const each = seen.flatMap((l): Row[] => (l.parts ? l.parts.map((p) => ({ key: `${l.id}-${p.id}`, list: l, part: p })) : [{ key: l.id, list: l, part: null }]));
  const going = each.filter((r) => !isDone(r)), finished = each.filter(isDone);
  const rows = (some: Row[]) => some.map((r) => (
    <HomeRow key={r.key} list={r.list} own={r.part} count={count(r)} lines={r.part ? undefined : numbers?.lines.get(r.list.id)} pick={pick} part={part} only={chip?.key} />
  ));
  const theme = chip?.theme ?? only;

  return (
    <>
      {chips.length > 0 && (
        <div role="group" aria-label={several ? "Themes" : "Categories"} className="-mx-4 mt-3.5 flex gap-2 overflow-x-auto px-4 pb-0.5 [scrollbar-width:none] desk:mx-0 desk:flex-wrap desk:px-0">
          {[null, ...chips].map((c) => (
            <button key={c?.key ?? ""} type="button" aria-pressed={chip === c} onClick={() => choose(c)}
              className={`inline-flex min-h-10 shrink-0 items-center whitespace-nowrap rounded-full border px-4 text-[15px] font-medium ${chip === c ? "border-ink bg-ink text-bg" : "border-cl bg-card text-ink"}`}>
              {c?.name ?? "All"}
            </button>
          ))}
        </div>
      )}
      {!all.length && !chip ? (
        <div className={`${CARD} mt-4 px-4 pb-4 pt-5`}>
          <p className="text-lg font-semibold">What do you like to keep track of?</p>
          <p className="mt-1 text-[15px] text-mut">Choose your themes and lists, and tick what you did already.</p>
          <Link href="/start" className="btn mt-4 flex min-h-12 items-center justify-center px-5">Start</Link>
        </div>
      ) : !seen.length ? (
        <p className={`${CARD} mt-4 px-4 py-4 text-sm text-mut`}>
          {chip ? `Lists in ${chip.name} that you follow stand here.` : off ? "Your lists are all off Home." : "Lists you follow stand here."}
        </p>
      ) : several && !chip ? (
        groups.map((g) => {
          const some = going.filter((r) => g.ids.includes(r.list.id));
          return some.length > 0 && (
            <section key={g.theme?.key ?? ""} aria-label={g.theme?.name ?? "Other lists"} className="mt-4">
              <h2 className="mb-2 px-1 text-sm font-medium text-mut">{g.theme?.name ?? "Other lists"}</h2>
              <ul className={CARD}>{rows(some)}</ul>
            </section>
          );
        })
      ) : going.length > 0 && <ul className={`${CARD} mt-4`}>{rows(going)}</ul>}
      {finished.length > 0 && (
        <details key={chip?.key} className={`group ${CARD} ${going.length ? "mt-3" : "mt-4"}`} open={!going.length || finished.some((r) => r.list.slug === pick)}>
          <summary className="flex min-h-[58px] cursor-pointer list-none items-center gap-3.5 px-4 [&::-webkit-details-marker]:hidden">
            <span aria-hidden className="inline-flex size-10 shrink-0 items-center justify-center rounded-tile bg-tint text-tk"><Trophy size={22} weight="duotone" /></span>
            <span className="flex-1 text-base font-medium">Finished</span>
            <span className="font-display text-[21px] font-semibold leading-none tracking-[-0.04em]">{finished.length}</span>
            <CaretDown size={16} weight="bold" className="text-mut transition-transform group-open:rotate-180" aria-hidden />
          </summary>
          <ul className="border-t border-line">{rows(finished)}</ul>
        </details>
      )}
      <ul className={`${CARD} mt-3`}>
        <More href={theme ? `/explore?theme=${theme.key}` : "/explore"} icon={<Compass size={22} weight="duotone" />}>{theme ? `Explore more in ${theme.name}` : "Explore more lists"}</More>
        <More href="/make" icon={<Plus size={18} weight="bold" />}>Add your own list</More>
        {all.length > 0 && (
          <More href="/home" icon={<SlidersHorizontal size={20} weight="bold" />} sub={off ? `${off} ${off === 1 ? "list" : "lists"} off Home` : undefined}>Set up Home</More>
        )}
      </ul>
    </>
  );
}

/** The end of your lists: where the next one comes from, and what stands here. */
function More({ href, icon, sub, children }: { href: string; icon: ReactNode; sub?: string; children: ReactNode }) {
  return (
    <li className="border-b border-line last:border-b-0">
      <Link href={href} className="flex min-h-[58px] items-center gap-3.5 px-4 font-medium hover:bg-bg">
        <span aria-hidden className="inline-flex size-10 shrink-0 items-center justify-center rounded-tile bg-tint text-tk">{icon}</span>
        <span className="flex-1">{children}{sub && <span className="block text-sm font-normal text-mut">{sub}</span>}</span>
        <CaretRight size={16} className="shrink-0 text-mut" aria-hidden />
      </Link>
    </li>
  );
}
