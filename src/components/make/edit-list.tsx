"use client";

import Link from "next/link";
import { useOptimistic, useRef, useState, useTransition, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { BookOpen, CalendarBlank, Cards, CaretLeft, CaretRight, Check, CheckSquare, DotsSixVertical, ListNumbers, MinusCircle, Palette, PencilSimple, SlidersHorizontal, Trophy, UsersThree, X } from "@phosphor-icons/react";
import { askCheck, moveOnOwnList, removeFromOwnList, removeOwnList, saveOwnList, settleSuggestion } from "@/app/own-list-actions";
import { category } from "@/lib/categories";
import { askWords, kindLook, kindOf, KINDS, listPhoto, type CategoryOption, type Heading, type ListLinks, type ListSuggestion, type OwnList, type OwnResult, type OwnRow } from "@/lib/own-lists";
import { APP_NAME } from "@/lib/site";
import { TOTAL_UP_TO } from "@/lib/total";
import { AddTo } from "@/components/make/add-panel";
import { EditThing } from "@/components/make/edit-thing";
import { Advanced, CategorySelect, Choice, LookButton, LookSheet, ThemeChoice, TickWord, TotalChoice, UnderSelect, WhatIsIt, WhoSees } from "@/components/make/parts";
import { ORDERS, SetUp, upper, type Setup } from "@/components/make/set-up";
import { ShareBox } from "@/components/make/share-box";
import { ThingSheet } from "@/components/make/thing-sheet";
import { VisitPanel } from "@/components/make/visit-panel";
import { WhichOne } from "@/components/make/which-one";
import { DRAG_MAX, shiftOf, useDrag } from "@/components/make/drag";
import { secondary } from "@/components/admin/ui";
import { CategoryTile } from "@/components/icon";
import { Flag } from "@/components/flag";
import { Sheet } from "@/components/profile/sheet";
import { Switch } from "@/components/switch";
import { showToast } from "@/components/toast";

/** Runs a change, says what happened, and keeps the message when it did not work. */
function useChange() {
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
const Wrong = ({ text }: { text: string | null }) => (text ? <p role="alert" className="text-sm font-medium text-bad">{text}</p> : null);

/** Somebody else's list that you may put things on. */
export function AddHead({ list }: { list: OwnList }) {
  return (
    <>
      <Link href={`/l/${list.slug}`} className={secondary}><CaretLeft size={16} aria-hidden />Back to the list</Link>
      <div className="mb-6 mt-4 flex items-center gap-4">
        <CategoryTile categoryKey={list.category} look={list} size={48} />
        <h1 className="min-w-0 font-display text-[32px] font-semibold leading-[1.05] tracking-[-0.03em] [overflow-wrap:anywhere]">{list.name}</h1>
      </div>
    </>
  );
}

export const TABS = [["things", "Things"], ["settings", "Settings"], ["people", "People"]] as const;
export type Tab = (typeof TABS)[number][0];

/** The page while you edit: a violet ground, so nobody takes it for the list itself (Alex, 26 Dec 2026). The name is a field in the title. */
export function EditFrame({ list, tab, children }: { list: OwnList; tab: Tab; children: ReactNode }) {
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
      <p className="mb-2 flex items-center gap-1.5 text-sm font-semibold text-tk"><PencilSimple size={16} weight="fill" aria-hidden />Editing</p>
      <div className="mb-4 flex items-center gap-3.5">
        <LookButton category={list.category} look={look} size={44} onChange={(l) => run(() => saveOwnList(list.id, l), null, undefined, () => setLook(l))} />
        <h1 className="min-w-0 flex-1"><textarea rows={1} aria-label="Name of your list" value={name} maxLength={120} disabled={pending} onChange={(e) => setName(e.target.value.replace(/\n/g, " "))} onBlur={rename}
          onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); e.currentTarget.blur(); } }}
          className="block w-full resize-none rounded-none border-b-2 border-dashed border-ring bg-transparent pb-1 font-display text-[25px] font-semibold leading-[1.15] tracking-[-0.03em] outline-none [field-sizing:content] focus-visible:border-acc focus-visible:outline-none" /></h1>
      </div>
      <Wrong text={error} />
      {list.taken_down && <p className="mb-3 text-sm text-mut">Somebody reported this list and we took it out of sight. It is still yours, but only you can see it.</p>}
      <nav aria-label="What you change" className="flex gap-0.5 rounded-xl bg-segb p-0.5">
        {TABS.map(([k, label]) => <Link key={k} replace scroll={false} href={`/make/${list.id}${k === "things" ? "" : `?tab=${k}`}`} aria-current={tab === k ? "page" : undefined}
          className={`relative flex min-h-10 flex-1 items-center justify-center rounded-[10px] px-2.5 text-sm font-medium after:absolute after:-inset-y-1 after:inset-x-0 ${tab === k ? "bg-sel shadow-sm" : "text-mut"}`}>{label}</Link>)}
      </nav>
      {children}
      <div className="pointer-events-none fixed inset-x-4 bottom-[max(16px,env(safe-area-inset-bottom))] z-30 mx-auto max-w-[608px]"><Link href={`/l/${list.slug}`} className="btn pointer-events-auto flex min-h-13 items-center justify-center gap-2 rounded-full! shadow-xl"><Check size={19} weight="bold" aria-hidden />Done editing</Link></div>
    </div>
  );
}

