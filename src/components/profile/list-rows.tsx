"use client";

import { Suspense, use, useState } from "react";
import Link from "next/link";
import { CaretDown, Warning } from "@phosphor-icons/react";
import { CategoryTile } from "@/components/icon";
import { CountRing, OfTotal } from "@/components/progress";
import { MadeBy, type Person } from "@/components/profile/round";
import { fitList } from "@/lib/name-width";
import type { ProfileList } from "@/lib/profile";

/** How many show before "See all", so the diary has room too (Alex, 24 Dec 2026). */
const FEW = 5;
/** On a computer they stand in two columns. */
const MORE = 10;

/** The lists someone follows, each with the same counter as on Home. The first few, then all of them. A friend's rows open the comparison (`compareWith` their username). */
export function ListRows({ lists, who, others = false, compareWith, look }: { lists: ProfileList[]; /** Whose profile this is. */ who: Person; others?: boolean; compareWith?: string; /** Your own lists with something to look at; the page doesn’t wait for it. */ look?: Promise<string[]> }) {
  const [all, setAll] = useState(false);
  return (
    <ul className="loose overflow-hidden rounded-card border border-edge bg-card desk:grid desk:rounded-none desk:gap-x-8 min-[1360px]:grid-cols-2">
      {(all ? lists : lists.slice(0, MORE)).map((l, i) => {
        const note = [others && l.yours ? " · You follow it too" : "", l.hidden ? " · Only you see it" : ""].join("");
        return (
          <li key={l.id} className={`relative border-t border-line first:border-t-0 desk:border-b desk:border-t-0 ${!all && i >= FEW ? "hidden desk:block" : ""}`}>
            <Link href={compareWith ? `/u/${compareWith}/l/${l.slug}` : `/l/${l.slug}`} className="flex min-h-[62px] items-center gap-3.5 px-4 py-2 hover:bg-bg desk:px-1 focus-visible:-outline-offset-2">
              <span className="relative flex shrink-0"><CategoryTile categoryKey={l.categoryKey} look={l.look} />{l.rule.made && <MadeBy who={who} />}</span>
              <span className="min-w-0 flex-1 [container-type:inline-size] [li:has([data-look])_&]:pr-9">
                <span className="line-clamp-2 font-medium leading-snug" style={{ fontSize: fitList(l.name) }}>{l.name}</span>
                <OfTotal done={l.done} total={l.total} rule={l.rule} categoryKey={l.categoryKey} word={l.word} note={note} />
              </span>
              <CountRing done={l.done} total={l.total} rule={l.rule} categoryKey={l.categoryKey} look={l.look} />
            </Link>
            {look && l.rule.made && <Suspense><ToLook list={l} look={look} /></Suspense>}
          </li>
        );
      })}
      {lists.length > FEW && (
        <li className={`border-t border-line desk:col-span-full desk:border-t-0 ${lists.length > MORE ? "" : "desk:hidden"}`}>
          <button type="button" aria-expanded={all} onClick={() => setAll(!all)}
            className="flex min-h-[52px] w-full items-center justify-between px-4 font-medium text-acc desk:justify-start desk:gap-2 desk:px-1 focus-visible:-outline-offset-2">
            {all ? "Show less" : `See all ${lists.length}`}
            <CaretDown size={16} aria-hidden className={`text-mut transition-transform ${all ? "rotate-180" : ""}`} />
          </button>
        </li>
      )}
    </ul>
  );
}

/** The orange mark on a list you made with something to look at: it opens Edit. */
function ToLook({ list, look }: { list: ProfileList; look: Promise<string[]> }) {
  if (!use(look).includes(list.id)) return null;
  return <Link data-look href={`/make/${list.id}`} aria-label={`Something to look at on ${list.name}`} className="absolute right-16 top-1/2 grid size-11 -translate-y-1/2 place-items-center"><span className="grid size-7 place-items-center rounded-full bg-[var(--cycling-tint)] text-[var(--cycling-deep)]"><Warning size={16} weight="fill" aria-hidden /></span></Link>;
}
