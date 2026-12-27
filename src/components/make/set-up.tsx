"use client";

import { useEffect, useRef, type ReactNode } from "react";
import { ArrowLeft, CalendarBlank, Cards, CaretRight, Check, CheckSquare, GlobeHemisphereWest, ListBullets, ListChecks, ListNumbers, LockSimple, Palette, Trophy } from "@phosphor-icons/react";
import { LogDetails } from "@/components/make/parts";
import { LookPicks } from "@/components/look-picks";
import { Switch } from "@/components/switch";
import { countWord, listLook, type ListLook } from "@/lib/categories";
import { askWords, type CategoryOption } from "@/lib/own-lists";

/** Everything the steps ask. A new list keeps it on the page, a list that is there saves each answer at once. */
export type Setup = { look: ListLook; about: string; guide: boolean; details: string[]; numbers: boolean; /** Empty: your own order. */ order: string; total: boolean | null; open: boolean };
export const STEPS = 6;
export const ORDERS: [string, string, string][] = [["", "Your own order", "Drag them where you want them"], ["newest", "Newest first", "By the year of each thing"], ["az", "A to Z", "By name"], ["logged", "Logged last", "What you ticked last on top"]];

const Choice = ({ icon, title, line, on, onPick }: { icon?: ReactNode; title: string; line: string; on: boolean; onPick: () => void }) => (
  <li><button type="button" role="radio" aria-checked={on} onClick={onPick} className={`flex min-h-[68px] w-full items-center gap-3.5 rounded-card border px-4 py-2.5 text-left ${on ? "border-acc bg-tint" : "border-cl bg-card"}`}>
    {icon && <span aria-hidden className={on ? "text-tk" : "text-mut"}>{icon}</span>}<span className="flex-1"><b className="block font-semibold">{title}</b><span className="text-sm text-mut">{line}</span></span>{on && <Check size={20} weight="bold" className="text-tk" aria-hidden />}</button></li>
);
export const upper = (s: string) => (s ? s[0].toUpperCase() + s.slice(1) : s);
const Group = ({ label, children }: { label: string; children: ReactNode }) => <ul role="radiogroup" aria-label={label} className="grid gap-2.5">{children}</ul>;

