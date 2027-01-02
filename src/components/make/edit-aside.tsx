"use client";

import Link from "next/link";
import { useState, type ReactNode } from "react";
import { CaretDown, CaretRight } from "@phosphor-icons/react";
import { AddressSheet } from "@/components/make/address-sheet";
import { AsksSheet, Line, lineClass, OrderOptions, Suggestions, Toggle, useSettings, Wrong } from "@/components/make/edit-list";
import { MergeSheet } from "@/components/make/merge-sheet";
import { LookSheet, SEES, ThemeChoice } from "@/components/make/parts";
import { Changes, Helpers, IdeasOfOthers, Seen } from "@/components/make/people";
import { RemoveList } from "@/components/make/remove-list";
import { upper } from "@/components/make/set-up";
import { VisualLines } from "@/components/make/visual";
import { countWord } from "@/lib/categories";
import { askWords, seesOf, type CategoryOption, type Heading, type ListChange, type ListIdea, type ListLinks, type ListSuggestion, type OwnList, type Visual } from "@/lib/own-lists";
import type { Friend } from "@/lib/profile";
import { TICK_WORDS } from "@/lib/ways";

/** One group of settings. Folded it says in a few words how it stands. */
function Group({ name, now, open = false, children }: { name: string; now?: string | null; open?: boolean; children: ReactNode }) {
  return (
    <details open={open} className="group overflow-hidden rounded-[18px] bg-[var(--c0)]">
      <summary className="flex min-h-13 cursor-pointer list-none items-center gap-3 px-4 focus-visible:-outline-offset-2 [&::-webkit-details-marker]:hidden">
        <h2 className="font-semibold">{name}</h2><span className="min-w-0 flex-1 truncate text-right text-sm text-mut group-open:invisible">{now}</span>
        <CaretDown size={15} className="shrink-0 text-mut group-open:rotate-180" aria-hidden />
      </summary>
      <div className="border-t border-line">{children}</div>
    </details>
  );
}
/** A choice that stands in a line, as quiet as the others. */
const Choose = ({ name, value, onChange, children }: { name: string; value: string; onChange: (v: string) => void; children: ReactNode }) => (
  <label className={`${lineClass} relative`}><span className="shrink-0 font-medium">{name}</span>
    <select value={value} onChange={(e) => onChange(e.target.value)} className="ml-auto min-h-11 min-w-0 cursor-pointer appearance-none truncate bg-transparent pr-6 text-right text-[15px] text-mut [field-sizing:content]">{children}</select>
    <CaretDown size={14} className="pointer-events-none absolute right-4 text-mut" aria-hidden /></label>
);

/** What others did stands on white here, like the settings. */
const WAITS = "[--card:var(--c0)] [&_h2]:text-base [&_h2]:tracking-normal [&_ul]:rounded-[18px]";

