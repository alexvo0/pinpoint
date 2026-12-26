"use client";

import { useEffect, useRef, useState } from "react";
import { CaretDown, CaretLeft, CaretRight, CaretUp, X } from "@phosphor-icons/react";

/** A day, a month or only a year. All empty: no date. */
export type When = { year: number | null; month: number | null; day: number | null };
const MON = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const LONG = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const WEEK = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];
const FIRST_YEAR = 1900;
const ROUND = "inline-flex size-11 shrink-0 items-center justify-center rounded-full text-mut disabled:opacity-30";

export function today(): When { const d = new Date(); return { year: d.getFullYear(), month: d.getMonth() + 1, day: d.getDate() }; }
export const sameWhen = (a: When | null, b: When | null) => !!a && !!b && a.year === b.year && a.month === b.month && a.day === b.day;

/**
 * "Other date" while logging (Alex, 26 Dec 2026): a calendar in a small pop-up. A tap on a day is the answer. The month on top
 * opens the years, for long ago, and there is always "Only May 2019" and "Only 2019".
 */
export function DatePick({ from, onPick, onClose }: { from: When | null; onPick: (w: When) => void; onClose: () => void }) {
  const box = useRef<HTMLDialogElement>(null);
  useEffect(() => { box.current?.showModal(); }, []);
  return (
    // Its closing is its own: the panel below listens for `close` too, and React lets that event travel up.
    <dialog ref={box} aria-label="When was it?" className="panel date-pick" onClose={(e) => { e.stopPropagation(); onClose(); }} onCancel={(e) => e.stopPropagation()}
      onClick={(e) => { e.stopPropagation(); if (e.target === box.current) box.current.close(); }}>
      <div className="p-4">
        <div className="mb-1 flex items-center">
          <h2 className="flex-1 pl-1.5 text-sm font-medium text-mut">When was it?</h2>
          <button type="button" aria-label="Close" onClick={() => box.current?.close()} className={`${ROUND} -mr-2`}><X size={18} aria-hidden /></button>
        </div>
        <Calendar from={from} onPick={(w) => { onPick(w); box.current?.close(); }} />
      </div>
    </dialog>
  );
}

function Calendar({ from, onPick }: { from: When | null; onPick: (w: When) => void }) {
  const now = today(), Y = now.year!, M = now.month!, D = now.day!;
  const [y, setY] = useState(from?.year ?? Y), [m, setM] = useState(from?.year ? from.month ?? 1 : M), [years, setYears] = useState(!!from?.year && !from.month);
  const strip = useRef<HTMLDivElement>(null);
  useEffect(() => { strip.current?.querySelector("[aria-pressed=true]")?.scrollIntoView({ inline: "center", block: "nearest" }); }, [years]);
  const empty = (new Date(y, m - 1, 1).getDay() + 6) % 7, days = new Date(y, m, 0).getDate();
  const late = (d: number) => y > Y || (y === Y && (m > M || (m === M && d > D)));
  const step = (n: number) => { const t = new Date(y, m - 1 + n, 1); setY(t.getFullYear()); setM(t.getMonth() + 1); };
  const only = "mt-3 min-h-11 w-full rounded-tabs border border-cl text-[15px] font-medium";
  return (
    <>
      <div className="flex items-center">
        <button type="button" aria-expanded={years} aria-label={years ? `Back to the days of ${LONG[m - 1]} ${y}` : `${LONG[m - 1]} ${y}, pick another month or year`} onClick={() => setYears(!years)}
          className="inline-flex min-h-11 flex-1 items-center gap-1.5 pl-1.5 text-[17px] font-semibold">
          {years ? y : `${LONG[m - 1]} ${y}`}{years ? <CaretUp size={14} weight="bold" aria-hidden /> : <CaretDown size={14} weight="bold" aria-hidden />}
        </button>
        {!years && (
          <>
            <button type="button" aria-label="Month before" disabled={y === FIRST_YEAR && m === 1} onClick={() => step(-1)} className={ROUND}><CaretLeft size={18} weight="bold" aria-hidden /></button>
            <button type="button" aria-label="Month after" disabled={y === Y && m >= M} onClick={() => step(1)} className={ROUND}><CaretRight size={18} weight="bold" aria-hidden /></button>
          </>
        )}
      </div>
      {years ? (
        <>
          <div ref={strip} role="group" aria-label="Year" className="-mx-4 flex gap-2 overflow-x-auto px-4 py-1 [scrollbar-width:none]">
            {Array.from({ length: Y - FIRST_YEAR + 1 }, (_, i) => Y - i).map((n) => (
              <button key={n} type="button" aria-pressed={n === y} onClick={() => setY(n)}
                className={`min-h-11 shrink-0 rounded-full border px-4 text-[15px] font-medium tabular-nums ${n === y ? "border-ink bg-ink text-bg" : "border-cl"}`}>{n}</button>
            ))}
          </div>
          <div role="group" aria-label="Month" className="mt-2 grid grid-cols-4 gap-2">
            {MON.map((n, i) => (
              <button key={n} type="button" aria-label={`${LONG[i]} ${y}`} disabled={y === Y && i + 1 > M} onClick={() => { setM(i + 1); setYears(false); }}
                className="min-h-11 rounded-tabs border border-cl text-[15px] font-medium disabled:opacity-30">{n}</button>
            ))}
          </div>
          <button type="button" onClick={() => onPick({ year: y, month: null, day: null })} className={only}>Only {y}</button>
        </>
      ) : (
        <>
          <div aria-hidden className="grid grid-cols-7 text-center text-xs text-mut">{WEEK.map((d) => <span key={d} className="py-1">{d[0]}</span>)}</div>
          <div className="grid grid-cols-7">
            {Array.from({ length: days }, (_, i) => i + 1).map((d) => {
              const on = sameWhen(from, { year: y, month: m, day: d }), isToday = d === D && m === M && y === Y;
              return (
                <button key={d} type="button" disabled={late(d)} aria-pressed={on} aria-label={`${WEEK[(empty + d - 1) % 7]} ${d} ${LONG[m - 1]}${isToday ? ", today" : ""}`}
                  style={d === 1 ? { gridColumnStart: empty + 1 } : undefined} onClick={() => onPick({ year: y, month: m, day: d })}
                  className="group/day grid h-11 place-items-center text-[15px] tabular-nums disabled:opacity-30">
                  <span className={`grid size-10 place-items-center rounded-full ${on ? "bg-acc font-semibold text-bg" : isToday ? "font-semibold text-acc" : "group-enabled/day:group-hover/day:bg-segb"}`}>{d}</span>
                </button>
              );
            })}
          </div>
          <button type="button" onClick={() => onPick({ year: y, month: m, day: null })} className={only}>Only {LONG[m - 1]} {y}</button>
        </>
      )}
    </>
  );
}
