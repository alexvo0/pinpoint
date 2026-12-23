"use client";

import { useId, useRef } from "react";
import Link from "next/link";
import { CaretRight, X } from "@phosphor-icons/react";
import { Panel } from "@/components/panel";
import type { Fact } from "@/lib/list-facts";

/** Three small facts about what you ticked on a list. A tap opens a panel with all of them. */
export function ListFacts({ facts, title }: { facts: Fact[]; title: string }) {
  const id = useId();
  const box = useRef<HTMLDialogElement>(null);
  const top = facts.slice(0, 3);
  return (
    <>
      <button type="button" aria-haspopup="dialog" onClick={() => box.current?.showModal()}
        className="mt-3 grid w-full auto-cols-fr grid-flow-col divide-x divide-line rounded-card border border-cl bg-card py-3 text-left hover:border-ring">
        {top.map((f) => (
          <span key={f.key} className="min-w-0 px-3">
            <span className="block whitespace-nowrap font-display text-[17px] font-semibold leading-tight tracking-[-0.03em]">{f.value}</span>
            <span className="block text-[13px] leading-tight text-mut">{f.label}</span>
            {f.note && <span className="mt-0.5 line-clamp-2 text-[13px] leading-tight [overflow-wrap:anywhere]">{f.note}</span>}
          </span>
        ))}
      </button>
      <Panel ref={box} aria-labelledby={id}>
        <div className="p-5 pt-2 desk:pt-5">
          <div className="flex items-center justify-between gap-3">
            <h2 id={id} className="font-display text-2xl font-semibold leading-tight tracking-[-0.03em] [overflow-wrap:anywhere]">{title}</h2>
            <button type="button" aria-label="Close" onClick={() => box.current?.close()}
              className="inline-flex size-11 shrink-0 items-center justify-center rounded-full text-mut hover:bg-bg"><X size={20} aria-hidden /></button>
          </div>
          <ul className="mt-2">
            {facts.map((f) => {
              const row = "flex min-h-14 items-center gap-3 py-2";
              const body = (
                <>
                  <span className="min-w-0 flex-1">
                    <span className="block font-medium first-letter:uppercase">{f.label}</span>
                    {f.note && <span className="block text-sm text-mut [overflow-wrap:anywhere]">{f.note}</span>}
                  </span>
                  <span className="whitespace-nowrap font-display text-lg font-semibold tracking-[-0.03em]">{f.value}</span>
                  <span className="w-4 shrink-0 text-mut">{f.thing && <CaretRight size={16} aria-hidden />}</span>
                </>
              );
              return (
                <li key={f.key} className="border-b border-line last:border-b-0">
                  {f.thing ? <Link href={`/e/${f.thing.id}/${f.thing.slug}`} className={`${row} hover:text-acc`}>{body}</Link> : <div className={row}>{body}</div>}
                </li>
              );
            })}
          </ul>
        </div>
      </Panel>
    </>
  );
}
