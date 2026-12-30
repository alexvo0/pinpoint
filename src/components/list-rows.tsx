"use client";

import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { Row, rowsClass, rowsStyle, type RowList } from "@/components/list-row";
import { onTicked } from "@/lib/after-tick";
import type { ListRow } from "@/lib/data";
import { keepPlace } from "@/lib/keep-place";
import { fromThing } from "@/lib/trail";

/** What stays the same while a list is open: its order, filter, part and page. */
export type Stay = { /** Another one of these is another list on screen, with its own order. */ key: string; moves: boolean; start: boolean };

/** The rows where they stood when the list opened, whatever is ticked meanwhile. Coming back from a thing they still do; opening the list again puts them in order. */
export function useKeptPlace(rows: ListRow[], listId: string, stay: Stay): ListRow[] {
  const [round, setRound] = useState(0), key = `${round}|${stay.key}`;
  const fresh = { key, rows, out: rows, ticks: new Map<string, boolean>() };
  const [kept, setKept] = useState(fresh);
  let at = kept;
  if (at.key !== key) at = fresh;
  else if (at.rows !== rows) at = { ...at, rows, out: keepPlace(at.out, rows, new Set(at.ticks.keys()), stay) };
  if (at !== kept) setKept(at);

  useEffect(() => onTicked((t) => {
    if (t.listId === listId && !t.adding) setKept((k) => ({ ...k, ticks: new Map(k.ticks).set(t.entityId, t.on) }));
  }), [listId]);
  // A page somebody left stays there, hidden: this runs again when it shows again.
  const seen = useRef(false);
  useLayoutEffect(() => {
    if (seen.current && !fromThing(location.pathname)) setRound((n) => n + 1);
    seen.current = true;
  }, []);

  if (!at.ticks.size) return at.out;
  // A row the server left out by now, such as one just ticked under "Not yet": what it says comes from the tap.
  const there = new Set(rows.map((r) => r.entityId));
  return at.out.map((r) => { const on = at.ticks.get(r.entityId); return on === undefined || there.has(r.entityId) || (r.done === on && r.logged === on) ? r : { ...r, done: on, logged: on, via: null }; });
}

/**
 * Safari doesn't hold the page still when something above it grows, such as the stats after a second tick. For a few seconds
 * after a tick we do: the row that was ticked stays under the thumb. Other browsers do this by themselves.
 */
export function useSteady(listId: string) {
  useEffect(() => {
    if (CSS.supports("overflow-anchor", "auto")) return;
    let row: Element | null = null, top = 0, timer: ReturnType<typeof setTimeout> | undefined;
    const look = () => { if (row) top = row.getBoundingClientRect().top; };
    const size = new ResizeObserver(() => {
      if (!row?.isConnected) return;
      const by = row.getBoundingClientRect().top - top;
      if (Math.abs(by) > 1) window.scrollBy(0, by);
      look();
    });
    const stop = () => { clearTimeout(timer); row = null; size.disconnect(); window.removeEventListener("scroll", look); };
    const off = onTicked((t) => {
      stop();
      if (t.listId !== listId || t.adding) return;
      row = [...document.querySelectorAll(`[data-rows] li[data-id="${CSS.escape(t.entityId)}"]`)].find((x) => x.getClientRects().length) ?? null;
      if (!row) return;
      look();
      window.addEventListener("scroll", look, { passive: true });
      size.observe(document.body);
      timer = setTimeout(stop, 6000);
    });
    return () => { off(); stop(); };
  }, [listId]);
}

/** The rows of a list, with the closed ones below them. */
export function Rows({ rows: given, list, stay, closed }: { rows: ListRow[]; list: RowList; stay: Stay; /** What stands above the closed ones. */ closed: React.ReactNode }) {
  const all = useKeptPlace(given, list.id, stay);
  useSteady(list.id);
  const shut = all.filter((r) => r.shut), rows = shut.length ? all.filter((r) => !r.shut) : all;
  return (
    <div data-rows>
      {rows.length > 0 && <ul className={rowsClass(list.guide)} style={rowsStyle(list.glow)}>
        {rows.map((r, i) => <Row key={r.entityId} r={r} list={list} i={i} />)}
      </ul>}
      {shut.length > 0 && <>{closed}<ul className={rowsClass(list.guide)}>
        {shut.map((r, i) => <Row key={r.entityId} r={r} list={{ ...list, glow: undefined }} i={rows.length + i} />)}
      </ul></>}
    </div>
  );
}
