"use client";

import { useRef, useState, useTransition } from "react";
import { ArrowCounterClockwise, Eraser } from "@phosphor-icons/react";
import type { ListTicks } from "@/app/details/ticks/route";
import { ticksBack, ticksOff } from "@/app/ticks-actions";
import type { MoreItem } from "@/components/more-menu";
import { Sheet } from "@/components/profile/sheet";
import { showToast } from "@/components/toast";
import { ticksNoun, withThem } from "@/lib/remove-ticks";

type Of = { listId: string; /** The list or part on screen, as it is called there. */ name: string; category: string | null; /** Only when a part stands there as a list of its own. */ part: string | null; fact: string | null };
const dayMonth = (day: string) => new Date(`${day}T12:00:00Z`).toLocaleDateString("en-GB", { day: "numeric", month: "long", timeZone: "UTC" });

/** "Remove all my ticks" behind the three dots of a list, for when an import went wrong, and "Bring back" for thirty days after (Alex, 2 Jan 2027). `some`: something is ticked, so it can stand there at once. */
export function useRemoveTicks(of: Of & { some: boolean }) {
  const { listId, category, part, fact, some } = of;
  const [ticks, setTicks] = useState<ListTicks | "failed" | null>(null), [ask, setAsk] = useState(false), [, start] = useTransition(), asked = useRef(0);
  const look = () => {
    const mine = ++asked.current, q = new URLSearchParams({ list: listId, ...(part && { part }), ...(fact && { fact }) });
    setTicks(null);
    void fetch(`/details/ticks?${q}`, { cache: "no-store" }).then((r) => (r.ok ? r.json() as Promise<ListTicks> : null)).catch(() => null).then((t) => { if (mine === asked.current) setTicks(t ?? "failed"); });
  };
  const back = (key: string, n: number) => start(async () => {
    const r = await ticksBack(key).catch(() => ({ ok: false, gone: false }));
    if (r.ok) showToast({ title: `${ticksNoun(category, n)} ${n === 1 ? "is" : "are"} back` });
    else if (r.gone) showToast({ title: "This can\u2019t be undone any more" });
    else showToast({ title: "Couldn\u2019t bring them back", line: "Check your connection", action: { label: "Try again", run: () => back(key, n) } });
  });
  const off = () => start(async () => {
    const key = crypto.randomUUID(), r = await ticksOff(key, listId, part, fact).catch(() => ({ ok: false, n: 0 }));
    if (!r.ok) showToast({ title: "Couldn\u2019t remove them", line: "Check your connection and try again" });
    else if (r.n) showToast({ title: `${ticksNoun(category, r.n)} removed`, stay: 10_000, action: { label: "Undo", run: () => back(key, r.n) } });
  });
  const known = ticks === "failed" ? null : ticks;
  const items: MoreItem[] = [
    ...(known?.back ?? []).map((b) => ({ label: `Bring back ${ticksNoun(category, b.n)}`, line: `Until ${dayMonth(b.until)}`, icon: <ArrowCounterClockwise size={21} />, onSelect: () => back(b.id, b.n) })),
    // Last, and gone when all of it is ticked through other logs.
    ...((known ? known.n > 0 : some) ? [{ label: "Remove all my ticks", icon: <Eraser size={21} />, ends: true, onSelect: () => setAsk(true) }] : []),
  ];
  return { look, items, sheet: ask && <RemoveTicks {...of} ticks={ticks} onAgain={look} onRemove={off} onClose={() => setAsk(false)} /> };
}

function RemoveTicks({ name, category, ticks, onAgain, onRemove, onClose }: Of & { ticks: ListTicks | "failed" | null; onAgain: () => void; onRemove: () => void; onClose: () => void }) {
  if (!ticks || ticks === "failed") return (
    <Sheet title="Remove all my ticks?" sub={name} onClose={onClose}>
      {ticks ? <p className="flex min-h-14 items-center justify-between gap-3 px-1 text-[15px] text-mut">That didn&rsquo;t load.<button type="button" onClick={onAgain} className="min-h-11 font-medium text-acc">Try again</button></p>
        : <div role="status" aria-label="Loading" className="mb-1 h-24 animate-pulse rounded-card bg-segb/60" />}
    </Sheet>
  );
  const what = ticksNoun(category, ticks.n), lines = withThem(ticks);
  return (
    <Sheet title={`Remove ${what}?`} sub={what.toLowerCase().endsWith(` ${name.toLowerCase()}`) ? undefined : name} onClose={onClose}>
      {lines.length > 0 && <ul className="grid gap-1.5 px-1 pb-1 text-[15px] leading-snug">{lines.map((l) => <li key={l}>{l}</li>)}</ul>}
      <div className="pb-1 pt-3">
        <button type="button" onClick={(e) => { e.currentTarget.closest("dialog")?.close(); onRemove(); }} className="flex min-h-12 w-full items-center justify-center rounded-button bg-bad font-semibold text-card">Remove {what}</button>
      </div>
    </Sheet>
  );
}
