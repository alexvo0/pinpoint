"use client";

import { useEffect, useRef, useState } from "react";

/** Once the server says that the map can't be searched while typing, this page doesn't ask again. */
let off = false;
const PAUSE = 350;

/**
 * What the map finds while somebody types, from three letters and after a short pause, one question at a time. `on` is false when
 * that isn't possible now: then there is a button. Without `ask` nothing is asked.
 */
export function useLive<T>(q: string, list: string | null, ask: boolean): { on: boolean; rows: T[] | null; busy: boolean } {
  const [got, setGot] = useState<{ q: string; rows: T[] | null }>({ q: "", rows: null }), turn = useRef<Promise<unknown>>(Promise.resolve());
  const term = ask && !off && q.trim().length > 2 ? q.trim() : "";
  useEffect(() => {
    if (!term) return;
    let gone = false;
    const t = setTimeout(async () => {
      await Promise.race([turn.current, new Promise((r) => setTimeout(r, 3000))]);
      if (gone) return;
      const asked = turn.current = fetch("/places/live", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ q: term, list }) })
        .then((r) => (r.ok ? r.json() as Promise<T[] | null> : null)).catch(() => null), rows = await asked;
      // No connection is no reason to stop asking for good.
      if (rows === null && navigator.onLine) off = true;
      if (!gone) setGot({ q: term, rows });
    }, PAUSE);
    return () => { gone = true; clearTimeout(t); };
  }, [term, list]);
  const mine = !!term && got.q === term;
  return { on: !!term && (!mine || got.rows !== null), rows: mine ? got.rows : null, busy: !!term && !mine };
}
