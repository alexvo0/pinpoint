"use client";

import { GlobeHemisphereWest, LockSimple } from "@phosphor-icons/react";
import type { CategoryOption } from "@/lib/own-lists";
import { inputClass } from "@/components/admin/ui";

/** Only you, or everyone. "Friends" joins here once people can add friends. */
export function WhoSees({ value, onChange, disabled }: { value: boolean; onChange: (isPublic: boolean) => void; disabled?: boolean }) {
  return (
    <fieldset disabled={disabled}>
      <legend className="mb-1.5 text-sm font-medium text-mut">Who sees it</legend>
      <div className="flex gap-1 rounded-tabs bg-segb p-1">
        {([[false, "Only me", LockSimple], [true, "Everyone", GlobeHemisphereWest]] as const).map(([v, label, Icon]) => (
          <label key={label} className={`flex min-h-11 flex-1 cursor-pointer items-center justify-center gap-2 rounded-[11px] text-[15px] font-medium has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-acc ${value === v ? "bg-sel shadow-sm" : "text-mut"}`}>
            <input type="radio" name="who" className="sr-only" checked={value === v} onChange={() => onChange(v)} />
            <Icon size={18} aria-hidden />{label}
          </label>
        ))}
      </div>
    </fieldset>
  );
}

export function CategorySelect({ value, options, onChange }: { value: string; options: CategoryOption[]; onChange: (key: string) => void }) {
  return (
    <select value={value} onChange={(e) => onChange(e.target.value)} className={inputClass} aria-label="Category">
      {options.map((o) => <option key={o.key} value={o.key}>{o.name}</option>)}
    </select>
  );
}
