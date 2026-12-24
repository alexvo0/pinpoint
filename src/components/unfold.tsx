"use client";

import { useId, useState, type ReactNode } from "react";
import { CaretDown } from "@phosphor-icons/react";

/** A row with a caret that opens what is below it. */
export function Unfold({ head, tail, label, className, children }: { head: ReactNode; tail: ReactNode; label: string; className: string; children: ReactNode }) {
  const [open, setOpen] = useState(false);
  const id = useId();
  return (
    <>
      <div className={className}>
        {head}
        <button type="button" aria-expanded={open} aria-controls={id} aria-label={label} onClick={() => setOpen(!open)} className="-mx-2 inline-flex size-11 shrink-0 items-center justify-center text-mut">
          <CaretDown size={17} className={`transition-transform ${open ? "rotate-180" : ""}`} aria-hidden />
        </button>
        {tail}
      </div>
      <div id={id} hidden={!open}>{open && children}</div>
    </>
  );
}