const card = "overflow-hidden rounded-card border border-cl bg-card";
const lineClass = "flex min-h-14 w-full items-center gap-3 border-b border-line px-4 text-left last:border-b-0 hover:bg-bg focus-visible:-outline-offset-2 disabled:opacity-50";
const Line = ({ icon, name, value, onClick }: { icon: ReactNode; name: string; value: string; onClick: () => void }) => (
  <button type="button" onClick={onClick} className={lineClass}><span aria-hidden className="text-mut">{icon}</span><span className="shrink-0 font-medium">{name}</span><span className="min-w-0 flex-1 truncate text-right text-[15px] text-mut">{value}</span><CaretRight size={15} className="shrink-0 text-mut" aria-hidden /></button>
);
const Toggle = ({ icon, name, on, onClick }: { icon: ReactNode; name: string; on: boolean; onClick: () => void }) => (
  <button type="button" role="switch" aria-checked={on} onClick={onClick} className={lineClass}><span aria-hidden className="text-mut">{icon}</span><span className="flex-1 font-medium">{name}</span><Switch on={on} /></button>
);

/** Everything about the list itself. Each change saves at once. */
export function EditSettings({ list, options, headings, themes }: { list: OwnList; options: CategoryOption[]; headings: Heading[]; themes: { key: string; name: string }[] }) {
  const router = useRouter();
  const { error, run } = useChange(), del = useChange();
  const [v, set] = useOptimistic(list, (old: OwnList, change: Partial<OwnList>) => ({ ...old, ...change }));
  const [open, setOpen] = useState<"about" | "look" | "asks" | null>(null), [about, setAbout] = useState(list.description ?? "");
  const [step, setStep] = useState(0), [sure, setSure] = useState(false);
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
  const setup: Setup = { look: v, about, guide: v.guide, details: v.details ?? [], numbers, order: v.default_order && v.default_order !== "rank" ? v.default_order : "", total: v.show_total, open: v.public };
  const change = (c: Partial<Setup>) => {
    if (c.about !== undefined) setAbout(c.about);
    const f: Fields = {}, l: Partial<OwnList> = {};
    if (c.look) { Object.assign(f, c.look); Object.assign(l, c.look); }
    if (c.guide !== undefined) f.guide = l.guide = c.guide;
    if (c.details) f.details = l.details = c.details;
    if (c.numbers !== undefined && c.numbers !== numbers) { f.numbers = l.numbers = c.numbers; l.ranked = c.numbers || v.ranked; }
    if (c.order !== undefined) f.default_order = l.default_order = c.order || null;
    if (c.total !== undefined) f.show_total = l.show_total = c.total;
    if (c.open !== undefined) { f.visibility = c.open ? "public" : "private"; l.public = c.open; }
    if (Object.keys(f).length) save(f, l);
    // Never put in an order before: it gets the one it stands in now.
    if (c.order === "" && !v.ranked && list.rows.length > 1) run(() => moveOnOwnList(list.id, list.rows[0].id, 1), null, undefined, () => set({ ranked: true }));
  };
  const others = list.followers === 1 ? "1 other person follows this list and keeps it as it is now, without your name" : `${n(list.followers)} others follow this list and keep it as it is now, without your name`;
  if (step) return <div className="fixed inset-0 z-40 overflow-y-auto bg-bg px-4 pt-4"><SetUp value={setup} onChange={change} category={option} categoryKey={v.category} step={step} onStep={(s) => { saveAbout(); setStep(s); }} onClose={() => { saveAbout(); setStep(0); }} onDone={() => { saveAbout(); setStep(0); }} done="Done" canOpen={v.things > 0 && !v.taken_down} /><div className="mt-2 pb-4"><Wrong text={error} /></div></div>;
  return (
    <div className="mx-auto mt-4 grid max-w-2xl gap-3">
      <div className={card}>
        <Line icon={<BookOpen size={20} />} name="One line about it" value={v.description || "Add"} onClick={() => setOpen("about")} />
        <Line icon={<Palette size={20} />} name="Icon and colour" value="" onClick={() => setOpen("look")} />
        <Toggle icon={<Cards size={20} />} name="A guide, with large photos" on={v.guide} onClick={() => save({ guide: !v.guide }, { guide: !v.guide })} />
      </div>
      <div className={card}>
        {v.things > 1 && <Toggle icon={<ListNumbers size={20} />} name="Number them" on={numbers} onClick={() => number(!numbers)} />}
        <Toggle icon={<Trophy size={20} />} name="Show the total" on={total} onClick={() => save({ show_total: !total }, { show_total: !total })} />
        <Line icon={<CalendarBlank size={20} />} name="We ask" value={upper(askWords(option, v.details ?? []).join(", "))} onClick={() => setOpen("asks")} />
        <div className="flex min-h-14 items-center gap-3 px-4"><CheckSquare size={20} className="shrink-0 text-mut" aria-hidden /><div className="flex-1 [&_span]:text-base [&_span]:text-ink"><TickWord category={v.category} value={v.tick_word ?? ""} onChange={(k) => save({ tick_word: k || null }, { tick_word: k || null })} /></div></div>
      </div>
      <Advanced>
        <Choice name="Opens sorted by" value={v.default_order ?? ""} onChange={(k) => save({ default_order: k || null }, { default_order: k || null })}>
          <option value="">Your own order</option>{ORDERS.slice(1).map(([k, l]) => <option key={k} value={k}>{l}</option>)}
          {v.default_order && !ORDERS.some(([k]) => k === v.default_order) && <option value={v.default_order}>{v.default_order === "oldest" ? "Oldest first" : "What fits the list"}</option>}
        </Choice>
        <TotalChoice value={v.show_total} onChange={(k) => save({ show_total: k }, { show_total: k })} />
        <ThemeChoice themes={themes} category={stands ?? option} own={v.themes && (v.themes.length ? v.themes : standard)} onChange={(own) => save({ themes: own }, { themes: own })} />
        <CategorySelect value={v.category} options={options} onChange={(k) => save({ category: k }, { category: k })} />
        <UnderSelect value={v.under} kind={option} headings={headings} onChange={(k) => save({ under: k }, { under: k })} />
      </Advanced>
      <Wrong text={error} />
      <button type="button" onClick={() => setStep(1)} className="mx-auto flex min-h-11 items-center gap-1.5 px-3 font-medium text-tk"><SlidersHorizontal size={18} aria-hidden />Walk me through it</button>
      <div className="text-center">
        <button type="button" disabled={del.pending} onBlur={() => setSure(false)} className="min-h-11 px-3 font-medium text-bad"
          onClick={() => (sure ? del.run(() => removeOwnList(list.id), "Your list is gone. Your logs stay", () => router.replace("/")) : setSure(true))}>{sure ? "Tap again to remove it for good" : "Remove this list"}</button>
        {sure && <p className="text-sm text-mut" role="status">Your logs stay.{list.followers > 0 && ` ${others[0].toUpperCase()}${others.slice(1)}.`}</p>}
        <Wrong text={del.error} />
      </div>
      {open === "about" && <Sheet title="One line about it" onClose={() => { setOpen(null); saveAbout(); }}><textarea autoFocus rows={3} maxLength={500} value={about} onChange={(e) => setAbout(e.target.value)} aria-label="One line about it" placeholder="What makes this list worth a look" className="w-full rounded-xl border border-cl bg-card px-3 py-2.5 text-base placeholder:text-mut" /></Sheet>}
      {open === "look" && <LookSheet category={v.category} look={v} onChange={(l) => save(l, l)} onClose={() => setOpen(null)} />}
      {open === "asks" && <Sheet title="What we ask" sub="When you, or anybody who follows it, tick one" onClose={() => setOpen(null)}><WhatIsIt open kind={kindOf(v.category, v.themes ?? standard)} onKind={pickKind} category={option} details={v.details ?? []} onDetails={(details) => save({ details }, { details })} /></Sheet>}
    </div>
  );
}

