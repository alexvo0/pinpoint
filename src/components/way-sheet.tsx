"use client";

import { useEffect, useRef, useState } from "react";
import { CaretRight, X } from "@phosphor-icons/react";
import { followOrAsk, setPartFollow } from "@/app/actions";
import { Panel } from "@/components/panel";
import type { FollowChoices } from "@/lib/list-parts";
import { wayOptions, type Way } from "@/lib/ways";

type Question = { ways: string[]; answer: (way: Way | null | undefined) => void };

/** Opens the question from anywhere. Undefined: closed without an answer. */
const askWay = (ways: string[]) => new Promise<Way | null | undefined>((answer) => {
  window.dispatchEvent(new CustomEvent<Question>("pp-way", { detail: { ways, answer } }));
});

/** "What do you track?", before somebody follows a list of cars or race tracks. Once in the layout, like the messages. */
export function WayQuestion() {
  const [q, setQ] = useState<Question | null>(null);
  const box = useRef<HTMLDialogElement>(null), said = useRef<Way | null | undefined>(undefined);
  useEffect(() => {
    const on = (e: Event) => { said.current = undefined; setQ((e as CustomEvent<Question>).detail); };
    window.addEventListener("pp-way", on);
    return () => window.removeEventListener("pp-way", on);
  }, []);
  const options = wayOptions(q?.ways);
  if (!q || !options) return null;
  return (
    <Panel shown ref={box} aria-labelledby="way-q" onClose={() => { q.answer(said.current); setQ(null); }}>
      <div className="p-5 pt-2 desk:pt-5">
        <div className="flex items-start justify-between gap-3">
          <h2 id="way-q" className="pt-2 font-display text-2xl font-semibold leading-tight tracking-[-0.03em]">What do you track?</h2>
          <button type="button" onClick={() => box.current?.close()} aria-label="Close" className="inline-flex size-11 shrink-0 items-center justify-center rounded-full text-mut hover:bg-bg"><X size={20} aria-hidden /></button>
        </div>
        <ul className="mt-3 overflow-hidden rounded-card border border-edge bg-card">
          {options.map((o) => (
            <li key={o.label} className="border-b border-line last:border-b-0">
              <button type="button" onClick={() => { said.current = o.way; box.current?.close(); }} className="flex min-h-[62px] w-full items-center gap-3 px-4 py-2 text-left hover:bg-bg">
                <span className="min-w-0 flex-1"><span className="block font-medium">{o.label}</span><span className="block text-sm text-mut">{o.line}</span></span>
                <CaretRight size={15} weight="bold" className="shrink-0 text-mut" aria-hidden />
              </button>
            </li>
          ))}
        </ul>
        <p className="mt-3 text-sm text-mut">You can switch later, under Following.</p>
      </div>
    </Panel>
  );
}

/** Follows a list. `ask`: which part first. `stopped`: closed without an answer, so nothing happened. */
export async function followList(listId: string, part: string | null, from: string): Promise<{ ok: boolean; ask?: FollowChoices; stopped?: boolean }> {
  const r = await followOrAsk(listId, part, from);
  if (!r.ways) return r;
  const way = await askWay(r.ways);
  return way === undefined ? { ok: true, stopped: true } : followOrAsk(listId, part, from, way);
}
/** Follows one part of a list. */
export async function followPart(listId: string, part: string, from: string): Promise<{ ok: boolean; position: number | null; way?: Way | null; stopped?: boolean }> {
  const r = await setPartFollow(listId, part, true, from);
  if (!r.ways) return r;
  const way = await askWay(r.ways);
  return way === undefined ? { ok: true, position: null, stopped: true } : setPartFollow(listId, part, true, from, null, way);
}
