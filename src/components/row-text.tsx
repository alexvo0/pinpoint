"use client";

import { createContext, useCallback, useContext, useEffect, useState, useRef, type ReactNode } from "react";
import Link from "next/link";
import { DetailsLink } from "@/components/details-link";
import { useDetailsCode } from "@/lib/details-code";
import { logDate } from "@/lib/log-lines";
import { useOpen } from "@/lib/open-ticks";
import type { Details } from "@/lib/quick-log";

/** What was filled in below the row, over what the log said before. */
type Kept = Details & { filled: true };
type Shown = {
  fresh: boolean; setFresh: (on: boolean) => void;
  /** While adding: folds the details below the row out and in. Elsewhere they open in a pop-up. */ toggle?: () => void; unfolded: boolean; kept: Kept | null;
  /** While adding: what a tap on the row does, set by its tick. Adds it, or folds out the details of what is yours. */ tap: () => void; onTap: (run: () => void) => void;
  /** Takes your log off, set by the tick: a slide to the left and the pencil do the same as the box. `log`: the visit it was about. */ off: Off; onOff: (run: Off) => void;
};
export type Off = (how?: { log?: string; /** There is something to lose, so ask at once. */ full?: boolean }) => void;
const Fresh = createContext<Shown | null>(null);
/** Was this row ticked a moment ago? Null outside a row of a list. */
export const useFresh = () => useContext(Fresh);
/** One row is unfolded at a time. */
let foldLast: (() => void) | null = null;
export function FreshRow({ below, children }: { /** The thing in it, when its details unfold here. */ below?: { id: string; name: string }; children: ReactNode }) {
  const [fresh, setFresh] = useState(false), [unfolded, setUnfolded] = useState(false), [kept, setKept] = useState<Kept | null>(null), act = useRef<(() => void) | null>(null), away = useRef<Off | null>(null);
  const code = useDetailsCode(!!below && unfolded);
  const tap = useCallback(() => act.current?.(), []), onTap = useCallback((run: () => void) => { act.current = run; }, []);
  const off = useCallback<Off>((how) => away.current?.(how), []), onOff = useCallback((run: Off) => { away.current = run; }, []);
  const fold = useCallback(() => setUnfolded(false), []);
  useEffect(() => () => { if (foldLast === fold) foldLast = null; }, [fold]);
  const toggle = () => {
    if (!unfolded && foldLast !== fold) { foldLast?.(); foldLast = fold; }
    setUnfolded(!unfolded);
  };
  // Not ticked any more: what was filled in went with it.
  const now = (on: boolean) => { setFresh(on); if (!on) { setUnfolded(false); setKept(null); } };
  return (
    <Fresh.Provider value={{ fresh, setFresh: now, unfolded, kept, tap, onTap, off, onOff, ...(below && { toggle }) }}>
      {children}
      {below && unfolded && code && <code.DetailsBelow {...below} onFilled={(more, last) => setKept((had) => ({ ...(had ?? { year: last?.year, month: last?.month, day: last?.day }), ...more, filled: true }))} />}
    </Fresh.Provider>
  );
}

/** The name in a row with a line below it. Right after a tick that line asks for the details instead. */
export function RowText({ href, entityId, name, title, line, note, below, large = false }: { /** Below a large photo, which holds the tick. */ large?: boolean; /** Something to tap below the name, which can't stand inside the link. */ below?: ReactNode; href: string; entityId: string; name: string; title: ReactNode; line: ReactNode; note: ReactNode }) {
  const row = useFresh(), ask = !!row?.fresh, kept = row?.kept, open = useOpen();
  // Somebody without an account came here to tick: the whole name does that, and nothing leads them away.
  if (open) return <div className="min-w-0 flex-1 [container-type:inline-size]"><button type="button" tabIndex={-1} title={name} onClick={() => open.flip(entityId)} className={`block w-full text-left ${large ? "px-1 pt-3" : "py-3"}`}>{title}{line}{note}</button>{below}</div>;
  const asks = kept?.year ? logDate({ year: kept.year, month: kept.month ?? null, day: kept.day ?? null }) : kept ? "Change details" : "Add date or photo";
  // While adding the name leads nowhere either (Alex, 29 Dec 2026): right above "Add date or photo" it opened the whole page by mistake.
  if (row?.toggle) return (
    <div className="min-w-0 flex-1 [container-type:inline-size]">
      <button type="button" title={name} aria-expanded={ask ? row.unfolded : undefined} onClick={row.tap} className="block w-full py-3 text-left">
        {title}{ask ? <span className="block pt-0.5 text-sm font-medium text-acc">{asks}</span> : <>{line}{note}</>}
      </button>
      {!ask && below}
    </div>
  );
  return (
    <div className="min-w-0 flex-1 [container-type:inline-size]">
      <Link href={href} title={name} className={`block pt-3 ${large ? "px-1" : ""} ${ask || large ? "" : "pb-3"}`}>{title}{!ask && <>{line}{note}</>}</Link>
      {!ask && below}
      {ask && <DetailsLink entityId={entityId} name={name} aria-label={`Add date or photo of ${name}`} className={`${large ? "ml-1" : ""} block w-fit pb-3 pr-3 pt-0.5 text-sm font-medium text-acc`}>{asks}</DetailsLink>}
    </div>
  );
}
