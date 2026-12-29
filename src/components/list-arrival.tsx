"use client";

import { useEffect, type ReactNode } from "react";
import { useSearchParams } from "next/navigation";
import { SealCheck } from "@phosphor-icons/react";

/**
 * Arriving on a list you just finished from a thing's page: a badge at the top and that thing's row lit.
 * No message; the list says it.
 */
export function ListArrival({ name, badge }: { name: string; badge?: ReactNode }) {
  const sp = useSearchParams();
  const finished = sp.get("finished") === "1";
  const lit = sp.get("lit");
  useEffect(() => {
    if (!lit || !/^\d{1,18}$/.test(lit)) return;
    const row = document.querySelector<HTMLElement>(`li[data-id="${lit}"]`);
    if (!row) return;
    row.classList.add("row-lit");
    row.scrollIntoView({ block: "center", behavior: "smooth" });
  }, [lit]);
  if (!finished) return null;
  return (
    <div className="mb-4 flex items-center gap-3 rounded-card border border-edge bg-card px-4 py-3">
      {badge ?? <span className="grid size-11 shrink-0 place-items-center rounded-full text-white" style={{ background: "var(--acc)" }}>
        <SealCheck size={24} weight="fill" />
      </span>}
      <span className="min-w-0">
        <span className="block font-semibold">Finished</span>
        <span className="block truncate text-sm text-mut">You have done all of {name}</span>
      </span>
    </div>
  );
}
