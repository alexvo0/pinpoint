"use client";

import Link from "next/link";
import { useOptimistic, useRef, useState, useTransition, type ReactNode } from "react";
import { ArrowsMerge, BookOpen, CalendarBlank, CaretRight, Check, CheckSquare, LinkSimple, DotsSixVertical, ListNumbers, MinusCircle, Palette, PencilSimple, SlidersHorizontal, Trophy, X } from "@phosphor-icons/react";
import { moveOnOwnList, removeFromOwnList, saveOwnList, settleSuggestion } from "@/app/own-list-actions";
import { category } from "@/lib/categories";
import { askWords, canHaveAddress, kindLook, kindOf, KINDS, listPhoto, seesOf, type CategoryOption, type Heading, type ListCare, type ListSuggestion, type OwnList, type OwnResult, type OwnRow, type Person, type Unplaced, type Visual } from "@/lib/own-lists";
import { TOTAL_UP_TO } from "@/lib/total";
import { AddAddresses } from "@/components/make/add-addresses";
import { AddressSheet } from "@/components/make/address-sheet";
import { AddTo } from "@/components/make/add-panel";
import { LookAfter } from "@/components/make/look-after";
import { EditThing } from "@/components/make/edit-thing";
import { Advanced, CategorySelect, Choice, LookButton, LookSheet, ThemeChoice, TickWord, TotalChoice, UnderSelect, WhatIsIt } from "@/components/make/parts";
import { MergeSheet } from "@/components/make/merge-sheet";
import { RemoveList } from "@/components/make/remove-list";
import { ORDERS, SetUp, upper, type Setup } from "@/components/make/set-up";
import { ThingSheet } from "@/components/make/thing-sheet";
import { VisualLines, VisualShort } from "@/components/make/visual";
import { VisitPanel } from "@/components/make/visit-panel";
import { WhichOne } from "@/components/make/which-one";
import { DRAG_MAX, shiftOf, useDrag } from "@/components/make/drag";
import { CategoryTile } from "@/components/icon";
import { Flag } from "@/components/flag";
import { Sheet } from "@/components/profile/sheet";
import { Switch } from "@/components/switch";
import { showToast } from "@/components/toast";

/** Runs a change, says what happened, and keeps the message when it did not work. */
export function useChange() {
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const run = <T,>(change: () => Promise<OwnResult<T>>, title: string | null, then?: (data: T) => void, first?: () => void) => start(async () => {
    setError(null);
    first?.();
    const r = await change().catch(() => ({ ok: false as const, error: "No connection. Try again." }));
    if (!r.ok) return setError(r.error);
    if (title) showToast({ title });
    then?.(r.data);
  });
  return { error, pending, run };
}
const n = (v: number) => v.toLocaleString("en");
export const Wrong = ({ text }: { text: string | null }) => (text ? <p role="alert" className="text-sm font-medium text-bad">{text}</p> : null);

export const TABS = [["things", "Things"], ["settings", "Settings"], ["people", "People"]] as const;
export type Tab = (typeof TABS)[number][0];

