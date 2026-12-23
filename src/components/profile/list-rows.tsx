"use client";

import { useState } from "react";
import Link from "next/link";
import { CaretDown } from "@phosphor-icons/react";
import { CategoryTile } from "@/components/icon";
import { CountRing, OfTotal } from "@/components/progress";
import type { ProfileList } from "@/lib/profile";

/** How many show before "All": on a phone, and on a computer. */
const FEW = 5, FEW_WIDE = 8;

/** The lists someone follows, each with the same counter as on Home. The first few, then all of them. A friend's rows open the comparison (`compareWith` their username). */
export function ListRows({ lists, others = false, compareWith }: { lists: ProfileList[]; others?: boolean; compareWith?: string }) {
  const [all, setAll] = useState(false);
  return (
    <ul className="overflow-hidden rounded-card border border-cl bg-card">
      {(all ? lists : lists.slice(0, FEW_WIDE)).map((l, i) => {
        const note = [others && l.yours ? " · You follow it too" : "", l.hidden ? " · Only you see it" : ""].join("");
        return (
          <li key={l.id} className={`border-t border-line first:border-t-0 ${!all && i >= FEW ? "hidden desk:block" : ""}`}>
            <Link href={compareWith ? `/u/${compareWith}/l/${l.slug}` : `/l/${l.slug}`} className="flex min-h-[62px] items-center gap-3.5 px-4 py-2 hover:bg-bg desk:min-h-[70px] focus-visible:-outline-offset-2">
              <CategoryTile categoryKey={l.categoryKey} look={l.look} />
              <span className="min-w-0 flex-1">
                <span className="line-clamp-2 font-medium leading-snug desk:text-[17px]">{l.name}</span>
                <OfTotal done={l.done} total={l.total} categoryKey={l.categoryKey} note={note} />
              </span>
              <CountRing done={l.done} total={l.total} categoryKey={l.categoryKey} look={l.look} />
            </Link>
          </li>
        );
      })}
      {lists.length > FEW && (
        <li className={`border-t border-line ${lists.length <= FEW_WIDE ? "desk:hidden" : ""}`}>
          <button type="button" aria-expanded={all} onClick={() => setAll(!all)}
            className="flex min-h-[52px] w-full items-center justify-between px-4 font-medium text-acc focus-visible:-outline-offset-2">
            {all ? "Show less" : `All ${lists.length}`}
            <CaretDown size={16} aria-hidden className={`text-mut transition-transform ${all ? "rotate-180" : ""}`} />
          </button>
        </li>
      )}
    </ul>
  );
}
