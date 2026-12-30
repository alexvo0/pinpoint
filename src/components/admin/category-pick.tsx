"use client";

import { useState } from "react";
import type { Draft, NewUnder, Option } from "@/lib/admin-types";
import type { Heading } from "@/lib/own-lists";
import { listLook } from "@/lib/categories";
import { CategoryTile } from "@/components/icon";
import { LookPicks } from "@/components/look-picks";
import { button, Line, Name, Small } from "@/components/admin/draft-parts";
import { inputClass } from "@/components/admin/ui";
import { Panel } from "@/components/panel";

type Fresh = { name: string; theme: string | null; icon: string | null; hue: string | null };

/** The category a waiting list would make on going live, or null when it stands under one we have. */
export function newCategory(d: Pick<Draft, "new_under" | "new_category" | "under">): Fresh | null {
  if (d.new_under) return d.new_under;
  const c = d.new_category;
  // A new kind can come with its own key as the category, which we don't have either.
  return c && (!d.under || d.under === c.key) && !c.shown_under ? { name: c.heading ?? c.name ?? c.key, theme: c.themes?.[0] ?? null, icon: c.icon ?? null, hue: c.hue ?? null } : null;
}

const row = (on: boolean) => `flex min-h-12 w-full items-center gap-3 rounded-tabs px-2 text-left font-medium ${on ? "bg-segb" : ""}`;

/** What somebody is into: Golf. The categories we have, by theme, and a new one behind an extra tap. */
export function CategoryLine({ draft, headings, themes, pick }: { draft: Draft; headings: Heading[]; themes: Option[]; pick: (under: { key: string } | NewUnder) => void }) {
  const [open, setOpen] = useState(false), [making, setMaking] = useState<Fresh | null>(null);
  const fresh = newCategory(draft), key = fresh ? null : draft.under ?? draft.new_category?.shown_under ?? null;
  // A category can be in two themes; it is offered once.
  const groups = themes.map((t) => ({ ...t, of: headings.filter((h) => h.themes.find((x) => themes.some((y) => y.key === x)) === t.key) })).filter((g) => g.of.length);
  const inTheme = fresh?.theme ? themes.find((t) => t.key === fresh.theme)?.name : null;
  const done = () => { setOpen(false); setMaking(null); };
  // A new one starts with the look of what people tick.
  const kind = listLook(draft.category, { icon: draft.new_category?.icon ?? null, hue: draft.new_category?.hue ?? null });
  const empty: Fresh = { name: "", theme: fresh?.theme ?? headings.find((h) => h.key === key)?.themes[0] ?? null, icon: kind.icon, hue: kind.hue };
  return (<>
    <Line side={<button type="button" onClick={() => setOpen(true)} aria-label="Change the category" className={button.secondary}>Change</button>}>
      <Name>Category</Name>
      <Small>{fresh ? `${fresh.name}, a new one${inTheme ? ` in ${inTheme}` : ""}` : key ? headings.find((h) => h.key === key)?.name ?? key : "None yet"}</Small>
    </Line>
    {open && <Panel shown onClose={done} aria-labelledby="category-title">
      <div className="p-5 pt-2 desk:pt-5">
        <h2 id="category-title" className="mb-3 font-display text-[22px] font-semibold tracking-[-0.02em]">{making ? "New category" : "Category"}</h2>
        {making ? <NewCategory start={making} themes={themes} save={(u) => { pick(u); done(); }} /> : (<>
          <button type="button" onClick={() => setMaking(empty)} className={`${button.secondary} mb-3 w-full`}>New category</button>
          {fresh && <button type="button" onClick={() => setMaking(fresh)} className={`${row(true)} mb-3`}><CategoryTile categoryKey={null} look={fresh} size={32} />{fresh.name}, a new one</button>}
          {groups.map((g) => (
            <div key={g.key} className="mb-3"><h3 className="mb-1 text-sm font-medium text-mut">{g.name}</h3>
              {g.of.map((h) => <button key={h.key} type="button" aria-pressed={h.key === key} onClick={() => { pick({ key: h.key }); done(); }} className={row(h.key === key)}><CategoryTile categoryKey={h.key} size={32} />{h.name}</button>)}</div>
          ))}
        </>)}
      </div>
    </Panel>}
  </>);
}

function NewCategory({ start, themes, save }: { start: Fresh; themes: Option[]; save: (u: NewUnder) => void }) {
  const first = listLook(null, start);
  const [v, setV] = useState({ name: start.name, theme: start.theme ?? themes[0]?.key ?? "", icon: first.icon as string, hue: first.hue as string });
  return (
    <div className="grid gap-4">
      <div className="flex items-center gap-3"><CategoryTile categoryKey={null} look={v} size={44} />
        <input autoFocus value={v.name} onChange={(e) => setV({ ...v, name: e.target.value })} maxLength={60} placeholder="Such as Golf" aria-label="Name of the new category" className={inputClass} /></div>
      <select aria-label="Theme" value={v.theme} onChange={(e) => setV({ ...v, theme: e.target.value })} className={inputClass}>{themes.map((t) => <option key={t.key} value={t.key}>In {t.name}</option>)}</select>
      <LookPicks icon={v.icon} hue={v.hue} onChange={(l) => setV({ ...v, ...l })} />
      <div className="sticky bottom-0 -mx-5 -mb-5 border-t border-cl bg-bg px-5 py-3">
        <button type="button" disabled={!v.name.trim()} onClick={() => save({ ...v, name: v.name.trim() })} className={`${button.primary} w-full`}>Use this category</button></div>
    </div>
  );
}
