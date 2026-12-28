"use client";

import { useState, useTransition, type ReactNode } from "react";
import { X } from "@phosphor-icons/react";
import { closeBadge, pinBadge } from "@/app/profile-actions";
import { showToast } from "@/components/toast";

/** You finished a list: one tap puts its badge on your profile. Closed is closed, for this list. */
export function BadgeOffer({ listId, name, children }: { listId: string; name: string; children: ReactNode }) {
  const [gone, setGone] = useState(false);
  const [, start] = useTransition();
  const act = (f: (id: string) => Promise<{ ok: boolean }>) => {
    setGone(true);
    start(async () => {
      const r = await f(listId).catch(() => ({ ok: false }));
      if (!r.ok) { setGone(false); showToast({ title: "That didn't save", line: "Please try again" }); }
    });
  };
  if (gone) return null;
  return (
    <div role="group" aria-label="A badge for you" className="mt-5 flex items-center gap-3 rounded-card border border-edge bg-card py-2 pl-3 pr-1 desk:max-w-[560px]">
      {children}
      <span className="min-w-0 flex-1 leading-snug">
        <span className="block font-medium">You finished {name}</span>
        <span className="block text-sm text-mut">Put the badge on your profile?</span>
      </span>
      <button type="button" onClick={() => act(pinBadge)} className="min-h-11 shrink-0 rounded-full bg-[var(--b2)] px-4 text-[15px] font-semibold text-white">Pin</button>
      <button type="button" onClick={() => act(closeBadge)} aria-label="No, thanks" className="grid size-11 shrink-0 place-items-center rounded-full text-mut"><X size={20} /></button>
    </div>
  );
}
