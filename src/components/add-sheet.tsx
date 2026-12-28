"use client";

import { useEffect, useRef, useState } from "react";
import { CaretRight, MagnifyingGlass, Plus, X } from "@phosphor-icons/react";
import { knownNames, logKnown, type KnownTitle } from "@/app/log-actions";
import { CategoryTile } from "@/components/icon";
import { Row, type RowList } from "@/components/list-row";
import { Panel } from "@/components/panel";
import type { AddAnswer } from "@/lib/data";
import type { PartItem } from "@/lib/list-parts";
import { searchNames } from "@/lib/categories";
import { TITLES } from "@/lib/own-lists";
import { newKey } from "@/lib/waiting";

/** Null when it didn't load. A search that is typed over is left. */
const rowsToAdd = (list: string, q: string, fact: string | null, signal: AbortSignal): Promise<AddAnswer | null> =>
  fetch("/places/to-add", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ list, q, fact }), signal })
    .then((r) => (r.ok ? r.json() as Promise<AddAnswer> : null), () => null).catch(() => null);

/** A list with only what you logged grows here: search all we know, or start from what is near or from a type. Stays open, so several go in a row. */
export function AddButton({ list, word, name, total, types, names = 0 }: { list: RowList; /** How many more can be found by name. */ names?: number; /** "a car". */ word: string; name: string; total: number; types: PartItem[] }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" aria-haspopup="dialog" onClick={() => setOpen(true)}
        className="flex min-h-11 min-w-0 flex-1 items-center gap-2 rounded-tabs bg-tint px-3.5 text-base font-semibold text-tk">
        <Plus size={16} weight="bold" aria-hidden /><span className="truncate">Add {word}</span>
      </button>
      {open && <AddPanel list={list} word={word} name={name} total={total} names={names} types={types} onClose={() => setOpen(false)} />}
    </>
  );
}

function AddPanel({ list, word, name, total, names: known, types, onClose }: { names: number; list: RowList; word: string; name: string; total: number; types: PartItem[]; onClose: () => void }) {
  const box = useRef<HTMLDialogElement>(null), field = useRef<HTMLInputElement>(null);
  const [q, setQ] = useState(""), [fact, setFact] = useState<string | null>(null), [again, setAgain] = useState(0);
  const [got, setGot] = useState<{ key: string; data: AddAnswer | null } | null>(null);
  /** What was added while this is open, for the button at the bottom. */
  const [added, setAdded] = useState<ReadonlySet<string>>(new Set());
  const find = q.trim(), key = `${find}|${fact}|${again}`;
  useEffect(() => {
    const stop = new AbortController();
    const t = setTimeout(async () => {
      const data = await rowsToAdd(list.id, find, fact, stop.signal);
      if (!stop.signal.aborted) setGot({ key, data });
    }, find ? 220 : 0);
    return () => { stop.abort(); clearTimeout(t); };
  }, [key, list.id, find, fact]);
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

  const data = got?.data, stale = got?.key !== key, chosen = types.find((t) => t.fact === fact);
  // Before a search, thousands of things from A to Z say little: then the makes or genres come first, unless we know what is near.
  const byType = !find && !chosen && types.length > 1 && !data?.near;
  const count = (id: string, on: boolean) => setAdded((was) => { const now = new Set(was); if (on) now.add(id); else now.delete(id); return now; });
  // Ticked here: the row stays where it is, now with a check.
  const ticked = (id: string) => (on: boolean) => { count(id, on); setGot((g) => g?.data ? { ...g, data: { ...g.data, rows: g.data.rows.map((r) => (r.entityId === id ? { ...r, done: on, logged: on, via: null } : r)) } } : g); };
  return (
    <Panel shown ref={box} aria-label={`Add ${word}`} onClose={onClose}>
      <div className="px-4 pb-4 pt-2 desk:pt-4">
        <h2 className="flex min-h-11 items-center font-display text-xl font-semibold tracking-[-0.02em]">Add to {name}</h2>
        <label className="mt-1 flex min-h-12 items-center gap-2 rounded-full border border-edge bg-pill px-3.5 text-mut focus-within:border-acc">
          <MagnifyingGlass size={20} className="shrink-0" aria-hidden />
          <input ref={field} value={q} onChange={(e) => setQ(e.target.value)} type="search" autoComplete="off" enterKeyHint="search" placeholder={known ? searchNames(known) : byName ? "Search by name" : `Search all ${total.toLocaleString("en")}`} aria-label={`Search ${word} to add`}
            className="min-w-0 flex-1 bg-transparent text-base text-ink outline-none placeholder:text-mut [&::-webkit-search-cancel-button]:hidden" />
          {q && <button type="button" onClick={() => setQ("")} aria-label="Clear search" className="relative -mr-1.5 inline-flex size-9 items-center justify-center after:absolute after:-inset-1"><X size={16} /></button>}
        </label>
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
            : !data.rows.length && more.length ? null
            : !data.rows.length ? <p className="px-1 py-3 text-[15px] text-mut">{find ? <>Nothing here is called &ldquo;{find}&rdquo;.</> : "You have them all."}</p>
            : (
              <>
                {data.near && <h3 className="px-1 pb-1.5 pt-1 text-sm font-medium text-mut">Around {data.near}</h3>}
                <ul className="overflow-hidden rounded-card border border-edge bg-card">
                  {data.rows.map((r, i) => <Row key={r.entityId} r={r} list={{ ...list, plus: true, own: false, few: null, ranked: false }} i={i} onTicked={ticked(r.entityId)} />)}
                </ul>
                {data.more && <p className="px-1 pt-3 text-center text-sm text-mut">{find ? "Type more to find the rest" : "Search to find the rest"}</p>}
              </>
            )}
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
          {failed && <p role="status" className="px-1 pt-2 text-sm">{failed}</p>}
        </div>
        {/* Every tick is saved already; this only says so, and closes. */}
        <button type="button" onClick={() => box.current?.close()} className="btn mt-3 w-full rounded-full!">Done{added.size > 0 && `, ${added.size} added`}</button>
      </div>
    </Panel>
  );
}
