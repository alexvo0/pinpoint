"use client";

import Link from "next/link";
import { CaretRight, CopySimple, ListPlus, Ranking } from "@phosphor-icons/react";
import { Sheet } from "@/components/profile/sheet";

const row = "flex min-h-[68px] w-full items-center gap-3.5 px-4 py-2.5 text-left hover:bg-bg focus-visible:-outline-offset-2 disabled:opacity-50";

/** What somebody makes of a list: a ranking of their favourites, some of it, or everything to change as they like. `from` is where picking starts. */
export function VersionSheet({ from, name, whole, pending, onCopy, onClose }: {
  from: string; /** The list, or the part of it on screen. */ name: string; whole: string; pending: boolean; /** Null: the list is too long to copy. */ onCopy: (() => void) | null; onClose: () => void;
}) {
  const inner = (icon: React.ReactNode, title: string, line: string) => (
    <>
      <span aria-hidden className="grid size-10 shrink-0 place-items-center rounded-tile bg-tint text-tk">{icon}</span>
      <span className="min-w-0 flex-1"><span className="block font-medium">{title}</span><span className="block text-sm text-mut">{line}</span></span>
      <CaretRight size={16} aria-hidden className="shrink-0 text-mut" />
    </>
  );
  // The list page stays in memory after you leave it: with the panel still open there, nothing on the next page would react.
  return (
    <Sheet title="Make your own version" sub={`From ${name}`} onClose={onClose}>
      <ul className="overflow-hidden rounded-card border border-cl bg-card">
        <li className="border-b border-line last:border-b-0"><Link href={from} onClick={onClose} className={row}>{inner(<Ranking size={21} />, "Pick your bests", "Your favourites, in your order")}</Link></li>
        <li className="border-b border-line last:border-b-0"><Link href={`${from}&some=1`} onClick={onClose} className={row}>{inner(<ListPlus size={21} />, "Subset of the list", "Only the ones you choose")}</Link></li>
        {onCopy && <li><button type="button" disabled={pending} onClick={onCopy} className={row}>{inner(<CopySimple size={21} />, "Custom", `Start with all of ${whole}, then change anything`)}</button></li>}
      </ul>
    </Sheet>
  );
}
