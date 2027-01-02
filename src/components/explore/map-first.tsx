"use client";

import { useState } from "react";
import Link from "next/link";
import { CaretRight } from "@phosphor-icons/react";
import { FitName } from "@/components/fit-name";
import { Flag } from "@/components/flag";
import { CategoryTile } from "@/components/icon";
import { MapExplorer, type MapThing } from "@/components/map/map-explorer";
import type { MapPoint } from "@/components/map/engine";
import type { ListLook } from "@/lib/categories";
import type { Way } from "@/lib/ways";
import type { Mark } from "@/lib/list-mark";

/** One list, or part of it, that the map can show; or what a search found (`given`). */
export type MapRow = {
  /** The heading it stands under. */ group?: string; key: string; listId: string; part: string | null; name: string; sub: string | null; code: string | null; href: string | null;
  categoryKey: string | null; look: ListLook | null; mark: Mark | null; shapes: boolean; done: number; /** What you track on it. */ way?: Way | null;
  given: { points: MapPoint[]; things: MapThing[] } | null;
};
const WORLD: [number, number, number, number] = [-160, -56, 178, 74];

const Row = ({ r }: { r: MapRow }) => (
  <>
    <CategoryTile categoryKey={r.categoryKey} look={r.look} mark={r.mark} />
    <span className="min-w-0 flex-1 text-left">
      <FitName name={r.name} />
      {(r.code || r.sub) && <span className="flex min-w-0 items-center gap-1.5 text-sm text-mut">{r.code && <Flag code={r.code} size={16} />}<span className="truncate">{r.sub}</span></span>}
    </span>
  </>
);

/**
 * Explore with the map first (Alex, 25 Dec 2026): the map on top and the lists below it, or beside it on a computer. It shows
 * one list at a time: a tap on a row puts that list on the map, the arrow behind it opens the list.
 */
export function MapFirst({ rows, filed, chips = false }: { rows: MapRow[]; /** Lists that are mostly in files, see askList(). */ filed: string[]; /** A row of themes stands above it. */ chips?: boolean }) {
  const [key, setKey] = useState(rows[0]?.key);
  const r = rows.find((x) => x.key === key) ?? rows[0];
  if (!r) return null;
  return (
    <div className="mt-3 desk:mt-4 desk:grid desk:grid-cols-[minmax(320px,400px)_1fr] desk:gap-6">
      <div className="desk:order-2">
        <MapExplorer listId={r.listId} part={r.part} fact={null} rev={r.done} shapes={r.shapes} bounds={WORLD} label={r.name} given={r.given} way={r.way} roam filed={filed.includes(r.listId)}
          className={`h-[38svh] min-h-[260px] desk:min-h-[420px] ${chips ? "desk:h-[calc(100dvh-170px)]" : "desk:h-[calc(100dvh-126px)]"}`}>
          <span className="block h-full animate-pulse bg-[var(--sea)]" />
        </MapExplorer>
      </div>
      <div className="desk:max-h-[calc(100dvh-170px)] desk:overflow-y-auto">
        {[...new Set(rows.map((x) => x.group))].map((g, i) => (
          <section key={g ?? ""} aria-label={g ?? "Lists on the map"}>
            {g && <h2 className={`mb-2 mt-4 heading ${i ? "" : "desk:mt-0"}`}>{g}</h2>}
            <ul className={`card ${g ? "" : "mt-3 desk:mt-0"}`}>
              {rows.filter((x) => x.group === g).map((x) => (
                <li key={x.key} className={`flex items-center border-b border-line last:border-b-0 ${x.key === r.key ? "bg-tint" : ""}`}>
                  <button type="button" aria-pressed={x.key === r.key} onClick={() => setKey(x.key)} className="flex min-h-[62px] min-w-0 flex-1 items-center gap-3.5 pl-4 pr-1"><Row r={x} /></button>
                  {x.href && <Link href={x.href} aria-label={`Open ${x.name}`} className="inline-flex size-12 shrink-0 items-center justify-center text-mut hover:text-ink"><CaretRight size={16} aria-hidden /></Link>}
                </li>
              ))}
            </ul>
          </section>
        ))}
      </div>
    </div>
  );
}
