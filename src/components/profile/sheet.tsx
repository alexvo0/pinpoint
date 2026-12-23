"use client";

import { useEffect, useId, useRef, type ReactNode } from "react";
import { X } from "@phosphor-icons/react";

/** A panel over the page: from the bottom on a phone, in the middle on a computer. Shown while it is mounted. */
export function Sheet({ title, sub, onClose, children }: { title: string; sub?: string; onClose: () => void; children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null);
  const id = useId();
  useEffect(() => { ref.current?.showModal(); }, []);
  return (
    <dialog ref={ref} aria-labelledby={id} onClose={onClose}
      onClick={(e) => { if (e.target === ref.current) ref.current.close(); }}
      className="fixed inset-x-2 bottom-2 top-auto m-0 w-auto max-w-none rounded-sheet border border-cl bg-bg p-0 text-ink shadow-2xl backdrop:bg-black/40 desk:inset-0 desk:m-auto desk:h-fit desk:w-[440px] desk:rounded-map">
      <div className="flex max-h-[80dvh] flex-col p-4">
        <div className="flex items-start justify-between gap-3 pb-3 pl-1">
          <div>
            <h2 id={id} className="pt-1 font-display text-[28px] font-semibold leading-tight tracking-[-0.03em]">{title}</h2>
            {sub && <p className="mt-1 text-sm text-mut" aria-live="polite">{sub}</p>}
          </div>
          <button type="button" onClick={() => ref.current?.close()} aria-label="Close"
            className="inline-flex size-11 shrink-0 items-center justify-center rounded-full border border-cl bg-card"><X size={20} /></button>
        </div>
        <div className="min-h-0 overflow-y-auto">{children}</div>
      </div>
    </dialog>
  );
}