/** The page while you edit: a violet ground, so nobody takes it for the list itself (Alex, 26 Dec 2026). The name is a field in the title. */
export function EditFrame({ list, tab, children }: { list: OwnList; tab: Tab; children: ReactNode }) {
  const maker = list.role === "maker";
  const { error, pending, run } = useChange();
  const [look, setLook] = useOptimistic({ icon: list.icon, hue: list.hue });
  const [name, setName] = useState(list.name), saved = useRef(list.name);
  const rename = () => {
    const next = name.trim(), before = saved.current;
    if (!next) return setName(before);
    if (next === before) return;
    saved.current = next;
    run(async () => { const r = await saveOwnList(list.id, { name: next }); if (!r.ok) saved.current = before; return r; }, "Saved");
  };
  return (
    <div className="relative isolate pb-24">
      <div aria-hidden className="fixed inset-0 -z-10 bg-[color-mix(in_srgb,var(--tint)_70%,var(--bg))]" />
      <p className="mb-2 flex items-center gap-1.5 text-sm font-semibold text-tk"><PencilSimple size={16} weight="fill" aria-hidden />Editing{!maker && ` the list of ${list.by}`}</p>
      <div className="mb-4 flex items-center gap-3.5">
        {!maker ? <><CategoryTile categoryKey={list.category} look={list} size={44} /><h1 className="min-w-0 flex-1 font-display text-[25px] font-semibold leading-[1.15] tracking-[-0.03em] [overflow-wrap:anywhere]">{list.name}</h1></> : <><LookButton category={list.category} look={look} size={44} onChange={(l) => run(() => saveOwnList(list.id, l), null, undefined, () => setLook(l))} />
        <h1 className="min-w-0 flex-1"><textarea rows={1} aria-label="Name of your list" value={name} maxLength={120} disabled={pending} onChange={(e) => setName(e.target.value.replace(/\n/g, " "))} onBlur={rename}
          onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); e.currentTarget.blur(); } }}
          className="block w-full resize-none rounded-none border-b-2 border-dashed border-ring bg-transparent pb-1 font-display text-[25px] font-semibold leading-[1.15] tracking-[-0.03em] outline-none [field-sizing:content] focus-visible:border-acc focus-visible:outline-none" /></h1></>}
      </div>
      <Wrong text={error} />
      {list.taken_down && <p className="mb-3 text-sm text-mut">Reported by somebody. Only you see it now.</p>}
      {maker && <nav aria-label="What you change" className="flex gap-0.5 rounded-tile bg-segb p-0.5">
        {TABS.map(([k, label]) => <Link key={k} replace scroll={false} href={`/make/${list.id}${k === "things" ? "" : `?tab=${k}`}`} aria-current={tab === k ? "page" : undefined}
          className={`relative flex min-h-10 flex-1 items-center justify-center rounded-[10px] px-2.5 text-sm font-medium after:absolute after:-inset-y-1 after:inset-x-0 ${tab === k ? "bg-sel shadow-sm" : "text-mut"}`}>{label}{k === "people" && list.ideas > 0 && <span className="ml-1.5 grid h-5 min-w-5 place-items-center rounded-full bg-tint px-1.5 text-xs font-semibold tabular-nums text-tk">{n(list.ideas)}<span className="sr-only"> to answer</span></span>}</Link>)}
      </nav>}
      {children}
      <div className="pointer-events-none fixed inset-x-4 bottom-[max(16px,env(safe-area-inset-bottom))] z-30 mx-auto max-w-[608px]"><Link href={`/l/${list.slug}`} className="btn pointer-events-auto flex min-h-13 items-center justify-center gap-2 rounded-full! shadow-xl"><Check size={19} weight="bold" aria-hidden />Done editing</Link></div>
    </div>
  );
}

const card = "overflow-hidden rounded-card border border-edge bg-card";
const lineClass = "flex min-h-14 w-full items-center gap-3 border-b border-line px-4 text-left last:border-b-0 hover:bg-bg focus-visible:-outline-offset-2 disabled:opacity-50";
export const Line = ({ icon, name, value, onClick }: { icon: ReactNode; name: string; value: string; onClick: () => void }) => (
  <button type="button" onClick={onClick} className={lineClass}><span aria-hidden className="text-mut">{icon}</span><span className="shrink-0 font-medium">{name}</span><span className="min-w-0 flex-1 truncate text-right text-[15px] text-mut">{value}</span><CaretRight size={15} className="shrink-0 text-mut" aria-hidden /></button>
);
export const Toggle = ({ icon, name, on, onClick }: { icon: ReactNode; name: string; on: boolean; onClick: () => void }) => (
  <button type="button" role="switch" aria-checked={on} onClick={onClick} className={lineClass}><span aria-hidden className="text-mut">{icon}</span><span className="flex-1 font-medium">{name}</span><Switch on={on} /></button>
);

