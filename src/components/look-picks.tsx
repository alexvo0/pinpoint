"use client";

import { HUES, hueVars, ICON_NAMES, type Hue, type IconName } from "@/lib/categories";
import { CategoryIcon } from "@/components/icon";

const cell = "inline-flex size-11 items-center justify-center rounded-tile border";

/** An icon and a colour from our own set, for a category or a list. */
export function LookPicks({ icon, hue, onChange }: { icon: string; hue: string; onChange: (look: { icon: IconName } | { hue: Hue }) => void }) {
  const colour = hueVars(HUES.find((h) => h === hue) ?? "any");
  return (
    <>
      <fieldset><legend className="mb-1.5 text-sm font-medium text-mut">Icon</legend>
        <div className="flex flex-wrap gap-1.5">
          {ICON_NAMES.map((i) => (
            <button key={i} type="button" aria-label={i.replace(/([a-z])([A-Z])/g, "$1 $2")} aria-pressed={icon === i} onClick={() => onChange({ icon: i })}
              className={`${cell} ${icon === i ? "border-ink" : "border-transparent"}`}
              style={icon === i ? { background: colour.tint, color: colour.deep } : undefined}><CategoryIcon name={i} /></button>
          ))}
        </div></fieldset>
      <fieldset><legend className="mb-1.5 text-sm font-medium text-mut">Colour</legend>
        <div className="flex flex-wrap gap-1.5">
          {HUES.map((h, i) => (
            <button key={h} type="button" aria-label={`Colour ${i + 1}`} aria-pressed={hue === h} onClick={() => onChange({ hue: h })}
              className={`${cell} ${hue === h ? "border-ink" : "border-transparent"}`}>
              <span className="size-7 rounded-lg" style={{ background: hueVars(h).mid }} />
            </button>
          ))}
        </div></fieldset>
    </>
  );
}
