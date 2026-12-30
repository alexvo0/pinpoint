"use client";

import { useState } from "react";
import type { Draft, Option } from "@/lib/admin-types";
import type { Heading } from "@/lib/own-lists";
import { CategoryTile } from "@/components/icon";
import { button, Line, Name, Small } from "@/components/admin/draft-parts";
import { inputClass } from "@/components/admin/ui";
import { Panel } from "@/components/panel";

type Under = { key: string } | { name: string; theme: string };
type Choose = (u: Under | null) => void;

/** The category a waiting list would make on going live, or null when it stands under one we have. */
export function newCategory(d: Pick<Draft, "new_under" | "new_category" | "under">): { name: string; theme: string | null } | null {
  if (d.new_under) return d.new_under;
  const c = d.new_category;
  // A new kind can come with its own key as the category, which we don't have either.
  return c && (!d.under || d.under === c.key) && !c.shown_under ? { name: c.heading ?? c.name ?? c.key, theme: c.themes?.[0] ?? null } : null;
}

/** What somebody is into: Golf. The categories we have, by theme, and a new one behind an extra tap. */
export function CategoryLine({ draft, headings, themes, pick }: { draft: Draft; headings: Heading[]; themes: Option[]; pick: Choose }) {
  const look = typeof location === "undefined" ? "a" : new URLSearchParams(location.search).get("look") ?? "a";
  const fresh = newCategory(draft), key = fresh ? null : draft.under ?? draft.new_category?.shown_under ?? null;
  const [making, setMaking] = useState(false), [open, setOpen] = useState(false);
  // A category can be in two themes; it is offered once.
  const groups = themes.map((t) => ({ ...t, of: headings.filter((h) => (h.themes.find((x) => themes.some((y) => y.key === x)) ?? null) === t.key) })).filter((g) => g.of.length);
  const theme = fresh?.theme ?? headings.find((h) => h.key === key)?.themes[0] ?? themes[0]?.key ?? "", called = (k: string) => themes.find((t) => t.key === k)?.name ?? "";
  const [shown, setShown] = useState(theme);
  const form = <NewCategory start={fresh ?? { name: "", theme }} themes={themes} save={(u) => { pick(u); setMaking(false); setOpen(false); }} />;
  const now = fresh ? `${fresh.name}, a new one${fresh.theme ? ` in ${called(fresh.theme)}` : ""}` : key ? headings.find((h) => h.key === key)?.name ?? key : null;

  if (look === "b") return (<>
    <Line side={<button type="button" onClick={() => setOpen(true)} className={button.secondary}>Change</button>}><Name>Category</Name><Small>{now ?? "None yet"}</Small></Line>
    {open && <Panel shown onClose={() => { setOpen(false); setMaking(false); }} aria-labelledby="cat-q">
      <div className="p-5 pt-2 desk:pt-5">
        <h2 id="cat-q" className="mb-3 font-display text-[22px] font-semibold tracking-[-0.02em]">Category</h2>
        {making ? form : <><button type="button" onClick={() => setMaking(true)} className={`${button.secondary} mb-3 w-full`}>New category</button>
        {groups.map((g) => <div key={g.key} className="mb-3"><h3 className="mb-1 text-sm font-medium text-mut">{g.name}</h3>
          {g.of.map((h) => <button key={h.key} type="button" aria-pressed={h.key === key} onClick={() => { pick({ key: h.key }); setOpen(false); }} className={`flex min-h-12 w-full items-center gap-3 rounded-tabs px-2 text-left font-medium ${h.key === key ? "bg-segb" : ""}`}><CategoryTile categoryKey={h.key} size={32} />{h.name}</button>)}</div>)}</>}
      </div></Panel>}
  </>);

  if (look === "c") return (
    <Line><Name>Category</Name>
      <div role="group" aria-label="Theme" className="mt-1 flex flex-wrap gap-1">{groups.map((g) => <button key={g.key} type="button" aria-pressed={g.key === shown} onClick={() => setShown(g.key)} className={`min-h-11 rounded-tabs px-3 text-sm font-medium ${g.key === shown ? "bg-segb" : "text-mut"}`}>{g.name}</button>)}</div>
      <div role="group" aria-label="Category" className="mt-2 flex flex-wrap gap-2">
        {fresh?.theme === shown && <span className="inline-flex min-h-11 items-center rounded-tabs border border-[var(--acc)] bg-sel px-3 font-semibold">{fresh.name}, new</span>}
        {groups.find((g) => g.key === shown)?.of.map((h) => <button key={h.key} type="button" aria-pressed={h.key === key} onClick={() => pick({ key: h.key })} className={`min-h-11 rounded-tabs border px-3 ${h.key === key ? "border-[var(--acc)] bg-sel font-semibold" : "border-cl"}`}>{h.name}</button>)}
        <button type="button" onClick={() => setMaking(!making)} className="min-h-11 px-3 text-mut underline underline-offset-2">New category</button></div>
      {making && <div className="mt-2">{form}</div>}
    </Line>
  );

  return (
    <Line side={
      <div className="grid w-full gap-2 desk:max-w-[320px]">
        <select aria-label="Category" value={making ? "new" : fresh ? "now" : key ?? ""} className={inputClass} onChange={(e) => {
          const v = e.target.value;
          setMaking(v === "new");
          if (v !== "new" && v !== "now") pick(v ? { key: v } : null);
        }}>
          {!fresh && !key && <option value="">None yet</option>}
          {fresh && <option value="now">{fresh.name}, a new one</option>}
          {groups.map((g) => <optgroup key={g.key} label={g.name}>{g.of.map((h) => <option key={h.key} value={h.key}>{h.name}</option>)}</optgroup>)}
          <option value="new">A new category</option>
        </select>
        {making && form}
      </div>}>
      <Name>Category</Name>
      {fresh?.theme && !making && <Small>In {called(fresh.theme)}</Small>}
    </Line>
  );
}

function NewCategory({ start, themes, save }: { start: { name: string; theme: string | null }; themes: Option[]; save: (u: Under) => void }) {
  const [name, setName] = useState(start.name), [theme, setTheme] = useState(start.theme ?? themes[0]?.key ?? "");
  return (
    <div className="grid gap-2">
      <input autoFocus value={name} onChange={(e) => setName(e.target.value)} maxLength={60} placeholder="What people are into, such as Golf" aria-label="Name of the new category" className={inputClass} />
      <select aria-label="Theme" value={theme} onChange={(e) => setTheme(e.target.value)} className={inputClass}>{themes.map((t) => <option key={t.key} value={t.key}>In {t.name}</option>)}</select>
      <button type="button" disabled={!name.trim()} onClick={() => save({ name: name.trim(), theme })} className={button.secondary}>Use this category</button>
    </div>
  );
}
