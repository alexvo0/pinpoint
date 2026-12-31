"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { useSearchParams } from "next/navigation";
import { MagnifyingGlass } from "@phosphor-icons/react";
import { FilterPick } from "@/components/admin/filter-pick";
import { Card, inputClass, ListState, Pill } from "@/components/admin/ui";
import { CategoryTile } from "@/components/icon";
import { answersOf, FILTERS, filterLists, LABEL, shownIn, SORTS, type Filter, type Picked, type Sort } from "@/lib/admin-lists";
import type { AdminListRow, Option } from "@/lib/admin-types";
import { catalogueName, headingOf } from "@/lib/categories";
import { APP_NAME } from "@/lib/site";

const num = (n: number) => n.toLocaleString("en");
const nameOf = (l: AdminListRow) => (l.yours_first ? catalogueName(l.type, l.name) : l.name);
/** What it is, how long, and by whom when that isn't us. */
const line = (l: AdminListRow) => [
  l.yours_first ? `Catalogue${nameOf(l) === l.name ? "" : `, followed as ${l.name}`}` : l.part_of ? `Part of ${l.part_of}` : null,
  `${num(l.things)} things`, l.names ? `${num(l.names)} to search` : null, l.by && l.by !== APP_NAME ? `by ${l.by}` : null, l.followers ? `${num(l.followers)} following` : null,
].filter(Boolean).join(", ");

/** All lists of the back-end, with filters that answer at once and stand in the address. */
export function ListsTable({ lists, themes, noPlace }: { lists: AdminListRow[]; themes: Option[]; /** Comes later, because counting it is slow. */ noPlace: Promise<Record<string, number>> }) {
  const sp = useSearchParams();
  const [picked, setPicked] = useState<Picked>(() => Object.fromEntries(FILTERS.flatMap((f) => { const v = sp.get(f); return v ? [[f, v]] : []; })));
  const [q, setQ] = useState(sp.get("q") ?? ""), [sort, setSort] = useState<Sort>(() => { const s = sp.get("sort"); return s && s in SORTS ? (s as Sort) : "az"; });
  const [spots, setSpots] = useState<Record<string, number>>({});
  useEffect(() => { let on = true; Promise.resolve(noPlace).then((n) => { if (on) setSpots(n); }).catch(() => {}); return () => { on = false; }; }, [noPlace]);
  const rows = useMemo(() => lists.map((l) => ({ ...l, no_place: spots[l.id] })), [lists, spots]);
  // In the address, so going back to it, or a link to it, shows the same.
  useEffect(() => {
    const u = new URLSearchParams();
    for (const f of FILTERS) if (picked[f]) u.set(f, picked[f]);
    if (q.trim()) u.set("q", q.trim());
    if (sort !== "az") u.set("sort", sort);
    const next = u.size ? `?${u}` : "";
    try { sessionStorage.setItem("admin-lists", next); } catch {}
    if (next !== location.search) window.history.replaceState(null, "", `${location.pathname}${next}`);
  }, [picked, q, sort]);
  const shown = filterLists(rows, picked, q, sort), any = !!q.trim() || FILTERS.some((f) => picked[f]);
  const names = { themes, category: headingOf };
  const pick = (f: Filter) => (v: string) => setPicked((p) => ({ ...p, [f]: v || undefined, ...(f === "theme" ? { category: undefined } : {}) }));
  const clear = () => { setPicked({}); setQ(""); };

  const inTheme = [{ key: "", name: "All", n: filterLists(rows, { ...picked, theme: undefined }, q, sort).length }, ...answersOf(rows, "theme", picked, q, names)];
  const picks = FILTERS.filter((f) => f !== "theme").map((f) => <FilterPick key={f} label={LABEL[f]} value={picked[f] ?? ""} items={answersOf(rows, f, picked, q, names)} pick={pick(f)} />);
  return (
    <>
      <label className="relative block">
        <span className="sr-only">Find a list</span><MagnifyingGlass size={18} aria-hidden className="absolute left-3 top-3.5 text-mut" />
        <input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Find a list" autoComplete="off" className={`${inputClass} pl-9`} />
      </label>
      <div role="group" aria-label={LABEL.theme} className="-mx-4 mt-3 flex gap-1 overflow-x-auto px-4 [scrollbar-width:none] desk:mx-0 desk:flex-wrap desk:px-0">
        {inTheme.map((t) => (
          <button key={t.key} type="button" aria-pressed={(picked.theme ?? "") === t.key} onClick={() => pick("theme")(t.key)}
            className={`min-h-11 shrink-0 rounded-tile px-3.5 text-[15px] font-medium desk:min-h-10 ${(picked.theme ?? "") === t.key ? "bg-segb text-ink" : "text-mut hover:text-ink"}`}>{t.name} <span className="font-normal tabular-nums">{num(t.n)}</span></button>
        ))}
      </div>
      <div className="-mx-4 mb-1 mt-2 flex gap-2 overflow-x-auto px-4 [scrollbar-width:none] desk:mx-0 desk:flex-wrap desk:px-0">{picks}</div>
      <div className="mb-2 mt-2 flex min-h-11 items-center justify-between gap-3 text-sm text-mut">
        <span aria-live="polite">{any ? `${num(shown.length)} of ${num(lists.length)} lists` : `${num(lists.length)} lists`}{any && <button type="button" onClick={clear} className="ml-2 min-h-11 font-medium text-tk underline">Show all</button>}</span>
        <FilterPick total label="Order" value={sort} items={Object.entries(SORTS).map(([key, name]) => ({ key, name }))} pick={(v) => setSort(v as Sort)} />
      </div>
      <Card className="overflow-hidden">
        <ul>
          {shown.map((l) => (
              <li key={l.id} className="border-b border-line last:border-b-0">
                <Link href={`/admin/lists/${l.id}`} className="flex min-h-16 flex-wrap items-center gap-x-3 gap-y-1.5 px-4 py-2.5 hover:bg-bg sm:flex-nowrap">
                  <CategoryTile categoryKey={l.type} look={{ icon: l.icon, hue: l.hue }} />
                  <span className="min-w-0 flex-[1_1_60%] sm:flex-1"><span className="block truncate font-medium">{nameOf(l)}</span><span className="block text-sm text-mut">{line(l)}</span></span>
                  <span className="flex flex-wrap gap-1.5 pl-[52px] empty:hidden sm:shrink-0 sm:pl-0">
                    {!!l.no_place && <Pill tone="amber">{num(l.no_place)} without a place</Pill>}
                    {shownIn(l) === "always" && <Pill tone="violet">Always in Explore</Pill>}
                    {shownIn(l) === "badge" && <Pill tone="grey">Only a badge</Pill>}
                    {l.popular && <Pill tone="violet">Popular</Pill>}
                    {(!l.live || ["waiting", "declined", "unchecked"].includes(l.review)) && <ListState live={l.live} review={l.review} />}
                  </span>
                </Link>
              </li>
          ))}
          {!shown.length && <li className="px-4 py-10 text-center text-mut">No list fits all of this. <button type="button" onClick={clear} className="min-h-11 font-medium text-tk underline">Show all</button></li>}
        </ul>
      </Card>
    </>
  );
}
