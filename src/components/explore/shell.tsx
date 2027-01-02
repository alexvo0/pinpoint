"use client";

import { useEffect, useMemo, useRef, useState, useSyncExternalStore, useTransition, type ReactNode } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { CaretLeft, ClockCounterClockwise, MagnifyingGlass, MapTrifold, X } from "@phosphor-icons/react";
import { CategoryIcon, CategoryTile } from "@/components/icon";
import { ListGroups, type Group } from "@/components/explore/list-groups";
import { FollowRow } from "@/components/follow-plus";
import { NewListIcon } from "@/components/new-list-icon";
import { hueVars } from "@/lib/categories";
import type { QuickList } from "@/lib/data";
import { insideName, listHref } from "@/lib/list-parts";
import { FIND_ID } from "@/lib/explore";
import { orderLists, partsShown, prepare, SUBJECTS, type SearchRules } from "@/lib/search-order";
import { followedOpened, keptOpened, readOpened } from "@/lib/opened";
import { themeLook } from "@/lib/theme-look";

const RECENT = "searches", MOST = 5;
const parse = (kept: string): string[] => { try { const v = JSON.parse(kept || "[]"); return Array.isArray(v) ? v.filter((x) => typeof x === "string").slice(0, MOST) : []; } catch { return []; } };
const recent = () => { try { return parse(localStorage.getItem(RECENT) ?? ""); } catch { return []; } };
const remember = (q: string) => {
  const s = q.trim();
  if (s.length < 3) return;
  try { localStorage.setItem(RECENT, JSON.stringify([s, ...recent().filter((x) => x.toLowerCase() !== s.toLowerCase())].slice(0, MOST))); } catch { /* it only saves typing */ }
};

/** Your last searches, from this device. */
function Lately({ pick }: { pick: (s: string) => void }) {
  const kept = useSyncExternalStore(() => () => {}, () => { try { return localStorage.getItem(RECENT) ?? ""; } catch { return ""; } }, () => "");
  const last = parse(kept);
  return last.length ? (
    <section className="mt-4" aria-labelledby="x-last">
      <h2 id="x-last" className="mb-1 heading">Lately</h2>
      <div className="-mx-4 flex gap-2 overflow-x-auto px-4 py-1 [scrollbar-width:none] desk:mx-0 desk:px-0">
        {last.slice(0, 3).map((s) => (
          <button key={s} type="button" onClick={() => pick(s)}
            className="tap-tall inline-flex min-h-10 max-w-[70vw] shrink-0 items-center gap-1.5 rounded-full border border-edge bg-pill px-3.5 text-[15px] font-medium"><ClockCounterClockwise size={16} className="shrink-0 text-mut" aria-hidden /><span className="truncate">{s}</span></button>
        ))}
      </div>
    </section>
  ) : null;
}

/** The lists you opened last, from this device: how you find one again that you ticked on without following it (Alex, 30 Dec 2026). */
function OpenedLast() {
  const lists = readOpened(useSyncExternalStore(() => () => {}, keptOpened, () => ""));
  return lists.length ? (
    <section className="mt-4" aria-labelledby="x-opened">
      <h2 id="x-opened" className="mb-2 heading">Opened last</h2>
      <ul className="overflow-hidden rounded-card border border-edge bg-card">
        {lists.map((l) => {
          const row = (
            <Link href={l.href} className="flex min-w-0 flex-1 items-center gap-3.5 py-2">
              <CategoryTile categoryKey={l.categoryKey} look={l.look} />
              <span className="min-w-0 flex-1 leading-snug"><b className="block truncate font-medium">{l.name}</b>{l.line && <span className="block truncate text-sm text-mut">{l.line}</span>}</span>
            </Link>
          );
          return l.follow ? <FollowRow key={l.href} listId={l.follow.list} name={l.name} part={l.follow.part} long stay onDone={() => followedOpened(l.href)}>{row}</FollowRow>
            : <li key={l.href} className="flex min-h-[62px] items-center border-b border-line px-4 last:border-b-0">{row}</li>;
        })}
      </ul>
    </section>
  ) : null;
}

