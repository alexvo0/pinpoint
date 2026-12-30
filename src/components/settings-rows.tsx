"use client";

import { useEffect, useState, type ReactNode } from "react";
import { CaretRight } from "@phosphor-icons/react";
import { ROW } from "@/components/settings-row-style";
import { Sheet } from "@/components/profile/sheet";

/** A group of rows, like the settings of a phone. */
export function Rows({ title, children }: { title?: string; children: ReactNode }) {
  return (
    <section className="mt-5">
      {title && <h2 className="mb-1.5 heading">{title}</h2>}
      <div className="overflow-hidden rounded-card border border-edge bg-card [&>*+*]:border-t [&>*+*]:border-line">{children}</div>
    </section>
  );
}

/** One row: what it is and how it stands now. A tap opens the rest in a panel. */
export function Row({ icon, label, now, at, children }: { /** `/settings#<at>` opens it at once. */ at?: string; icon: ReactNode; label: string; now?: string; children: ReactNode }) {
  const [open, setOpen] = useState(false);
  useEffect(() => {
    if (!at || location.hash !== `#${at}`) return;
    window.history.replaceState(null, "", location.pathname + location.search);
    // eslint-disable-next-line react-hooks/set-state-in-effect -- what stands behind the # is only known here
    setOpen(true);
  }, [at]);
  return (
    <div>
      <button type="button" aria-haspopup="dialog" onClick={() => setOpen(true)} className={ROW}>
        <span aria-hidden className="text-mut">{icon}</span>
        <span className="shrink-0 font-medium">{label}</span>
        <span className="min-w-0 flex-1 truncate text-right text-[15px] text-mut">{now}</span>
        <CaretRight size={16} className="shrink-0 text-mut" aria-hidden />
      </button>
      {open && <Sheet title={label} onClose={() => setOpen(false)}>{children}</Sheet>}
    </div>
  );
}
