"use client";

import { useEffect, useOptimistic, useRef, useState, useTransition } from "react";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { setPartFollow } from "@/app/actions";
import { showToast } from "@/components/toast";
import { CaretDown, Check, FunnelSimple, MagnifyingGlass, X } from "@phosphor-icons/react";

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

/** can: it can be followed on its own. */
type Chip = { id: string; name: string; can?: boolean };
const HOLD = 450;

/**
 * Chips that choose which part of the list you look at: continents, then the countries of one, then its cities.
 * The choice lives in the address. Holding a chip (or a right click, or Shift and Enter) follows that part, or stops it. A part you follow
 * or that stands on your Home has a small tick.
 */
export function PartChips({ listId, listName, followed, whole, signedIn, slug, levels, trail, part, onHome: now }: {
  listId: string; listName: string; followed: boolean; /** You follow the whole list, not only parts of it. */ whole: boolean; signedIn: boolean; slug: string; levels: { of: Chip | null; parts: Chip[] }[]; trail: string[]; part: string | null; onHome: string[];
}) {
  const href = useHref();
  const router = useRouter();
  const path = usePathname();
  const [pending, start] = useTransition();
  const [chosen, setChosen] = useOptimistic(part);
  const [onHome, setMine] = useOptimistic(now, (some, { id, on }: { id: string; on: boolean }) => (on ? [...some, id] : some.filter((x) => x !== id)));
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null), held = useRef(false);
  const follow = (p: Chip, on: boolean, position: number | null = null) => start(async () => {
    setMine({ id: p.id, on });
    const r = await setPartFollow(listId, p.id, on, path, position).catch(() => ({ ok: false, position: null }));
    if (!r.ok) return showToast({ title: "That didn\u2019t work", line: "Try again in a moment" });
    if (position !== null) return;
    showToast({
      title: on ? (followed && whole ? `${p.name} is on Home` : `You follow ${p.name}`) : followed && whole ? `${p.name} is off Home` : `You don\u2019t follow ${p.name} any more`,
      line: listName, action: { label: "Undo", run: () => follow(p, !on, r.position ?? -1) },
    });
  });
  const hold = (p: Chip) => { held.current = true; navigator.vibrate?.(10); follow(p, !onHome.includes(p.id)); };
  const letGo = () => { if (timer.current) clearTimeout(timer.current); };
  const choose = (id: string | null) => start(() => {
    setChosen(id);
    // On Home the list itself must be in the address too, or "Whole list" falls back to the first row.
    router.replace(href({ part: id, all: null, ...(path === "/" ? { l: slug } : {}) }), { scroll: false });
  });
  const chip = (id: string | null, name: string, on: boolean, small: boolean, all = false, can = false) => {
    // The first chip of a row repeats the one above it, so only that one has the tick.
    const mine = !!id && !all && onHome.includes(id);
    const p: Chip | null = signedIn && id && !all && (can || mine) ? { id, name } : null;
    return (
      <button key={id ?? "all"} type="button" aria-pressed={on} aria-keyshortcuts={p ? "Shift+Enter" : undefined}
        onPointerDown={(e) => { held.current = false; if (p && e.button === 0) timer.current = setTimeout(() => hold(p), HOLD); }}
        onPointerUp={letGo} onPointerLeave={letGo} onPointerCancel={letGo}
        // A long press on Android opens this menu too; the timer was first then.
        onContextMenu={(e) => { if (!p) return; e.preventDefault(); letGo(); if (!held.current) hold(p); }}
        onKeyDown={(e) => { if (p && e.shiftKey && e.key === "Enter") { e.preventDefault(); hold(p); } }}
        onClick={() => { if (!held.current || !p) choose(id); held.current = false; }}
        className={`select-none [-webkit-touch-callout:none] ${small ? "min-h-9 px-3 text-[13px]" : "min-h-10 px-3.5 text-sm"} inline-flex shrink-0 items-center gap-1.5 rounded-full border font-medium transition-colors ${on ? "border-ink bg-ink text-bg" : "border-cl bg-card text-ink hover:bg-bg"}`}>
        {name}{mine && <><Check size={13} weight="bold" className={on ? "" : "text-acc"} aria-hidden /><span className="sr-only">, you follow this</span></>}
      </button>
    );
  };
  // Choosing Amsterdam keeps Netherlands and Europe lit, unless another chip was just tapped.
  const lit = (id: string) => chosen === id || (chosen === part && trail.includes(id));
  return (
    <div aria-busy={pending} className="space-y-2">
      {levels.map(({ of, parts }) => (
        <div key={of?.id ?? "all"} role="group" aria-label={of ? `Parts of ${of.name}` : "Parts of this list"}
          className="-mx-4 flex gap-2 overflow-x-auto px-4 pb-1 [scrollbar-width:none] desk:mx-0 desk:flex-wrap desk:px-0">
          {of ? chip(of.id, `All of ${of.name}`, chosen === of.id, true, true) : chip(null, "Whole list", chosen === null, false)}
          {parts.map((p) => chip(p.id, p.name, lit(p.id), !!of, false, p.can))}
        </div>
      ))}
    </div>
  );
}

/**
 * Chips for the parts by a fact (indoor or outdoor), below the places. They only filter, and combine with a place:
 * the choice is `?fact=` in the address. Tap the chosen one again to let go.
 */
