"use client";

import { useEffect, useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import { unstable_rethrow } from "next/navigation";
import { keepTicks } from "@/components/open/open-ticking";
import { useDraft } from "@/components/start/draft";
import { tickedLists } from "@/lib/open-ticks";

const never = () => () => {};
/**
 * Around the first minutes. Who ticked a list without an account and then signed in through another door has chosen already:
 * that list is saved and they go Home, without the questions (Alex, 30 Dec 2026). What can't be saved leaves the questions.
 */
export function SaveTicked({ children }: { children: ReactNode }) {
  const ticked = useSyncExternalStore(never, () => tickedLists().join(), () => ""), [left, setLeft] = useState(false), started = useRef(false);
  const { save } = useDraft(), draft = useRef(save);
  useEffect(() => { draft.current = save; });
  useEffect(() => {
    if (!ticked || started.current) return;
    started.current = true;
    void (async () => {
      let saved = 0;
      // One after the other: each follow goes below the last.
      for (const list of ticked.split(",")) try { if (await keepTicks(list, null)) saved++; } catch (e) { unstable_rethrow(e); }
      // What they chose in the first minutes, waiting to be saved, still goes along: that part goes Home by itself.
      if (saved && !draft.current) location.replace("/"); else setLeft(true);
    })();
  }, [ticked]);
  return ticked && !left ? <p role="status" className="m-auto px-6 py-24 text-lg font-medium">Saving your list…</p> : children;
}
