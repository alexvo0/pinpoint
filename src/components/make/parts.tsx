"use client";

import { useState } from "react";
import { GlobeHemisphereWest, LockSimple, PencilSimple } from "@phosphor-icons/react";
import { EXTRA_DETAILS, type CategoryOption } from "@/lib/own-lists";
import { check, inputClass } from "@/components/admin/ui";
import { CategoryTile } from "@/components/icon";
import { LookPicks } from "@/components/look-picks";
import { Sheet } from "@/components/profile/sheet";
import { listLook, type ListLook } from "@/lib/categories";

/** The icon of a list as a button: tap it to pick another icon or colour. */
export function LookButton({ category, look, size = 48, onChange }: { category: string; look: ListLook; size?: number; onChange: (look: ListLook) => void }) {
  const [open, setOpen] = useState(false);
  const now = listLook(category, look);
  return (
    <>
      <button type="button" aria-label="Pick an icon and a colour" onClick={() => setOpen(true)} className="relative shrink-0 rounded-tile">
        <CategoryTile categoryKey={category} look={look} size={size} />
        <span aria-hidden className="absolute -bottom-1.5 -right-1.5 inline-flex size-[22px] items-center justify-center rounded-full border border-cl bg-card text-mut"><PencilSimple size={13} weight="bold" /></span>
      </button>
      {open && (
        <Sheet title="Icon and colour" onClose={() => setOpen(false)}>
          <div className="grid gap-4 px-1"><LookPicks icon={now.icon} hue={now.hue} onChange={(l) => onChange({ icon: now.icon, hue: now.hue, ...l })} /></div>
        </Sheet>
      )}
    </>
  );
}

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

/** What people fill in when they log something on the list: what the category asks anyway, and what the maker adds. */
export function LogDetails({ category, value, onChange }: { category: CategoryOption | undefined; value: string[]; onChange: (keys: string[]) => void }) {
  const asks = category?.asks.length ? category.asks : [{ key: "date", label: "When" }];
  const extra = EXTRA_DETAILS.filter((d) => !asks.some((a) => a.key === d.key));
  return (
    <fieldset>
      <legend className="mb-1.5 text-sm font-medium text-mut">What you fill in when you log one</legend>
      <p className="text-[15px]">{asks.map((a) => a.label).join(", ")}</p>
      {extra.length > 0 && (
        <div className="flex flex-wrap gap-x-5">
          {extra.map((d) => (
            <label key={d.key} className="flex min-h-11 items-center gap-2.5">
              <input type="checkbox" className={check} checked={value.includes(d.key)}
                onChange={(e) => onChange(e.target.checked ? [...value, d.key] : value.filter((x) => x !== d.key))} />{d.label}
            </label>
          ))}
        </div>
      )}
    </fieldset>
  );
}
