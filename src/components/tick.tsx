"use client";

import { useOptimistic, useRef, useTransition } from "react";
import { usePathname, useRouter } from "next/navigation";
import Link from "next/link";
import { useState } from "react";
import { Check, Info, Star } from "@phosphor-icons/react";
import { setTick } from "@/app/actions";

/** Tap ticks (a log without a date). Hold opens the log for this thing. */
export function Tick({ entityId, done, logged, name, rating = null }: { entityId: string; done: boolean; logged: boolean; name: string; rating?: number | null }) {
  const [fresh, setFresh] = useState(false);
  const path = usePathname();
  const router = useRouter();
  const [state, setState] = useOptimistic(done);
  const [, start] = useTransition();
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const held = useRef(false);

  const down = () => {
    held.current = false;
    timer.current = setTimeout(() => { held.current = true; router.push(`/e/${entityId}?log=1`); }, 450);
  };
  const up = () => { if (timer.current) clearTimeout(timer.current); };
  const click = () => {
    if (held.current) return;
    // Done through something inside it (not logged itself): open its page rather than untick.
    if (state && !logged) { router.push(`/e/${entityId}`); return; }
    start(async () => {
      setState(!state);
      setFresh(!state);
      const res = await setTick(entityId, !state, path);
      if (res && !res.ok && "reason" in res) router.push(`/e/${entityId}`);
    });
  };

  // Once you have ticked it yourself, one button beside the tick opens the log: your stars if it has them,
  // else a small (i). Violet right after ticking, grey after that.
  const mine = state && (logged || !done);
  return (
    <>
    {mine && (
      <Link href={`/e/${entityId}?log=1`} aria-label={`${rating ? "Change" : "Add"} details of ${name}`}
        className={`-my-2 inline-flex h-11 min-w-10 shrink-0 items-center justify-center gap-1 text-sm tabular-nums ${fresh ? "text-acc" : "text-mut hover:text-acc"}`}>
        {rating ? (<><Star size={14} weight="fill" className="text-acc" aria-hidden />{rating / 2}</>) : <Info size={21} aria-hidden />}
      </Link>
    )}
    <button
      type="button"
      aria-pressed={state}
      aria-label={!state ? `Tick ${name}` : mine ? `${name}, done` : `${name}, counts through something inside it`}
      onPointerDown={down} onPointerUp={up} onPointerLeave={up} onClick={click}
      onContextMenu={(e) => e.preventDefault()}
      className="-m-2 inline-flex size-11 shrink-0 items-center justify-center"
    >
      <span className={`inline-flex size-[26px] items-center justify-center rounded-tick border-2 transition-colors ${!state ? "border-ring text-transparent" : mine ? "border-acc bg-acc text-white" : "border-tint bg-tint text-acc"}`}>
        <Check size={16} weight="bold" />
      </span>
    </button>
    </>
  );
}
