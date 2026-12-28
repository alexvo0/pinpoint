"use client";

import { useState, useTransition, type ReactNode } from "react";
import { usePathname } from "next/navigation";
import { Check, ListPlus, Plus, X } from "@phosphor-icons/react";
import { closeSteps } from "@/app/own-list-actions";
import { openLog } from "@/components/log-host";
import { showToast } from "@/components/toast";
import { followList } from "@/components/way-sheet";
import type { FirstSteps } from "@/lib/own-lists-data";

const GO = "tap-tall relative inline-flex min-h-10 shrink-0 items-center rounded-full bg-tint px-4 text-sm font-semibold text-tk disabled:opacity-50";
const Step = ({ done, icon, title, line, children }: { done: boolean; icon?: ReactNode; title: string; line?: string; children?: ReactNode }) => (
  <li className="flex min-h-[60px] items-center gap-3 border-b border-line px-4 py-2 last:border-b-0">
    <span className={`grid size-9 shrink-0 place-items-center rounded-full ${done ? "bg-done text-white" : "bg-tint text-tk"}`}>{done ? <Check size={18} weight="bold" aria-hidden /> : icon}</span>
    <span className="min-w-0 flex-1 leading-snug"><span className={`block font-medium ${done ? "text-mut" : ""}`}>{title}{done && <span className="sr-only">, done</span>}</span>{!done && line && <span className="block text-sm text-mut">{line}</span>}</span>
    {!done && children}
  </li>
);

/** On Home, for who came in through a list of somebody and never saw /start: two small steps, gone when both are done or with the cross (Alex, 27 Dec 2026). */
export function FirstStepsCard({ steps }: { steps: FirstSteps }) {
  const path = usePathname(), [closed, setClosed] = useState(false), [pending, start] = useTransition();
  if (closed) return null;
  const { list } = steps;
  const follow = () => list && start(async () => {
    const r = await followList(list.id, null, path).catch(() => ({ ok: false }));
    if (!r.ok) showToast({ title: "That didn’t work", line: "Try again in a moment" });
  });
  return (
    <section data-day-only aria-labelledby="first-steps" className="mt-4 overflow-hidden rounded-card border border-edge bg-card">
      <div className="flex items-center justify-between pl-4"><h2 id="first-steps" className="font-semibold">Get started</h2>
        <button type="button" aria-label="Close" onClick={() => { setClosed(true); void closeSteps().catch(() => {}); }} className="grid size-11 place-items-center text-mut"><X size={18} aria-hidden /></button></div>
      <ul>
        <Step done title="Save your first list" />
        <Step done={steps.logged} icon={<Plus size={18} weight="bold" aria-hidden />} title="Add a place you’ve been" line="It counts on every list it’s on"><button type="button" onClick={openLog} className={GO}>Add</button></Step>
        {list && <Step done={steps.follows} icon={<ListPlus size={19} aria-hidden />} title={steps.follows ? "Follow a second list" : `Follow ${list.name}`} line={list.done > 0 ? `You have ${list.done.toLocaleString("en")} already` : undefined}><button type="button" disabled={pending} onClick={follow} className={GO}>Follow</button></Step>}
      </ul>
    </section>
  );
}
