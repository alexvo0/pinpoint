"use client";

import { useState } from "react";
import { CaretDown, X } from "@phosphor-icons/react";
import { DatePick, sameWhen, today, type When } from "@/components/date-pick";
import { logDate } from "@/lib/log-lines";

const NONE: When = { year: null, month: null, day: null };
const chip = (on: boolean) => `inline-flex min-h-11 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full border px-4 text-[15px] font-medium ${on ? "border-ink bg-ink text-bg" : "border-edge bg-pill text-ink"}`;

/** The date in the form of a log, asked as right after a tick: Today, or a calendar. A tap on the chosen one takes it off. */
export function DateField({ value, onChange }: { value: When; onChange: (w: When) => void }) {
  const [picking, setPicking] = useState(false);
  const now = today(), when = value.year ? value : null, isToday = sameWhen(when, now);
  return (
    <div className="flex gap-2">
      <button type="button" aria-pressed={isToday} className={chip(isToday)} onClick={() => onChange(isToday ? NONE : now)}>Today</button>
      <button type="button" aria-haspopup="dialog" className={chip(!!when && !isToday)} onClick={() => setPicking(true)}>
        {when && !isToday ? logDate(when) : "Other date"}<CaretDown size={12} weight="bold" aria-hidden />
      </button>
      {when && <button type="button" aria-label="Take the date off" onClick={() => onChange(NONE)} className="ml-auto inline-flex size-11 shrink-0 items-center justify-center text-mut"><X size={16} aria-hidden /></button>}
      {picking && <DatePick from={when} onPick={onChange} onClose={() => setPicking(false)} />}
    </div>
  );
}