const RULE = { list: null, mine: null, made: false };
/** A list as a row, before the database has answered: no count of yours yet, and no Follow. */
const quickRow = (l: QuickList): Group["lead"] => ({ key: l.type ? `${l.id}-${l.type.id}` : l.id, id: l.id, slug: l.slug, name: l.name, short: l.short ?? insideName(l.name), href: listHref(l.slug, l.type), part: l.type ? { id: l.type.id, name: l.type.name, code: null, fact: l.type.fact, own: l.name } : null,
  flat: l.flat, catalogue: l.catalogue, under: l.under, categoryKey: l.categoryKey, look: l.look, mark: l.mark, word: l.word, way: null, rule: RULE, done: 0, total: l.total, mine: false, can: false });

/**
 * The top of Explore: its name, the search field and the switch to the map. A tap on the field clears the page for your last
 * searches and the themes; while you type, lists come at once from the words we already have, and the rest follows from the
 * database. Your last searches stay on this device.
 */
export function ExploreShell({ q, category, base, lists, words, rules, themes, map, placed, now, children }: {
  /** What the address asks for: null when nothing is searched, empty when the field was opened from elsewhere. */ q: string | null;
  category: { key: string; label: string } | null; /** This page without the search. */ base: string;
  lists: QuickList[]; words: Record<string, string>; rules: SearchRules; themes: { key: string; name: string }[];
  map: boolean; /** Something here has a place, so there is a map to switch to. */ placed: boolean; /** Changes when another theme or part of Explore opens. */ now: string; children: ReactNode;
}) {
  const router = useRouter();
  const [open, setOpen] = useState(q !== null), [v, setV] = useState(q ?? ""), [mapOn, setMapOn] = useState(map);
  const [, start] = useTransition();
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null), field = useRef<HTMLInputElement>(null), sent = useRef(q);
  // Back, forward, a theme, or the search field in the bar: the address says what to show.
  const [seen, setSeen] = useState({ q, now });
  if (seen.q !== q || seen.now !== now) {
    setSeen({ q, now });
    setMapOn(map);
    if (q === null) { setOpen(false); setV(""); } else if (!open) { setOpen(true); setV(q); }
  }
  useEffect(() => { if (q === "") field.current?.focus(); }, [q]);
  useEffect(() => {
    // Back to an earlier search. What was typed here itself is ahead of the address, so that stays.
    if (q !== null && q !== sent.current && document.activeElement !== field.current) { sent.current = q; setV(q); }
  }, [q]);

  const index = useMemo(() => (open ? prepare(lists, words) : []), [open, lists, words]);
  const typed = v.trim(), ready = q !== null && typed === q.trim() && typed.length >= 2;
  const quick = open && !ready && typed.length >= 2 && !category ? orderLists(index, typed, { rules }).first.slice(0, SUBJECTS)
    .map((g, i): Group => ({ lead: quickRow(g.lead), parts: g.parts.map((p) => quickRow(p.l)), shown: partsShown(i, g.parts.length, g.meant), onlyPart: !g.hit })) : [];

  const to = (s: string) => {
    const [path, rest] = base.split("?"), p = new URLSearchParams(rest);
    p.set("find", s);
    if (category) p.set("c", category.key);
    return `${path}?${p}`;
  };
  const go = (s: string, wait = 220) => {
    setV(s);
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => {
      const t = s.trim();
      if (t.length < 2 && q === null) return;
      const was = sent.current;
      sent.current = t;
      // The first search is a page of its own, so back returns to Explore. Every letter after it isn't.
      start(() => { if (was === null) router.push(to(t), { scroll: false }); else router.replace(to(t), { scroll: false }); });
    }, wait);
  };
  const show = () => { if (!open) { setOpen(true); window.scrollTo(0, 0); } };
  const close = () => {
    if (timer.current) clearTimeout(timer.current);
    sent.current = null;
    setOpen(false); setV("");
    if (q !== null) router.push(base, { scroll: false });
  };
  const flip = () => {
    const on = !mapOn, p = new URLSearchParams(location.search);
    setMapOn(on);
    if (on) p.set("map", "1"); else p.delete("map");
    start(() => router.push(`/explore${p.size ? `?${p}` : ""}`, { scroll: false }));
  };

  return (
    <>
      <div className={`${open ? "max-desk:sr-only" : ""} flex items-center justify-between gap-3 desk:float-left desk:mr-6 desk:min-h-12`}>
        <h1 className="page-title">Explore</h1>
        <Link href="/make" aria-label="New list" title="New list" className="inline-flex size-11 shrink-0 items-center justify-center rounded-full border border-edge bg-pill desk:hidden"><NewListIcon size={23} /></Link>
      </div>
      <div className={`flex items-center gap-2 ${open ? "" : "max-desk:mt-4"}`}>
        <form role="search" className="min-w-0 flex-1 desk:max-w-[560px]" onSubmit={(e) => { e.preventDefault(); remember(v); field.current?.blur(); go(v, 0); }}>
          <label className="flex min-h-12 items-center gap-2 rounded-full border border-edge bg-pill pl-3.5 pr-2 text-mut focus-within:border-acc">
            {open ? <button type="button" onClick={close} aria-label="Close search" className="relative -ml-1.5 inline-flex size-8 shrink-0 items-center justify-center text-ink after:absolute after:-inset-1.5"><CaretLeft size={20} aria-hidden /></button>
              : <MagnifyingGlass size={20} className="shrink-0" aria-hidden />}
            <input ref={field} id={FIND_ID} value={v} onFocus={show} onClick={show} onChange={(e) => { show(); go(e.target.value); }}
              onKeyDown={(e) => { if (e.key === "Escape") { e.preventDefault(); field.current?.blur(); close(); } }}
              placeholder={category ? `Search ${category.label}` : "Search lists, places and things"} aria-label="Search" autoComplete="off" enterKeyHint="search" type="search"
              className="min-w-0 flex-1 bg-transparent text-base text-ink outline-none focus-visible:outline-none placeholder:text-mut [&::-webkit-search-cancel-button]:hidden" />
            {v && <button type="button" onClick={() => { go("", 0); field.current?.focus(); }} aria-label="Clear search" className="relative inline-flex size-8 shrink-0 items-center justify-center after:absolute after:-inset-1.5"><X size={16} aria-hidden /></button>}
          </label>
        </form>
        {placed && <button type="button" onClick={flip} aria-pressed={mapOn} aria-label="Show on the map" title={mapOn ? "Back to lists" : "Show on the map"}
          className={`inline-flex size-12 shrink-0 items-center justify-center rounded-tabs ${mapOn ? "bg-ink text-bg" : "border border-edge bg-pill text-ink"}`}>
          <MapTrifold size={22} weight={mapOn ? "fill" : "regular"} aria-hidden />
        </button>}
        <Link href="/make" aria-label="New list" title="New list" className="ml-auto hidden size-12 shrink-0 items-center justify-center rounded-full border border-edge bg-pill desk:inline-flex"><NewListIcon size={23} /></Link>
      </div>
      {open && typed.length < 2 && !category ? (
        <div className="desk:max-w-[760px]">
          <Lately pick={(x) => { field.current?.blur(); go(x, 0); }} />
          <OpenedLast />
          <section className="mt-4" aria-labelledby="x-themes">
            <h2 id="x-themes" className="mb-2 heading">Browse</h2>
            <ul className="grid grid-cols-3 gap-2.5 desk:grid-cols-5">
              {themes.map((t) => { const [icon, hue] = themeLook(t.key), c = hueVars(hue); return (
                <li key={t.key}>
                  <Link href={`/explore?theme=${t.key}${mapOn ? "&map=1" : ""}`} className="flex flex-col items-center gap-1.5 rounded-card border border-edge bg-card px-2 py-3 text-[15px] font-medium">
                    <span aria-hidden className="inline-flex size-9 items-center justify-center rounded-tile" style={{ background: c.tint, color: c.deep }}><CategoryIcon name={icon} size={20} /></span>{t.name}
                  </Link>
                </li>
              ); })}
            </ul>
          </section>
        </div>
      ) : open && !ready && !(category && typed.length < 2) ? (
        <div aria-busy className="desk:max-w-[620px]">
          {quick.length > 0 && (
            <section className="mt-4" aria-labelledby="x-quick">
              <h2 id="x-quick" className="mb-2 heading">Lists</h2>
              <ListGroups key={typed} groups={quick} few={quick.length} quick onOpen={() => remember(v)} />
            </section>
          )}
          <div className="mt-4 h-28 animate-pulse rounded-card bg-card/60" role="status" aria-label="Searching" />
        </div>
      ) : <div onClickCapture={(e) => { if (open && (e.target as HTMLElement).closest("a[href^='/l/'],a[href^='/e/']")) remember(v); }}>{children}</div>}
    </>
  );
}
