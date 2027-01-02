"use client";

import { Fragment, lazy, Suspense, useEffect, useRef, useState } from "react";
import { CaretRight, ClipboardText, MagnifyingGlass, MapPin, Plus, X } from "@phosphor-icons/react";
import { knownNames, logKnown, type KnownTitle } from "@/app/log-actions";
import { CategoryTile } from "@/components/icon";
import { Row, type RowList } from "@/components/list-row";
import { AddYourself, LinkRow, MapCredit, MissingRows, OneQuestion, useAdd, useMapSearch } from "@/components/missing";
import { LogAnyway } from "@/components/log-anyway";
import { Panel } from "@/components/panel";
import type { AddAnswer, ListRow } from "@/lib/data";
import type { FileTable } from "@/lib/bring-in";
import { pastedTable } from "@/lib/paste";
import type { PartItem } from "@/lib/list-parts";
import { searchNames } from "@/lib/categories";
import { chainOf, wordsFor, type Missing } from "@/lib/missing-words";
import { TITLES } from "@/lib/own-lists";
import { useLive } from "@/lib/use-live";
import { newKey } from "@/lib/waiting";

const BringIn = lazy(() => import("@/components/make/bring-in").then((m) => ({ default: m.BringIn })));
/** Null when it didn't load. */
const rowsToAdd = (list: string, q: string, fact: string | null, runs: boolean, past: boolean): Promise<AddAnswer | null> =>
  fetch("/places/to-add", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ list, q, fact, runs, past }) })
    .then((r) => (r.ok ? r.json() as Promise<AddAnswer> : null), () => null).catch(() => null);

/** A list with only what you logged grows here: search all we know, or start from what is near or from a type. Stays open, so several go in a row. */
export function AddButton({ list, word, name, total, types, names = 0, typed = "", centre, closed = null }: { list: RowList; /** Nothing can be added to it, and why. */ closed?: { why: string | null } | null; /** What was looked for on the page itself and is not on it. */ typed?: string; /** On its own below an empty search. */ centre?: boolean; /** How many more can be found by name. */ names?: number; /** "a car". */ word: string; name: string; total: number; types: PartItem[] }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" aria-haspopup="dialog" onClick={() => setOpen(true)}
        className={`${centre ? "mx-auto" : "flex-1"} flex min-h-11 min-w-0 items-center gap-2 rounded-tabs bg-tint px-3.5 text-base font-semibold text-tk`}>
        <Plus size={16} weight="bold" aria-hidden /><span className="truncate">Add {word}</span>
      </button>
      {open && <AddPanel list={list} word={word} name={name} total={total} names={names} types={types} typed={typed} closed={closed} onClose={() => setOpen(false)} />}
    </>
  );
}

