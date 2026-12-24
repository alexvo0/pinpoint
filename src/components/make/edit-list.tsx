"use client";

import Link from "next/link";
import { useOptimistic, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { CaretLeft, Check, DotsSixVertical, PencilSimple, UsersThree, X } from "@phosphor-icons/react";
import { addToOwnList, askCheck, moveOnOwnList, removeFromOwnList, removeOwnList, saveOwnList, settleSuggestion } from "@/app/own-list-actions";
import { category } from "@/lib/categories";
import { guessCategory, type CategoryOption, type ListSuggestion, type OwnList, type OwnResult, type OwnRow } from "@/lib/own-lists";
import { APP_NAME } from "@/lib/site";
import { AddThings } from "@/components/make/add-things";
import { EditThing } from "@/components/make/edit-thing";
import { Advanced, CategorySelect, Choice, LogDetails, LookButton, ThemeChoice, WhoSees } from "@/components/make/parts";
import { DRAG_MAX, shiftOf, useDrag } from "@/components/make/drag";
import { Field, inputClass, secondary } from "@/components/admin/ui";
import { CategoryTile } from "@/components/icon";
import { Flag } from "@/components/flag";
import { showToast } from "@/components/toast";

/** Runs a change, says what happened, and keeps the message when it did not work. */
function useChange() {
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const run = <T,>(change: () => Promise<OwnResult<T>>, title: string, then?: (data: T) => void, first?: () => void) => start(async () => {
    setError(null);
    first?.();
    const r = await change().catch(() => ({ ok: false as const, error: "No connection. Try again." }));
    if (!r.ok) return setError(r.error);
    showToast({ title });
    then?.(r.data);
  });
  return { error, pending, run };
}
const n = (v: number) => v.toLocaleString("en");
const Wrong = ({ text }: { text: string | null }) => (text ? <p role="alert" className="text-sm font-medium text-[var(--motor-deep)]">{text}</p> : null);

const ORDERS: [string, string][] = [["rank", "Ranking"], ["newest", "Newest first"], ["oldest", "Oldest first"], ["az", "A to Z"], ["logged", "Logged last"]];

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

export function EditHead({ list }: { list: OwnList }) {
  const { error, pending, run } = useChange();
  const [look, setLook] = useOptimistic({ icon: list.icon, hue: list.hue });
  const checks = list.followers >= list.check_at ? `${APP_NAME} checks it soon.` : `${APP_NAME} checks it once ${list.check_at} people follow it, now ${list.followers}.`;
  return (
    <>
      <Link href={`/l/${list.slug}`} className={secondary}><CaretLeft size={16} aria-hidden />Back to the list</Link>
      <div className="mt-4 flex items-center gap-4">
        <LookButton category={list.category} look={look} onChange={(l) => run(() => saveOwnList(list.id, l), "Saved", undefined, () => setLook(l))} />
        <h1 className="min-w-0 font-display text-[32px] font-semibold leading-[1.05] tracking-[-0.03em] [overflow-wrap:anywhere]">{list.name}</h1>
      </div>
      {list.public && list.followers > 0 && (
        <Link href={`/make/${list.id}/followers`} className="mt-2 inline-flex min-h-11 items-center gap-1.5 font-medium text-acc"><UsersThree size={19} aria-hidden />{n(list.followers)} {list.followers === 1 ? "follower" : "followers"}</Link>
      )}
      {list.taken_down && <p className="mt-2 text-sm text-mut">Somebody reported this list and we took it out of sight. It is still yours, but only you can see it.</p>}
      {list.public && <p className="mt-2 text-sm text-mut">
        {list.review === "approved" ? `${APP_NAME} approved this list. After a change it shows as not approved until it is checked again. Everyone who follows it keeps it.`
          : list.review === "declined" ? `${APP_NAME} did not approve this list, so it is not in Explore. Its link still works. Change it first, then you can ask again.`
          : list.review === "waiting" ? `${APP_NAME} is going to check this list. Until then it has a grey question mark.`
          : <>This list has a grey question mark until it is approved. {checks}{" "}
            <button type="button" disabled={pending} className="relative min-h-8 font-medium text-acc after:absolute after:-inset-y-1.5 after:inset-x-0" onClick={() => run(() => askCheck(list.id), "Asked. It is on our list to check")}>Ask for a check now</button></>}
      </p>}
      <Wrong text={error} />
    </>
  );
}

export function EditDetails({ list, options, themes }: { list: OwnList; options: CategoryOption[]; themes: { key: string; name: string }[] }) {
  const router = useRouter();
  const { error, pending, run } = useChange();
  const who = useChange(), del = useChange();
  const [v, setV] = useState({ name: list.name, description: list.description ?? "", default_order: list.default_order ?? "", category: list.category });
  const [own, setOwn] = useState<string[] | null>(list.themes);
  const [details, setDetails] = useState<string[]>(list.details ?? []);
  const [sure, setSure] = useState(false);
  const set = (k: keyof typeof v) => (e: { target: { value: string } }) => setV((o) => ({ ...o, [k]: e.target.value }));
  const others = list.followers === 1 ? "1 other person follows this list and keeps it as it is now, without your name" : `${n(list.followers)} others follow this list and keep it as it is now, without your name`;
  return (
    <div className="grid gap-5">
      <form className="grid gap-3.5 rounded-card border border-cl bg-card p-3.5" onSubmit={(e) => {
        e.preventDefault();
        run(() => saveOwnList(list.id, { ...v, default_order: v.default_order || null, themes: own, details }), "Saved");
      }}>
        <Field label="Name"><input required maxLength={120} value={v.name} onChange={set("name")} className={inputClass} /></Field>
        <input maxLength={500} value={v.description} onChange={set("description")} placeholder="One line about it" aria-label="One line about it" className={`${inputClass} -mt-1.5`} />
        <ThemeChoice themes={themes} category={options.find((o) => o.key === v.category)} own={own} onChange={setOwn} />
        <Advanced>
        <LogDetails category={options.find((o) => o.key === v.category)} value={details} onChange={setDetails} />
        <Choice name="Opens sorted by" value={v.default_order} onChange={(k) => setV((o) => ({ ...o, default_order: k }))}>
          <option value="">What fits the list</option>
          {ORDERS.filter(([k]) => k !== "rank" || list.ranked).map(([k, l]) => <option key={k} value={k}>{l}</option>)}
        </Choice>
        <CategorySelect value={v.category} options={options} onChange={(k) => setV((o) => ({ ...o, category: k }))} />
        </Advanced>
        <Wrong text={error} />
        <button type="submit" disabled={pending || !v.name.trim()} className="btn disabled:opacity-50">{pending ? "Saving" : "Save"}</button>
      </form>

      {!list.taken_down && <div className="grid gap-1.5 rounded-card border border-cl bg-card p-3.5">
        <WhoSees value={list.public} disabled={who.pending} onChange={(open) => who.run(() => saveOwnList(list.id, { visibility: open ? "public" : "private" }), open ? "Everyone can find it now" : "Only you see it now")} />
        <p className="text-[13px] text-mut">{list.public ? (list.followers ? `If you choose Only me, ${others}.` : "It shows in Explore and in search.") : "Choose Everyone and it shows in Explore straight away."}</p>
        <Wrong text={who.error} />
      </div>}

      <div>
        <button type="button" disabled={del.pending} onBlur={() => setSure(false)}
          onClick={() => (sure ? del.run(() => removeOwnList(list.id), "Your list is gone. Your logs stay", () => router.replace("/")) : setSure(true))}
          className={`${secondary} w-full text-[var(--motor-deep)]`}>{sure ? "Tap again to remove it for good" : "Remove this list"}</button>
        {sure && <p className="mt-2 text-sm text-mut" role="status">Your logs stay.{list.followers > 0 && ` ${others[0].toUpperCase()}${others.slice(1)}.`}</p>}
        <Wrong text={del.error} />
      </div>
    </div>
  );
}

export function EditThings({ list, options, filtered, tools }: { list: OwnList; options: CategoryOption[]; filtered: boolean; tools: React.ReactNode }) {
  const { error, pending, run } = useChange();
  const on = new Set(list.rows.map((r) => r.id));
  const [rows, setRows] = useOptimistic(list.rows);
  const maker = list.role === "maker", numbered = maker && list.ranked && !filtered;
  // Dragging works while the whole ranking is on screen; a longer one keeps its numbers to type in.
  const drags = numbered && list.things <= DRAG_MAX && list.things > 1;
  const move = (r: OwnRow, to: number) => run(() => moveOnOwnList(list.id, r.id, to), `${r.name} is number ${to}`, undefined, () => {
    const rest = rows.filter((x) => x.id !== r.id);
    if (drags) setRows([...rest.slice(0, to - 1), r, ...rest.slice(to - 1)].map((x, i) => ({ ...x, rank: i + 1 })));
  });
  const { drag, grab } = useDrag((from, to) => move(rows[from], to + 1));
  return (
    <section aria-label="On this list">
      <AddThings has={(p) => p.id !== undefined && on.has(p.id)} pending={pending}
        onAdd={(picks) => run(async () => {
          const r = await addToOwnList(list.id, picks);
          // An empty list knew no category yet, so its first things decide it.
          if (r.ok && list.role === "maker" && !list.things && list.category === "other") {
            const guess = guessCategory(picks.flatMap((p) => p.type ?? []), options);
            if (guess !== "other") return saveOwnList(list.id, { category: guess });
          }
          return r as OwnResult<unknown>;
        }, picks.length === 1 ? `${picks[0].name} is on it` : `${picks.length} things added`)} />
      <div className="mt-3 empty:hidden"><Wrong text={error} /></div>
      <div className="mb-2 mt-5 flex min-h-11 flex-wrap items-center justify-between gap-x-4">
        <h2 className="text-sm font-medium text-mut">{list.things} on this list</h2>
        {!filtered && list.role === "maker" && list.things > 1 && (
          <button type="button" disabled={pending} className="min-h-11 text-[15px] font-medium text-acc"
            onClick={() => (list.ranked ? run(() => moveOnOwnList(list.id, list.rows[0].id, null), "The ranking is gone")
              : run(() => moveOnOwnList(list.id, list.rows[0].id, 1), list.things <= DRAG_MAX ? "Numbered. Drag to change the order" : "Numbered. Change a number to move something"))}>
            {list.ranked ? "Take the ranking away" : "Make it a ranking"}
          </button>
        )}
      </div>
      {tools}
      <ul className="overflow-hidden rounded-card border border-cl bg-card">
        {rows.map((r, i) => (
          <Row key={r.id} r={r} list={list} pending={pending} numbered={numbered} move={(to) => move(r, to)}
            handle={drags ? (e) => grab(e, i) : undefined} shift={shiftOf(drag, i)} held={drag?.from === i}
            off={() => run(() => removeFromOwnList(list.id, r.id), `${r.name} is off this list`)} />
        ))}
        {!list.rows.length && <li className="px-4 py-8 text-center text-sm text-mut">{filtered ? "Nothing on this list with that name" : "Still empty. Add the first things above."}</li>}
      </ul>
    </section>
  );
}

function Row({ r, list, pending, numbered, move, off, handle, shift, held }: {
  r: OwnRow; list: OwnList; pending: boolean; numbered: boolean; move: (to: number) => void; off: () => void;
  handle?: (e: React.PointerEvent<HTMLElement>) => void; shift: number; held: boolean;
}) {
  const edit = useRef<HTMLDialogElement>(null);
  const [open, setOpen] = useState(false);
  const icon = "inline-flex size-11 shrink-0 items-center justify-center rounded-xl text-mut hover:bg-segb";
  return (
    <li style={shift || held ? { transform: `translateY(${shift}px)` } : undefined}
      className={`flex min-h-14 items-center gap-3 border-b border-line pr-1 last:border-b-0 ${handle ? "pl-0" : "pl-4"} ${held ? "relative z-10 rounded-tabs bg-card shadow-xl" : ""}`}>
      {handle && (
        <button type="button" disabled={pending} onPointerDown={handle} aria-label={`Move ${r.name}, number ${r.rank}. Use the arrow keys`}
          onKeyDown={(e) => {
            const to = (r.rank ?? 0) + (e.key === "ArrowUp" ? -1 : e.key === "ArrowDown" ? 1 : 0);
            if (to === r.rank || to < 1 || to > list.things) return;
            e.preventDefault(); move(to);
          }}
          className="-mr-2 flex min-h-14 shrink-0 cursor-grab touch-none select-none items-center gap-0.5 pl-2 pr-1 text-mut">
          <DotsSixVertical size={20} weight="bold" aria-hidden /><span className="w-6 text-right text-sm tabular-nums">{r.rank}</span>
        </button>
      )}
      {numbered && !handle && (
        <input key={r.rank ?? "none"} type="number" inputMode="numeric" min={1} max={list.things} defaultValue={r.rank ?? ""} aria-label={`Place of ${r.name}`} disabled={pending}
          onBlur={(e) => { const to = Number(e.target.value); if (Number.isInteger(to) && to >= 1 && to !== r.rank) move(Math.min(to, list.things)); else e.target.value = String(r.rank ?? ""); }}
          onKeyDown={(e) => { if (e.key === "Enter") e.currentTarget.blur(); }}
          className="min-h-11 w-14 shrink-0 rounded-xl border border-cl bg-card px-2 text-center text-base tabular-nums" />
      )}
      <CategoryTile categoryKey={r.type} size={32} />
      <Link href={`/e/${r.id}`} className="min-w-0 flex-1 py-2.5">
        <span className="line-clamp-2 font-medium [overflow-wrap:anywhere]">{r.name}</span>
        {(r.mine || r.by || r.type !== list.category) && <span className="flex items-center gap-1.5 text-sm text-mut">{r.countries?.[0] && <Flag code={r.countries[0]} size={16} />}{r.by ? `Added by ${r.by}` : r.mine ? "Added by you" : category(r.type).label}</span>}
        {r.note && <span className="block text-sm text-mut [overflow-wrap:anywhere]">{r.note}</span>}
      </Link>
      {(list.role === "maker" || r.mine) && <button type="button" aria-label={`Edit ${r.name}, or write a line below it`} className={icon} onClick={() => { setOpen(true); edit.current?.showModal(); }}><PencilSimple size={18} aria-hidden /></button>}
      {r.off && <button type="button" disabled={pending} aria-label={`Take ${r.name} off this list`} className={`${icon} -ml-3`} onClick={off}><X size={18} aria-hidden /></button>}
      <EditThing ref={edit} listId={list.role === "maker" ? list.id : undefined} id={r.id} name={r.name} note={r.note} mine={r.mine} open={open} onClose={() => setOpen(false)} />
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
    <section aria-labelledby="suggested" className="mb-6">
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
