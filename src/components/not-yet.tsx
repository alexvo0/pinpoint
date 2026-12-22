"use client";

import { useState } from "react";
import { CaretDown } from "@phosphor-icons/react";

/** Phone: what is left is one tap away. Computer: always open. */
export function NotYet({ count, children }: { count: number; children: React.ReactNode }) {
  const [open, setOpen] = useState(false);
  return (
    <section className="mt-4">
      <button type="button" aria-expanded={open} onClick={() => setOpen(!open)}
        className="flex min-h-11 w-full items-center gap-2 text-sm font-medium text-mut desk:pointer-events-none">
        Not yet <span className="tabular-nums">{count}</span>
        <CaretDown size={14} className={`desk:hidden transition-transform ${open ? "rotate-180" : ""}`} />
      </button>
      <div className={open ? "block" : "hidden desk:block"}>{children}</div>
    </section>
  );
}
