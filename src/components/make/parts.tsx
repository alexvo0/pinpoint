"use client";

import { useId, useState, type ReactNode } from "react";
import { CaretDown, GlobeHemisphereWest, LockSimple, PencilSimple, PencilSimpleLine, UsersThree } from "@phosphor-icons/react";
import { askWords, EXTRA_DETAILS, KINDS, type CategoryOption, type Heading, type Sees } from "@/lib/own-lists";
import { check } from "@/components/admin/ui";
import { CategoryTile } from "@/components/icon";
import { LookPicks } from "@/components/look-picks";
import { Sheet } from "@/components/profile/sheet";
import { countWord, listLook, type ListLook } from "@/lib/categories";
import { TICK_WORDS } from "@/lib/ways";
import { TOTAL_UP_TO } from "@/lib/total";

export function LookSheet({ category, look, onChange, onClose }: { category: string; look: ListLook; onChange: (look: ListLook) => void; onClose: () => void }) {
  const now = listLook(category, look);
  return (
    <Sheet title="Icon and colour" onClose={onClose}>
      <div className="grid gap-4 px-1"><LookPicks icon={now.icon} hue={now.hue} onChange={(l) => onChange({ icon: now.icon, hue: now.hue, ...l })} /></div>
    </Sheet>
  );
}

/** The icon of a list as a button: tap it to pick another icon or colour. */
export function LookButton({ category, look, size = 48, onChange }: { category: string; look: ListLook; size?: number; onChange: (look: ListLook) => void }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" aria-label="Pick an icon and a colour" onClick={() => setOpen(true)} className="relative shrink-0 rounded-tile">
        <CategoryTile categoryKey={category} look={look} size={size} />
        <span aria-hidden className="absolute -bottom-1.5 -right-1.5 inline-flex size-[22px] items-center justify-center rounded-full border border-cl bg-card text-mut"><PencilSimple size={13} weight="bold" /></span>
      </button>
      {open && <LookSheet category={category} look={look} onChange={onChange} onClose={() => setOpen(false)} />}
    </>
  );
}

const label = "text-sm font-medium text-mut";

/** Who can see a list, with what that means. Friends see it on your profile (Alex, 26 Dec 2026). */
export const SEES: [Sees, string, string, typeof LockSimple][] = [["private", "Only me", "You can still send somebody a link", LockSimple], ["friends", "Friends", "They find it on your profile", UsersThree], ["public", "Everyone", "It shows in Explore and in search", GlobeHemisphereWest]];
export const seesText = (v: Sees) => SEES.find(([k]) => k === v)!;

export function WhoSees({ value, onChange, disabled, bare = false }: { bare?: boolean; value: Sees; onChange: (to: Sees) => void; disabled?: boolean }) {
  return (
    <div role="radiogroup" aria-label="Who sees it">
      {!bare && <h2 className="mb-1 heading">Who sees it</h2>}
      <div className="flex gap-0.5 rounded-tile bg-segb p-0.5">
        {SEES.map(([v, name, , Icon]) => (
          <label key={v} className={`relative flex min-h-10 flex-1 cursor-pointer items-center justify-center gap-1.5 whitespace-nowrap rounded-[10px] px-2 text-sm font-medium after:absolute after:-inset-y-1 after:inset-x-0 has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-acc ${value === v ? "bg-sel shadow-sm" : "text-mut"}`}>
            <input type="radio" name={bare ? "who-beside" : "who"} className="sr-only" disabled={disabled} checked={value === v} onChange={() => onChange(v)} />
            <Icon size={16} aria-hidden className={bare ? "hidden wider:block" : ""} />{name}
          </label>
        ))}
      </div>
    </div>
  );
}

/** A choice on one line: what it is on the left, the menu on the right. */
export function Choice({ name, value, onChange, children }: { name: string; value: string; onChange: (value: string) => void; children: ReactNode }) {
  return (
    <label className="flex items-center justify-between gap-3">
      <span className={`shrink-0 ${label}`}>{name}</span>
      <select value={value} onChange={(e) => onChange(e.target.value)} className="min-h-10 min-w-0 max-w-[60%] rounded-tile border border-cl bg-card px-2.5 text-base text-ink">{children}</select>
    </label>
  );
}