/** Everything about the list itself. Each change saves at once. */
export function EditSettings({ list, people, options, headings, themes, address, visual }: { visual: Visual | null; list: OwnList; address: { start: string; address: string } | null; /** Who helps with it. */ people: Person[]; options: CategoryOption[]; headings: Heading[]; themes: { key: string; name: string }[] }) {
  const { error, run } = useChange();
  const [v, set] = useOptimistic(list, (old: OwnList, change: Partial<OwnList>) => ({ ...old, ...change }));
  const [open, setOpen] = useState<"about" | "look" | "asks" | "address" | null>(null), [about, setAbout] = useState(list.description ?? "");
  const [step, setStep] = useState(0), [merging, setMerging] = useState(false);
  type Fields = Parameters<typeof saveOwnList>[1];
  const save = (fields: Fields, look: Partial<OwnList>) => run(() => saveOwnList(list.id, fields), null, undefined, () => set(look));
  const option = options.find((o) => o.key === v.category), stands = headings.find((h) => h.key === v.under), standard = (stands ?? option)?.themes ?? [];
  const numbers = v.numbers && v.ranked, total = v.show_total ?? v.things <= TOTAL_UP_TO;
  const number = (on: boolean) => save({ numbers: on }, { numbers: on, ranked: on || v.ranked });
  // What it is of sets the category where that is one, else only the theme. Things on it keep their own category.
  const pickKind = (key: string) => {
    const k = KINDS.find((x) => x.key === key)!, was = KINDS.some((x) => x.category === v.category);
    const next = options.find((o) => o.key === k.category)?.key ?? (was ? "other" : v.category), own = next === "other" ? k.themes ?? null : null;
    save({ category: next, themes: own }, { category: next, themes: own });
  };
  const saveAbout = () => { if (about.trim() !== (list.description ?? "")) save({ description: about }, { description: about.trim() || null }); };
  const setup: Setup = { look: v, about, details: v.details ?? [], numbers, order: v.default_order && v.default_order !== "rank" ? v.default_order : "", total: v.show_total, sees: seesOf(v) };
  const change = (c: Partial<Setup>) => {
    if (c.about !== undefined) setAbout(c.about);
    const f: Fields = {}, l: Partial<OwnList> = {};
    if (c.look) { Object.assign(f, c.look); Object.assign(l, c.look); }
    if (c.details) f.details = l.details = c.details;
    if (c.numbers !== undefined && c.numbers !== numbers) { f.numbers = l.numbers = c.numbers; l.ranked = c.numbers || v.ranked; }
    if (c.order !== undefined) f.default_order = l.default_order = c.order || null;
    if (c.total !== undefined) f.show_total = l.show_total = c.total;
    if (c.sees) { f.visibility = c.sees; l.public = c.sees === "public"; l.friends = c.sees === "friends"; }
    if (Object.keys(f).length) save(f, l);
    // Never put in an order before: it gets the one it stands in now.
    if (c.order === "" && !v.ranked && list.rows.length > 1) run(() => moveOnOwnList(list.id, list.rows[0].id, 1), null, undefined, () => set({ ranked: true }));
  };
  if (step) return <div className="fixed inset-0 z-40 overflow-y-auto bg-bg px-4 pt-4"><SetUp value={setup} onChange={change} category={option} categoryKey={v.category} step={step} onStep={(s) => { saveAbout(); setStep(s); }} onClose={() => { saveAbout(); setStep(0); }} onDone={() => { saveAbout(); setStep(0); }} done="Done" canOpen={v.things > 0 && !v.taken_down} /><div className="mt-2 pb-4"><Wrong text={error} /></div></div>;
  return (
    <div className="mt-4 grid gap-3">
      <div className={card}>
        <Line icon={<BookOpen size={20} />} name="One line about it" value={v.description || "Add"} onClick={() => setOpen("about")} />
        {address && <Line icon={<LinkSimple size={20} />} name="Address" value={address.address} onClick={() => setOpen("address")} />}
        <Line icon={<Palette size={20} />} name="Icon and colour" value="" onClick={() => setOpen("look")} />
      </div>
      <div className={card}>
        {v.things > 1 && <Toggle icon={<ListNumbers size={20} />} name="Number them" on={numbers} onClick={() => number(!numbers)} />}
        <Toggle icon={<Trophy size={20} />} name="Show the total" on={total} onClick={() => save({ show_total: !total }, { show_total: !total })} />
        <Line icon={<CalendarBlank size={20} />} name="Details to log" value={upper(askWords(option, v.details ?? []).join(", "))} onClick={() => setOpen("asks")} />
        <div className="flex min-h-14 items-center gap-3 px-4"><CheckSquare size={20} className="shrink-0 text-mut" aria-hidden /><div className="flex-1 [&_span]:text-base [&_span]:text-ink"><TickWord category={v.category} value={v.tick_word ?? ""} onChange={(k) => save({ tick_word: k || null }, { tick_word: k || null })} /></div></div>
      </div>
      <Advanced>
        {visual && <VisualLines list={list} visual={visual} onLine={() => setOpen("about")} />}
        <Choice name="Opens sorted by" value={v.default_order ?? ""} onChange={(k) => save({ default_order: k || null }, { default_order: k || null })}>
          <option value="">Your own order</option>{ORDERS.slice(1).map(([k, l]) => <option key={k} value={k}>{l}</option>)}
          {v.default_order && !ORDERS.some(([k]) => k === v.default_order) && <option value={v.default_order}>{v.default_order === "oldest" ? "Oldest first" : "What fits the list"}</option>}
        </Choice>
        <TotalChoice value={v.show_total} onChange={(k) => save({ show_total: k }, { show_total: k })} />
        <ThemeChoice themes={themes} category={stands ?? option} own={v.themes && (v.themes.length ? v.themes : standard)} onChange={(own) => save({ themes: own }, { themes: own })} />
        <CategorySelect value={v.category} options={options} onChange={(k) => save({ category: k }, { category: k })} />
        <UnderSelect value={v.under} kind={option} headings={headings} onChange={(k) => save({ under: k }, { under: k })} />
      </Advanced>
      {v.things > 0 && !v.taken_down && <div className={card}><Line icon={<ArrowsMerge size={20} />} name="Merge with another list" value="" onClick={() => setMerging(true)} /></div>}
      {merging && <MergeSheet id={list.id} name={list.name} onClose={() => setMerging(false)} />}
      <Wrong text={error} />
      <button type="button" onClick={() => setStep(1)} className="mx-auto flex min-h-11 items-center gap-1.5 px-3 font-medium text-tk"><SlidersHorizontal size={18} aria-hidden />Set up step by step</button>
      <RemoveList list={list} people={people} />
      {open === "about" && <Sheet title="One line about it" onClose={() => { setOpen(null); saveAbout(); }}><textarea autoFocus rows={3} maxLength={500} value={about} onChange={(e) => setAbout(e.target.value)} aria-label="One line about it" placeholder="What makes this list worth a look" className="w-full rounded-tile border border-cl bg-card px-3 py-2.5 text-base placeholder:text-mut" /></Sheet>}
      {open === "address" && address && <AddressSheet listId={list.id} start={address.start} now={address.address} onClose={() => setOpen(null)} />}
      {open === "look" && <LookSheet category={v.category} look={v} onChange={(l) => save(l, l)} onClose={() => setOpen(null)} />}
      {open === "asks" && <Sheet title="Details to log" sub="When you, or anybody who follows it, tick one" onClose={() => setOpen(null)}><WhatIsIt open kind={kindOf(v.category, v.themes ?? standard)} onKind={pickKind} category={option} details={v.details ?? []} onDetails={(details) => save({ details }, { details })} /></Sheet>}
    </div>
  );
}