/** Who sees the list, who helps, and what they say about it. */
export function EditPeople({ list, links, suggested }: { list: OwnList; links: ListLinks | null; suggested: ListSuggestion[] }) {
  const { error, pending, run } = useChange();
  const checks = list.followers >= list.check_at ? `${APP_NAME} checks it soon.` : `${APP_NAME} checks it once ${list.check_at} people follow it, now ${list.followers}.`;
  return (
    <div className="mx-auto mt-4 grid max-w-2xl gap-4">
      {!list.taken_down && <div className="grid gap-1.5 rounded-card border border-cl bg-card p-4">
        <WhoSees value={list.public} disabled={pending} onChange={(open) => run(() => saveOwnList(list.id, { visibility: open ? "public" : "private" }), open ? "Everyone can find it now" : "Only you see it now")} />
        <p className="text-sm text-mut">
          {!list.public ? "Choose Everyone and it shows in Explore straight away."
            : list.review === "approved" ? `${APP_NAME} approved this list. After a change it shows as not approved until it is checked again.`
            : list.review === "declined" ? `${APP_NAME} did not approve this list, so it is not in Explore. Its link still works. Change it first, then you can ask again.`
            : list.review === "waiting" ? `It shows in Explore. ${APP_NAME} is going to check it.`
            : <>It shows in Explore. {checks}{" "}<button type="button" disabled={pending} className="tap-tall relative font-medium text-acc" onClick={() => run(() => askCheck(list.id), "Asked. It is on our list to check")}>Ask for a check now</button></>}
        </p>
        <Wrong text={error} />
      </div>}
      {list.public && list.followers > 0 && <Link href={`/make/${list.id}/followers`} className={`${card} ${lineClass}`}><UsersThree size={20} className="text-mut" aria-hidden /><span className="flex-1 font-medium">{n(list.followers)} {list.followers === 1 ? "follower" : "followers"}</span><CaretRight size={15} className="text-mut" aria-hidden /></Link>}
      {links && !list.taken_down && <ShareBox listId={list.id} name={list.name} isPublic={list.public} links={links} />}
      <Suggestions items={suggested} />
    </div>
  );
}

