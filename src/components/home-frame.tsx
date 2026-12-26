"use client";

import { createContext, Suspense, use, useRef, useState, type ReactNode } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { GearSix, SlidersHorizontal } from "@phosphor-icons/react";
import { HomeEdit } from "@/components/home-edit";
import { LogSheet } from "@/components/log-sheet";
import { NewListIcon } from "@/components/new-list-icon";
import type { HomeList } from "@/lib/data";
import type { HomeTheme } from "@/lib/home-themes";
import { partQuery } from "@/lib/list-parts";

const ROUND = "inline-flex size-11 items-center justify-center rounded-full border border-cl bg-card text-ink";
/** Starts rearranging Home. Null when there is nothing to rearrange. `focus`: you just came back from it. */
const Arrange = createContext<{ start: () => void; focus: boolean } | null>(null);

/** Rearrange your lists. Stands at the end of the row above them, with the sliders (Alex, 24 Dec 2026). */
export function ArrangeButton() {
  const arrange = use(Arrange);
  return arrange && (
    <button type="button" autoFocus={arrange.focus} aria-label="Set up Home" title="Set up Home" onClick={arrange.start}
      className="tap-tall inline-flex size-10 shrink-0 items-center justify-center rounded-full border border-cl bg-card text-ink hover:bg-bg"><SlidersHorizontal size={19} aria-hidden /></button>
  );
}

/**
 * The top of Home and what stands below it: your lists, or the same lists while you rearrange them. That is `?edit=1` in the
 * address, so the back button of a phone ends it too. `chosen`: the list on the right on a computer, which stays put meanwhile.
 */
export function HomeFrame({ signedIn, lists, themes, used, chosen, children }: {
  signedIn: boolean; lists: HomeList[]; themes: HomeTheme[]; used: Promise<number[]>; chosen: { pick: string | undefined; part: string | null }; children: ReactNode;
}) {
  const sp = useSearchParams();
  const canEdit = signedIn && lists.length > 0, editing = canEdit && sp.get("edit") === "1";
  const before = useRef("/");
  // The button you pressed is gone afterwards, so the one in its place takes the focus.
  const [pressed, setPressed] = useState(false);
  const start = () => {
    const q = new URLSearchParams(sp);
    before.current = q.size ? `/?${q}` : "/";
    if (chosen.pick) { q.set("l", chosen.pick); if (chosen.part) for (const [k, v] of Object.entries(partQuery(chosen.part))) q.set(k, v); }
    q.set("edit", "1");
    setPressed(true);
    window.history.pushState(null, "", `/?${q}`);
    window.scrollTo(0, 0);
  };
  const stop = () => { setPressed(true); window.history.replaceState(null, "", before.current); window.scrollTo(0, 0); };

  return (
    <>
      <div className="flex items-center justify-between gap-3">
        <h1 id="my-lists" className="font-display text-[32px] font-semibold leading-[1.05] tracking-[-0.03em]">Your lists</h1>
        {editing ? <button type="button" autoFocus={pressed} onClick={stop} className="btn min-h-11 shrink-0 px-5">Done</button> : (
          <nav aria-label="Shortcuts" className="flex shrink-0 gap-2">
            <Link href="/make" aria-label="Make a new list" title="Make a new list" className={ROUND}><NewListIcon size={23} /></Link>
            {/* Settings are on your profile. Without an account there is no profile, so they stand here. */}
            {!signedIn && <Link href="/settings" aria-label="Settings" title="Settings" className={ROUND}><GearSix size={22} aria-hidden /></Link>}
            <LogSheet signedIn={signedIn} />
          </nav>
        )}
      </div>
      {editing ? <Suspense><HomeEdit lists={lists} themes={themes} used={used} /></Suspense> : <Arrange value={canEdit ? { start, focus: pressed } : null}>{children}</Arrange>}
    </>
  );
}
