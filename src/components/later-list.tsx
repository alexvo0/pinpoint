"use client";

import { useEffect, useSyncExternalStore } from "react";
import Link from "next/link";
import { CaretRight } from "@phosphor-icons/react";
import { PullRow, RowHeart } from "@/components/later";
import { Tick } from "@/components/tick";
import { distance, findSpotQuietly, kmBetween, noSpotState, onSpot, spotState, type Spot } from "@/lib/spot";
import type { Later } from "@/lib/later";

/** Things you saved: under a heading per category, or one list. The nearest first, measured from the phone or else from the middle of the city you are in. */
export function LaterList({ groups, from, few, alike = false }: {
  groups: { key: string; /** No heading when it is the only one. */ title: string | null; href: string | null; rows: Later[] }[];
  /** The middle of that city. */ from: Spot | null; /** At most this many per category. */ few: number | null; /** All in one place, which the menu says already. */ alike?: boolean;
}) {
  const { at } = useSyncExternalStore(onSpot, spotState, noSpotState), spot = at ?? from;
  useEffect(() => {
    findSpotQuietly();
    // Coming from "See all" the chosen category may be out of sight in its row.
    const pill = document.querySelector<HTMLElement>("[data-pills] [aria-current]"), row = pill?.parentElement;
    if (pill && row) row.scrollLeft = pill.offsetLeft - row.offsetLeft - (row.clientWidth - pill.offsetWidth) / 2;
  }, []);
  const km = (r: Later) => (spot && r.lat !== null && r.lng !== null ? kmBetween(spot, { lat: r.lat, lng: r.lng }) : Infinity);
  return groups.map((g) => {
    const rows = spot ? g.rows.map((r) => ({ r, d: km(r) })).sort((a, b) => (a.d === b.d ? 0 : a.d - b.d)) : g.rows.map((r) => ({ r, d: Infinity }));
    const cut = few !== null && rows.length > few;
    return (
      <section key={g.key} aria-label={g.title ?? undefined}>
        {g.title && (
          <div className="mb-1 mt-4 flex min-h-11 items-center justify-between gap-3 px-1">
            <h2 className="heading">{g.title}</h2>
            {cut && g.href && <Link href={g.href} replace aria-label={`See all ${g.title}`} className="tap-tall relative flex items-center gap-1 text-sm font-medium text-acc">See all<CaretRight size={13} weight="bold" aria-hidden /></Link>}
          </div>
        )}
        <ul className="overflow-hidden rounded-card border border-edge bg-card">
          {(cut ? rows.slice(0, few!) : rows).map(({ r, d }) => {
            const line = [r.closed, at && d < Infinity ? distance(d * 1000) : null, r.what, !alike && r.place && r.place.name !== r.name ? r.place.name : null].filter(Boolean).join(" · ");
            return (
              <li key={r.id} data-id={r.id} data-where={r.place?.name} className="border-b border-line last:border-b-0">
                <PullRow id={r.id} name={r.name} wished done={false} quiet className="flex min-h-[60px] items-center gap-3 px-4">
                  <Link href={`/e/${r.id}/${r.slug}`} className="min-w-0 flex-1 py-2.5">
                    <span className="block truncate font-medium">{r.name}</span>
                    <span className="block truncate text-sm text-mut">{line}</span>
                    {r.note && <span className="line-clamp-2 text-sm text-mut [overflow-wrap:anywhere]">{r.note}</span>}
                  </Link>
                  <RowHeart id={r.id} done={false} />
                  <Tick entityId={r.id} done={false} logged={false} name={r.name} />
                </PullRow>
              </li>
            );
          })}
        </ul>
      </section>
    );
  });
}