export function EditThings({ list, filtered, tools }: { list: OwnList; filtered: boolean; tools: ReactNode }) {
  const { error, pending, run } = useChange();
  const [filling, setFilling] = useState<OwnRow | null>(null), [open, setOpen] = useState<string | null>(null), [naming, setNaming] = useState<OwnRow | null>(null);
  const name = useRef<HTMLDialogElement>(null);
  const [rows, setRows] = useOptimistic(list.rows);
  const maker = list.role === "maker";
  // Dragging works while the whole list is on screen; a longer one with numbers keeps them to type in.
  const drags = maker && !filtered && list.things <= DRAG_MAX && list.things > 1, types = maker && !filtered && !drags && list.ranked && list.numbers;
  const move = (r: OwnRow, to: number) => run(() => moveOnOwnList(list.id, r.id, to), null, undefined, () => {
    const rest = rows.filter((x) => x.id !== r.id);
    if (drags) setRows([...rest.slice(0, to - 1), r, ...rest.slice(to - 1)].map((x, i) => ({ ...x, rank: i + 1 })));
  });
  const { drag, grab } = useDrag((from, to) => move(rows[from], to + 1));
  const off = (r: OwnRow) => run(() => removeFromOwnList(list.id, r.id), `${r.name} is off this list`, undefined, () => setRows(rows.filter((x) => x.id !== r.id)));
  const shown = open && rows.find((r) => r.id === open);
  return (
    <section aria-label="On this list">
      <div className="mb-2 mt-4 flex min-h-10 items-center gap-3">
        <h2 className="flex-1 text-sm font-medium text-mut">{n(list.things)} on {maker ? "your" : "this"} list</h2>
        <AddTo list={{ id: list.id, name: list.name, category: list.category, on: list.rows.map((r) => r.id), empty: maker && !list.things }} className="bg-card text-tk" />
      </div>
      <Wrong text={error} />
      {tools}
      <ul className="grid grid-cols-1 gap-2">
        {rows.map((r, i) => (
          <Row key={r.id} r={r} at={i + 1} list={list} pending={pending} open={() => setOpen(r.id)} numbered={maker && list.ranked && list.numbers && !filtered} move={drags || types ? (to) => move(r, to) : undefined}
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
  const maker = list.role === "maker", what = r.by ? `Added by ${r.by}` : r.kind ? r.kind[0].toUpperCase() + r.kind.slice(1) : category(r.type).label;
  const inside = (
    <>
      {r.photos[0]
        // eslint-disable-next-line @next/next/no-img-element
        ? <img src={listPhoto(r.photos[0].path, true)} alt="" className="size-11 shrink-0 rounded-[10px] object-cover" />
        : <CategoryTile categoryKey={r.type} look={kindLook(r.type, r.kind)} size={44} />}
      <span className="min-w-0 flex-1">
        <span className="line-clamp-2 font-medium leading-snug [overflow-wrap:anywhere]">{r.name}</span>
        {r.note ? <span className="block truncate text-sm text-mut">{r.note}</span>
          : maker && !r.which && !r.photos.length ? <span className="block text-sm font-medium text-acc">Add a tip or photo</span>
          : !r.which && <span className="flex items-center gap-1.5 text-sm text-mut">{r.countries?.[0] && <Flag code={r.countries[0]} size={16} />}<span className="truncate">{what}</span></span>}
      </span>
    </>
  );
  const middle = `flex min-h-16 min-w-0 flex-1 gap-2.5 py-2.5 text-left ${r.which && maker ? "items-start" : "items-center"}`;
  return (
    <li style={shift || held ? { transform: `translateY(${shift}px)` } : undefined} className={`flex items-center rounded-card border border-dashed border-ring bg-card ${held ? "relative z-10 shadow-xl" : ""} ${r.off ? "" : "pl-3"}`}>
      {r.off && <button type="button" disabled={pending} aria-label={`Take ${r.name} off this list`} onClick={off} className="grid h-16 w-12 shrink-0 place-items-center"><MinusCircle size={24} weight="fill" className="text-bad" aria-hidden /></button>}
      {numbered && !(move && !handle) && <span className="mr-2.5 min-w-4 text-right text-sm tabular-nums text-mut">{r.rank ?? at}</span>}
      {move && !handle && (
        <input key={r.rank ?? "none"} type="number" inputMode="numeric" min={1} max={list.things} defaultValue={r.rank ?? ""} aria-label={`Place of ${r.name}`} disabled={pending}
          onBlur={(e) => { const to = Number(e.target.value); if (Number.isInteger(to) && to >= 1 && to !== r.rank) move(Math.min(to, list.things)); else e.target.value = String(r.rank ?? ""); }}
          onKeyDown={(e) => { if (e.key === "Enter") e.currentTarget.blur(); }}
          className="mr-2.5 min-h-11 w-14 shrink-0 rounded-xl border border-cl bg-card px-2 text-center text-base tabular-nums" />
      )}
      <div className="min-w-0 flex-1">
        {maker ? <button type="button" onClick={open} aria-label={`Change ${r.name}`} className={`w-full ${middle}`}>{inside}</button> : <Link href={`/e/${r.id}`} className={middle}>{inside}</Link>}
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
  const icon = "inline-flex size-11 shrink-0 items-center justify-center rounded-xl hover:bg-segb disabled:opacity-50";
  return (
    <section aria-labelledby="suggested">
      <h2 id="suggested" className="mb-2 text-sm font-medium text-mut">Suggested by others</h2>
      <ul className="overflow-hidden rounded-card border border-cl bg-card">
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
