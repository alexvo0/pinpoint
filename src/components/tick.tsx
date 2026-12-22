"use client";

import { useOptimistic, useRef, useTransition } from "react";
import { usePathname, useRouter } from "next/navigation";
import Link from "next/link";
import { Check, Info } from "@phosphor-icons/react";
import { setTick } from "@/app/actions";

/** Tap ticks (a log without a date). Hold opens the log for this thing. */
export function Tick({ entityId, done, logged, name }: { entityId: string; done: boolean; logged: boolean; name: string }) {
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
      const res = await setTick(entityId, !state, path);
      if (res && !res.ok && "reason" in res) router.push(`/e/${entityId}`);
    });
  };

  // Once you have ticked it yourself, a small (i) opens the log to add the year, stars and the rest.
  const mine = state && (logged || !done);
  return (
    <>
    {mine && (
      <Link href={`/e/${entityId}?log=1`} aria-label={`Add details to ${name}`} title="Add year, stars and more"
        className="-my-2 inline-flex size-11 shrink-0 items-center justify-center text-mut hover:text-acc">
        <Info size={22} />
      </Link>
    )}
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
    </>
  );
}
