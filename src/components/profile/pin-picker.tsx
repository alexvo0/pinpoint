"use client";

import { useState, useTransition } from "react";
import { Check, PushPin } from "@phosphor-icons/react";
import { setFactPin, setPins } from "@/app/profile-actions";
import { CategoryTile } from "@/components/icon";
import { CountRing, OfTotal } from "@/components/progress";
import { Sheet } from "@/components/profile/sheet";
import { showToast } from "@/components/toast";
import type { PinnedFact } from "@/lib/list-facts";
import type { ProfileList } from "@/lib/profile";

const Box = ({ on }: { on: boolean }) => (
  <span aria-hidden className={`inline-flex size-[26px] shrink-0 items-center justify-center rounded-tick border-2 ${on ? "border-done bg-done text-white" : "border-ring text-transparent"}`}>
    <Check size={16} weight="bold" />
  </span>
);

/** "Change" beside the pinned row, or an invitation when nothing is pinned. Pins are by hand only, up to eight, lists and facts together. */
export function PinPicker({ lists, facts, max, empty }: { lists: ProfileList[]; facts: PinnedFact[]; max: number; empty: boolean }) {
  const [open, setOpen] = useState(false);
  const saved = lists.filter((l) => l.pin != null).sort((a, b) => a.pin! - b.pin!).map((l) => l.id);
  const [pins, setLocal] = useState(saved);
  const [off, setOff] = useState<string[]>([]);
  const [, start] = useTransition();
  const keyOf = (f: PinnedFact) => `${f.list.id}-${f.key}`;
  const count = pins.length + facts.length - off.length;
  const show = () => { setLocal(saved); setOff([]); setOpen(true); };
  const close = () => {
    setOpen(false);
    if (pins.join() === saved.join() && !off.length) return;
    start(async () => {
      const fail = () => ({ ok: false });
      // Facts first, so that a list can take the place of one.
      const res = await Promise.all(facts.filter((f) => off.includes(keyOf(f))).map((f) => setFactPin(f.list.id, f.key, false).catch(fail)));
      if (pins.join() !== saved.join()) res.push(await setPins(pins).catch(fail));
      if (res.some((r) => !r.ok)) showToast({ title: "Your pins didn't save", line: "Please try again" });
    });
  };
  return (
    <>
      {empty ? (
        <button type="button" onClick={show}
          className="flex min-h-14 w-full items-center justify-center gap-2 rounded-card border border-dashed border-ring px-6 font-medium text-acc desk:w-auto">
          <PushPin size={18} aria-hidden />Pin up to eight lists
        </button>
      ) : (
        <button type="button" onClick={show} aria-label="Change what is pinned" className="-my-3 min-h-11 px-1 text-sm font-medium text-acc">Change</button>
      )}
      {open && (
        <Sheet title="Pinned" sub={`${count} of ${max}. This is what others see first`} onClose={close}>
          {facts.length > 0 && (
            <ul aria-label="Facts" className="mb-3 overflow-hidden rounded-card border border-cl bg-card">
              {facts.map((f) => {
                const k = keyOf(f), on = !off.includes(k);
                return (
                  <li key={k} className="border-b border-line last:border-b-0">
                    <button type="button" aria-pressed={on} disabled={!on && count >= max} onClick={() => setOff(on ? [...off, k] : off.filter((x) => x !== k))}
                      className="flex min-h-[60px] w-full items-center gap-3 px-4 text-left disabled:opacity-45">
                      <CategoryTile categoryKey={f.list.categoryKey} look={f.list.look} />
                      <span className="min-w-0 flex-1"><span className="block font-medium first-letter:uppercase">{f.label}</span><span className="block text-sm text-mut">{f.list.name}</span></span>
                      <span className="whitespace-nowrap font-display text-lg font-semibold tracking-[-0.03em]">{f.value}</span>
                      <Box on={on} />
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
          <ul className="overflow-hidden rounded-card border border-cl bg-card">
            {lists.map((l) => {
              const on = pins.includes(l.id);
              return (
                <li key={l.id} className="border-b border-line last:border-b-0">
                  <button type="button" aria-pressed={on} disabled={!on && count >= max}
                    onClick={() => setLocal(on ? pins.filter((x) => x !== l.id) : [...pins, l.id])}
                    className="flex min-h-[60px] w-full items-center gap-3 px-4 text-left disabled:opacity-45">
                    <CategoryTile categoryKey={l.categoryKey} look={l.look} />
                    <span className="min-w-0 flex-1 py-2"><span className="block font-medium leading-snug">{l.name}</span><OfTotal done={l.done} total={l.total} categoryKey={l.categoryKey} /></span>
                    <CountRing done={l.done} total={l.total} categoryKey={l.categoryKey} look={l.look} />
                    <Box on={on} />
                  </button>
                </li>
              );
            })}
          </ul>
          <p className="px-1 pt-3 text-[13px] text-mut">Pin a fact, such as how many countries, from the page of a list.</p>
        </Sheet>
      )}
    </>
  );
}
