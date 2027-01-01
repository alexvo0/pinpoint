"use client";

import { useEffect, useState } from "react";
import { Row, rowsClass, type RowList } from "@/components/list-row";
import type { ListRow } from "@/lib/data";

/** Below the few you have on a catalogue of places: up to three close to you that you don't have yet (Alex, 30 Dec 2026). Never counted as yours. Asked after the page, so nothing waits for it. */
export function NearYou({ list, done }: { list: RowList; /** Asked again when this changes. */ done: number }) {
  const [rows, setRows] = useState<ListRow[]>([]);
  useEffect(() => {
    const stop = new AbortController();
    fetch(`/places/near-you?l=${list.id}${list.sport ? "&runs=1" : ""}`, { cache: "no-store", signal: stop.signal })
      .then((r) => (r.ok ? r.json() as Promise<ListRow[]> : null)).then((r) => { if (r) setRows(r); }).catch(() => { /* then without */ });
    return () => stop.abort();
  }, [list.id, list.sport, done]);
  return rows.length > 0 && (
    <section aria-labelledby="near-you" className="mt-5">
      <h2 id="near-you" className="mb-2 px-1 text-sm font-medium text-mut">Near you</h2>
      <ul className={rowsClass()}>{rows.map((r, i) => <Row key={r.entityId} r={r} list={{ ...list, own: false, ranked: false, few: null }} i={i} />)}</ul>
    </section>
  );
}
