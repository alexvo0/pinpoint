"use client";

import { useState } from "react";
import { ArrowSquareOut, CaretRight } from "@phosphor-icons/react";
import type { Draft } from "@/lib/admin-types";
import { checkLines, type CheckLine } from "@/lib/content-check";
import { Line, Name, Part } from "@/components/admin/draft-parts";
import { check as box, inputClass, Pill } from "@/components/admin/ui";

export const RULES = "https://claude.ai/artifact/1uT3QxeQDrsQZr2kDw6sy2";
export type Place = { part_of: string | null; bigger: string | null };

/** Where a list belongs: in one of ours, by itself, or in a catalogue that is still to make. */
export function PlacePick({ place, lists, pick }: { place: Place; lists: { id: string; name: string }[]; pick: (p: Place) => void }) {
  const [naming, setNaming] = useState(false), [name, setName] = useState(place.bigger && place.bigger !== "none" ? place.bigger : "");
  const now = naming ? "make" : place.part_of ?? (place.bigger === "none" ? "none" : place.bigger ? "make" : "");
  return (
    <div className="grid w-full gap-2 desk:max-w-[320px]">
      <select aria-label="Part of" value={now} className={inputClass} onChange={(e) => {
        const v = e.target.value;
        setNaming(v === "make");
        if (v !== "make") pick(v === "none" || !v ? { part_of: null, bigger: v || null } : { part_of: v, bigger: null });
        else if (name.trim()) pick({ part_of: null, bigger: name.trim() });
      }}>
        <option value="">Not decided</option>
        <option value="none">Nothing, it stands by itself</option>
        <option value="make">A catalogue we don&rsquo;t have yet</option>
        <optgroup label="Ours">{lists.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}</optgroup>
      </select>
      {now === "make" && (
        <input value={name} onChange={(e) => setName(e.target.value)} maxLength={60} placeholder="Its name, such as Landmarks" aria-label="The catalogue still to make" className={inputClass}
          onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); e.currentTarget.blur(); } }}
          onBlur={() => { const t = name.trim(); if (t && t !== place.bigger) { pick({ part_of: null, bigger: t }); setNaming(false); } }} />
      )}
    </div>
  );
}

/** What a new list was checked on, on top of its page: what to choose and what is open or against a rule (orange). The rest is folded. */
export function ContentCheck({ draft, things, save }: { draft: Draft; things: (n: number) => string; save: (c: Partial<Place> & { famous?: boolean }) => void }) {
  const [all, setAll] = useState(false);
  const c = draft.check ?? {}, lines = checkLines(draft, things), [part, ...rest] = lines, open = lines.filter((l) => l.open), fine = rest.filter((l) => !l.open);
  const row = (l: CheckLine) => (
    <Line key={l.key}>
      <Name>{l.label}</Name>
      <p className="text-sm text-mut [overflow-wrap:anywhere]">
        {l.href ? <a href={l.href} target="_blank" rel="noreferrer" className="underline underline-offset-2 hover:text-ink">{l.text}<ArrowSquareOut size={14} aria-hidden className="ml-1 inline" /></a> : l.text}
        {l.open && <span className="ml-2"><Pill tone="amber">{l.open}</Pill></span>}
      </p>
    </Line>
  );
  return (
    <Part title="The rules" note={open.length ? `${open.length} to look at` : "All fine"}>
      <Line side={<PlacePick place={{ part_of: c.part_of ?? null, bigger: c.bigger ?? null }} lists={draft.could_be_in} pick={save} />}>
        <Name>{part.label}</Name>
        {part.open && <Pill tone="amber">{part.open}</Pill>}
      </Line>
      {c.part_of && (
        <Line><label className="flex min-h-11 items-center gap-2.5 font-medium"><input type="checkbox" className={box} checked={!!c.famous} onChange={(e) => save({ famous: e.target.checked })} />Always show in Explore</label></Line>
      )}
      {rest.filter((l) => l.open).map(row)}
      <Line>
        <button type="button" aria-expanded={all} onClick={() => setAll(!all)} className="flex min-h-11 w-full items-center gap-2 text-left font-medium">
          <CaretRight size={18} aria-hidden className={`shrink-0 text-mut transition-transform ${all ? "rotate-90" : ""}`} />{fine.length} checked and fine
        </button>
      </Line>
      {all && fine.map(row)}
      {(all || !!open.length) && <Line><a href={RULES} target="_blank" rel="noreferrer" className="inline-flex min-h-11 items-center text-sm text-mut underline underline-offset-2 hover:text-ink">Read the rules</a></Line>}
    </Part>
  );
}
