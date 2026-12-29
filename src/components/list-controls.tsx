"use client";

import { TOTAL_UP_TO } from "@/lib/total";
import { useEffect, useEffectEvent, useRef, useState, useSyncExternalStore, useTransition } from "react";
import Link from "next/link";
import { BackButton } from "@/components/back-button";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { findSpot, noSpotState, onSpot, spotState } from "@/lib/spot";
import { ColumnsChoice } from "@/components/together";
import { showToast } from "@/components/toast";
import { MORE } from "@/components/more-style";
import { CaretDown, Check, FunnelSimple, MagnifyingGlass, NavigationArrow, X } from "@phosphor-icons/react";

type Sort = { key: string; label: string; /** Before the words. */ icon?: React.ReactNode; /** How many. */ n?: number };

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

/** Search, order and filter: they stay on top while you scroll through the list, on glass once they float. */
export function StayOnTop({ children, back }: { children: React.ReactNode; /** On a page of its own: the way back comes along. */ back?: boolean }) {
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
      <div ref={mark} className="mt-1.5 h-px" />
      <div data-up={up || undefined} className="stay sticky top-0 z-20 -mx-4 flex flex-wrap items-center gap-1.5 px-4 py-1.5 desk:top-16 desk:-mx-2 desk:px-2">{back && up && <BackButton className="-ml-1" />}{children}</div>
    </>
  );
}

/** Search inside a long list. Runs on the server, so it finds names that aren't on screen yet. */
export function ListSearch({ q, total }: { q: string; /** How many things there are to search: a long list says it here. */ total: number }) {
  const href = useHref();
  const router = useRouter();
  const [v, setV] = useState(q);
  const t = useRef<ReturnType<typeof setTimeout> | null>(null);
  // One search at a time: what is typed while one is on its way goes when that is in, and the half words between never go.
  const [busy, start] = useTransition(), [want, setWant] = useState(q);
  const send = useEffectEvent(() => { if (want !== q) start(() => router.replace(href({ q: want || null }), { scroll: false })); });
  useEffect(() => { if (!busy) send(); }, [busy, want]);
  const go = (val: string) => {
    setV(val);
    if (t.current) clearTimeout(t.current);
    t.current = setTimeout(() => setWant(val.trim()), 250);
  };
  return (
    <label className="flex min-h-11 min-w-24 flex-1 items-center gap-2 rounded-full border border-edge bg-pill px-3 text-mut focus-within:border-acc">
      <MagnifyingGlass size={19} aria-hidden className={busy ? "animate-pulse" : ""} />
      <input value={v} onChange={(e) => go(e.target.value)} placeholder={total > TOTAL_UP_TO ? `Search all ${total.toLocaleString("en")}` : "Search in this list"} aria-label="Search in this list"
        autoComplete="off" enterKeyHint="search" className="min-w-0 flex-1 bg-transparent text-base text-ink outline-none focus-visible:outline-none placeholder:text-mut" />
      {v && <button type="button" onClick={() => go("")} aria-label="Clear search" className="relative -mr-1 inline-flex size-9 items-center justify-center after:absolute after:-inset-1"><X size={16} /></button>}
    </label>
  );
}

export function Menu({ label, icon, items, current, param, align = "right", short, usual = "all", pill }: {
  /** With a ground, where it stands by itself. */ pill?: boolean;
  /** What it is without anything in the address. */ usual?: string;
  /** Only the icon on a phone. */ short?: boolean;
  label: string; icon?: React.ReactNode; items: Sort[]; current: string; param: string; align?: "left" | "right";
}) {
  const href = useHref();
  const ref = useRef<HTMLDetailsElement>(null);
  return (
    <details ref={ref} className="relative">
      <summary className={`relative flex min-h-10 cursor-pointer list-none items-center gap-1.5 rounded-full text-sm font-medium text-ink ${pill ? "min-h-11 border border-edge bg-pill px-4" : "px-1.5"} after:absolute after:-inset-y-0.5 ${short ? "after:-inset-x-1.5" : "after:inset-x-0"} [&::-webkit-details-marker]:hidden`}>
        {icon}<span className={short ? "sr-only desk:not-sr-only" : "whitespace-nowrap"}>{label}</span><CaretDown size={13} weight="bold" className={short ? "hidden desk:block" : ""} aria-hidden />
      </summary>
      <ul role="menu" className={`glass absolute ${align === "left" ? "left-0" : "right-0"} z-30 mt-1 w-max min-w-48 max-w-[calc(100vw-32px)] ${pill ? "max-h-[60svh] overflow-y-auto" : "overflow-hidden"} rounded-tabs border border-cl py-1`}>
        {items.map((i) => (
          <li key={i.key} role="none">
            <Link role="menuitemradio" aria-checked={i.key === current} replace scroll={false}
              href={href({ [param]: i.key === usual ? null : i.key, all: null })}
              onClick={() => { ref.current?.removeAttribute("open"); if (param === "sort" && i.key === "near") findSpot(); }}
              className={`flex min-h-11 items-center justify-between gap-6 px-4 text-sm font-medium hover:bg-bg ${i.key === current ? "text-acc" : "text-ink"}`}>
              <span className="flex min-w-0 items-center gap-2">{i.icon}<span className="truncate">{i.label}</span>{i.n !== undefined && <span className="tabular-nums text-mut">{i.n}</span>}</span><Check size={16} weight="bold" aria-hidden className={i.key === current ? "" : "invisible"} />
            </Link>
          </li>
        ))}
        {param === "filter" && <ColumnsChoice onPick={() => ref.current?.removeAttribute("open")} />}
      </ul>
    </details>
  );
}

