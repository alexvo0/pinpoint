"use client";

import { useState, useTransition } from "react";
import { HouseLine } from "@phosphor-icons/react";
import { notHere, setMyPlace } from "@/app/near-actions";
import { showToast } from "@/components/toast";

/** One question, two answers. Either way it doesn't come back for this city. */
export function LiveHereCard({ id, name }: { id: string; name: string }) {
  const [gone, setGone] = useState(false);
  const [, start] = useTransition();
  const answer = (yes: boolean) => {
    setGone(true);
    start(async () => {
      const r = await (yes ? setMyPlace(id) : notHere(id)).catch(() => ({ ok: false }));
      if (!r.ok) { setGone(false); showToast({ title: "That didn't save", line: "Please try again" }); }
      else if (yes) showToast({ title: `${name} is on your profile`, line: "Friends see it. Change it in Settings" });
    });
  };
  if (gone) return null;
  return (
    <div role="group" aria-label={`Do you live in ${name}?`} className="mt-4 flex items-center gap-3 rounded-card border border-cl bg-card py-2.5 pl-4 pr-2.5">
      <HouseLine size={24} weight="duotone" className="shrink-0 text-tk" aria-hidden />
      <span className="min-w-0 flex-1 leading-snug">
        <span className="block font-medium">Do you live in {name}?</span>
        <span className="block text-sm text-mut">Friends see it on your profile</span>
      </span>
      <button type="button" onClick={() => answer(false)} className="min-h-11 shrink-0 rounded-full px-3 text-[15px] font-medium text-mut">No</button>
      <button type="button" onClick={() => answer(true)} className="min-h-11 shrink-0 rounded-full bg-[var(--b2)] px-4 text-[15px] font-semibold text-white">Yes</button>
    </div>
  );
}
