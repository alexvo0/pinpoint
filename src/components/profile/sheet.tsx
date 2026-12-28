"use client";

import { useId, type MouseEvent, type ReactNode } from "react";
import { X } from "@phosphor-icons/react";
import { Panel } from "@/components/panel";

/** A panel over the page: from the bottom on a phone, in the middle on a computer. Shown while it is mounted. */
export function Sheet({ title, sub, onClose, foot, children }: { title: string; sub?: string; onClose: () => void; /** A bar that stays at the bottom; give its buttons what closes the panel. */ foot?: ((end: (e: MouseEvent<HTMLElement>) => void) => ReactNode) | null; children: ReactNode }) {
  const id = useId();
  const end = (e: MouseEvent<HTMLElement>) => e.currentTarget.closest("dialog")?.close();
  return (
    <Panel shown aria-labelledby={id} onClose={onClose}>
      <div className="flex max-h-[80dvh] flex-col p-4 pt-2 desk:pt-4">
        <div className="flex items-start justify-between gap-3 pb-2.5 pl-1">
          <div>
            <h2 id={id} className="pt-1 font-display text-[28px] font-semibold leading-tight tracking-[-0.03em]">{title}</h2>
            {sub && <p className="mt-1 text-sm text-mut" aria-live="polite">{sub}</p>}
          </div>
          <button type="button" onClick={end} aria-label="Close"
            className="inline-flex size-11 shrink-0 items-center justify-center rounded-full border border-edge bg-pill"><X size={20} /></button>
        </div>
        <div className="-mx-4 min-h-0 overflow-y-auto px-4">{children}</div>
        {foot && <div className="-mx-4 -mb-4 flex shrink-0 items-center gap-3 border-t border-line bg-card px-5 pb-4 pt-3">{foot(end)}</div>}
      </div>
    </Panel>
  );
}
