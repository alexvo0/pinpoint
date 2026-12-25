"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { CaretRight } from "@phosphor-icons/react";
import { Flag } from "@/components/flag";
import { CategoryTile } from "@/components/icon";
import { MapExplorer, type MapThing } from "@/components/map/map-explorer";
import type { MapPoint } from "@/components/map/engine";
import type { ListLook } from "@/lib/categories";
import type { Mark } from "@/lib/list-mark";

/** One list, or part of it, that the map can show; or what a search found (`given`). */
export type MapRow = {
  key: string; listId: string; part: string | null; name: string; sub: string; code: string | null; href: string | null;
  categoryKey: string | null; look: ListLook | null; mark: Mark | null; shapes: boolean; done: number;
  given: { points: MapPoint[]; things: MapThing[] } | null;
};
const WORLD: [number, number, number, number] = [-160, -56, 178, 74];

const Row = ({ r }: { r: MapRow }) => (
  <>
    <CategoryTile categoryKey={r.categoryKey} look={r.look} mark={r.mark} />
    <span className="min-w-0 flex-1 text-left">
      <span className="block truncate text-base font-medium leading-snug">{r.name}</span>
      <span className="flex min-w-0 items-center gap-1.5 text-sm text-mut">{r.code && <Flag code={r.code} size={16} />}<span className="truncate">{r.sub}</span></span>
    </span>
  </>
);

/**
 * Explore with the map first: the map shows one list at a time, and the lists stand along the bottom of it as cards to swipe
 * through. On a computer they stand beside the map. What is on no map comes below, as ordinary lists (`children`).
 */
export function MapFirst({ rows, chips = false, top = false }: { rows: MapRow[]; /** A row of themes stands above it. */ chips?: boolean; /** The map on top with the lists below it, instead of cards on the map. */ top?: boolean }) {
  const [key, setKey] = useState(rows[0]?.key);
  const r = rows.find((x) => x.key === key) ?? rows[0];
  const strip = useRef<HTMLUListElement>(null), hold = useRef(0);
  const [phone, setPhone] = useState<boolean | null>(null);
  useEffect(() => {
    const m = matchMedia("(max-width: 999px)"), on = () => setPhone(m.matches);
    on(); m.addEventListener("change", on);
    return () => m.removeEventListener("change", on);
  }, []);
  // The card in the middle is the list on the map.
  const swiped = () => {
    clearTimeout(hold.current);
    hold.current = window.setTimeout(() => {
      const el = strip.current;
      if (!el) return;
      const mid = el.scrollLeft + el.clientWidth / 2;
      const cards = [...el.children] as HTMLElement[];
      const at = cards.reduce((b, c, i) => (Math.abs(c.offsetLeft + c.offsetWidth / 2 - mid) < Math.abs(cards[b].offsetLeft + cards[b].offsetWidth / 2 - mid) ? i : b), 0);
      if (rows[at]) setKey(rows[at].key);
    }, 120);
  };
  if (!r) return null;
  const cards = !top && phone !== false;
  const map = phone !== null && (
    <MapExplorer key={phone ? "phone" : "desk"} listId={r.listId} part={r.part} fact={null} rev={r.done} shapes={r.shapes} bounds={WORLD} label={r.name} given={r.given}
      className={cards ? "h-full" : top && phone ? "h-[44svh] rounded-map border" : `${chips ? "h-[calc(100dvh-222px)]" : "h-[calc(100dvh-176px)]"} min-h-[420px] rounded-map border`} roam={{ covered: cards ? 178 : 0, oneFinger: cards || !phone }}>
      <span className="block h-full animate-pulse bg-[var(--sea)]" />
    </MapExplorer>
  );
  return cards ? (
    <div className={`relative -mx-4 -mb-28 mt-2.5 min-h-[380px] overflow-hidden border-t border-cl bg-[var(--sea)] desk:hidden ${chips ? "h-[calc(100dvh-140px)]" : "h-[calc(100dvh-82px)]"}`}>
      {map}
      <ul ref={strip} onScroll={swiped} aria-label="Lists on the map" className="absolute inset-x-0 bottom-[calc(max(12px,env(safe-area-inset-bottom))+68px)] flex snap-x snap-mandatory gap-2.5 overflow-x-auto px-4 pb-1 [scrollbar-width:none]">
        {rows.map((x) => (
          <li key={x.key} className={`shrink-0 snap-center ${rows.length > 1 ? "w-[86%]" : "w-full"}`}>
            {x.href ? <Link href={x.href} aria-current={x.key === r.key ? "true" : undefined} className="flex min-h-[72px] items-center gap-3 rounded-card border border-cl bg-card px-3.5 shadow-md"><Row r={x} /><CaretRight size={16} className="shrink-0 text-mut" aria-hidden /></Link>
              : <div className="flex min-h-[72px] items-center gap-3 rounded-card border border-cl bg-card px-3.5 shadow-md"><Row r={x} /></div>}
          </li>
        ))}
      </ul>
    </div>
  ) : (
    <div className="mt-3 desk:mt-4 desk:grid desk:grid-cols-[minmax(320px,400px)_1fr] desk:gap-6">
      <div className="desk:order-2">{map}</div>
      <ul className="mt-3 self-start overflow-hidden rounded-card border border-cl bg-card desk:mt-0 desk:max-h-[calc(100dvh-222px)] desk:overflow-y-auto" aria-label="Lists on the map">
        {rows.map((x) => (
          <li key={x.key} className={`flex items-center border-b border-line last:border-b-0 ${x.key === r.key ? "bg-tint" : ""}`}>
            <button type="button" aria-pressed={x.key === r.key} onClick={() => setKey(x.key)} className="flex min-h-[62px] min-w-0 flex-1 items-center gap-3.5 pl-4 pr-1"><Row r={x} /></button>
            {x.href && <Link href={x.href} aria-label={`Open ${x.name}`} className="inline-flex size-12 shrink-0 items-center justify-center text-mut hover:text-ink"><CaretRight size={16} aria-hidden /></Link>}
          </li>
        ))}
      </ul>
    </div>
  );
}
