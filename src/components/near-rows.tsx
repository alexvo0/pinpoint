"use client";

import { useEffect, useState, useSyncExternalStore } from "react";
import { NavigationArrow } from "@phosphor-icons/react";
import { nearRows } from "@/app/near-actions";
import { Row, type RowList } from "@/components/list-row";
import { findSpot, findSpotQuietly, noSpotState, onSpot, spotState } from "@/lib/spot";
import type { ListRow, NearAsk } from "@/lib/data";

/**
 * A list with the nearest first. The page comes with the rows as seen from the middle of the city somebody seems to be in
 * (`city`); once the phone says where it is, the same rows are asked again from there, now with a distance.
 */
export function NearRows({ rows, list, ask, city }: { rows: ListRow[]; list: RowList; ask: NearAsk; city: string | null }) {
  const { at, looking, failed } = useSyncExternalStore(onSpot, spotState, noSpotState);
  const [got, setGot] = useState<{ key: string; rows: ListRow[] } | null>(null);
  const [broke, setBroke] = useState<string | null>(null), [again, setAgain] = useState(0);
  const key = JSON.stringify([ask, at, again]);
  useEffect(() => { findSpotQuietly(); }, []);
  // Also after a tick anywhere on the page: then the rows from the server are new ones.
  useEffect(() => {
    if (!at) return;
    let gone = false;
    nearRows(ask, at).catch(() => null).then((r) => {
      if (gone) return;
      if (r) { setGot({ key, rows: r }); setBroke(null); } else setBroke(key);
    });
    return () => { gone = true; };
    // `key` stands for ask, at and again.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, rows]);

  const mine = !!at && got?.key === key, waiting = looking || (!!at && !mine && broke !== key);
  // Nothing measured yet: the rows wait a little faded, so they don't seem to jump about.
  const show = mine ? got.rows : rows;
  const ticked = (id: string) => (on: boolean) => setGot((g) => g && { ...g, rows: g.rows.map((r) => (r.entityId === id ? { ...r, done: on, logged: on, via: null } : r)) });
  const line = mine ? "From where you are now"
    : waiting ? "Looking where you are"
    : failed === "denied" ? (city ? `Your location is off for this site, so this is from the middle of ${city}` : "Your location is off for this site. You can allow it in your browser's settings")
    : failed || broke === key ? `Couldn't tell where you are${city ? `, so this is from the middle of ${city}` : ""}`
    : city ? `From the middle of ${city}` : "Use your location to see what is nearest";
  return (
    <>
      <div role="status" className="mb-2 flex min-h-6 items-center justify-between gap-3 text-sm text-mut">
        <span className="min-w-0">{line}</span>
        {!mine && !waiting && failed !== "denied" && (
          <button type="button" onClick={() => { setAgain((n) => n + 1); findSpot(); }} className="-my-2.5 inline-flex min-h-11 shrink-0 items-center gap-1.5 whitespace-nowrap font-medium text-acc">
            <NavigationArrow size={15} weight="bold" aria-hidden />{failed ? "Try again" : "Use my location"}
          </button>
        )}
      </div>
      <ul aria-busy={waiting} className={`overflow-hidden rounded-card border border-cl bg-card transition-opacity ${waiting ? "opacity-60" : ""}`}>
        {show.map((r, i) => <Row key={r.entityId} r={r} list={list} i={i} onTicked={mine ? ticked(r.entityId) : undefined} />)}
      </ul>
    </>
  );
}