/** Nearest first without a place to measure from: one small button beside the order, that asks the phone. */
function Locate() {
  const { at, looking, failed } = useSyncExternalStore(onSpot, spotState, noSpotState), asked = useRef(false);
  useEffect(() => {
    if (!failed || !asked.current) return;
    asked.current = false;
    showToast(failed === "denied" ? { title: "Your location is off for this site", line: "You can allow it in your browser\u2019s settings" } : { title: "Couldn\u2019t tell where you are", line: "Try again in a moment" });
  }, [failed]);
  if (at) return null;
  return (
    <button type="button" disabled={looking} onClick={() => { asked.current = true; findSpot(); }} aria-label="Use my location" title="Use my location"
      className="inline-flex size-11 shrink-0 items-center justify-center rounded-full text-acc hover:bg-bg disabled:opacity-50">
      <NavigationArrow size={19} weight="bold" aria-hidden />
    </button>
  );
}

/** Order and filter. A filter shows as a chip with a cross while it's on. */
export function SortFilter({ sorts, sort, filters, filter, usual = "all", row, only, locate }: { /** Nothing to measure from yet. */ locate?: boolean; /** Only the order. */ only?: boolean; sorts: Sort[]; sort: string; filters: Sort[]; filter: string; /** What the list opens on. */ usual?: string; /** On one line with the search field. */ row?: boolean }) {
  const href = useHref();
  const on = filters.find((f) => f.key === filter && f.key !== "all" && f.key !== usual);
  return (
    <div className={`flex items-center gap-1 ${row ? "shrink-0" : "flex-1 justify-between"}`}>
      <h2 className="sr-only">Everything on this list</h2>
      {locate && <Locate />}
      <Menu label={locate && row ? "Nearest" : sorts.find((x) => x.key === sort)?.label ?? "Order"} items={sorts} current={sort} param="sort" align={row ? "right" : "left"} />
      {only ? null : on ? (
        <Link replace scroll={false} href={href({ filter: null, all: null })} aria-label={`${on.label}, stop the filter`}
          className="flex min-h-10 items-center gap-1.5 rounded-full bg-ink px-3.5 text-sm font-medium text-bg">
          {row ? <><FunnelSimple size={17} className="desk:hidden" aria-hidden /><span className="hidden desk:inline">{on.label}</span></> : on.label}<X size={14} aria-hidden />
        </Link>
      ) : (
        <Menu label="Filter" short={row} icon={<FunnelSimple size={row ? 20 : 17} aria-hidden />} items={filters} current={filter} param="filter" usual={usual} />
      )}
    </div>
  );
}

/** Everything on a list that opens on what you logged. */
export function SeeWhole() {
  const href = useHref();
  return (
    <Link replace scroll={false} href={href({ filter: "all" })}
      className={MORE}>
      See all
    </Link>
  );
}

export function ShowAll({ count }: { /** Null on a catalogue, which never says how large it is. */ count: number | null }) {
  const href = useHref();
  return (
    <Link replace scroll={false} href={href({ all: "1" })}
      className={MORE}>
      {count === null ? "Show more" : `Show all ${count.toLocaleString("en")}`}
    </Link>
  );
}

/** The next page of a very long list. */
export function ShowMore({ from }: { from: number }) {
  const href = useHref();
  return (
    <Link scroll={false} href={href({ all: "1", from: String(from) })}
      className={MORE}>
      Show more
    </Link>
  );
}
