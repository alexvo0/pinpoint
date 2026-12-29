"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import { CaretLeft, Check, HourglassMedium, Lightbulb, MagnifyingGlass, Minus } from "@phosphor-icons/react";
import { dropIdea, suggestOn, thingsOn } from "@/app/own-list-actions";
import { AddThings } from "@/components/make/add-things";
import { Panel } from "@/components/panel";
import { SuggestEdit } from "@/components/suggest-edit";
import { KINDS, pickKey, type ListIdea, type Pick, type SourceThing } from "@/lib/own-lists";

type For = { id: string; name: string; category: string | null; /** Who made it. */ by: string; /** Ids of what is on it, as far as this page knows. */ on: string[]; /** Anybody can see it: then its name and text can be about something too. */ open: boolean };
const FAIL = { ok: false as const, error: "No connection. Try again." };

/** Somebody else’s list: suggest something for it, one tap each. The maker says yes or no. */
export function SuggestTo({ list }: { list: For }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" aria-haspopup="dialog" onClick={() => setOpen(true)} className="tap-tall relative flex min-h-10 shrink-0 items-center gap-1.5 rounded-full bg-tint px-4 text-sm font-semibold text-tk"><Lightbulb size={16} weight="bold" aria-hidden />Suggest</button>
      {open && <SuggestPanel list={list} onClose={() => setOpen(false)} />}
    </>
  );
}

const TABS = [["add", "Add"], ["off", "Take off"], ["tip", "Write a note"]] as const;
type Kind = (typeof TABS)[number][0];

export function SuggestPanel({ list, onClose }: { list: For; onClose: () => void }) {
  const box = useRef<HTMLDialogElement>(null), other = useRef<HTMLDialogElement>(null);
  const [kind, setKind] = useState<Kind>("add"), [sent, setSent] = useState<Set<string>>(() => new Set());
  const [about, setAbout] = useState<SourceThing | null>(null), [tip, setTip] = useState("");
  const [last, setLast] = useState<string | null>(null), [error, setError] = useState<string | null>(null), [pending, start] = useTransition();
  const key = (k: Kind, p: Pick) => `${k} ${pickKey(p)}`;
  const send = (k: Kind, picks: Pick[], then?: () => void) => start(async () => {
    setError(null); setLast(null);
    const r = await suggestOn(list.id, k, picks).catch(() => FAIL);
    if (!r.ok) return setError(r.error);
    setSent((old) => new Set([...old, ...picks.map((p) => key(k, p))]));
    setLast(!r.data ? "It is on the list or waiting already" : `${list.by} hears about ${picks.length === 1 ? picks[0].name : `${picks.length} things`}`);
    then?.();
  });
  return (
    <Panel shown ref={box} aria-label={`Suggest for ${list.name}`} onClose={onClose}>
      <div className="px-4 pb-4 pt-2 desk:pt-4">
        <div className="mb-1.5 flex min-h-11 items-center justify-between gap-3">
          <h2 className="min-w-0 truncate font-display text-xl font-semibold tracking-[-0.02em]">Suggest for {list.name}</h2>
          <button type="button" onClick={() => box.current?.close()} className="-mr-2 inline-flex min-h-11 shrink-0 items-center px-2 text-[15px] font-semibold text-acc">Done</button>
        </div>
        <div role="group" aria-label="What you suggest" className="mb-3 flex gap-0.5 rounded-tile bg-segb p-0.5">
          {TABS.map(([k, label]) => <button key={k} type="button" aria-pressed={kind === k} onClick={() => { setKind(k); setAbout(null); setError(null); setLast(null); }} className={`tap-tall relative min-h-10 flex-1 rounded-[10px] px-2 text-sm font-medium ${kind === k ? "bg-sel shadow-sm" : "text-mut"}`}>{label}</button>)}
        </div>
        <div className="max-h-[60dvh] min-h-[38dvh] overflow-y-auto overscroll-contain">
          {kind === "add" ? <AddThings stay sends list={list.name} kind={list.category} hint={KINDS.find((k) => k.category === list.category)?.add} has={(p) => sent.has(key("add", p)) || list.on.includes(pickKey(p))} pending={pending} onAdd={(p) => send("add", p)} />
            : about ? (
              <form onSubmit={(e) => { e.preventDefault(); send("tip", [{ ...about, note: tip.trim() }], () => { setAbout(null); setTip(""); }); }}>
                <button type="button" onClick={() => setAbout(null)} className="-ml-2 mb-1 flex min-h-11 items-center gap-1 px-2 font-medium"><CaretLeft size={18} aria-hidden />{about.name}</button>
                <textarea autoFocus rows={3} maxLength={200} value={tip} onChange={(e) => setTip(e.target.value)} aria-label={`A note for ${about.name}`} placeholder="Why it is worth it, or when to go" className="w-full rounded-tile border border-cl bg-card px-3 py-2.5 text-base placeholder:text-mut" />
                <button type="submit" disabled={pending || !tip.trim()} className="btn mt-3 min-h-12 w-full disabled:opacity-50">Send to {list.by}</button>
              </form>
            ) : <OnIt key={kind} list={list.id} done={(p) => sent.has(key(kind, p))} off={kind === "off"} pending={pending} onPick={(p) => (kind === "off" ? send("off", [p]) : setAbout(p))} />}
        </div>
        {error ? <p role="alert" className="mt-3 px-1 text-sm font-medium text-bad">{error}</p>
          : last ? <p role="status" className="mt-2 flex min-h-11 items-center gap-2 px-1 text-[15px]"><Check size={17} weight="bold" className="shrink-0 text-tk" aria-hidden /><span className="min-w-0 truncate">{last}</span></p>
          : list.open && !about && <button type="button" onClick={() => other.current?.showModal()} className="mt-2 min-h-11 px-1 text-[15px] font-medium text-acc">Something else</button>}
      </div>
      {list.open && <SuggestEdit ref={other} listId={list.id} signedIn />}
    </Panel>
  );
}