/** Whether counts of the list show a total. Empty is what fits: up to a hundred things, while something is open. */
export function TotalChoice({ value, onChange }: { value: boolean | null; onChange: (value: boolean | null) => void }) {
  return (
    <div>
      <Choice name="Count shows" value={value === null ? "" : String(value)} onChange={(v) => onChange(v ? v === "true" : null)}>
        <option value="">What fits the list</option><option value="true">3 of 12</option><option value="false">Only 3</option>
      </Choice>
      <p className="mt-1 text-[13px] text-mut">{value === null ? `A total up to ${TOTAL_UP_TO} things, while something is still open.` : value ? "For something to finish, such as a bucket list." : "For a collection that keeps growing."}</p>
    </div>
  );
}

export function CategorySelect({ value, options, onChange }: { value: string; options: CategoryOption[]; onChange: (key: string) => void }) {
  return (
    <div>
      <Choice name="What is on it" value={value} onChange={onChange}>{options.map((o) => <option key={o.key} value={o.key}>{o.name}</option>)}</Choice>
      <p className="mt-1 text-[13px] text-mut">Follows from the list, and decides what we ask when you log one.</p>
    </div>
  );
}

/** Which category a list stands under. It follows from what is on it, unless that says nothing (stadiums) or the maker knows better. */
export function UnderSelect({ value, kind, headings, onChange }: { value: string | null; kind: CategoryOption | undefined; headings: Heading[]; onChange: (key: string | null) => void }) {
  const usual = headings.find((h) => h.key === (kind?.under ?? kind?.key));
  return (
    <Choice name="Category" value={value ?? ""} onChange={(k) => onChange(k || null)}>
      <option value="">{usual ? `${usual.name}, from what is on it` : "None"}</option>
      {headings.filter((h) => h.key !== usual?.key).map((h) => <option key={h.key} value={h.key}>{h.name}</option>)}
    </Choice>
  );
}

const pill = (on: boolean) => `relative flex min-h-9 cursor-pointer items-center rounded-full px-3.5 after:absolute after:-inset-1 text-sm font-medium has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-acc ${on ? "bg-ink text-bg" : "border border-cl bg-card"}`;

/** Only when neither the name nor what is on it says what it is a list of. */
export function KindPills({ kind, onKind }: { kind: string | null; onKind: (key: string) => void }) {
  const id = useId();
  return (
    <fieldset>
      <legend className={`mb-1.5 ${label}`}>What is it a list of?</legend>
      <div className="flex flex-wrap gap-2">
        {KINDS.map((k) => (
          <label key={k.key} className={pill(kind === k.key)}>
            <input type="radio" name={id} className="sr-only" checked={kind === k.key} onChange={() => onKind(k.key)} />{k.label}
          </label>
        ))}
      </div>
    </fieldset>
  );
}

/** What the list is of, and what that asks when you log one. The rest follows: its category, its theme. */
export function WhatIsIt({ kind, onKind, category, details, onDetails, open: always = false }: { /** What is asked is unfolded, and stays so. */ open?: boolean;
  kind: string | null; onKind: (key: string) => void; category: CategoryOption | undefined; details: string[]; onDetails: (keys: string[]) => void;
}) {
  const [open, setOpen] = useState(false);
  return (
    <div className="grid gap-2">
      <KindPills kind={kind} onKind={onKind} />
      {always ? <div className="mt-2 rounded-card border border-edge bg-card px-4 py-3"><LogDetails category={category} value={details} onChange={onDetails} /></div> : <div className="rounded-tabs bg-tint text-tk">
        <button type="button" aria-expanded={open} onClick={() => setOpen(!open)} className="flex min-h-11 w-full items-center gap-2.5 px-3.5 py-1.5 text-left text-sm">
          <PencilSimpleLine size={17} className="shrink-0" aria-hidden />
          <span className="min-w-0 flex-1">Asks <b className="font-semibold">{askWords(category, details).join(", ")}</b></span>
          <span className="font-semibold">{open ? "Done" : "Change"}</span>
        </button>
        {open && <div className="mx-0.5 mb-0.5 rounded-tabs bg-card px-3 py-2.5 text-ink"><LogDetails category={category} value={details} onChange={onDetails} /></div>}
      </div>}
    </div>
  );
}

