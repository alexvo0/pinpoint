"use client";

import { Suspense, useRef, useState, type ReactNode } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { GearSix, SlidersHorizontal } from "@phosphor-icons/react";
import { HomeEdit } from "@/components/home-edit";
import { NewListIcon } from "@/components/new-list-icon";
import type { HomeList } from "@/lib/data";
import type { HomeTheme } from "@/lib/home-themes";
import { partQuery } from "@/lib/list-parts";

const ROUND = "inline-flex size-11 items-center justify-center rounded-full border border-edge bg-pill text-ink hover:bg-segb";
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
        <h1 id="my-lists" className="page-title">Your lists</h1>
        {editing ? <button type="button" autoFocus={pressed} onClick={stop} className="btn min-h-11 shrink-0 px-5">Done</button> : (
          <nav aria-label="Shortcuts" className="flex shrink-0 gap-2">
            {canEdit && <button type="button" autoFocus={pressed} aria-label="Set up Home" title="Set up Home" onClick={start} className={ROUND}><SlidersHorizontal size={20} aria-hidden /></button>}
            <Link href="/make" className="inline-flex min-h-11 items-center gap-2 rounded-full border border-edge bg-pill pl-3.5 pr-4 text-sm font-semibold hover:bg-segb"><NewListIcon size={21} />New list</Link>
            {/* Settings are on your profile. Without an account there is no profile, so they stand here. */}
            {!signedIn && <Link href="/settings" aria-label="Settings" title="Settings" className={ROUND}><GearSix size={22} aria-hidden /></Link>}
          </nav>
        )}
      </div>
      {editing ? <Suspense><HomeEdit lists={lists} themes={themes} used={used} /></Suspense> : children}
    </>
  );
}