/** On a computer: everything that is set on the list, beside it (Alex, 2 Jan 2027). Ideas of others stand on top, because those wait for an answer. */
export function EditAside({ list, options, headings, themes, address, visual, suggested, links, ideas, changes, friends }: {
  list: OwnList; options: CategoryOption[]; headings: Heading[]; themes: { key: string; name: string }[]; address: { start: string; address: string } | null; visual: Visual | null;
  suggested: ListSuggestion[]; links: ListLinks | null; ideas: ListIdea[]; changes: ListChange[]; friends: Friend[];
}) {
  const s = useSettings(list, options, headings), { v, save, error, option, stands, standard, numbers, number } = s;
  const [open, setOpen] = useState<"look" | "asks" | "address" | "merge" | null>(null);
  const people = links?.people ?? [], usual = countWord(v.category), at = headings.find((h) => h.key === (option?.under ?? option?.key));
  const shown = (v.themes?.length ? v.themes : standard).map((k) => themes.find((t) => t.key === k)?.name).filter(Boolean).join(", ");
  const help = people.length === 1 ? `${people[0].name} helps` : people.length ? `${people.length} help` : "Only you";
  return (
    <div className="space-y-3">
      <div className={`space-y-3 empty:hidden ${WAITS}`}><IdeasOfOthers items={ideas} /><Suggestions items={suggested} /></div>
      <Group name="Look" open>
        {visual && <VisualLines only="look" list={list} visual={visual} onLine={() => document.getElementById("about-line")?.focus()} />}
        <Line name="Icon and colour" value="" onClick={() => setOpen("look")} />
        {v.things > 1 && <Toggle name="Numbers" on={numbers} onClick={() => number(!numbers)} />}
        <Choose name="Opens sorted by" value={v.default_order ?? ""} onChange={(k) => save({ default_order: k || null }, { default_order: k || null })}><OrderOptions now={v.default_order} /></Choose>
      </Group>
      <Group name="Ticking" now={upper(askWords(option, v.details ?? []).join(", "))} open>
        <Line name="Details to log" value={upper(askWords(option, v.details ?? []).join(", "))} onClick={() => setOpen("asks")} />
        <Choose name="A tick means" value={v.tick_word === usual ? "" : v.tick_word ?? ""} onChange={(k) => save({ tick_word: k || null }, { tick_word: k || null })}>
          <option value="">{upper(usual)}</option>{TICK_WORDS.filter((w) => w !== usual).map((w) => <option key={w} value={w}>{upper(w)}</option>)}
        </Choose>
        <Choose name="Count shows" value={v.show_total === null ? "" : String(v.show_total)} onChange={(k) => { const to = k ? k === "true" : null; save({ show_total: to }, { show_total: to }); }}>
          <option value="">What fits</option><option value="true">3 of 12</option><option value="false">Only 3</option>
        </Choose>
      </Group>
      <Group name="Who sees it" now={SEES.find(([k]) => k === seesOf(v))?.[1]} open>
        {!v.taken_down && <div className="border-b border-line px-4 pb-3 pt-3"><Seen bare list={list} /></div>}
        {address && <Line name="Address" value={address.address} onClick={() => setOpen("address")} />}
        {v.public && <Link href={`/make/${list.id}/followers`} className={lineClass}><span className="font-medium">How it’s doing</span><span className="min-w-0 flex-1 truncate text-right text-[15px] text-mut">{v.followers.toLocaleString("en")} {v.followers === 1 ? "follower" : "followers"}</span><CaretRight size={15} className="shrink-0 text-mut" aria-hidden /></Link>}
        {visual && <VisualLines only="paid" list={list} visual={visual} onLine={() => {}} />}
      </Group>
      {links && !v.taken_down && <Group name="Together" now={help}><Helpers bare list={list} links={links} friends={friends} /></Group>}
      <Group name="More" now={shown}>
        <div className="border-b border-line px-4 py-3"><ThemeChoice themes={themes} category={stands ?? option} own={v.themes && (v.themes.length ? v.themes : standard)} onChange={(own) => save({ themes: own }, { themes: own })} /></div>
        <Choose name="What is on it" value={v.category} onChange={(k) => save({ category: k }, { category: k })}>{options.map((o) => <option key={o.key} value={o.key}>{o.name}</option>)}</Choose>
        <Choose name="Category" value={v.under ?? ""} onChange={(k) => save({ under: k || null }, { under: k || null })}>
          <option value="">{at ? at.name : "None"}</option>{headings.filter((h) => h.key !== at?.key).map((h) => <option key={h.key} value={h.key}>{h.name}</option>)}
        </Choose>
        {v.things > 0 && !v.taken_down && <Line name="Merge with another list" value="" onClick={() => setOpen("merge")} />}
        <div className="py-1"><RemoveList list={list} people={people} /></div>
      </Group>
      <div className={`empty:hidden ${WAITS}`}><Changes items={changes} /></div>
      <Wrong text={error} />
      {open === "address" && address && <AddressSheet listId={list.id} start={address.start} now={address.address} onClose={() => setOpen(null)} />}
      {open === "look" && <LookSheet category={v.category} look={v} onChange={(l) => save(l, l)} onClose={() => setOpen(null)} />}
      {open === "asks" && <AsksSheet s={s} onClose={() => setOpen(null)} />}
      {open === "merge" && <MergeSheet id={list.id} name={list.name} onClose={() => setOpen(null)} />}
    </div>
  );
}
