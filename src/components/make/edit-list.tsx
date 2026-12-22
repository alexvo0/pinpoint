"use client";

import Link from "next/link";
import { useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { CaretLeft, PencilSimple, X } from "@phosphor-icons/react";
import { addToOwnList, askCheck, moveOnOwnList, removeFromOwnList, removeOwnList, saveOwnList } from "@/app/own-list-actions";
import { category } from "@/lib/categories";
import { guessCategory, type CategoryOption, type OwnList, type OwnResult, type OwnRow } from "@/lib/own-lists";
import { APP_NAME } from "@/lib/site";
import { AddThings } from "@/components/make/add-things";
import { EditThing } from "@/components/make/edit-thing";
import { CategorySelect, LogDetails, WhoSees } from "@/components/make/parts";
import { ThemePicks } from "@/components/admin/category-editor";
import { Field, inputClass, secondary } from "@/components/admin/ui";
import { CategoryTile } from "@/components/icon";
import { Flag } from "@/components/flag";
import { showToast } from "@/components/toast";

/** Runs a change, says what happened, and keeps the message when it did not work. */
function useChange() {
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const run = <T,>(change: () => Promise<OwnResult<T>>, title: string, then?: (data: T) => void) => start(async () => {
    setError(null);
    const r = await change().catch(() => ({ ok: false as const, error: "No connection. Try again." }));
    if (!r.ok) return setError(r.error);
    showToast({ title });
    then?.(r.data);
  });
  return { error, pending, run };
}
const Wrong = ({ text }: { text: string | null }) => (text ? <p role="alert" className="text-sm font-medium text-[var(--motor-deep)]">{text}</p> : null);

const ORDERS: [string, string][] = [["rank", "Ranking"], ["newest", "Newest first"], ["oldest", "Oldest first"], ["az", "A to Z"], ["logged", "Logged last"]];

export function EditHead({ list }: { list: OwnList }) {
  const { error, pending, run } = useChange();
  const checks = list.followers >= list.check_at ? `${APP_NAME} checks it soon.` : `${APP_NAME} checks it once ${list.check_at} people follow it, now ${list.followers}.`;
  return (
    <>
      <Link href={`/l/${list.slug}`} className={secondary}><CaretLeft size={16} aria-hidden />Back to the list</Link>
      <h1 className="mt-4 font-display text-[32px] font-semibold leading-[1.05] tracking-[-0.03em] [overflow-wrap:anywhere]">{list.name}</h1>
      {list.public && <p className="mt-2 text-sm text-mut">
        {list.review === "approved" ? `${APP_NAME} approved this list. After a change it shows as not approved until it is checked again. Everyone who follows it keeps it.`
          : list.review === "declined" ? `${APP_NAME} did not approve this list. Change it first, then you can ask again.`
          : list.review === "waiting" ? `${APP_NAME} is going to check this list. Until then it has a grey question mark.`
          : <>This list has a grey question mark until it is approved. {checks}{" "}
            <button type="button" disabled={pending} className="min-h-8 font-medium text-acc" onClick={() => run(() => askCheck(list.id), "Asked. It is on our list to check")}>Ask for a check now</button></>}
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
  const [own, setOwn] = useState<string[]>(list.themes ?? []);
  const [details, setDetails] = useState<string[]>(list.details ?? []);
  const [sure, setSure] = useState(false);
  const set = (k: keyof typeof v) => (e: { target: { value: string } }) => setV((o) => ({ ...o, [k]: e.target.value }));
  const others = list.followers === 1 ? "1 other person follows this list and loses it" : `${list.followers} others follow this list and lose it`;
  return (
    <div className="grid gap-5">
      <form className="grid gap-4 rounded-card border border-cl bg-card p-4" onSubmit={(e) => {
        e.preventDefault();
        run(() => saveOwnList(list.id, { ...v, default_order: v.default_order || null, themes: v.category === "other" && own.length ? own : null, details }), "Saved");
      }}>
        <Field label="Name"><input required maxLength={120} value={v.name} onChange={set("name")} className={inputClass} /></Field>
        <Field label="One line about it"><textarea rows={2} maxLength={500} value={v.description} onChange={set("description")} className={`${inputClass} py-2.5`} /></Field>
        <div><span className="mb-1.5 block text-sm font-medium text-mut">Category</span>
          <CategorySelect value={v.category} options={options} onChange={(k) => setV((o) => ({ ...o, category: k }))} /></div>
        {v.category === "other" && (
          <fieldset><legend className="mb-1.5 text-sm font-medium text-mut">Theme in Explore</legend><ThemePicks themes={themes} on={own} set={setOwn} /></fieldset>
        )}
        <LogDetails category={options.find((o) => o.key === v.category)} value={details} onChange={setDetails} />
        <Field label="Opens sorted by">
          <select value={v.default_order} onChange={set("default_order")} className={inputClass}>
            <option value="">What fits the list</option>
            {ORDERS.filter(([k]) => k !== "rank" || list.ranked).map(([k, l]) => <option key={k} value={k}>{l}</option>)}
          </select>
        </Field>
        <Wrong text={error} />
        <button type="submit" disabled={pending || !v.name.trim()} className="btn disabled:opacity-50">{pending ? "Saving" : "Save"}</button>
      </form>

      <div className="grid gap-2 rounded-card border border-cl bg-card p-4">
        <WhoSees value={list.public} disabled={who.pending} onChange={(open) => who.run(() => saveOwnList(list.id, { visibility: open ? "public" : "private" }), open ? "Everyone can find it now" : "Only you see it now")} />
        <p className="text-sm text-mut">{list.public ? (list.followers ? `If you choose Only me, ${others}. Their logs stay.` : "It shows in Explore and in search.") : "Choose Everyone and it shows in Explore straight away."}</p>
        <Wrong text={who.error} />
      </div>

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
  return (
    <section aria-label="On this list">
      <AddThings has={(p) => p.id !== undefined && on.has(p.id)} pending={pending}
        onAdd={(picks) => run(async () => {
          const r = await addToOwnList(list.id, picks);
          // An empty list knew no category yet, so its first things decide it.
          if (r.ok && !list.things && list.category === "other") {
            const guess = guessCategory(picks.flatMap((p) => (p.id === undefined ? [] : [p.type])), options);
            if (guess !== "other") return saveOwnList(list.id, { category: guess });
          }
          return r as OwnResult<unknown>;
        }, picks.length === 1 ? `${picks[0].name} is on it` : `${picks.length} things added`)} />
      <div className="mt-3 empty:hidden"><Wrong text={error} /></div>
      <div className="mb-2 mt-5 flex min-h-11 flex-wrap items-center justify-between gap-x-4">
        <h2 className="text-sm font-medium text-mut">{list.things} on this list</h2>
        {!filtered && list.things > 1 && (
          <button type="button" disabled={pending} className="min-h-11 text-[15px] font-medium text-acc"
            onClick={() => (list.ranked ? run(() => moveOnOwnList(list.id, list.rows[0].id, null), "The ranking is gone")
              : run(() => moveOnOwnList(list.id, list.rows[0].id, 1), "Numbered. Change a number to move something"))}>
            {list.ranked ? "Take the ranking away" : "Make it a ranking"}
          </button>
        )}
      </div>
      {tools}
      <ul className="overflow-hidden rounded-card border border-cl bg-card">
        {list.rows.map((r) => (
          <Row key={r.id} r={r} list={list} pending={pending} numbered={list.ranked && !filtered}
            move={(to) => run(() => moveOnOwnList(list.id, r.id, to), `${r.name} is number ${to}`)}
            off={() => run(() => removeFromOwnList(list.id, r.id), `${r.name} is off this list`)} />
        ))}
        {!list.rows.length && <li className="px-4 py-8 text-center text-sm text-mut">{filtered ? "Nothing on this list with that name" : "Still empty. Add the first things above."}</li>}
      </ul>
    </section>
  );
}

function Row({ r, list, pending, numbered, move, off }: { r: OwnRow; list: OwnList; pending: boolean; numbered: boolean; move: (to: number) => void; off: () => void }) {
  const edit = useRef<HTMLDialogElement>(null);
  const [open, setOpen] = useState(false);
  const icon = "inline-flex size-11 shrink-0 items-center justify-center rounded-xl text-mut hover:bg-segb";
  return (
    <li className="flex min-h-14 items-center gap-3 border-b border-line pl-4 pr-1 last:border-b-0">
      {numbered && (
        <input key={r.rank ?? "none"} type="number" inputMode="numeric" min={1} max={list.things} defaultValue={r.rank ?? ""} aria-label={`Place of ${r.name}`} disabled={pending}
          onBlur={(e) => { const to = Number(e.target.value); if (Number.isInteger(to) && to >= 1 && to !== r.rank) move(Math.min(to, list.things)); else e.target.value = String(r.rank ?? ""); }}
          onKeyDown={(e) => { if (e.key === "Enter") e.currentTarget.blur(); }}
          className="min-h-11 w-14 shrink-0 rounded-xl border border-cl bg-card px-2 text-center text-base tabular-nums" />
      )}
      <CategoryTile categoryKey={r.type} size={32} />
      <Link href={`/e/${r.id}`} className="min-w-0 flex-1 py-2.5">
        <span className="line-clamp-2 font-medium [overflow-wrap:anywhere]">{r.name}</span>
        {(r.mine || r.type !== list.category) && <span className="flex items-center gap-1.5 text-sm text-mut">{r.countries?.[0] && <Flag code={r.countries[0]} size={16} />}{r.mine ? "Added by you" : category(r.type).label}</span>}
      </Link>
      {r.mine && <button type="button" aria-label={`Edit ${r.name}`} className={icon} onClick={() => { setOpen(true); edit.current?.showModal(); }}><PencilSimple size={18} aria-hidden /></button>}
      <button type="button" disabled={pending} aria-label={`Take ${r.name} off this list`} className={r.mine ? `${icon} -ml-3` : icon} onClick={off}><X size={18} aria-hidden /></button>
      {r.mine && <EditThing ref={edit} id={r.id} name={r.name} open={open} onClose={() => setOpen(false)} />}
    </li>
  );
}