export function EditThings({ list, unplaced, look, visual, filtered, tools }: { unplaced: Unplaced | null; visual: Visual | null; list: OwnList; look: ListCare; filtered: boolean; tools: ReactNode }) {
  const { error, pending, run } = useChange();
  const [filling, setFilling] = useState<OwnRow | null>(null), [open, setOpen] = useState<string | null>(null), [naming, setNaming] = useState<OwnRow | null>(null);
  const name = useRef<HTMLDialogElement>(null);
  const [rows, setRows] = useOptimistic(list.rows);
  const maker = list.role === "maker";
  // Dragging works while the whole list is on screen; a longer one with numbers keeps them to type in.
  const drags = !filtered && list.things <= DRAG_MAX && list.things > 1, types = !filtered && !drags && list.ranked && list.numbers;
  const move = (r: OwnRow, to: number) => run(() => moveOnOwnList(list.id, r.id, to), null, undefined, () => {
    const rest = rows.filter((x) => x.id !== r.id);
    if (drags) setRows([...rest.slice(0, to - 1), r, ...rest.slice(to - 1)].map((x, i) => ({ ...x, rank: i + 1 })));
  });
  const { drag, grab } = useDrag((from, to) => move(rows[from], to + 1));
  const off = (r: OwnRow) => run(() => removeFromOwnList(list.id, r.id), `${r.name} is off this list`, undefined, () => setRows(rows.filter((x) => x.id !== r.id)));
  const shown = open && rows.find((r) => r.id === open);
  return (
    <section aria-label="On this list">
      <div className="mb-2 mt-4 flex min-h-10 items-center gap-2">
        <h2 className="min-w-0 flex-1 heading">{n(list.things)} on {maker ? "your" : "this"} list</h2>
        <LookAfter listId={list.id} look={look} />
        <AddTo list={{ id: list.id, name: list.name, category: list.category, on: list.rows.map((r) => r.id), empty: maker && !list.things }} className="bg-card text-tk" />
      </div>
      {maker && list.rows.length > 0 && !list.rows.some((r) => r.note || r.photos.length) && <p className="-mt-2 mb-3 text-sm text-acc">Tap a line to add a note or photo</p>}
      <Wrong text={error} />
      {visual && <VisualShort list={list} visual={visual} />}
      {!filtered && !!unplaced?.things.length && (unplaced.placed > 0 || canHaveAddress(list.name, list.category)) && <AddAddresses key={unplaced.things.map((t) => t.id).join()} list={list} things={unplaced.things} />}
      {tools}
      <ul className={list.rows.length ? "rounded-card border border-edge bg-card [&>li:first-child]:rounded-t-card [&>li:last-child]:rounded-b-card" : ""}>
        {rows.map((r, i) => (
          <Row key={r.id} r={r} at={i + 1} list={list} pending={pending} open={() => setOpen(r.id)} numbered={list.ranked && list.numbers && !filtered} move={drags || types ? (to) => move(r, to) : undefined}
            handle={drags ? (e) => grab(e, i) : undefined} shift={shiftOf(drag, i)} held={drag?.from === i} off={() => off(r)} />
        ))}
        {!list.rows.length && <li className="px-4 py-8 text-center text-sm text-mut">{filtered ? "Nothing on this list with that name" : "Still empty. Add the first things."}</li>}
      </ul>
      {shown && <ThingSheet key={shown.id} r={shown} list={list} onClose={() => setOpen(null)} onLog={() => setFilling(shown)} onName={() => { setNaming(shown); name.current?.showModal(); }} onOff={() => off(shown)} />}
      {filling && <VisitPanel key={filling.id} name={filling.name} type={filling.type} entityId={filling.id} details={list.details ?? []} onClose={() => setFilling(null)} />}
      <EditThing ref={name} mine id={naming?.id ?? ""} name={naming?.name ?? ""} open={!!naming} onClose={() => setNaming(null)} />
    </section>
  );
}

