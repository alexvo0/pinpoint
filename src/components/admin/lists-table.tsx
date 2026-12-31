"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { useSearchParams } from "next/navigation";
import { MagnifyingGlass } from "@phosphor-icons/react";
import { saveLists } from "@/app/admin/actions";
import { Bar } from "@/components/admin/draft-parts";
import { FilterPick } from "@/components/admin/filter-pick";
import { useAct } from "@/components/admin/shell";
import { Card, check, inputClass, ListState, Pill, secondary } from "@/components/admin/ui";
import { CategoryTile } from "@/components/icon";
import { answersOf, FILTERS, filterLists, LABEL, SHOWN, shownIn, SORTS, type Filter, type Picked, type Sort } from "@/lib/admin-lists";
import type { AdminListRow, Option } from "@/lib/admin-types";
import { catalogueName, headingOf } from "@/lib/categories";
import type { Fields } from "@/lib/facts";
import { APP_NAME } from "@/lib/site";

const num = (n: number) => n.toLocaleString("en");
const EXPLORE: Option[] = [{ key: "usual", name: "In its usual place" }, { key: "always", name: SHOWN.always }, { key: "badge", name: SHOWN.badge }];
const nameOf = (l: AdminListRow) => (l.yours_first ? catalogueName(l.type, l.name) : l.name);
/** What it is, how long, and by whom when that isn't us. */
const line = (l: AdminListRow) => [
  l.yours_first ? `Catalogue${nameOf(l) === l.name ? "" : `, followed as ${l.name}`}` : l.part_of ? `Part of ${l.part_of}` : null,
  `${num(l.things)} things`, l.names ? `${num(l.names)} to search` : null, l.by && l.by !== APP_NAME ? `by ${l.by}` : null, l.followers ? `${num(l.followers)} following` : null,
].filter(Boolean).join(", ");

