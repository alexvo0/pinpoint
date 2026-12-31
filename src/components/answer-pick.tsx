"use client";

import { useId, useState } from "react";
import { CaretDown, Check, X } from "@phosphor-icons/react";

const OTHER = "Something else";
/** From here on there is a field to search in: the makes of cars. */
const LONG = 25;

/** A detail with set answers: one of these, or "Something else" in their own words, which the back-end looks at first. Picking the same one again empties it. */
export function AnswerPick({ label, answers, value, onChange, late, start = false }: {
  label: string; answers: string[]; value: string; onChange: (v: string) => void; /** Every answer is saved at once: own words only go when they are done typing. */ late?: boolean; start?: boolean;
}) {
  const [open, setOpen] = useState(start), [other, setOther] = useState(false), [q, setQ] = useState(""), [own, setOwn] = useState(""), id = useId();
  const above = <span className="mb-1.5 block text-sm font-medium text-mut">{label}</span>;
  if (other) {
    return (
      <div>{above}
        <div className="flex items-center gap-1">
          <input autoFocus aria-label={label} maxLength={100} value={own} onChange={(e) => { setOwn(e.target.value); if (!late) onChange(e.target.value); }}
            onBlur={() => { if (late && own.trim() !== value) onChange(own.trim()); }} onKeyDown={(e) => { if (late && e.key === "Enter") e.currentTarget.blur(); }} className="min-h-11 w-full rounded-tabs border border-cl bg-card px-3 text-base" />
          <button type="button" aria-label="Back to the choices" onClick={() => { setOther(false); setOpen(true); onChange(""); }} className="grid size-11 shrink-0 place-items-center text-mut"><X size={16} aria-hidden /></button>
        </div>
      </div>
    );
  }
  const words = q.trim().toLowerCase(), shown = answers.filter((a) => a.toLowerCase().includes(words)), row = "flex min-h-11 w-full items-center px-3 text-left text-base";
  return (
    <div>{above}
      <div className={`overflow-hidden rounded-tabs border bg-card ${open ? "border-acc" : "border-cl"}`}>
        <button type="button" aria-label={value ? `${label}: ${value}` : label} aria-expanded={open} aria-controls={id} onClick={() => setOpen(!open)} className={`${row} gap-2`}>
          <span className={`min-w-0 flex-1 truncate ${value ? "" : "text-mut"}`}>{value || "Pick one"}</span><CaretDown size={14} weight="bold" className={`shrink-0 text-mut ${open ? "rotate-180" : ""}`} aria-hidden />
        </button>
        {open && (
          <div id={id} className="border-t border-line">
            {answers.length > LONG && <input value={q} onChange={(e) => setQ(e.target.value)} aria-label={`Search ${label.toLowerCase()}`} placeholder="Search" className="min-h-11 w-full border-b border-line bg-transparent px-3 text-base outline-none placeholder:text-mut" />}
            <ul className="max-h-60 overflow-y-auto overscroll-contain">
              {[...shown, OTHER].map((a) => (
                <li key={a} className="border-b border-line last:border-b-0">
                  <button type="button" aria-pressed={a === value} className={`${row} ${a === OTHER ? "text-mut" : ""}`} onClick={() => {
                    setOpen(false); setQ("");
                    if (a === OTHER) { setOther(true); setOwn(q.trim()); if (!late) onChange(q.trim()); } else onChange(a === value ? "" : a);
                  }}><span className="flex-1">{a}</span>{a === value && <Check size={17} weight="bold" className="text-acc" aria-hidden />}</button>
                </li>
              ))}
            </ul>
          </div>
        )}
      </div>
    </div>
  );
}
