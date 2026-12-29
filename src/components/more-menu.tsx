"use client";

import { useEffect, useId, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { DotsThree } from "@phosphor-icons/react";

export type MoreItem = { label: string; /** Small below it. */ line?: string; icon: ReactNode; /** It takes something away: in red. */ ends?: boolean; onSelect: () => void };

/** Three dots for things people rarely need. One per page: add an item here rather than a second button. */
export function MoreMenu({ label, items, onOpen }: { label: string; items: MoreItem[]; onOpen?: () => void }) {
  const [open, setOpen] = useState(false);
  const id = useId();
  const box = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const choices = () => [...(box.current?.querySelectorAll<HTMLButtonElement>("[role=menuitem]") ?? [])];

  useEffect(() => {
    if (!open) return;
    box.current?.querySelector<HTMLButtonElement>("[role=menuitem]")?.focus();
    const outside = (e: PointerEvent) => { if (!box.current?.contains(e.target as Node)) setOpen(false); };
    document.addEventListener("pointerdown", outside);
    return () => document.removeEventListener("pointerdown", outside);
  }, [open]);

  const keys = (e: KeyboardEvent) => {
    if (!open) return;
    if (e.key === "Escape") { e.stopPropagation(); setOpen(false); button.current?.focus(); return; }
    if (e.key === "Tab") { setOpen(false); return; }
    const all = choices(), at = all.indexOf(document.activeElement as HTMLButtonElement), n = all.length;
    const to = e.key === "ArrowDown" ? (at + 1) % n : e.key === "ArrowUp" ? (at - 1 + n) % n
      : e.key === "Home" ? 0 : e.key === "End" ? n - 1 : null;
    if (to !== null) { e.preventDefault(); all[to]?.focus(); }
  };

  return (
    <div ref={box} className="relative -ml-1 -mr-2 shrink-0" onKeyDown={keys}>
      <button ref={button} type="button" aria-label={label} aria-haspopup="menu" aria-expanded={open} aria-controls={open ? id : undefined}
        onClick={() => { if (!open) onOpen?.(); setOpen(!open); }}
        className="inline-flex size-11 items-center justify-center rounded-full text-mut hover:bg-segb">
        <DotsThree size={26} weight="bold" aria-hidden />
      </button>
      {open && (
        <ul id={id} role="menu" aria-label={label} className="absolute right-0 top-full z-40 mt-1 w-max max-w-[calc(100vw-32px)] overflow-hidden rounded-tabs border border-cl bg-card py-1 shadow-xl">
          {items.map((i) => (
            <li key={i.label} role="none">
              <button type="button" role="menuitem" tabIndex={-1}
                // The button gets focus back first, so a panel that opens returns to it when it closes.
                onClick={() => { setOpen(false); button.current?.focus(); i.onSelect(); }}
                className={`flex min-h-12 w-full items-center gap-3 px-4 text-left text-[15px] font-medium hover:bg-bg focus-visible:bg-bg focus-visible:-outline-offset-2 ${i.ends ? "text-bad" : "text-ink"}`}>
                <span aria-hidden className={i.ends ? "" : "text-mut"}>{i.icon}</span>{i.line ? <span className="min-w-0 py-1.5 leading-snug [overflow-wrap:anywhere]">{i.label}<span className="block text-sm font-normal text-mut">{i.line}</span></span> : i.label}
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
