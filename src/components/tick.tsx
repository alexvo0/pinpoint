"use client";

import { useOptimistic, useRef, useTransition } from "react";
import { unstable_rethrow, usePathname, useRouter } from "next/navigation";
import Link from "next/link";
import { useState } from "react";
import { Check, Info, Star } from "@phosphor-icons/react";
import { setTick } from "@/app/actions";
import { LinkedBox, ThroughSheet, WhyButton } from "@/components/through";
import { showToast } from "@/components/toast";
import type { Via } from "@/lib/data";

/**
 * Tap ticks (a log without a date). Hold opens the log for this thing.
 * A thing ticked through another log has a light grey box with a dashed border: a tap makes it your own tick. The button before it names
 * that log; tapping that explains why, and can untick it on this list.
 */
export function Tick({ entityId, done, logged, name, rating = null, listId, via = null, onTicked }: { entityId: string; done: boolean; logged: boolean; name: string; rating?: number | null; listId?: string; via?: Via | null; onTicked?: (on: boolean) => void }) {
  const [why, setWhy] = useState(false);
  const [fresh, setFresh] = useState(false);
  const path = usePathname();
  const router = useRouter();
  const [{ on: state, own }, setState] = useOptimistic({ on: done, own: logged });
  const [, start] = useTransition();
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const held = useRef(false);

  // Done through something inside it, not logged itself.
  const through = state && !own;

  const down = () => {
    held.current = false;
    timer.current = setTimeout(() => { held.current = true; router.push(`/e/${entityId}?log=1`); }, 450);
  };
  const up = () => { if (timer.current) clearTimeout(timer.current); };
  const click = () => {
    if (held.current) return;
    const next = through || !state;
    start(async () => {
      setState({ on: next, own: next });
      setFresh(next);
      const res = await setTick(entityId, next, path).catch((e: unknown) => {
        unstable_rethrow(e); // Signed out: on to the sign-in page.
        return { ok: false };
      });
      // For a tick outside the page's own data, such as the pop-up on a map. Same transition, so it doesn't flicker.
      if (res?.ok && onTicked) start(() => onTicked(next));
      if (!res || res.ok) return;
      if ("reason" in res) { router.push(`/e/${entityId}`); return; }
      // The box falls back by itself; without a word it looks as if the tap was missed.
      setFresh(false);
      showToast({ title: next ? "Couldn't tick it" : "Couldn't untick it", line: "Check your connection and try again" });
    });
  };

  // Once you have ticked it yourself, one button beside the tick opens the log: your stars if it has them,
  // else a small (i). Violet right after ticking, grey after that.
  const mine = state && own;
  return (
    <>
    {mine && (
      <Link href={`/e/${entityId}?log=1`} aria-label={`${rating ? "Change" : "Add"} details of ${name}`}
        className={`-my-2 inline-flex h-11 min-w-10 shrink-0 items-center justify-center gap-1 text-sm tabular-nums ${fresh ? "text-acc" : "text-mut hover:text-acc"}`}>
        {rating ? (<><Star size={14} weight="fill" className="text-acc" aria-hidden />{rating / 2}</>) : <Info size={21} aria-hidden />}
      </Link>
    )}
    {through && <WhyButton name={name} via={via} onClick={() => setWhy(true)} />}
    <button
      type="button"
      aria-pressed={mine}
      aria-label={through ? `Tick ${name} yourself` : state ? `${name}, done` : `Tick ${name}`}
      onPointerDown={down} onPointerUp={up} onPointerLeave={up} onClick={click}
      onContextMenu={(e) => e.preventDefault()}
      className="-m-2 inline-flex size-11 shrink-0 items-center justify-center"
    >
      {through ? <LinkedBox /> : (
        <span className={`inline-flex size-[26px] items-center justify-center rounded-tick border-2 transition-colors ${state ? "border-acc bg-acc text-white" : "border-ring text-transparent"}`}>
          <Check size={16} weight="bold" />
        </span>
      )}
    </button>
    {why && <ThroughSheet entityId={entityId} name={name} listId={listId} onClose={() => setWhy(false)} />}
    </>
  );
}
