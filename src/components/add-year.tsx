"use client";

import { useState, useTransition } from "react";
import { usePathname } from "next/navigation";
import { CalendarPlus } from "@phosphor-icons/react";
import { setLogYear } from "@/app/actions";
import { showToast } from "@/components/toast";

/** On a log with no date, in a row of the diary: asks only for the year. The menu lies over the chip, so one tap opens it. */
export function YearChip({ logId, name }: { logId: string; name: string }) {
  const [year, setYear] = useState(0);
  const [, start] = useTransition();
  const path = usePathname();
  const now = new Date().getFullYear();
  return (
    <span className={`relative mr-3 inline-flex min-h-11 shrink-0 items-center gap-1.5 rounded-full px-3.5 text-sm font-semibold focus-within:outline focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-acc ${year ? "bg-[var(--b2)] text-white" : "bg-tint text-tk"}`}>
      {year ? year : <><CalendarPlus size={17} aria-hidden />Year</>}
      <select aria-label={`Year of ${name}`} value={year || ""} disabled={year > 0} className="absolute inset-0 size-full cursor-pointer text-base opacity-0"
        onChange={(e) => {
          const y = Number(e.target.value);
          if (!y) return;
          setYear(y);
          start(async () => {
            const r = await setLogYear(logId, y, path).catch(() => ({ ok: false }));
            if (r?.ok) showToast({ title: `${name} is now in ${y}` });
            else { setYear(0); showToast({ title: "The year didn't save", line: "Please try again" }); }
          });
        }}>
        <option value="">Year</option>
        {Array.from({ length: now - 1929 }, (_, i) => now - i).map((y) => <option key={y} value={y}>{y}</option>)}
      </select>
    </span>
  );
}
