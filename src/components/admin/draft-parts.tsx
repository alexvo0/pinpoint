"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { ArrowSquareOut } from "@phosphor-icons/react";
import { draftStep, startDraft } from "@/app/admin/draft-actions";
import type { Draft } from "@/lib/admin-types";
import { Card, primary, secondary } from "@/components/admin/ui";

export const num = (n: number) => n.toLocaleString("en");

/** A few answers side by side, one of them chosen, or none yet. */
export function Answers<T extends string | number>({ label, items, on, pick, disabled }: { label: string; items: readonly (readonly [key: T, label: string, short?: string])[]; on: T | null; pick: (k: T) => void; disabled?: boolean }) {
  return (
    <div role="group" aria-label={label} className="flex rounded-tabs bg-segb p-1 desk:inline-flex desk:shrink-0">
      {items.map(([k, text, short]) => (
        <button key={k} type="button" aria-pressed={k === on} disabled={disabled} onClick={() => pick(k)}
          className={`min-h-10 flex-1 whitespace-nowrap rounded-[11px] border px-2 text-[15px] desk:px-3.5 ${k === on ? "border-cl bg-sel font-semibold text-ink" : "border-transparent font-medium text-mut hover:text-ink"}`}>
          {short ? <><span className="desk:hidden">{short}</span><span className="hidden desk:inline">{text}</span></> : text}
        </button>
      ))}
    </div>
  );
}

/** One line of a card: words, and what to do with it. Below each other on a phone. */
export function Line({ children, side, inside }: { children: React.ReactNode; side?: React.ReactNode; inside?: boolean }) {
  return (
    <div className={`grid gap-2.5 border-b border-line py-3 last:border-b-0 desk:flex desk:min-h-16 desk:items-center desk:justify-between desk:gap-4 desk:py-2 ${inside ? "pl-4 pr-3.5 desk:pl-10" : "px-4 desk:pr-3.5"}`}>
      <div className="min-w-0 desk:flex-1">{children}</div>{side}
    </div>
  );
}
export const Name = ({ children }: { children: React.ReactNode }) => <p className="font-medium">{children}</p>;
export const Small = ({ children }: { children: React.ReactNode }) => <p className="text-sm text-mut">{children}</p>;
export function Part({ title, note, children }: { title: string; note?: string; children: React.ReactNode }) {
  return (
    <section className="mt-7">
      <h2 className="mb-3 font-display text-xl font-semibold tracking-[-0.02em]">{title}{note && <span className="ml-3 font-sans text-sm font-normal tracking-normal text-mut">{note}</span>}</h2>
      <Card className="overflow-hidden">{children}</Card>
    </section>
  );
}
export function LookUp({ qid, name }: { qid: string | null; name: string }) {
  if (!qid) return null;
  return (
    <a href={`https://www.wikidata.org/wiki/${qid}`} target="_blank" rel="noreferrer" aria-label={`Look up ${name}`} title="Look it up"
      className="inline-flex size-11 shrink-0 items-center justify-center rounded-tile text-mut hover:bg-segb hover:text-ink"><ArrowSquareOut size={19} aria-hidden /></a>
  );
}

type Going = { done: number; left: number; error: string | null };
/** Runs the steps of going live or being taken back while this page is open. Opened again half way, it goes on where it was. */
export function useSteps(draft: Draft) {
  const router = useRouter();
  const half = draft.status === "going" || draft.status === "leaving";
  const [going, setGoing] = useState<Going | null>(half ? { done: draft.done, left: draft.todo, error: null } : null);
  const alive = useRef(false);
  const steps = async () => {
    for (;;) {
      const r = await draftStep(draft.id).catch(() => null);
      if (!alive.current) return;
      if (!r?.ok) return setGoing((g) => ({ done: g?.done ?? 0, left: g?.left ?? 0, error: r?.error ?? "No connection." }));
      setGoing({ done: r.done, left: r.left, error: null });
      if (r.ready) { setGoing(null); return router.refresh(); }
    }
  };
  const start = async (go: boolean) => {
    setGoing({ done: draft.done, left: draft.todo, error: null });
    const { error } = await startDraft(draft.id, go).catch(() => ({ error: "No connection." }));
    if (error) { setGoing(null); return error; }
    void steps();
    return null;
  };
  useEffect(() => {
    alive.current = true;
    const t = half ? setTimeout(() => void steps(), 0) : undefined;
    return () => { alive.current = false; clearTimeout(t); };
    // Only on opening the page.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  return { going, start, again: () => { setGoing((g) => g && { ...g, error: null }); void steps(); } };
}

/** How far it is, in the bar at the bottom. */
export function Progress({ going, back, again }: { going: Going; back: boolean; again: () => void }) {
  const all = going.done + going.left || 1, part = back ? going.left / all : going.done / all;
  return (
    <div className="flex items-center gap-4">
      <div className="min-w-0 flex-1" role="status">
        <p className="font-semibold">{going.error ? "It stopped half way" : back ? "Taking it back" : "Going live"}<span className="font-normal text-mut">, {num(back ? going.left : going.done)} of {num(all)}</span></p>
        <p className="text-sm text-mut">{going.error ?? "Keep this page open. If you close it, it waits and goes on when you come back."}</p>
        <div className="mt-2 h-2 overflow-hidden rounded-full bg-segb"><div className="h-full rounded-full bg-acc transition-[width]" style={{ width: `${Math.round(part * 100)}%` }} /></div>
      </div>
      {going.error && <button type="button" onClick={again} className={secondary}>Go on</button>}
    </div>
  );
}
export function Bar({ children }: { children: React.ReactNode }) {
  return (
    <div className="fixed inset-x-0 bottom-0 z-20 border-t border-cl bg-card px-4 pb-[max(12px,env(safe-area-inset-bottom))] pt-3 desk:sticky desk:inset-x-auto desk:bottom-4 desk:mt-6 desk:rounded-card desk:border desk:py-3 desk:shadow-[0_8px_30px_rgb(0_0_0/0.08)]">{children}</div>
  );
}
export const button = { primary, secondary };
