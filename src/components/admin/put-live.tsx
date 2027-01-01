"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { X } from "@phosphor-icons/react";
import { clearDrafts, draftStep, startDraft } from "@/app/admin/draft-actions";
import { inTurn, type Waiting } from "@/lib/put-live";
import { Bar, num } from "@/components/admin/draft-parts";
import { Card, secondary } from "@/components/admin/ui";

type Out = { id: string; name: string; why: string };
type Run = { all: number; /** Which one it is at, from 0. */ nr: number; done: { id: string; name: string }[]; out: Out[]; now: { name: string; done: number; left: number } | null; stopping: boolean; over: boolean };
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
const LOST = "No connection";

/**
 * Puts chosen lists live, one after another. It rests as long as each step took, because the database is shared with
 * everybody in the app, and goes on past one that fails. What the app keeps is cleared once in five lists, not after each.
 */
export function usePutLive() {
  const router = useRouter(), [run, setRun] = useState<Run | null>(null), alive = useRef(true), stop = useRef(false);
  useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);
  const busy = !!run && !run.over;
  useEffect(() => {
    if (!busy) return;
    const away = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", away);
    return () => window.removeEventListener("beforeunload", away);
  }, [busy]);

  /** One list, until it is live. Gives what went wrong. */
  const one = async (d: Waiting): Promise<string | null> => {
    if (d.status !== "going") {
      const { error } = await startDraft(d.id, true).catch(() => ({ error: LOST }));
      if (error) return error;
    }
    for (let tries = 0; ;) {
      const at = Date.now(), r = await draftStep(d.id, true).catch(() => null);
      if (r?.ok) {
        tries = 0;
        if (r.ready) return null;
        setRun((o) => o && { ...o, now: { name: d.name, done: r.done, left: r.left } });
      } else if (++tries > 1) return `${r?.error ?? LOST}. It is half way: open it to go on`.replace("..", ".");
      else await wait(8_000);
      if (!alive.current) return "Stopped";
      await wait(Math.max(700, Date.now() - at));
    }
  };
  const start = async (chosen: string[], drafts: Waiting[]) => {
    const { order, out } = inTurn(chosen, drafts), by = new Map(drafts.map((d) => [d.id, d])), named = (id: string) => by.get(id)?.name ?? "";
    stop.current = false;
    const state = { done: [] as Run["done"], out: out.map((o) => ({ ...o, name: named(o.id) })), kept: 0 };
    const show = (more: Partial<Run>) => { if (alive.current) setRun((o) => ({ all: order.length, nr: 0, stopping: false, now: null, over: false, ...o, done: [...state.done], out: [...state.out], ...more })); };
    setRun(null); show({ over: false });
    for (const [i, id] of order.entries()) {
      if (stop.current || !alive.current) { state.out.push(...order.slice(i).map((x) => ({ id: x, name: named(x), why: "You stopped before it" }))); break; }
      const d = by.get(id)!, after = d.ready?.part_live ? null : d.ready?.after;
      if (after && order.includes(after) && !state.done.some((x) => x.id === after)) { state.out.push({ id, name: d.name, why: `Put ${named(after)} live first` }); continue; }
      show({ nr: i, now: { name: d.name, done: 0, left: d.on } });
      const why = await one(d);
      if (why) state.out.push({ id, name: d.name, why });
      else { state.done.push({ id, name: d.name }); state.kept++; }
      if (state.kept >= 5) { state.kept = 0; await clearDrafts().catch(() => {}); }
      show({});
      if (why === LOST) { state.out.push(...order.slice(i + 1).map((x) => ({ id: x, name: named(x), why: LOST }))); break; }
      if (i < order.length - 1) await wait(2_000);
    }
    if (state.kept) await clearDrafts().catch(() => {});
    show({ now: null, over: true });
    if (alive.current) router.refresh();
  };
  return { run, busy, start, stop: () => { stop.current = true; setRun((o) => o && { ...o, stopping: true }); }, close: () => setRun(null) };
}

/** How far it is, in the bar at the bottom. */
export function PutLiveBar({ run, stop }: { run: Run; stop: () => void }) {
  const at = run.nr + (run.now ? run.now.done / (run.now.done + run.now.left || 1) : 0);
  return (
    <Bar>
      <div className="flex items-center gap-4">
        <div className="min-w-0 flex-1" role="status">
          <p className="truncate font-semibold">{run.now ? run.now.name : "Going live"}<span className="font-normal text-mut">, {num(run.nr + 1)} of {num(run.all)}</span></p>
          <p className="text-sm text-mut">{run.stopping ? "Stops after this list" : "Keep this page open"}</p>
          <div className="mt-2 h-2 overflow-hidden rounded-full bg-segb"><div className="h-full rounded-full bg-acc transition-[width]" style={{ width: `${Math.round((at / run.all) * 100)}%` }} /></div>
        </div>
        {!run.stopping && <button type="button" onClick={stop} className={secondary}>Stop</button>}
      </div>
    </Bar>
  );
}

/** What became of them, until it is closed. */
export function PutLiveDone({ run, close }: { run: Run; close: () => void }) {
  const n = run.done.length;
  return (
    <Card className="mb-5 p-4 pr-2">
      <div className="flex items-start justify-between gap-2" role="status">
        <div className="min-w-0"><p className="font-semibold">{n === 0 ? "No list went live" : n === 1 ? `${run.done[0].name} is live` : `${num(n)} lists are live`}</p>
          {n > 0 && <p className="text-sm text-mut">You can undo each from <Link href="/admin/history" className="underline">History</Link> for a week</p>}</div>
        <button type="button" aria-label="Close" onClick={close} className="-mt-2 inline-flex size-11 shrink-0 items-center justify-center text-mut"><X size={18} aria-hidden /></button>
      </div>
      {run.out.length > 0 && <ul className="mt-2 border-t border-line pr-2">{run.out.map((o) => (
        <li key={o.id} className="border-b border-line py-2.5 last:border-b-0 last:pb-0"><Link href={`/admin/drafts/${o.id}`} className="font-medium underline">{o.name}</Link><span className="block text-sm text-mut">{o.why}</span></li>
      ))}</ul>}
    </Card>
  );
}
