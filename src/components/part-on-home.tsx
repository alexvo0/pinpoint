"use client";

import { useOptimistic, useTransition } from "react";
import { usePathname } from "next/navigation";
import { Check, Plus } from "@phosphor-icons/react";
import { setPartOnHome } from "@/app/actions";
import type { PartRef } from "@/lib/list-parts";

/** Puts the part you are looking at below its list on Home, or takes it off. Also for one that got there by itself. */
export function PartOnHome({ listId, part, on: now }: { listId: string; part: PartRef; on: boolean }) {
  const path = usePathname();
  const [on, setOn] = useOptimistic(now);
  const [, start] = useTransition();
  const Icon = on ? Check : Plus;
  return (
    <button type="button" aria-pressed={on} aria-label={`Show ${part.name} on Home`}
      onClick={() => start(async () => { setOn(!on); await setPartOnHome(listId, part.id, !on, path); })}
      className={`-mr-3 inline-flex min-h-11 shrink-0 items-center gap-1.5 rounded-full px-3 text-sm font-medium ${on ? "text-mut" : "text-acc"} hover:bg-segb`}>
      <Icon size={15} weight="bold" aria-hidden />{on ? "On Home" : "Show on Home"}
    </button>
  );
}
