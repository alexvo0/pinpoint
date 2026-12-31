"use client";

import { Fragment, useId, useRef, useState } from "react";
import { digits, leaveTime, NO_TIME, readTime, timeText, typeTime, type Parts, type TimeKind } from "@/lib/times";

const NAMES: Record<TimeKind, [string, string, string]> = { lap: ["min", "sec", "decimals"], finish: ["h", "min", "sec"] };
const WIDTH = { 1: "w-[58px]", 2: "w-[76px]", 3: "w-24" } as const;

/**
 * A lap or finish time in three boxes (Alex, 31 Dec 2026): only numbers, and the cursor goes on by itself. It stands in the pop-up
 * that is open already, never in one of its own ("why pop-up for karting tracks and not for run?").
 */
export function TimeField({ kind, label, value, long = false, start = false, onChange }: { kind: TimeKind; label: string; value: string; /** A lap over a minute, a race of ten hours. */ long?: boolean; start?: boolean; onChange: (v: string) => void }) {
  const [parts, setParts] = useState<Parts>(() => readTime(kind, value) ?? NO_TIME), now = useRef(parts), boxes = useRef<(HTMLInputElement | null)[]>([]), id = useId();
  const size = digits(kind, long || Number(parts[0]) > 9), first = kind === "lap" && !long ? 1 : 0;
  const say = (to: Parts) => {
    now.current = to; setParts(to);
    const text = timeText(kind, to);
    if (text !== null && text !== value) onChange(text);
  };
  const go = (i: number) => { boxes.current[i]?.focus(); boxes.current[i]?.select(); };
  return (
    <div role="group" aria-labelledby={id}>
      <span id={id} className="mb-1.5 block text-sm font-medium text-mut">{label}</span>
      <div className="flex items-start gap-1.5">
        {parts.map((p, i) => (
          <Fragment key={i}>
            {i > 0 && <span aria-hidden className="text-2xl font-semibold leading-[52px]">{kind === "lap" && i === 2 ? "." : ":"}</span>}
            <label className="block text-center text-[13px] text-mut">
              <input ref={(e) => { boxes.current[i] = e; }} value={p} inputMode="numeric" autoComplete="off" enterKeyHint={i < 2 ? "next" : "done"} placeholder={i ? "0".repeat(size[i]) : "0"}
                data-first={i === first || undefined} autoFocus={start && i === first}
                onFocus={(e) => e.target.select()}
                onChange={(e) => { const r = typeTime(kind, now.current, i, e.target.value, size[0] === 2); say(r.parts); if (r.next !== i) go(r.next); }}
                onBlur={() => { const to = leaveTime(kind, now.current, i); if (to !== now.current) say(to); }}
                onKeyDown={(e) => {
                  if (e.key === "Backspace" && !p && i) { e.preventDefault(); go(i - 1); }
                  if (e.key === "Enter") { e.preventDefault(); if (i < 2) go(i + 1); else e.currentTarget.blur(); }
                }}
                className={`${WIDTH[size[i] as 1 | 2 | 3]} mb-1 block h-[52px] rounded-tabs border border-cl bg-card text-center text-2xl font-semibold tabular-nums text-ink outline-none placeholder:text-mut placeholder:opacity-50 focus:border-acc focus:bg-tint`} />
              {NAMES[kind][i]}
            </label>
          </Fragment>
        ))}
      </div>
      {value && !readTime(kind, value) && <p className="mt-1.5 text-sm text-mut">Now: {value}</p>}
    </div>
  );
}
