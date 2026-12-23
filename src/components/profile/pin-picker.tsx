"use client";

import { useState, useTransition } from "react";
import { Check, PushPin } from "@phosphor-icons/react";
import { setPins } from "@/app/profile-actions";
import { CategoryTile } from "@/components/icon";
import { CountRing, OfTotal } from "@/components/progress";
import { Sheet } from "@/components/profile/sheet";
import { showToast } from "@/components/toast";
import type { ProfileList } from "@/lib/profile";

/** "Change" beside the pinned row, or an invitation when nothing is pinned. Pins are by hand only, up to eight. */
export function PinPicker({ lists, max, empty }: { lists: ProfileList[]; max: number; empty: boolean }) {
  const [open, setOpen] = useState(false);
  const saved = lists.filter((l) => l.pin != null).sort((a, b) => a.pin! - b.pin!).map((l) => l.id);
  const [pins, setLocal] = useState(saved);
  const [, start] = useTransition();
  const show = () => { setLocal(saved); setOpen(true); };
  const close = () => {
    setOpen(false);
    if (pins.join() === saved.join()) return;
    start(async () => {
      const res = await setPins(pins).catch(() => ({ ok: false }));
      if (!res.ok) showToast({ title: "Your pins didn't save", line: "Please try again" });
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
        <button type="button" onClick={show} aria-label="Change your pinned lists" className="-my-3 min-h-11 px-1 text-sm font-medium text-acc">Change</button>
      )}
      {open && (
        <Sheet title="Pinned" sub={`${pins.length} of ${max}. This is what others see first`} onClose={close}>
          <ul className="overflow-hidden rounded-card border border-cl bg-card">
            {lists.map((l) => {
              const on = pins.includes(l.id);
              return (
                <li key={l.id} className="border-b border-line last:border-b-0">
                  <button type="button" aria-pressed={on} disabled={!on && pins.length >= max}
                    onClick={() => setLocal(on ? pins.filter((x) => x !== l.id) : [...pins, l.id])}
                    className="flex min-h-[60px] w-full items-center gap-3 px-4 text-left disabled:opacity-45">
                    <CategoryTile categoryKey={l.categoryKey} look={l.look} />
                    <span className="min-w-0 flex-1 py-2"><span className="block font-medium leading-snug">{l.name}</span><OfTotal done={l.done} total={l.total} categoryKey={l.categoryKey} /></span>
                    <CountRing done={l.done} total={l.total} categoryKey={l.categoryKey} look={l.look} />
                    <span aria-hidden className={`inline-flex size-[26px] shrink-0 items-center justify-center rounded-tick border-2 ${on ? "border-acc bg-acc text-white" : "border-ring text-transparent"}`}>
                      <Check size={16} weight="bold" />
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
        </Sheet>
      )}
    </>
  );
}
