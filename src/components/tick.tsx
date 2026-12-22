"use client";

import { useOptimistic, useRef, useTransition } from "react";
import { usePathname, useRouter } from "next/navigation";
import Link from "next/link";
import { useState } from "react";
import { Check, Info, Star } from "@phosphor-icons/react";
import { setTick } from "@/app/actions";
import { ThroughMark, ThroughSheet } from "@/components/through";
import type { Via } from "@/lib/data";

/**
 * Tap ticks (a log without a date). Hold opens the log for this thing.
 * A thing ticked through another log says which one, in teal; tapping it explains why and can untick it on this list.
 */
export function Tick({ entityId, done, logged, name, rating = null, listId, via = null, onTicked }: { entityId: string; done: boolean; logged: boolean; name: string; rating?: number | null; listId?: string; via?: Via | null; onTicked?: (on: boolean) => void }) {
  const [why, setWhy] = useState(false);
  const [fresh, setFresh] = useState(false);
  const path = usePathname();
  const router = useRouter();
  const [state, setState] = useOptimistic(done);
  const [, start] = useTransition();
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const held = useRef(false);

  // Done through something inside it, not logged itself.
  const through = state && done && !logged;

  const down = () => {
    held.current = false;
    timer.current = setTimeout(() => { held.current = true; router.push(`/e/${entityId}?log=1`); }, 450);
  };
  const up = () => { if (timer.current) clearTimeout(timer.current); };
  const click = () => {
    if (held.current) return;
    if (through) { setWhy(true); return; }
    start(async () => {
      setState(!state);
      setFresh(!state);
      const res = await setTick(entityId, !state, path);
      // For a tick outside the page's own data, such as the pop-up on a map. Same transition, so it doesn't flicker.
      if (res?.ok && onTicked) start(() => onTicked(!state));
      if (res && !res.ok && "reason" in res) router.push(`/e/${entityId}`);
    });
  };

  // Once you have ticked it yourself, one button beside the tick opens the log: your stars if it has them,
  // else a small (i). Violet right after ticking, grey after that.
  const mine = state && !through;
  return (
    <>
    {mine && (
      <Link href={`/e/${entityId}?log=1`} aria-label={`${rating ? "Change" : "Add"} details of ${name}`}
        className={`-my-2 inline-flex h-11 min-w-10 shrink-0 items-center justify-center gap-1 text-sm tabular-nums ${fresh ? "text-acc" : "text-mut hover:text-acc"}`}>
        {rating ? (<><Star size={14} weight="fill" className="text-acc" aria-hidden />{rating / 2}</>) : <Info size={21} aria-hidden />}
      </Link>
    )}
    {through ? (
      <button
        type="button"
        aria-haspopup="dialog"
        aria-label={`${name} is ticked through ${via ? via.name + (via.n > 1 ? ` and ${via.n - 1} more` : "") : "something else you logged"}. Why?`}
        onPointerDown={down} onPointerUp={up} onPointerLeave={up} onClick={click}
        onContextMenu={(e) => e.preventDefault()}
        className="-my-2 -mr-2 flex min-h-11 max-w-[58%] shrink-0 items-center justify-end gap-2.5 py-2 pr-2 text-right text-xs font-medium leading-tight text-thr-ink"
      >
        {via && <span className="min-w-0"><span className="block truncate">{via.name}</span>{via.n > 1 && <span className="block font-normal">and {via.n - 1} more</span>}</span>}
        <ThroughMark />
      </button>
    ) : (
      <button
        type="button"
        aria-pressed={state}
        aria-label={state ? `${name}, done` : `Tick ${name}`}
        onPointerDown={down} onPointerUp={up} onPointerLeave={up} onClick={click}
        onContextMenu={(e) => e.preventDefault()}
        className="-m-2 inline-flex size-11 shrink-0 items-center justify-center"
      >
        <span className={`inline-flex size-[26px] items-center justify-center rounded-tick border-2 transition-colors ${state ? "border-acc bg-acc text-white" : "border-ring text-transparent"}`}>
          <Check size={16} weight="bold" />
        </span>
      </button>
    )}
    {why && <ThroughSheet entityId={entityId} name={name} listId={listId} onClose={() => setWhy(false)} />}
    </>
  );
}