function Row({ r, at, list, pending, numbered, open, move, off, handle, shift, held }: {
  r: OwnRow; at: number; list: OwnList; pending: boolean; numbered: boolean; open: () => void; move?: (to: number) => void; off: () => void;
  handle?: (e: React.PointerEvent<HTMLElement>) => void; shift: number; held: boolean;
}) {
  const maker = list.role === "maker", what = r.by ? `Added by ${r.by}` : r.kind ? r.kind[0].toUpperCase() + r.kind.slice(1) : r.type === list.category ? null : category(r.type).label;
  const inside = (
    <>
      {r.photos[0]
        // eslint-disable-next-line @next/next/no-img-element
        ? <img src={listPhoto(r.photos[0].path, true)} alt="" className="size-11 shrink-0 rounded-tick object-cover" />
        : <CategoryTile categoryKey={r.type} look={kindLook(r.type, r.kind)} size={44} />}
      <span className="min-w-0 flex-1">
        <span className="line-clamp-2 font-medium leading-snug [overflow-wrap:anywhere]">{r.name}</span>
        {r.note ? <span className="block truncate text-sm text-mut">{r.note}</span>
          : !r.which && (what || r.countries?.[0]) && <span className="flex items-center gap-1.5 text-sm text-mut">{r.countries?.[0] && <Flag code={r.countries[0]} size={16} />}<span className="truncate">{what}</span></span>}
      </span>
      {/* The row opens tips and photos; the pencil says so once per row instead of a sentence. */}
      <PencilSimple size={18} className="shrink-0 text-mut" aria-hidden />
    </>
  );
  const middle = `flex min-h-16 min-w-0 flex-1 gap-2.5 py-2.5 text-left ${r.which && maker ? "items-start" : "items-center"}`;
  return (
    <li style={shift || held ? { transform: `translateY(${shift}px)` } : undefined} className={`flex items-center border-b border-line bg-card last:border-b-0 ${held ? "relative z-10 rounded-tabs shadow-xl" : ""} ${r.off ? "" : "pl-3"}`}>
      {r.off && <button type="button" disabled={pending} aria-label={`Take ${r.name} off this list`} onClick={off} className="grid h-16 w-12 shrink-0 place-items-center"><MinusCircle size={24} weight="fill" className="text-bad" aria-hidden /></button>}
      {numbered && !(move && !handle) && <span className="mr-2.5 min-w-4 text-right text-sm tabular-nums text-mut">{r.rank ?? at}</span>}
      {move && !handle && (
        <input key={r.rank ?? "none"} type="number" inputMode="numeric" min={1} max={list.things} defaultValue={r.rank ?? ""} aria-label={`Place of ${r.name}`} disabled={pending}
          onBlur={(e) => { const to = Number(e.target.value); if (Number.isInteger(to) && to >= 1 && to !== r.rank) move(Math.min(to, list.things)); else e.target.value = String(r.rank ?? ""); }}
          onKeyDown={(e) => { if (e.key === "Enter") e.currentTarget.blur(); }}
          className="mr-2.5 min-h-11 w-14 shrink-0 rounded-tile border border-cl bg-card px-2 text-center text-base tabular-nums" />
      )}
      <div className="min-w-0 flex-1">
        <button type="button" onClick={open} aria-label={`${maker ? "Note, photos and more" : "Note"} for ${r.name}`} className={`w-full ${middle}`}>{inside}</button>
        {r.which && maker && <div className={`ml-[54px] ${r.note ? "" : "-mt-5"}`}><WhichOne listId={list.id} id={r.id} name={r.name} /></div>}
      </div>
      {handle && move && (
        <button type="button" disabled={pending} onPointerDown={handle} aria-label={`Move ${r.name}, number ${at}. Use the arrow keys`}
          onKeyDown={(e) => {
            const to = at + (e.key === "ArrowUp" ? -1 : e.key === "ArrowDown" ? 1 : 0);
            if (to === at || to < 1 || to > list.things) return;
            e.preventDefault(); move(to);
          }}
          className="grid h-16 w-12 shrink-0 cursor-grab touch-none select-none place-items-center text-mut"><DotsSixVertical size={22} weight="bold" aria-hidden /></button>
      )}
    </li>
  );
}