export function FactChips({ facts, chosen: now, slug }: { facts: { key: string; values: { value: string; name: string }[] }[]; chosen: string | null; slug: string }) {
  const href = useHref();
  const router = useRouter();
  const path = usePathname();
  const [pending, start] = useTransition();
  const [chosen, setChosen] = useOptimistic(now);
  const choose = (fact: string | null) => start(() => {
    setChosen(fact);
    router.replace(href({ fact, all: null, ...(path === "/" ? { l: slug } : {}) }), { scroll: false });
  });
  return (
    <div aria-busy={pending} className="space-y-2">
      {facts.map((f) => (
        <div key={f.key} role="group" aria-label="More parts of this list" className="-mx-4 flex gap-2 overflow-x-auto px-4 pb-1 [scrollbar-width:none] desk:mx-0 desk:flex-wrap desk:px-0">
          {f.values.map((v) => {
            const id = `${f.key}:${v.value}`, on = chosen === id;
            return (
              <button key={id} type="button" aria-pressed={on} onClick={() => choose(on ? null : id)}
                className={`inline-flex min-h-10 shrink-0 items-center gap-1.5 rounded-full border px-3.5 text-sm font-medium transition-colors ${on ? "border-ink bg-ink text-bg" : "border-cl bg-card text-ink hover:bg-bg"}`}>
                {v.name.charAt(0).toUpperCase() + v.name.slice(1)}{on && <X size={13} weight="bold" aria-hidden />}
              </button>
            );
          })}
        </div>
      ))}
    </div>
  );
}

/** Search, order and filter: they stay on top while you scroll through the list, on glass once they float. */
export function StayOnTop({ children }: { children: React.ReactNode }) {
  const mark = useRef<HTMLDivElement>(null);
  const [up, setUp] = useState(false);
  useEffect(() => {
    // Below the bar of the app on a computer.
    const top = window.matchMedia("(min-width: 1000px)").matches ? -65 : -1;
    const seen = new IntersectionObserver(([e]) => setUp(!e.isIntersecting && e.boundingClientRect.top < 100), { rootMargin: `${top}px 0px 0px 0px` });
    if (mark.current) seen.observe(mark.current);
    return () => seen.disconnect();
  }, []);
  return (
    <>
      <div ref={mark} className="mt-3 h-px" />
      <div data-up={up || undefined} className="stay sticky top-0 z-20 -mx-4 flex items-center gap-1.5 px-4 py-1.5 desk:top-16 desk:-mx-2 desk:px-2">{children}</div>
    </>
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
    <label className="flex min-h-11 min-w-0 flex-1 items-center gap-2 rounded-tabs border border-cl bg-card px-3 text-mut focus-within:border-acc">
      <MagnifyingGlass size={19} aria-hidden />
      <input value={v} onChange={(e) => go(e.target.value)} placeholder="Search in this list" aria-label="Search in this list"
        autoComplete="off" enterKeyHint="search" className="min-w-0 flex-1 bg-transparent text-base text-ink outline-none focus-visible:outline-none placeholder:text-mut" />
      {v && <button type="button" onClick={() => go("")} aria-label="Clear search" className="-mr-1 inline-flex size-9 items-center justify-center"><X size={16} /></button>}
    </label>
  );
}

function Menu({ label, icon, items, current, param, align = "right", short }: {
  /** Only the icon on a phone. */ short?: boolean;
  label: string; icon?: React.ReactNode; items: Sort[]; current: string; param: string; align?: "left" | "right";
}) {
  const href = useHref();
  const ref = useRef<HTMLDetailsElement>(null);
  return (
    <details ref={ref} className="relative">
      <summary className="flex min-h-10 cursor-pointer list-none items-center gap-1.5 rounded-full px-1.5 text-sm font-medium text-ink [&::-webkit-details-marker]:hidden">
        {icon}<span className={short ? "sr-only desk:not-sr-only" : "whitespace-nowrap"}>{label}</span><CaretDown size={13} weight="bold" className={short ? "hidden desk:block" : ""} aria-hidden />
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
export function SortFilter({ sorts, sort, filters, filter, row }: { sorts: Sort[]; sort: string; filters: Sort[]; filter: string; /** On one line with the search field. */ row?: boolean }) {
  const href = useHref();
  const on = filters.find((f) => f.key === filter && f.key !== "all");
  return (
    <div className={`flex items-center gap-1 ${row ? "shrink-0" : "flex-1 justify-between"}`}>
      <h2 className="sr-only">Everything on this list</h2>
      <Menu label={sorts.find((x) => x.key === sort)?.label ?? "Order"} items={sorts} current={sort} param="sort" align={row ? "right" : "left"} />
      {on ? (
        <Link replace scroll={false} href={href({ filter: null, all: null })} aria-label={`${on.label}, stop the filter`}
          className="flex min-h-10 items-center gap-1.5 rounded-full bg-ink px-3.5 text-sm font-medium text-bg">
          {row ? <><FunnelSimple size={17} className="desk:hidden" aria-hidden /><span className="hidden desk:inline">{on.label}</span></> : on.label}<X size={14} aria-hidden />
        </Link>
      ) : (
        <Menu label="Filter" short={row} icon={<FunnelSimple size={row ? 20 : 17} aria-hidden />} items={filters} current={filter} param="filter" />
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
