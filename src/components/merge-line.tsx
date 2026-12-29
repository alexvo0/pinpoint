"use client";

import { useState } from "react";
import dynamic from "next/dynamic";
import { X } from "@phosphor-icons/react";
import { closeMergeLine } from "@/app/merge-actions";
import { LINE } from "@/components/through";
import { plural } from "@/lib/categories";
import type { MergeOffer } from "@/lib/merge-plan";

// Most people never open it, so the page doesn't carry it.
const MergeSheet = dynamic(() => import("@/components/make/merge-sheet").then((m) => m.MergeSheet));

/** On a list somebody made, only for them and only once: nearly all of it fits one of ours. */
export function MergeLine({ listId, name, offer }: { listId: string; name: string; offer: MergeOffer }) {
  const [gone, setGone] = useState(false), [open, setOpen] = useState(false), n = offer.n.toLocaleString("en");
  if (gone) return null;
  return (
    <div className={`mt-4 ${LINE}`}>
      <p className="min-w-0 flex-1"><b className="block font-semibold">Merge with {offer.name}</b>
        <span className="text-sm">{offer.n === offer.of ? `All ${n} are` : `${n} of ${offer.of.toLocaleString("en")} are`} {plural(offer.type, offer.n)}</span></p>
      <button type="button" aria-haspopup="dialog" onClick={() => setOpen(true)} className="min-h-11 px-3 font-semibold">Look</button>
      <button type="button" aria-label="Don&rsquo;t offer this again" onClick={() => { setGone(true); void closeMergeLine(listId).catch(() => {}); }} className="-ml-3 grid size-11 shrink-0 place-items-center"><X size={17} aria-hidden /></button>
      {open && <MergeSheet id={listId} name={name} to={offer.id} onClose={() => setOpen(false)} />}
    </div>
  );
}