const SAYS: Record<ListSuggestion["kind"], string> = { missing: "Missing", not_here: "Doesn\u2019t belong", text: "The name or text", category: "The category", other: "Something else" };

/** What people suggested for this list. The maker says what happened with it; changing the list is up to them. */
export function Suggestions({ items }: { items: ListSuggestion[] }) {
  const { error, pending, run } = useChange();
  if (!items.length) return null;
  const icon = "inline-flex size-11 shrink-0 items-center justify-center rounded-tile hover:bg-segb disabled:opacity-50";
  return (
    <section aria-labelledby="suggested">
      <h2 id="suggested" className="mb-2 heading">Suggested by others</h2>
      <ul className="overflow-hidden rounded-card border border-edge bg-card">
        {items.map((s) => (
          <li key={s.id} className="flex min-h-14 items-center gap-1 border-b border-line py-2 pl-4 pr-1 last:border-b-0">
            <span className="min-w-0 flex-1 [overflow-wrap:anywhere]"><span className="block text-sm text-mut">{SAYS[s.kind]}</span><span className="font-medium">{s.value}</span>{s.note && <span className="block text-sm text-mut">{s.note}</span>}</span>
            <button type="button" disabled={pending} aria-label={`Used: ${s.value}`} className={`${icon} text-tk`} onClick={() => run(() => settleSuggestion(s.id, true), "Thanks sent")}><Check size={19} weight="bold" aria-hidden /></button>
            <button type="button" disabled={pending} aria-label={`Not used: ${s.value}`} className={`${icon} text-mut`} onClick={() => run(() => settleSuggestion(s.id, false), "Put away")}><X size={18} aria-hidden /></button>
          </li>
        ))}
      </ul>
      <Wrong text={error} />
    </section>
  );
}
