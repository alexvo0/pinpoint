"use client";

import { useId, type ReactNode } from "react";
import { X } from "@phosphor-icons/react";
import { Panel } from "@/components/panel";

/** A panel over the page: from the bottom on a phone, in the middle on a computer. Shown while it is mounted. */
export function Sheet({ title, sub, onClose, children }: { title: string; sub?: string; onClose: () => void; children: ReactNode }) {
  const id = useId();
  return (
    <Panel shown aria-labelledby={id} onClose={onClose}>
      <div className="flex max-h-[80dvh] flex-col p-4 pt-2 desk:pt-4">
        <div className="flex items-start justify-between gap-3 pb-2.5 pl-1">
          <div>
            <h2 id={id} className="pt-1 font-display text-[28px] font-semibold leading-tight tracking-[-0.03em]">{title}</h2>
            {sub && <p className="mt-1 text-sm text-mut" aria-live="polite">{sub}</p>}
          </div>
          <button type="button" onClick={(e) => e.currentTarget.closest("dialog")?.close()} aria-label="Close"
            className="inline-flex size-11 shrink-0 items-center justify-center rounded-full border border-cl bg-card"><X size={20} /></button>
        </div>
        <div className="-mx-4 min-h-0 overflow-y-auto px-4">{children}</div>
      </div>
    </Panel>
  );
}