/** What is on the list, to pick one of. */
function OnIt({ list, done, off, pending, onPick }: { list: string; done: (p: Pick) => boolean; off: boolean; pending: boolean; onPick: (p: SourceThing) => void }) {
  const [q, setQ] = useState(""), [rows, setRows] = useState<SourceThing[] | null>(null), [bad, setBad] = useState(false);
  useEffect(() => {
    let live = true;
    const t = setTimeout(() => thingsOn({ list, slug: "", name: "", part: null, fact: null, some: false }, q).then((r) => { if (!live) return; setBad(!r.ok); if (r.ok) setRows(r.data.rows); }, () => { if (live) setBad(true); }), q ? 250 : 0);
    return () => { live = false; clearTimeout(t); };
  }, [list, q]);
  return (
    <>
      <label className="flex min-h-12 items-center gap-2 rounded-full border border-edge bg-pill px-3.5 text-mut focus-within:border-acc"><MagnifyingGlass size={20} aria-hidden />
        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search this list" aria-label="Search this list" autoComplete="off" className="min-w-0 flex-1 bg-transparent py-3 text-base text-ink outline-none placeholder:text-mut focus-visible:outline-none" /></label>
      {bad ? <p role="alert" className="px-1 py-3 text-sm text-mut">The list did not load. Try again in a moment.</p> : !rows ? <div className="mt-3 h-40 animate-pulse rounded-card bg-card/60" role="status" aria-label="Loading" /> : (
        <ul className="mt-3 overflow-hidden rounded-card border border-edge bg-card">
          {rows.map((r) => (
            <li key={r.id} className="border-b border-line last:border-b-0"><button type="button" disabled={pending || done(r)} onClick={() => onPick(r)} aria-label={off ? `Suggest to take off ${r.name}` : `Write a note for ${r.name}`} className="flex min-h-14 w-full items-center gap-3 px-4 text-left focus-visible:-outline-offset-2">
              <span className="min-w-0 flex-1 py-2"><span className="line-clamp-2 font-medium">{r.name}</span>{r.place && <span className="block truncate text-sm text-mut">{r.place}</span>}</span>{done(r) ? <span className="flex shrink-0 items-center gap-1 text-sm font-medium text-tk"><Check size={16} weight="bold" aria-hidden />Sent</span> : off ? <Minus size={19} weight="bold" className="shrink-0 text-bad" aria-hidden /> : <Lightbulb size={19} className="shrink-0 text-tk" aria-hidden />}</button></li>
          ))}
          {!rows.length && <li className="px-4 py-6 text-center text-sm text-mut">Nothing on this list with that name</li>}
        </ul>
      )}
    </>
  );
}

/** What you suggested and the maker has not answered yet. */
export function Waiting({ items, by }: { items: ListIdea[]; by: string }) {
  const [gone, setGone] = useState<string[]>([]), [pending, start] = useTransition();
  const left = items.filter((i) => !gone.includes(i.id));
  if (!left.length) return null;
  const undo = (id: string) => start(async () => { const r = await dropIdea(id).catch(() => FAIL); if (r.ok) setGone((g) => [...g, id]); });
  return (
    <ul aria-label="Waiting for an answer" className="mt-3 overflow-hidden rounded-card border border-dashed border-ring">
      {left.map((i) => (
        <li key={i.id} className="flex min-h-14 items-center gap-3 border-b border-line pl-4 pr-1 text-mut last:border-b-0">
          <HourglassMedium size={20} className="shrink-0" aria-hidden />
          <span className="min-w-0 flex-1 py-2"><span className="block truncate font-medium">{{ add: "", off: "Take off ", tip: "Note for " }[i.kind]}{i.name}</span><span className="block truncate text-sm">Waiting for {by}</span></span>
          <button type="button" disabled={pending} aria-label={`Take back: ${i.name}`} onClick={() => undo(i.id)} className="min-h-11 shrink-0 px-3 text-[15px] font-medium text-acc disabled:opacity-50">Undo</button>
        </li>
      ))}
    </ul>
  );
}
