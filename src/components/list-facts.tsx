"use client";

import { startTransition, useId, useOptimistic, useRef } from "react";
import Link from "next/link";
import { PushPin, X } from "@phosphor-icons/react";
import { setFactPin } from "@/app/profile-actions";
import { Panel } from "@/components/panel";
import { showToast } from "@/components/toast";
import type { Fact } from "@/lib/list-facts";

/** Three small facts about what you ticked on a list. A tap opens a panel with all of them, where each can be pinned to your profile. */
export function ListFacts({ listId, facts, title, pinned, canPin }: { listId: string; facts: Fact[]; title: string; pinned: string[]; canPin: boolean }) {
  const id = useId();
  const box = useRef<HTMLDialogElement>(null);
  const top = facts.slice(0, 3);
  const [pins, setPin] = useOptimistic(pinned, (now, { key, on }: { key: string; on: boolean }) => (on ? [...now, key] : now.filter((k) => k !== key)));
  const pin = (key: string, on: boolean) => startTransition(async () => {
    setPin({ key, on });
    const res = await setFactPin(listId, key, on).catch(() => ({ ok: false, error: undefined }));
    if (!res.ok) { box.current?.close(); showToast({ title: "That is not pinned", line: res.error ?? "Try again in a moment" }); }
  });
  return (
    <>
      <button type="button" aria-haspopup="dialog" onClick={() => box.current?.showModal()}
        className="mt-3 grid w-full auto-cols-[minmax(min-content,1fr)] grid-flow-col divide-x divide-line rounded-card border border-cl bg-card py-3 text-left hover:border-ring">
        {top.map((f) => (
          <span key={f.key} className="min-w-0 px-3">
            <span className="block whitespace-nowrap font-display text-[17px] font-semibold leading-tight tracking-[-0.03em]">{f.value}</span>
            <span className="block text-[13px] leading-tight text-mut">{f.label}</span>
            {/* A column is as wide as its longest word; only a word that would fill the row breaks. */}
            {f.note && <span className={`mt-0.5 line-clamp-2 text-[13px] leading-tight ${/\S{20}/.test(f.note) ? "[overflow-wrap:anywhere]" : ""}`}>{f.note}</span>}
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
              const row = "flex min-h-14 min-w-0 flex-1 items-center gap-3 py-2";
              const on = pins.includes(f.key);
              const body = (
                <>
                  <span className="min-w-0 flex-1">
                    <span className="block font-medium first-letter:uppercase">{f.label}</span>
                    {f.note && <span className="block text-sm text-mut [overflow-wrap:anywhere]">{f.note}</span>}
                  </span>
                  <span className="whitespace-nowrap font-display text-lg font-semibold tracking-[-0.03em]">{f.value}</span>
                </>
              );
              return (
                <li key={f.key} className="flex items-center gap-1 border-b border-line last:border-b-0">
                  {f.thing ? <Link href={`/e/${f.thing.id}/${f.thing.slug}`} className={`${row} hover:text-acc`}>{body}</Link> : <div className={row}>{body}</div>}
                  {/* What says where you live or what you paid stays here. */}
                  {canPin && (f.own ? <span className="-mr-3 w-11 shrink-0" /> : (
                    <button type="button" aria-pressed={on} aria-label={`Pin ${f.label} to your profile`} onClick={() => pin(f.key, !on)}
                      className={`-mr-3 inline-flex size-11 shrink-0 items-center justify-center rounded-full hover:bg-bg ${on ? "text-acc" : "text-mut"}`}>
                      <PushPin size={19} weight={on ? "fill" : "regular"} aria-hidden />
                    </button>
                  ))}
                </li>
              );
            })}
          </ul>
          {facts.some((f) => f.key === "price") && <p className="mt-3 text-[13px] text-mut">Only you see what you paid. Compared in euros, at the European Central Bank&rsquo;s rate for that year.</p>}
          {canPin && <p className="mt-3 text-[13px] text-mut">Pinned facts show on your profile, for everybody who can see it.</p>}
        </div>
      </Panel>
    </>
  );
}
