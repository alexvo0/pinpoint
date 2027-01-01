"use client";

import { useEffect } from "react";
import { useSearchParams } from "next/navigation";

/** Coming from a message about a thing on this list: its row lights up. */
export function ListArrival() {
  const lit = useSearchParams().get("lit");
  useEffect(() => {
    if (!lit || !/^\d{1,18}$/.test(lit)) return;
    const row = document.querySelector<HTMLElement>(`li[data-id="${lit}"]`);
    if (!row) return;
    row.classList.add("row-lit");
    row.scrollIntoView({ block: "center", behavior: "smooth" });
  }, [lit]);
  return null;
}