/** All lists of the back-end, with filters that answer at once and stand in the address. */
export function ListsTable({ lists, themes, noPlace }: { lists: AdminListRow[]; themes: Option[]; /** Comes later, because counting it is slow. */ noPlace: Promise<Record<string, number>> }) {
  const sp = useSearchParams(), { act, pending } = useAct();
  const lab = sp.get("lab") ?? "a";
  const [picked, setPicked] = useState<Picked>(() => Object.fromEntries(FILTERS.flatMap((f) => { const v = sp.get(f); return v ? [[f, v]] : []; })));
  const [q, setQ] = useState(sp.get("q") ?? ""), [sort, setSort] = useState<Sort>(() => { const s = sp.get("sort"); return s && s in SORTS ? (s as Sort) : "az"; });
  const [spots, setSpots] = useState<Record<string, number>>({});
  useEffect(() => { let on = true; Promise.resolve(noPlace).then((n) => { if (on) setSpots(n); }).catch(() => {}); return () => { on = false; }; }, [noPlace]);
  const rows = useMemo(() => lists.map((l) => ({ ...l, no_place: spots[l.id] })), [lists, spots]);
  // In the address, so going back to it, or a link to it, shows the same.
  useEffect(() => {
    const u = new URLSearchParams();
    if (lab !== "a") u.set("lab", lab);
    for (const f of FILTERS) if (picked[f]) u.set(f, picked[f]);
    if (q.trim()) u.set("q", q.trim());
    if (sort !== "az") u.set("sort", sort);
    const next = u.size ? `?${u}` : "";
    try { sessionStorage.setItem("admin-lists", next); } catch {}
    if (next !== location.search) window.history.replaceState(null, "", `${location.pathname}${next}`);
  }, [picked, q, sort, lab]);
  const shown = filterLists(rows, picked, q, sort), any = !!q.trim() || FILTERS.some((f) => picked[f]);
  const names = { themes, category: headingOf };
  const pick = (f: Filter) => (v: string) => setPicked((p) => ({ ...p, [f]: v || undefined, ...(f === "theme" ? { category: undefined } : {}) }));
  const clear = () => { setPicked({}); setQ(""); };

  const [several, setSeveral] = useState(false), [ticked, setTicked] = useState<string[]>([]);
  const chosen = shown.filter((l) => ticked.includes(l.id) && !l.people);
  const stop = () => { setSeveral(false); setTicked([]); };
  const save = (fields: Fields, only: AdminListRow[], done: string) => act(() => saveLists(only.map((l) => l.id), fields), done, { then: stop });

  const picks = FILTERS.map((f) => <FilterPick key={f} label={LABEL[f]} value={picked[f] ?? ""} items={answersOf(rows, f, picked, q, names)} pick={pick(f)} />);
  const search = (
    <label className="relative block min-w-0 flex-1">
      <span className="sr-only">Find a list</span><MagnifyingGlass size={18} aria-hidden className="absolute left-3 top-3.5 text-mut" />
      <input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Find a list" autoComplete="off" className={`${inputClass} pl-9`} />
    </label>
  );
  const table = (
    <>
      <div className="mb-2 mt-2 flex min-h-11 items-center justify-between gap-3 text-sm text-mut">
        <span aria-live="polite">{any ? `${num(shown.length)} of ${num(lists.length)} lists` : `${num(lists.length)} lists`}{any && <button type="button" onClick={clear} className="ml-2 min-h-11 font-medium text-tk underline">Show all</button>}</span>
        <span className="flex items-center gap-2">
          <button type="button" onClick={() => (several ? stop() : setSeveral(true))} className="min-h-11 px-2 text-[15px] font-medium text-ink">{several ? "Stop selecting" : "Select"}</button>
          <FilterPick total label="Order" value={sort} items={Object.entries(SORTS).map(([key, name]) => ({ key, name }))} pick={(v) => setSort(v as Sort)} />
        </span>
      </div>
      <Card className="overflow-hidden">
        <ul>
          {shown.map((l) => {
            const inside = (
              <>
                <CategoryTile categoryKey={l.type} look={{ icon: l.icon, hue: l.hue }} />
                <span className="min-w-0 flex-[1_1_60%] sm:flex-1"><span className="block truncate font-medium">{nameOf(l)}</span><span className="block text-sm text-mut">{line(l)}</span></span>
                <span className="flex flex-wrap gap-1.5 pl-[52px] empty:hidden sm:shrink-0 sm:pl-0">
                  {!!l.no_place && <Pill tone="amber">{num(l.no_place)} without a place</Pill>}
                  {shownIn(l) === "always" && <Pill tone="violet">Always in Explore</Pill>}
                  {shownIn(l) === "badge" && <Pill tone="grey">Only a badge</Pill>}
                  {l.popular && <Pill tone="violet">Popular</Pill>}
                  {(!l.live || ["waiting", "declined", "unchecked"].includes(l.review)) && <ListState live={l.live} review={l.review} />}
                </span>
              </>
            ), row = "flex min-h-16 w-full flex-wrap items-center gap-x-3 gap-y-1.5 px-4 py-2.5 hover:bg-bg sm:flex-nowrap";
            return (
              <li key={l.id} className="border-b border-line last:border-b-0">
                {several ? <label className={`${row} ${l.people ? "opacity-50" : "cursor-pointer"}`}><input type="checkbox" className={check} disabled={l.people} checked={ticked.includes(l.id)} onChange={(e) => setTicked((t) => (e.target.checked ? [...t, l.id] : t.filter((x) => x !== l.id)))} />{inside}</label>
                  : <Link href={`/admin/lists/${l.id}`} className={row}>{inside}</Link>}
              </li>
            );
          })}
          {!shown.length && <li className="px-4 py-10 text-center text-mut">No list fits all of this. <button type="button" onClick={clear} className="min-h-11 font-medium text-tk underline">Show all</button></li>}
        </ul>
      </Card>
      {several && (
        <Bar>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <span className="flex items-center gap-3"><b className="font-semibold">{chosen.length === 1 ? "1 list" : `${chosen.length} lists`}</b>
              <button type="button" className="min-h-11 text-[15px] font-medium text-tk underline" onClick={() => setTicked(chosen.length ? [] : shown.filter((l) => !l.people).map((l) => l.id))}>{chosen.length ? "None" : `All ${shown.filter((l) => !l.people).length}`}</button></span>
            <span className="flex flex-wrap gap-2">
              <Change label="Theme" off={pending || !chosen.length} items={[...themes, { key: "same", name: "The same as its category" }]} pick={(k) => save({ themes: k === "same" ? null : [k] }, chosen, `Theme changed on ${chosen.length} lists`)} />
              <Change label="In Explore" off={pending || !chosen.length} items={EXPLORE} pick={(k) => {
                // Only a part can always be shown: a big list is there already.
                const on = k === "always" ? chosen.filter((l) => l.part_of_id) : chosen;
                if (on.length) save({ quiet: k === "badge", famous: k === "always" }, on, `Changed on ${on.length} lists${on.length < chosen.length ? `. ${chosen.length - on.length} show already` : ""}`);
              }} />
              <button type="button" onClick={stop} className={secondary}>Done</button>
            </span>
          </div>
        </Bar>
      )}
    </>
  );

  if (lab === "b") return (
    <div className="grid items-start gap-6 desk:grid-cols-[220px_minmax(0,1fr)]">
      <div className="hidden desk:block">
        {FILTERS.map((f) => (
          <fieldset key={f} className="mb-5"><legend className="mb-1 text-sm font-medium text-mut">{LABEL[f]}</legend>
            {answersOf(rows, f, picked, q, names).slice(0, f === "category" ? 8 : 20).map((a) => (
              <button key={a.key} type="button" aria-pressed={picked[f] === a.key} onClick={() => pick(f)(picked[f] === a.key ? "" : a.key)}
                className={`flex min-h-9 w-full items-center justify-between gap-2 rounded-tile px-2.5 text-left text-[15px] ${picked[f] === a.key ? "bg-ink font-medium text-bg" : "hover:bg-segb"}`}><span className="truncate">{a.name}</span><span className="text-sm tabular-nums opacity-60">{a.n}</span></button>
            ))}
            {f === "category" && <span className="block px-2.5 pt-1 text-sm font-medium text-tk underline">All categories</span>}
          </fieldset>
        ))}
      </div>
      <div className="min-w-0"><div className="mb-1 flex">{search}</div>{table}</div>
    </div>
  );
  if (lab === "c") return (
    <>
      <div className="flex">{search}</div>
      <div className="-mx-4 mt-3 flex gap-1 overflow-x-auto px-4 [scrollbar-width:none] desk:mx-0 desk:flex-wrap desk:px-0">
        {[{ key: "", name: "All", n: lists.length }, ...answersOf(rows, "theme", picked, q, names)].map((a) => <button key={a.key} type="button" onClick={() => pick("theme")(a.key)} className={`min-h-10 shrink-0 rounded-tile px-3.5 text-[15px] font-medium ${(picked.theme ?? "") === a.key ? "bg-segb text-ink" : "text-mut"}`}>{a.name} <span className="font-normal tabular-nums opacity-70">{a.n}</span></button>)}
      </div>
      <div className="-mx-4 mb-1 mt-2 flex gap-2 overflow-x-auto px-4 [scrollbar-width:none] desk:mx-0 desk:px-0">{picks.slice(1)}</div>
      {table}
    </>
  );
  return (
    <>
      <div className="flex">{search}</div>
      <div className="-mx-4 mb-1 mt-3 flex gap-2 overflow-x-auto px-4 [scrollbar-width:none] desk:mx-0 desk:flex-wrap desk:px-0">{picks}</div>
      {table}
    </>
  );
}

/** One change for all chosen lists, at once. */
function Change({ label, items, pick, off }: { label: string; items: Option[]; pick: (k: string) => void; off: boolean }) {
  return (
    <select aria-label={label} value="" disabled={off} onChange={(e) => pick(e.target.value)} className={`${inputClass} !w-auto max-w-[180px] font-medium disabled:opacity-50`}>
      <option value="" disabled>{label}</option>
      {items.map((i) => <option key={i.key} value={i.key}>{i.name}</option>)}
    </select>
  );
}
