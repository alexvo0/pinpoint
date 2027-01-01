"use client";

import { CaretDown, X } from "@phosphor-icons/react";

/** A filter as a pill: the list of answers is that of the phone or browser itself, each with how many it leaves. */
export function FilterPick({ label, value, items, pick, total }: { label: string; value: string; items: { key: string; name: string; n?: number }[]; pick: (v: string) => void; /** For something always chosen, such as an order: no way to clear it. */ total?: boolean }) {
  const on = items.find((i) => i.key === value), lit = !!on && !total;
  return (
    <span className={`relative inline-flex min-h-11 shrink-0 items-center rounded-tabs border text-[15px] font-medium ${lit ? "border-transparent bg-ink text-bg" : "border-cl bg-card text-ink"}`}>
      <span aria-hidden className={`pl-3.5 ${lit ? "pr-9" : "pr-8"}`}>{on ? on.name : label}</span>
      <select aria-label={label} value={value} onChange={(e) => pick(e.target.value)} className="absolute inset-0 size-full cursor-pointer appearance-none rounded-tabs bg-transparent text-base text-transparent [&>*]:text-black">
        {!total && <option value="">{label}: all</option>}
        {items.map((i) => <option key={i.key} value={i.key}>{i.name}{i.n === undefined ? "" : ` (${i.n})`}</option>)}
      </select>
      {lit ? <button type="button" aria-label={`${label}: all`} onClick={() => pick("")} className="absolute inset-y-0 right-0 inline-flex w-9 items-center justify-center"><X size={15} weight="bold" aria-hidden /></button>
        : <CaretDown size={14} aria-hidden className="pointer-events-none absolute right-3 text-mut" />}
    </span>
  );
}