function AddPanel({ list, word, name, total, names: known, types, typed, closed, onClose }: { closed: { why: string | null } | null; typed: string; names: number; list: RowList; word: string; name: string; total: number; types: PartItem[]; onClose: () => void }) {
  const box = useRef<HTMLDialogElement>(null), field = useRef<HTMLInputElement>(null);
  const [q, setQ] = useState(typed), [fact, setFact] = useState<string | null>(null), [again, setAgain] = useState(0);
  const [got, setGot] = useState<{ key: string; data: AddAnswer | null } | null>(null);
  /** What was added while this is open, for the button at the bottom. */
  const [added, setAdded] = useState<ReadonlySet<string>>(new Set());
  const count = (id: string, on: boolean) => setAdded((was) => { const now = new Set(was); if (on) now.add(id); else now.delete(id); return now; });
  const find = wordsFor(chainOf(list.categoryKey, list.slug), q), key = `${find}|${fact}|${again}`;
  // One search at a time: a half word that is on its way keeps the database busy, also when nobody waits for it any more.
  const turn = useRef<Promise<unknown>>(Promise.resolve());
  useEffect(() => {
    let gone = false;
    const t = setTimeout(async () => {
      await Promise.race([turn.current, new Promise((r) => setTimeout(r, 4000))]);
      if (gone) return;
      const asked = turn.current = rowsToAdd(list.id, find, fact, !!list.sport, !!list.past), data = await asked;
      if (!gone) setGot({ key, data });
    }, find ? 220 : 0);
    return () => { gone = true; clearTimeout(t); };
  }, [key, list.id, find, fact, list.sport, list.past]);
  // Artists, films and so on that we only know by name: they become a thing, on this list, with the first tap.
  const kind = list.categoryKey ?? "", byName = kind === "artist" || TITLES.includes(kind);
  const [names, setNames] = useState<{ find: string; rows: KnownTitle[] }>({ find: "", rows: [] });
  const [taking, setTaking] = useState<number | null>(null), [failed, setFailed] = useState<string | null>(null), keys = useRef<Record<number, string>>({});
  useEffect(() => {
    if (!byName || find.length < 3) return;
    let gone = false;
    const t = setTimeout(() => void knownNames(find, kind).then((rows) => { if (!gone) setNames({ find, rows }); }, () => {}), 220);
    return () => { gone = true; clearTimeout(t); };
  }, [byName, kind, find]);
  const more = names.find === find && !fact ? names.rows : [];
  const take = async (n: KnownTitle) => {
    setTaking(n.qid); setFailed(null);
    const r = await logKnown((keys.current[n.qid] ??= newKey()), n.type, n.qid, n.name).catch(() => null);
    setTaking(null);
    if (!r?.ok) return setFailed(r?.error ?? "That didn\u2019t work. Check your connection and try again.");
    setNames((all) => ({ ...all, rows: all.rows.filter((x) => x.qid !== n.qid) }));
    count(`q${n.qid}`, true);
    // It is a thing of ours now, so it comes among the rows above, ticked.
    setAgain((a) => a + 1);
  };
  // On a computer you type at once. On a phone the keyboard would cover what there is to pick.
  useEffect(() => { if (window.matchMedia("(hover: hover) and (min-width: 1000px)").matches) field.current?.focus(); }, []);

  // A place that isn't on the list: out of our own source, from the map after a tap, or added by hand.
  const [self, setSelf] = useState(false), map = useMapSearch(list.id), here = got?.key === key ? got.data : null;
  // The map by itself, once we know that the list has little with these words. A tap on the button looks further.
  const live = useLive<Missing>(find, list.id, !self && !!here?.missing && !here.named && !list.sport && here.rows.length + here.missing.length < 5);
  const pressed = map.state?.q === find ? map.state : null, onMap = pressed ?? (live.rows ? { q: find, busy: false, rows: live.rows, error: null } : null);
  const isIn = (id: string, called: string) => { count(id, true); setSelf(false); setFact(null); if (called !== find) setQ(called); setAgain((a) => a + 1); };
  const adding = useAdd(list, isIn);
  // Added with one tap from the map or our own source, which don't know whether a track is indoor: one question, that can stay open.
  const [asking, setAsking] = useState<string | null>(null), picking = useAdd(list, (id, called) => { isIn(id, called); setAsking(id); }), question = got?.data?.asks?.[0];
  // What the map found and we have after all stands above already, or comes without the heading.
  const listed = new Set([...(got?.data?.rows.map((r) => r.entityId) ?? []), ...adding.gone, ...picking.gone]), ours = (onMap?.rows ?? []).filter((m) => m.have && !listed.has(m.have.id));
  const news = (onMap?.rows?.some((m) => !m.have) ? onMap.rows.filter((m) => !m.have) : got?.data?.missing ?? []).filter((m) => !adding.gone.includes(m.key) && !picking.gone.includes(m.key) && !(m.place === null && got?.data?.rows.some((r) => r.name === m.name)));
  // A bird or a car has no spot, so what somebody typed is enough. Not when it stands above already, or while names are still looked up.
  const named = !!got?.data?.named, called = find === find.toLowerCase() ? find.charAt(0).toUpperCase() + find.slice(1) : find, same = (s: string) => s.toLowerCase() === find.toLowerCase();
  const byHand = named && !(byName && names.find !== find) && !more.some((n) => same(n.name)) && !got?.data?.rows.some((r) => same(r.name)) && !news.some((m) => same(m.name));
  const data = got?.data, stale = got?.key !== key, chosen = types.find((t) => t.fact === fact);
  // Before a search, thousands of things from A to Z say little: then the makes or genres come first, unless we know what is near.
  const byType = !find && !chosen && types.length > 1 && !data?.near;
  // Ticked here: the row stays where it is, now with a check.
  const mark = (id: string, on: boolean) => (r: ListRow) => (r.entityId === id ? { ...r, done: on, logged: on, via: null } : r);
  const ticked = (id: string) => (on: boolean) => { count(id, on); setGot((g) => g?.data ? { ...g, data: { ...g.data, rows: g.data.rows.map(mark(id, on)), guests: g.data.guests?.map(mark(id, on)), had: g.data.had?.map(mark(id, on)) } } : g); };
  const guests = find ? data?.guests ?? [] : [], had = find ? data?.had ?? [] : [];
  const rows = (all: ListRow[], lost = false) => (
    <ul className="overflow-hidden rounded-card border border-edge bg-card">
      {all.map((r, i) => (
        <Fragment key={r.entityId}>
          <Row r={r} list={{ ...list, plus: true, had: lost, own: false, few: null, ranked: false }} i={i} onTicked={ticked(r.entityId)} />
          {r.entityId === asking && question?.answers && <li className="border-b border-line px-4 pb-4 pt-3 last:border-b-0"><OneQuestion key={asking} thing={asking} ask={question} /></li>}
        </Fragment>
      ))}
    </ul>
  );
  // Many at once: a list out of Notes or a file, which goes to this list.
  const [bring, setBring] = useState<FileTable | boolean>(false), many = !closed && !!kind;
  return (
    <Panel shown ref={box} aria-label={`Add ${word}`} onClose={onClose}>
      {self ? <div className="px-4 pb-4 pt-2 desk:pt-4"><AddYourself list={list} word={word} typed={named ? called : find} around={data?.around ?? null} asks={data?.asks ?? []} named={named} onAdded={isIn} onBack={() => setSelf(false)} /></div> : <div className="px-4 pb-4 pt-2 desk:pt-4">
        <h2 className="flex min-h-11 items-center font-display text-xl font-semibold tracking-[-0.02em]">Add to {name}</h2>
        <label className="mt-1 flex min-h-12 items-center gap-2 rounded-full border border-edge bg-pill px-3.5 text-mut focus-within:border-acc">
          <MagnifyingGlass size={20} className="shrink-0" aria-hidden />
          <input ref={field} value={q} onChange={(e) => setQ(e.target.value)} type="search" onPaste={(e) => { const got = many ? pastedTable(e.clipboardData.getData("text/plain")) : null; if (got) { e.preventDefault(); setBring(got.table); } }} autoComplete="off" enterKeyHint="search" placeholder={known ? searchNames(known) : byName ? "Search by name" : `Search all ${total.toLocaleString("en")}`} aria-label={`Search ${word} to add`}
            className="min-w-0 flex-1 bg-transparent text-base text-ink outline-none placeholder:text-mut [&::-webkit-search-cancel-button]:hidden" />
          {q && <button type="button" onClick={() => setQ("")} aria-label="Clear search" className="relative -mr-1.5 inline-flex size-9 items-center justify-center after:absolute after:-inset-1"><X size={16} /></button>}
        </label>
        {many && !q && !chosen && (
          <button type="button" onClick={() => setBring(true)} className="mt-1 flex min-h-11 items-center gap-2 px-1 text-[15px] font-medium text-acc"><ClipboardText size={19} aria-hidden />Paste a list</button>
        )}
        {chosen && (
          <button type="button" aria-label={`${chosen.name}, show all again`} onClick={() => setFact(null)}
            className="tap-tall mt-3 inline-flex min-h-10 items-center gap-1.5 rounded-full border border-ink bg-ink px-3.5 text-sm font-medium text-bg">{chosen.name}<X size={13} weight="bold" aria-hidden /></button>
        )}
        <div key={fact} aria-busy={stale} className={`mt-3 h-[50dvh] overflow-y-auto overscroll-contain transition-opacity ${stale && got ? "opacity-60" : ""}`}>
          {got === null ? <div role="status" aria-label="Loading" className="h-44 animate-pulse rounded-card bg-segb/60" />
            : !data ? <p className="flex min-h-14 items-center justify-between gap-3 px-1 text-[15px] text-mut">That didn&rsquo;t load.<button type="button" onClick={() => setAgain(again + 1)} className="min-h-11 font-medium text-acc">Try again</button></p>
            : byType ? (
              <ul className="overflow-hidden rounded-card border border-edge bg-card">
                {types.map((t) => (
                  <li key={t.id} className="border-b border-line last:border-b-0">
                    <button type="button" onClick={() => setFact(t.fact!)} className="flex min-h-14 w-full items-center gap-3 px-4 text-left">
                      <span className="min-w-0 flex-1 truncate font-medium">{t.name}</span><span className="text-sm tabular-nums text-mut">{t.members.toLocaleString("en")}</span><CaretRight size={14} className="text-mut" aria-hidden />
                    </button>
                  </li>
                ))}
              </ul>
            )
            : !data.rows.length && (more.length || guests.length || had.length) ? null
            : !data.rows.length ? <p className="px-1 py-3 text-[15px] text-mut">{find ? <>Nothing here is called &ldquo;{find}&rdquo;.{closed?.why && <span className="mt-1 block">{closed.why}.</span>}</> : "You have them all."}</p>
            : (
              <>
                {data.near && <h3 className="px-1 pb-1.5 pt-1 text-sm font-medium text-mut">Around {data.near}</h3>}
                {rows(data.rows)}
                {data.more && <p className="px-1 pt-3 text-center text-sm text-mut">{find ? "Type more to find the rest" : "Search to find the rest"}</p>}
              </>
            )}
          {/* It lost its star. Who went while it had one has it on theirs from now on. */}
          {had.length > 0 && <div className={data?.rows.length ? "mt-3" : ""}>{rows(had, true)}</div>}
          {/* No home of this sport, so not on the list. Who saw it there has it on theirs from now on. */}
          {guests.length > 0 && <div className={data?.rows.length ? "mt-4" : ""}><h3 className="px-1 pb-1.5 text-sm font-medium text-mut">Other venues</h3>{rows(guests)}</div>}
          {data && more.length > 0 && (
            <ul className={`overflow-hidden rounded-card border border-edge bg-card ${data.rows.length ? "mt-3" : ""}`}>
              {more.map((n) => (
                <li key={n.qid} className="border-b border-line last:border-b-0">
                  <button type="button" disabled={taking !== null} onClick={() => void take(n)} className={`flex min-h-14 w-full items-center gap-3 px-4 text-left ${taking === n.qid ? "animate-pulse" : ""}`}>
                    <CategoryTile categoryKey={n.type} size={32} />
                    <span className="min-w-0 flex-1 py-2"><span className="line-clamp-2 font-medium">{n.name}</span>{n.about && <span className="block truncate text-sm text-mut">{n.about}</span>}</span>
                    <Plus size={18} weight="bold" className="shrink-0 text-tk" aria-hidden />
                  </button>
                </li>
              ))}
            </ul>
          )}
          {closed && data && !data.missing && find && !stale && !data.rows.length && !more.length && !guests.length && !had.length && <div className="mt-2"><LogAnyway name={find} onOpen={() => box.current?.close()} /></div>}
          {data?.missing && find && !stale && (
            <>
              {ours.length > 0 && <div className="mt-3"><MissingRows rows={ours} list={list} adding={adding} /></div>}
              {news.length > 0 && (
                <div className={data.rows.length ? "mt-4" : ""}><h3 className="px-1 pb-1.5 text-sm font-medium text-mut">Not on the list yet</h3>
                  <MissingRows rows={news} list={list} adding={picking} /></div>
              )}
              {(adding.error ?? picking.error) && <p role="alert" className="px-1 pt-2 text-sm">{adding.error ?? picking.error}</p>}
              <div className="mt-2">
                {/* The map knows streets and buildings, no runs. */}
                {list.sport || named ? null : live.busy && !pressed ? <p role="status" className="flex min-h-11 items-center px-1 text-sm text-mut">Searching the map</p>
                  : !onMap?.rows ? <LinkRow icon={<MapPin size={17} weight="bold" aria-hidden />} disabled={onMap?.busy} onClick={() => void map.look(find)}>{onMap?.busy ? "Searching the map" : "Search the map"}</LinkRow>
                  : <p className="px-1 py-1.5 text-sm text-mut">{ours.length || onMap.rows.some((m) => !m.have) ? <MapCredit live={!pressed} /> : onMap.rows.length ? "The map has no others." : "Not on the map either."}</p>}
                {!pressed && onMap && <LinkRow icon={<MapPin size={17} weight="bold" aria-hidden />} onClick={() => void map.look(find)}>Search the whole map</LinkRow>}
                {onMap?.error && <p role="alert" className="px-1 pb-1 text-sm">{onMap.error}</p>}
                {/* A city only by its name on the map: other things are counted in it, so nobody draws one by hand. */}
                {byHand && <LinkRow icon={<Plus size={17} weight="bold" aria-hidden />} disabled={!!adding.busy} onClick={() => (data.asks?.length ? setSelf(true) : void adding.add(`name ${find}`, "name", null, called))}>Add &ldquo;{called}&rdquo;</LinkRow>}
                {list.categoryKey !== "city" && !named && <LinkRow icon={<Plus size={17} weight="bold" aria-hidden />} onClick={() => setSelf(true)}>Add it yourself</LinkRow>}
              </div>
            </>
          )}
          {failed && <p role="status" className="px-1 pt-2 text-sm">{failed}</p>}
        </div>
        {/* Every tick is saved already; this only says so, and closes. */}
        <button type="button" onClick={() => box.current?.close()} className="btn mt-3 w-full rounded-full!">Done{added.size > 0 && `, ${added.size} added`}</button>
      </div>}
      {bring && <Suspense><BringIn pasted={bring === true ? undefined : bring} goes={{ here: { id: list.id, kind }, onDone: () => box.current?.close() }} onClose={() => setBring(false)} /></Suspense>}
    </Panel>
  );
}
