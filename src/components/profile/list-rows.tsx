"use client";

import { useState } from "react";
import Link from "next/link";
import { CaretDown } from "@phosphor-icons/react";
import { CategoryIcon } from "@/components/icon";
import { Count, Ring } from "@/components/progress";
import { hueVars, listLook } from "@/lib/categories";
import type { ProfileList } from "@/lib/profile";

const FEW = 5;

/** The lists someone follows: five, then all of them. A friend's rows open the comparison (`compareWith` their username). */
export function ListRows({ lists, others = false, compareWith }: { lists: ProfileList[]; others?: boolean; compareWith?: string }) {
  const [all, setAll] = useState(false);
  return (
    <ul className="overflow-hidden rounded-card border border-cl bg-card">
      {(all ? lists : lists.slice(0, FEW)).map((l) => {
        const sub = [others && l.yours ? "You follow it too" : null, l.hidden ? "Only you see it" : null].filter(Boolean).join(" · ");
        return (
          <li key={l.id} className="border-b border-line last:border-b-0">
            <Link href={compareWith ? `/u/${compareWith}/l/${l.slug}` : `/l/${l.slug}`} className="flex min-h-[60px] items-center gap-3.5 px-4 py-2 hover:bg-bg focus-visible:-outline-offset-2">
              <span className="relative inline-grid shrink-0 place-items-center" style={{ color: hueVars(listLook(l.categoryKey, l.look).hue).deep }}>
                <Ring done={l.done} total={l.total} categoryKey={l.categoryKey} look={l.look} size={42} />
                <span className="absolute"><CategoryIcon name={listLook(l.categoryKey, l.look).icon} size={20} /></span>
              </span>
              <span className="min-w-0 flex-1">
                <span className="line-clamp-2 font-medium">{l.name}</span>
                {sub && <span className="block truncate text-sm text-mut">{sub}</span>}
              </span>
              <Count done={l.done} total={l.total} categoryKey={l.categoryKey} />
            </Link>
          </li>
        );
      })}
      {lists.length > FEW && (
        <li>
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
