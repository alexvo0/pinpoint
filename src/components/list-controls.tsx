"use client";

import { useOptimistic, useRef, useState, useTransition } from "react";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { CaretDown, FunnelSimple, MagnifyingGlass, X } from "@phosphor-icons/react";
import { setPart } from "@/app/actions";

type Sort = { key: string; label: string };

/** Address of this page with some list settings changed; keeps the rest (such as ?l= on Home). */
export function useHref() {
  const path = usePathname();
  const sp = useSearchParams();
  return (change: Record<string, string | null>) => {
    const next = new URLSearchParams(sp.toString());
    // Any other change starts the list from the top again.
    if (!("from" in change)) next.delete("from");
    for (const [k, v] of Object.entries(change)) {
      if (v === null || v === "") next.delete(k); else next.set(k, v);
    }
    const qs = next.toString();
    return qs ? `${path}?${qs}` : path;
  };
}

/** Chips that choose which part of the list counts. Signed in, the choice is kept for you. */
export function PartChips({ listId, parts, part, signedIn, continent = null, subparts = [] }: {
  listId: string; parts: { id: string; name: string }[]; part: string | null; signedIn: boolean;
  continent?: string | null; subparts?: { id: string; name: string }[];
}) {
  const href = useHref();
  const router = useRouter();
  const path = usePathname();
  const [pending, start] = useTransition();
  const [chosen, setChosen] = useOptimistic(part);
  const choose = (id: string | null) => start(async () => {
    setChosen(id);
    if (!signedIn) { router.replace(href({ part: id, all: null }), { scroll: false }); return; }
    await setPart(listId, id, path);
    router.refresh();
  });
  // A country chosen inside a continent keeps the continent chip lit.
  const inSub = subparts.some((p) => p.id === chosen);
  const chip = (id: string | null, name: string, small = false) => {
    const on = chosen === id || (!small && inSub && id === continent);
    return (
      <button key={id ?? "all"} type="button" aria-pressed={on} onClick={() => choose(id)}
        className={`${small ? "min-h-9 px-3 text-[13px]" : "min-h-10 px-3.5 text-sm"} shrink-0 rounded-full border font-medium transition-colors ${on ? "border-ink bg-ink text-bg" : "border-cl bg-card text-ink hover:bg-bg"}`}>
        {name}
      </button>
    );
  };
  const row = "-mx-4 flex gap-2 overflow-x-auto px-4 pb-1 [scrollbar-width:none] desk:mx-0 desk:flex-wrap desk:px-0";
  const cont = parts.find((p) => p.id === continent);
  return (
    <div aria-busy={pending}>
      <div role="group" aria-label="Which part of the list counts" className={row}>
        {chip(null, "Whole list")}
        {parts.map((p) => chip(p.id, p.name))}
      </div>
      {cont && subparts.length > 1 && (
        <div role="group" aria-label={`Countries in ${cont.name}`} className={`${row} mt-2`}>
          {chip(cont.id, `All of ${cont.name}`, true)}
          {subparts.map((p) => chip(p.id, p.name, true))}
        </div>
      )}
    </div>
  );
}

/** Search inside a long list. Runs on the server, so it finds names that aren't on screen yet. */
export function ListSearch({ q }: { q: string }) {
  const href = useHref();
  const router = useRouter();
  const [v, setV] = useState(q);
  const t = useRef<ReturnType<typeof setTimeout> | null>(null);
  const go = (val: string) => {
    setV(val);
    if (t.current) clearTimeout(t.current);
    t.current = setTimeout(() => router.replace(href({ q: val.trim() || null }), { scroll: false }), 250);
  };
  return (
    <label className="flex min-h-11 items-center gap-2 rounded-tabs border border-cl bg-card px-3 text-mut focus-within:border-acc">
      <MagnifyingGlass size={19} aria-hidden />
      <input value={v} onChange={(e) => go(e.target.value)} placeholder="Search in this list" aria-label="Search in this list"
        autoComplete="off" enterKeyHint="search" className="min-w-0 flex-1 bg-transparent text-base text-ink outline-none focus-visible:outline-none placeholder:text-mut" />
      {v && <button type="button" onClick={() => go("")} aria-label="Clear search" className="-mr-1 inline-flex size-9 items-center justify-center"><X size={16} /></button>}
    </label>
  );
}

function Menu({ label, icon, items, current, param, align = "right" }: {
  label: string; icon?: React.ReactNode; items: Sort[]; current: string; param: string; align?: "left" | "right";
}) {
  const href = useHref();
  const ref = useRef<HTMLDetailsElement>(null);
  return (
    <details ref={ref} className="relative">
      <summary className="flex min-h-10 cursor-pointer list-none items-center gap-1.5 rounded-full px-2 text-sm font-medium text-ink [&::-webkit-details-marker]:hidden">
        {icon}{label}<CaretDown size={13} weight="bold" aria-hidden />
      </summary>
      <ul role="menu" className={`glass absolute ${align === "left" ? "left-0" : "right-0"} z-30 mt-1 w-max min-w-48 max-w-[calc(100vw-32px)] overflow-hidden rounded-tabs border border-cl py-1`}>
        {items.map((i) => (
          <li key={i.key} role="none">
            <Link role="menuitemradio" aria-checked={i.key === current} replace scroll={false}
              href={href({ [param]: i.key === "all" ? null : i.key, all: null })}
              onClick={() => ref.current?.removeAttribute("open")}
              className={`flex min-h-11 items-center px-4 text-sm ${i.key === current ? "font-semibold text-acc" : "text-ink hover:bg-bg"}`}>
              {i.label}
            </Link>
          </li>
        ))}
      </ul>
    </details>
  );
}

/** Order and filter. A filter shows as a chip with a cross while it's on. */
export function SortFilter({ sorts, sort, filters, filter }: { sorts: Sort[]; sort: string; filters: Sort[]; filter: string }) {
  const href = useHref();
  const on = filters.find((f) => f.key === filter && f.key !== "all");
  return (
    <div className="flex items-center justify-between gap-2">
      <h2 className="sr-only">Everything on this list</h2>
      <Menu label={sorts.find((x) => x.key === sort)?.label ?? "Order"} items={sorts} current={sort} param="sort" align="left" />
      {on ? (
        <Link replace scroll={false} href={href({ filter: null, all: null })} aria-label={`${on.label}, stop the filter`}
          className="flex min-h-10 items-center gap-1.5 rounded-full bg-ink px-3.5 text-sm font-medium text-bg">
          {on.label}<X size={14} aria-hidden />
        </Link>
      ) : (
        <Menu label="Filter" icon={<FunnelSimple size={17} aria-hidden />} items={filters} current={filter} param="filter" />
      )}
    </div>
  );
}

export function ShowAll({ count }: { count: number }) {
  const href = useHref();
  return (
    <Link replace scroll={false} href={href({ all: "1" })}
      className="mt-3 flex min-h-12 items-center justify-center rounded-card border border-cl bg-card text-sm font-semibold text-acc hover:bg-bg">
      Show all {count.toLocaleString("en")}
    </Link>
  );
}

/** The next page of a very long list. */
export function ShowMore({ from }: { from: number }) {
  const href = useHref();
  return (
    <Link scroll={false} href={href({ all: "1", from: String(from) })}
      className="mt-3 flex min-h-12 items-center justify-center rounded-card border border-cl bg-card text-sm font-semibold text-acc hover:bg-bg">
      Show more
    </Link>
  );
}
