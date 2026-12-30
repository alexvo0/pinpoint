"use client";

import { useEffect, useState } from "react";
import { usePathname } from "next/navigation";
import { FollowBar, said, sayNo } from "@/components/follow-ask";
import { countWord } from "@/lib/categories";
import { NO_TICKS, onTicked, withTick } from "@/lib/after-tick";
import { noteOpened, type Opened } from "@/lib/opened";
import { doneText, type TotalRule } from "@/lib/total";
import { useHowMany } from "@/lib/waiting";
import type { Way } from "@/lib/ways";

type Of = { id: string; /** Of what is open: a part has its own. */ name: string; part: string | null; done: number; total: number; rule: TotalRule; categoryKey: string | null; word: string | null; way: Way | null };

/**
 * What a tick does with the page of a list (Alex, 30 Dec 2026). A catalogue that shows everything because nothing was logged
 * yet stays like that: without this the page would turn to only yours under somebody's thumb. And a list nobody follows asks
 * to be followed, until they answer or take their ticks off again. It asks the server nothing.
 */
export function AfterTick({ list, offers, stays }: { list: Of; /** Not followed yet, and never said no. */ offers: boolean; /** The whole catalogue is only there because nothing is logged. */ stays: boolean }) {
  const path = usePathname();
  const [ticks, setTicks] = useState(NO_TICKS), [closed, setClosed] = useState(false);
  useEffect(() => onTicked((t) => {
    if (t.listId !== list.id) return;
    setTicks((now) => withTick(now, t));
    if (!stays || !t.on || t.adding) return;
    const url = new URL(location.href);
    url.searchParams.set("filter", "all");
    window.history.replaceState(null, "", url);
  }), [list.id, stays]);
  const more = useHowMany(ticks.fresh, list.way ?? "logged"), done = list.done + more;
  // Home is where the lists stand that somebody follows, so it never asks there.
  if (!offers || closed || !ticks.on.length || !done || path === "/" || said(list.id)) return null;
  return (
    <>
      <div aria-hidden className="h-16" />
      <FollowBar list={{ id: list.id, name: list.name, part: list.part, count: doneText({ done, total: list.total }, list.rule, countWord(list.categoryKey, list.word)) }}
        onDone={() => setClosed(true)} onNo={() => { setClosed(true); sayNo([list.id]); }} />
    </>
  );
}

/** Remembers on this device that this list was open, for "Opened last" in search. */
export function NoteOpened({ list }: { list: Opened }) {
  const text = JSON.stringify(list);
  useEffect(() => { noteOpened(JSON.parse(text) as Opened); }, [text]);
  return null;
}
