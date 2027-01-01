"use client";

import { useEffect, useRef } from "react";
import { CategoryTile } from "@/components/icon";
import { SavePanel, type Face } from "@/components/open/open-ticking";
import { CountRing, OfTotal } from "@/components/progress";
import { change, packDraft, type Draft } from "@/components/start/draft";
import { guessLook } from "@/lib/own-lists";
import type { StartList } from "@/lib/start-data";
import { inApp } from "@/lib/open-ticks";

const RULE = { list: null, mine: null, made: false };
type Row = { key: string; name: string; categoryKey: string | null; look: StartList["look"]; word: string | null; done: number; total: number; made: boolean };

/** The end of the first minutes without an account (Alex, 30 Dec 2026): their Home as it will be, and over it the one pop-up that keeps it. */
export function HomePreview({ lists, d, shown }: { lists: StartList[]; d: Draft; /** The pop-up is asked for again. */ shown: number }) {
  const box = useRef<HTMLDialogElement>(null), own = d.own?.items.length ? d.own : null;
  const rows: Row[] = [
    ...lists.map((l) => ({ key: l.id, name: l.name, categoryKey: l.categoryKey, look: l.look, word: l.word, done: Object.values(d.ticks).filter((x) => x === l.id).length, total: l.total, made: false })),
    ...(own ? [{ key: "own", name: own.name.trim() || "My list", categoryKey: "other", look: guessLook(own.name, "other"), word: null, done: own.items.filter((x) => x.on).length, total: own.items.length, made: true }] : []),
  ];
  const n = rows.reduce((sum, r) => sum + r.done, 0), faces: Face[] = [...rows].sort((a, b) => b.done - a.done).map((r) => ({ face: { categoryKey: r.categoryKey, look: r.look }, n: r.done }));
  useEffect(() => { if (!box.current?.open) box.current?.showModal(); }, [shown]);
  // Came along in the address from inside another app: it is on this device now.
  useEffect(() => {
    const url = new URL(location.href);
    if (!url.searchParams.has("d")) return;
    url.searchParams.delete("d");
    window.history.replaceState(null, "", url);
  }, []);
  // Coming back with an account, the page saves it by itself. Out of Instagram everything they chose goes along.
  const next = () => {
    if (inApp(navigator.userAgent)) return `/start?step=save&d=${packDraft(d)}`;
    change({ save: true });
    return "/start";
  };
  return (
    <>
      <h1 className="page-title mt-4 px-1">Your lists</h1>
      <ul className="card mt-4">
        {rows.map((r) => (
          <li key={r.key} className="flex min-h-[62px] items-center gap-3.5 border-b border-line px-4 last:border-b-0">
            <CategoryTile categoryKey={r.categoryKey} look={r.look} />
            <span className="min-w-0 flex-1 py-2"><span className="line-clamp-2 font-medium leading-snug">{r.name}</span><OfTotal done={r.done} total={r.total} rule={{ ...RULE, made: r.made }} categoryKey={r.categoryKey} word={r.word} /></span>
            <CountRing done={r.done} total={r.total} rule={{ ...RULE, made: r.made }} categoryKey={r.categoryKey} look={r.look} />
          </li>
        ))}
      </ul>
      <SavePanel ref={box} title={rows.length > 1 ? `Save my ${rows.length} lists` : "Save my list"} line={n ? `And the ${n === 1 ? "one" : n.toLocaleString("en")} you ticked` : `${rows.length > 1 ? "They stand" : "It stands"} on your Home from now on`} faces={faces} next={next} />
    </>
  );
}
