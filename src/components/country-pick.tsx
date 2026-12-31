"use client";

import { X } from "@phosphor-icons/react";

/** One or more countries: a select to add one, and a chip for each. `value` holds ISO codes. */
export function CountryPick({ label, quiet, countries, value, onChange }: {
  label: string; /** What it is stands above it already. */ quiet?: boolean; countries: { key: string; name: string }[]; value: string[]; onChange: (codes: string[]) => void;
}) {
  const name = (k: string) => countries.find((c) => c.key === k)?.name ?? k;
  return (
    <div>
      <label className="block"><span className={quiet ? "sr-only" : "mb-1.5 block text-sm font-medium text-mut"}>{label}</span>
        <select value="" onChange={(e) => onChange([...new Set([...value, e.target.value])])} className="min-h-11 w-full rounded-tabs border border-cl bg-card px-3 text-base text-ink">
          <option value="" disabled>Add a country</option>
          {countries.filter((c) => !value.includes(c.key)).map((c) => <option key={c.key} value={c.key}>{c.name}</option>)}
        </select></label>
      {value.length > 0 && (
        <div className="mt-2 flex flex-wrap gap-2">
          {value.map((k) => (
            <span key={k} className="inline-flex min-h-11 items-center gap-1 rounded-tile bg-segb pl-3 text-[15px]">
              {name(k)}
              <button type="button" aria-label={`Take ${name(k)} off`} className="inline-flex size-11 items-center justify-center" onClick={() => onChange(value.filter((x) => x !== k))}><X size={15} /></button>
            </span>
          ))}
        </div>
      )}
    </div>
  );
}
