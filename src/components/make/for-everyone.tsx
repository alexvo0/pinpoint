"use client";

import { useState, type ReactNode } from "react";
import { CaretDown } from "@phosphor-icons/react";
import { Choose, Line, OrderOptions, Toggle } from "@/components/make/edit-list";
import { LogDetails, seesText, ThemeChoice, WhoSees } from "@/components/make/parts";
import { upper, type Setup } from "@/components/make/set-up";
import { Sheet } from "@/components/profile/sheet";
import { askWords, type CategoryOption, type Sees } from "@/lib/own-lists";
import { TICK_WORDS } from "@/lib/ways";

type Props = {
  value: Setup; onChange: (change: Partial<Setup>) => void; /** The line is saved on leaving it, where changes save at once. */ onLeave?: () => void;
  category: CategoryOption | undefined; /** The themes where it stands by itself. */ standard: string[]; /** The word of a tick by itself. */ usual: string; themes: { key: string; name: string }[];
};
const card = "overflow-hidden rounded-card border border-edge bg-card";

/** What others see of a list, asked as soon as everyone may see it. None of it has to be filled in (Alex, 2 Jan 2027). */
export function ForEveryone({ value: v, onChange, onLeave, category, standard, usual, themes }: Props) {
  const [open, setOpen] = useState<"theme" | "asks" | null>(null);
  const names = (v.themes?.length ? v.themes : standard).map((k) => themes.find((t) => t.key === k)?.name).filter(Boolean).join(", ");
  return (
    <div>
      <label className="block"><span className="mb-1.5 block px-1 text-sm font-medium text-mut">One line about it</span>
        <textarea rows={1} maxLength={500} value={v.about} onChange={(e) => onChange({ about: e.target.value.replace(/\n/g, " ") })} onBlur={onLeave} placeholder="What makes this list worth a look" className="block w-full resize-none rounded-tabs border border-cl bg-card px-3.5 py-3 text-base [field-sizing:content] placeholder:text-mut" /></label>
      <div className={`mt-3 ${card}`}>
        <Line name="Theme" value={names || "Choose"} onClick={() => setOpen("theme")} />
        <Line name="Details to log" value={upper(askWords(category, v.details).join(", "))} onClick={() => setOpen("asks")} />
      </div>
      <details className={`group mt-3 ${card}`}>
        <summary className="flex min-h-14 cursor-pointer list-none items-center gap-3 px-4 focus-visible:-outline-offset-2 [&::-webkit-details-marker]:hidden"><span className="flex-1 font-medium">Advanced settings</span><CaretDown size={15} className="text-mut group-open:rotate-180" aria-hidden /></summary>
        <div className="border-t border-line">
          <Choose name="Opens sorted by" value={v.order} onChange={(k) => onChange({ order: k, ...(k && { numbers: false }) })}><OrderOptions now={v.order || null} /></Choose>
          <Toggle name="Number them" on={v.numbers} onClick={() => onChange({ numbers: !v.numbers, ...(!v.numbers && { order: "" }) })} />
          <Choose name="A tick means" value={v.word === usual ? "" : v.word ?? ""} onChange={(k) => onChange({ word: k || null })}><option value="">{upper(usual)}</option>{TICK_WORDS.filter((w) => w !== usual).map((w) => <option key={w} value={w}>{upper(w)}</option>)}</Choose>
          <Choose name="Count shows" value={v.total === null ? "" : String(v.total)} onChange={(k) => onChange({ total: k ? k === "true" : null })}><option value="">What fits</option><option value="true">3 of 12</option><option value="false">Only 3</option></Choose>
          <Toggle name="I’m paid for this list" on={!!v.paid} onClick={() => onChange({ paid: !v.paid })} />
        </div>
      </details>
      {open === "theme" && <Sheet title="Theme" onClose={() => setOpen(null)}><div className={`p-4 ${card}`}><ThemeChoice themes={themes} category={{ themes: standard }} own={v.themes?.length ? v.themes : null} onChange={(own) => onChange({ themes: own })} /></div></Sheet>}
      {open === "asks" && <Sheet title="Details to log" onClose={() => setOpen(null)}><div className={`px-4 py-3 ${card}`}><LogDetails category={category} value={v.details} onChange={(details) => onChange({ details })} /></div></Sheet>}
    </div>
  );
}

/** "Who sees it" on a phone once everyone does: the same pop-up, with what others see below the choice. */
export function EveryoneSheet({ sees, onSees, onClose, children }: { sees: Sees; onSees: (to: Sees) => void; onClose: () => void; children: ReactNode }) {
  return (
    <Sheet title="Who sees it" onClose={onClose} foot={(end) => <button type="button" onClick={end} className="btn min-h-12 flex-1">Done</button>}>
      <WhoSees bare value={sees} onChange={onSees} />
      <p className="mb-4 mt-2 px-1 text-sm text-mut">{seesText(sees)[2]}</p>
      {sees === "public" && children}
    </Sheet>
  );
}
