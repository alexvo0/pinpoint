"use client";

import { Check } from "@phosphor-icons/react";
import { Flag } from "@/components/flag";

/** One line to tick in the first minutes: nothing is saved yet, so it only looks like a tick. */
export function TickRow({ code = null, name, sub, on, onTap }: { code?: string | null; name: string; sub?: string | null; on: boolean; onTap: () => void }) {
  return (
    <button type="button" role="checkbox" aria-checked={on} onClick={onTap} className="flex min-h-[58px] w-full items-center gap-3 px-4 py-2 text-left focus-visible:-outline-offset-2">
      {code && <Flag code={code} size={20} />}
      <span className="min-w-0 flex-1"><span className="line-clamp-2 font-medium leading-snug [overflow-wrap:anywhere]">{name}</span>{sub && <span className="block truncate text-sm text-mut">{sub}</span>}</span>
      <span aria-hidden className={`inline-flex size-[26px] shrink-0 items-center justify-center rounded-tick border-2 ${on ? "ticked" : "border-ring text-transparent"}`}><Check size={16} weight="bold" /></span>
    </button>
  );
}
