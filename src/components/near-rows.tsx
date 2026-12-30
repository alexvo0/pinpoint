"use client";

import { useEffect, useState, useSyncExternalStore } from "react";
import { nearRows } from "@/app/near-actions";
import { Row, rowsClass, rowsStyle, type RowList } from "@/components/list-row";
import { useKeptPlace, useSteady, type Stay } from "@/components/list-rows";
import { findSpotQuietly, noSpotState, onSpot, spotState } from "@/lib/spot";
import type { ListRow, NearAsk } from "@/lib/data";

/**
 * A list with the nearest first. The page comes with the rows as seen from the middle of the city somebody seems to be in
 * in; once the phone says where it is, the same rows are asked again from there, now with a distance.
 */
export function NearRows({ rows, list, ask, stay }: { rows: ListRow[]; list: RowList; ask: NearAsk; stay: Stay }) {
  const { at, looking } = useSyncExternalStore(onSpot, spotState, noSpotState);
  const [got, setGot] = useState<{ key: string; rows: ListRow[] } | null>(null);
  const [broke, setBroke] = useState<string | null>(null);
  const key = JSON.stringify([ask, at]);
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
    // `key` stands for ask and at.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, rows]);

  const mine = !!at && got?.key === key, waiting = looking || (!!at && !mine && broke !== key);
  // Nothing measured yet: the rows wait a little faded, so they don't seem to jump about.
  const show = useKeptPlace(mine ? got.rows : rows, list.id, stay);
  useSteady(list.id);
  const ticked = (id: string) => (on: boolean) => setGot((g) => g && { ...g, rows: g.rows.map((r) => (r.entityId === id ? { ...r, done: on, logged: on, via: null } : r)) });
  return (
    <>
      <p role="status" className="sr-only">{waiting ? "Looking where you are" : ""}</p>
      <ul data-rows aria-busy={waiting} className={`${rowsClass(list.guide)} transition-opacity ${waiting ? "opacity-60" : ""}`} style={rowsStyle(list.glow)}>
        {show.map((r, i) => <Row key={r.entityId} r={r} list={list} i={i} onTicked={mine ? ticked(r.entityId) : undefined} />)}
      </ul>
    </>
  );
}