/** Where people find the list in Explore. `own` null: the themes of its category, until the maker picks. */
export function ThemeChoice({ themes, category, own, onChange }: {
  themes: { key: string; name: string }[]; category: { themes: string[] } | undefined; own: string[] | null; onChange: (own: string[] | null) => void;
}) {
  const standard = category?.themes ?? [], on = own ?? standard;
  const set = (next: string[]) => onChange(!next.length || (next.length === standard.length && next.every((k) => standard.includes(k))) ? null : next);
  return (
    <fieldset>
      <legend className={`mb-1.5 ${label}`}>Theme</legend>
      <div className="flex flex-wrap gap-2">
        {themes.map((t) => (
          <label key={t.key} className={`relative flex min-h-8 cursor-pointer items-center rounded-full px-3 after:absolute after:-inset-1 text-sm font-medium has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-acc ${on.includes(t.key) ? "bg-ink text-bg" : "border border-cl bg-card"}`}>
            <input type="checkbox" className="sr-only" checked={on.includes(t.key)} onChange={(e) => set(e.target.checked ? [...on, t.key] : on.filter((k) => k !== t.key))} />{t.name}
          </label>
        ))}
      </div>
    </fieldset>
  );
}

/** The word beside the count of the list. Left alone it is the one of its category: "visited" for a place. */
export function TickWord({ category, value, onChange }: { category: string; value: string; onChange: (word: string) => void }) {
  const usual = countWord(category), upper = (w: string) => w[0].toUpperCase() + w.slice(1);
  return (
    <Choice name="A tick means" value={value === usual ? "" : value} onChange={onChange}>
      <option value="">{upper(usual)}</option>
      {TICK_WORDS.filter((w) => w !== usual).map((w) => <option key={w} value={w}>{upper(w)}</option>)}
    </Choice>
  );
}

/** What most people never need, folded away. */
export function Advanced({ children }: { children: ReactNode }) {
  return (
    <details className="group rounded-tabs border border-edge bg-card">
      <summary className="flex min-h-10 cursor-pointer list-none items-center justify-between px-3 text-[15px] font-medium [&::-webkit-details-marker]:hidden">Advanced settings<CaretDown size={15} className="text-mut transition-transform group-open:rotate-180" aria-hidden /></summary>
      <div className="grid gap-3 border-t border-line p-3">{children}</div>
    </details>
  );
}

/** What people fill in when they log something on the list: what the category asks anyway, and what the maker adds. */
export function LogDetails({ category, value, onChange }: { category: CategoryOption | undefined; value: string[]; onChange: (keys: string[]) => void }) {
  const asks = category?.asks.length ? category.asks : [{ key: "date", label: "When", first: true }];
  const extra = EXTRA_DETAILS.filter((d) => !asks.some((a) => a.key === d.key));
  return (
    <fieldset>
      <legend className={`mb-0.5 ${label}`}>What you fill in when you log one</legend>
      <p className="text-[15px]">{asks.map((a) => a.label).join(", ")}</p>
      {extra.length > 0 && (
        <div className="flex flex-wrap gap-x-5">
          {extra.map((d) => (
            <label key={d.key} className="flex min-h-11 items-center gap-2 text-[15px]">
              <input type="checkbox" className={check} checked={value.includes(d.key)}
                onChange={(e) => onChange(e.target.checked ? [...value, d.key] : value.filter((x) => x !== d.key))} />{d.label}
            </label>
          ))}
        </div>
      )}
    </fieldset>
  );
}
