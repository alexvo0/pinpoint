"use client";

import { Plus } from "@phosphor-icons/react";
import { openLog } from "@/components/log-host";

/** Below a search that found nothing, on a list where nothing can be added: it still goes in the diary, from the pop-up behind the plus. */
export function LogAnyway({ name, onOpen }: { name: string; /** Closes what it stands in first. */ onOpen?: () => void }) {
  return (
    <button type="button" aria-haspopup="dialog" onClick={() => { onOpen?.(); openLog(name); }} className="mx-auto flex min-h-11 items-center gap-2 rounded-tabs bg-tint px-3.5 text-base font-semibold text-tk">
      <Plus size={16} weight="bold" aria-hidden />Log it anyway
    </button>
  );
}