/** "Advanced set-up": every choice in six steps, each of which can be skipped (Alex, 26 Dec 2026). */
export function SetUp({ value: v, onChange, category, categoryKey, step, onStep, onClose, onDone, done, pending = false, canOpen }: {
  value: Setup; onChange: (change: Partial<Setup>) => void; category: CategoryOption | undefined; categoryKey: string; step: number; onStep: (step: number) => void; onClose: () => void;
  onDone: () => void; /** What the last button says. */ done: string; pending?: boolean; /** There is something on it, so everyone may see it. */ canOpen: boolean;
}) {
  const head = useRef<HTMLHeadingElement>(null);
  useEffect(() => { head.current?.focus({ preventScroll: true }); window.scrollTo(0, 0); }, [step]);
  const goal = v.numbers ? "favourites" : v.total === false ? "did" : "tick", look = listLook(categoryKey, v.look), word = countWord(categoryKey);
  const goals = { tick: ["To tick off", `Shows 3 of 12 ${word}`], did: ["What I did", "Shows only how many, and keeps growing"], favourites: ["My favourites", "Numbered, in your order"] } as const;
  const steps: { title: string; line: string; body: ReactNode }[] = [
    { title: "What is it for?", line: "Decides how your list counts.", body: (
      <Group label="What is it for?">
        <Choice icon={<ListChecks size={24} />} title={goals.tick[0]} line={goals.tick[1]} on={goal === "tick"} onPick={() => onChange({ numbers: false, total: v.total === false ? null : v.total })} />
        <Choice icon={<CheckSquare size={24} />} title={goals.did[0]} line={goals.did[1]} on={goal === "did"} onPick={() => onChange({ numbers: false, total: false })} />
        <Choice icon={<Trophy size={24} />} title={goals.favourites[0]} line={goals.favourites[1]} on={goal === "favourites"} onPick={() => onChange({ numbers: true, order: "", total: v.total === false ? null : v.total })} />
      </Group>) },
    { title: "How does it look?", line: "An icon, a line about it, and how the things stand on it.", body: (
      <div className="grid gap-5">
        <input value={v.about} onChange={(e) => onChange({ about: e.target.value })} maxLength={500} placeholder="One line about it" aria-label="One line about it" className="min-h-12 w-full rounded-tabs border border-cl bg-card px-3.5 text-base placeholder:text-mut" />
        <Group label="How the things stand on it">
          <Choice icon={<ListBullets size={24} />} title="Rows" line="Short, for something to tick off" on={!v.guide} onPick={() => onChange({ guide: false })} />
          <Choice icon={<Cards size={24} />} title="A guide" line="Large photos, for tips about a trip" on={v.guide} onPick={() => onChange({ guide: true })} />
        </Group>
        <LookPicks icon={look.icon} hue={look.hue} onChange={(l) => onChange({ look: { icon: look.icon, hue: look.hue, ...l } })} />
      </div>) },
    { title: "What do you want to keep?", line: "We ask this when you tick one. You can always leave it empty.", body: (
      <div className="rounded-card border border-cl bg-card p-4"><LogDetails category={category} value={v.details} onChange={(details) => onChange({ details })} /></div>) },
    { title: "In which order?", line: "Everybody who looks can choose another one.", body: (
      <div className="grid gap-2.5">
        <Group label="In which order?">{ORDERS.map(([k, t, l]) => <Choice key={k} title={t} line={l} on={v.order === k} onPick={() => onChange({ order: k, ...(k && { numbers: false }) })} />)}</Group>
        {!v.order && <button type="button" role="switch" aria-checked={v.numbers} onClick={() => onChange({ numbers: !v.numbers })} className="flex min-h-14 items-center gap-3 rounded-card border border-cl bg-card px-4 text-left"><ListNumbers size={22} className="text-mut" aria-hidden /><span className="flex-1 font-medium">Show numbers</span><Switch on={v.numbers} /></button>}
      </div>) },
    { title: "Who sees it?", line: "You can change this whenever you like.", body: (
      <Group label="Who sees it?">
        <Choice icon={<LockSimple size={24} />} title="Only me" line="You can still send somebody a link" on={!v.open} onPick={() => onChange({ open: false })} />
        {canOpen ? <Choice icon={<GlobeHemisphereWest size={24} />} title="Everyone" line="It shows in Explore and in search" on={v.open} onPick={() => onChange({ open: true })} />
          : <li className="px-1 text-sm text-mut">Once something is on it, everyone can see it too.</li>}
      </Group>) },
  ];
  const overview: [number, ReactNode, string, string][] = [
    [1, <ListChecks key="i" size={20} />, "For", goals[goal][0]],
    [2, <Palette key="i" size={20} />, "Look", v.guide ? "A guide with photos" : "Rows"],
    [3, <CalendarBlank key="i" size={20} />, "We ask", upper(askWords(category, v.details).join(", "))],
    [4, <ListNumbers key="i" size={20} />, "Order", ORDERS.find(([k]) => k === v.order)?.[1] ?? ""],
    [5, v.open ? <GlobeHemisphereWest key="i" size={20} /> : <LockSimple key="i" size={20} />, "Who sees it", v.open ? "Everyone" : "Only me"],
  ];
  const now = steps[step - 1], last = step === STEPS;
  return (
    <div className="mx-auto flex min-h-[calc(100dvh-32px)] max-w-xl flex-col pb-5 desk:min-h-[70dvh]">
      <div className="flex min-h-11 items-center">
        <button type="button" onClick={() => (step > 1 ? onStep(step - 1) : onClose())} aria-label="Back" className="-ml-2.5 grid size-11 place-items-center rounded-full"><ArrowLeft size={22} aria-hidden /></button>
        <span className="flex-1 text-center text-sm font-medium text-mut">{step} of {STEPS}</span>
        {last ? <span className="w-11" /> : <button type="button" onClick={() => onStep(step + 1)} className="-mr-2 min-h-11 px-2 text-[15px] font-medium text-acc">Skip</button>}
      </div>
      <div aria-hidden className="mt-1 flex gap-1">{Array.from({ length: STEPS }, (_, i) => <span key={i} className={`h-1 flex-1 rounded-full ${i < step ? "bg-acc" : "bg-rg"}`} />)}</div>
      <h1 ref={head} tabIndex={-1} className="mt-7 font-display text-[30px] font-semibold leading-[1.1] tracking-[-0.03em] outline-none">{last ? "Ready?" : now.title}</h1>
      <p className="mb-5 mt-2 text-mut">{last ? "Tap a line to change it." : now.line}</p>
      {last ? (
        <ul className="overflow-hidden rounded-card border border-cl bg-card">
          {overview.map(([to, icon, name, value]) => (
            <li key={name} className="border-b border-line last:border-b-0"><button type="button" onClick={() => onStep(to)} className="flex min-h-14 w-full items-center gap-3 px-4 text-left hover:bg-bg focus-visible:-outline-offset-2"><span aria-hidden className="text-mut">{icon}</span><span className="flex-1 font-medium">{name}</span><span className="max-w-[56%] truncate text-[15px] text-mut">{value}</span><CaretRight size={15} className="shrink-0 text-mut" aria-hidden /></button></li>
          ))}
        </ul>
      ) : now.body}
      <span className="min-h-6 flex-1" />
      <button type="button" disabled={pending} onClick={() => (last ? onDone() : onStep(step + 1))} className="btn sticky bottom-4 min-h-13 w-full disabled:opacity-50">{last ? done : "Next"}</button>
    </div>
  );
}
