"use client";

import { useEffect, useId, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { CaretDown, Check, MagnifyingGlass, MapPin, Plus, X } from "@phosphor-icons/react";
import { findChoices, findVenues, venueOnMap } from "@/app/log-actions";
import { CategoryTile } from "@/components/icon";
import { PlaceSearch } from "@/components/make/place-search";
import { alsoSaid, isNamed, matchesChoice, sameChoice, uniqueChoices, type Choice } from "@/lib/choices";

/**
 * One answer out of the known ones. It opens in place with those of this thing; typing narrows them, finds more
 * (`shared`: a theatre another musical played in) and, with `own`, lets somebody keep what they typed. Where something was
 * (field `venue`) is looked up among all our places, and on the map after a tap; without either it is only words.
 */
export function ChoicePick({ label, field, entityId, choices, shared, own, checked = true, onlyOurs = false, isPrivate = false, start = false, value, onChange }: {
  label: string; field: string; entityId: string; choices: Choice[]; shared: boolean; own: boolean;
  /** We look at typed answers. */ checked?: boolean; /** For the back-end: nothing from the map. */ onlyOurs?: boolean;
  /** Typed answers of a private log never reach the back-end. */ isPrivate?: boolean;
  /** Opens at once, when somebody just asked for this detail. */ start?: boolean;
  value: Choice | null; onChange: (c: Choice | null) => void;
}) {
  const id = useId();
  const [open, setOpen] = useState(start), [q, setQ] = useState(""), [at, setAt] = useState(-1);
  const [found, setFound] = useState<{ q: string; items: Choice[] | null } | null>(null);
  const [far, setFar] = useState(false), [placing, setPlacing] = useState(false);
  const venue = field === "venue";
  const box = useRef<HTMLDivElement>(null), button = useRef<HTMLButtonElement>(null), rows = useRef<HTMLUListElement>(null);
  const word = q.replace(/\s+/g, " ").trim(), noun = label.toLowerCase();
  const asks = open && (shared || venue) && word.length >= 2;

  useEffect(() => {
    if (!asks) return;
    let live = true;
    const t = setTimeout(() => {
      (venue ? findVenues(word) : findChoices(entityId, field, word)).then((items) => { if (live) setFound({ q: word, items }); }, () => { if (live) setFound({ q: word, items: null }); });
    }, 200);
    return () => { live = false; clearTimeout(t); };
  }, [asks, entityId, field, venue, word]);

  const mine = word ? choices.filter((c) => matchesChoice(c, word)) : choices;
  // The answer to the words before stays until the new one is there, as far as it still fits.
  const more = asks ? (found?.items ?? []).filter((c) => (found?.q === word || matchesChoice(c, word)) && !choices.some((m) => sameChoice(m, c))) : [];
  const known = uniqueChoices([...mine, ...more]);
  // What has exactly these words, also as other words for it, goes first.
  const items: { c: Choice; typed?: boolean; map?: boolean }[] = (word ? [...known.filter((c) => isNamed(c, word)), ...known.filter((c) => !isNamed(c, word))] : known).map((c) => ({ c }));
  const waiting = asks && found?.q !== word;
  if (venue && !onlyOurs && word.length >= 2 && !waiting) items.push({ c: { name: word }, map: true });
  if (own && word && !waiting && !items.some((i) => !i.map && isNamed(i.c, word))) items.push({ c: { name: word }, typed: true });

  const close = () => { setOpen(false); setFar(false); setQ(""); setAt(-1); setFound(null); };
  const choose = (i: { c: Choice; map?: boolean }) => (i.map ? setFar(true) : pick(i.c));
  const pick = (c: Choice) => { onChange(c); close(); button.current?.focus({ preventScroll: true }); };
  // After a tap elsewhere, not when it starts: closing moves what is below, and the tap would miss. Words still in the box
  // are kept, before that tap does its work: it may be the save button.
  useEffect(() => {
    if (!open) return;
    const away = (e: MouseEvent) => {
      if (!(e.target instanceof Node) || box.current?.contains(e.target)) return;
      flushSync(() => { if (own && word) onChange(items.find((i) => !i.map && isNamed(i.c, word))?.c ?? { name: word }); close(); });
    };
    document.addEventListener("click", away, true);
    return () => document.removeEventListener("click", away, true);
  });
  const go = (n: number) => { setAt(n); rows.current?.children[n]?.scrollIntoView({ block: "nearest" }); };
  const look = "min-h-11 w-full rounded-tabs border border-cl bg-card text-base";
  const hint = venue ? "Only as words, without a place" : isPrivate ? "Stays in your private log" : !checked ? "" : "New here. We check it, so others can pick it too";

  return (
    <div ref={box}>
      <span id={`${id}l`} className="mb-1 block text-sm font-medium text-mut">{label}</span>
      <div className={`flex items-center ${look} ${open ? "hidden" : ""}`}>
        <button ref={button} type="button" aria-haspopup="listbox" aria-expanded={open} aria-labelledby={`${id}l ${id}v`} onClick={() => setOpen(true)}
          className="flex min-h-11 min-w-0 flex-1 items-center gap-2 px-3 text-left">
          <span id={`${id}v`} className={`min-w-0 flex-1 truncate ${value ? "" : "text-mut"}`}>
            {value ? <>{value.type && <span className="mr-2 inline-block align-middle"><CategoryTile categoryKey={value.type} size={26} /></span>}{value.name}{value.city && <span className="text-mut">, {value.city}</span>}</> : choices.length ? "Pick one" : venue ? "Search a place" : own ? "Type it" : "Search"}
          </span>
          {!value && <CaretDown size={14} weight="bold" className="shrink-0 text-mut" aria-hidden />}
        </button>
        {value && <button type="button" aria-label={`Clear ${noun}`} onClick={() => onChange(null)} className="inline-flex size-11 shrink-0 items-center justify-center text-mut"><X size={16} /></button>}
      </div>
      {open && far && (
        <div className="-mt-2"><PlaceSearch start={word} pending={placing} onBack={() => setFar(false)}
          onPick={async (name, place) => { setPlacing(true); const c = await venueOnMap(name, place).catch(() => ({ name, ...(place.city && { city: place.city }) })); setPlacing(false); pick(c); }} onPlain={(name) => pick({ name })} /></div>
      )}
      {open && !far && (
        <div className="overflow-hidden rounded-tabs border border-acc bg-card">
          <div className="flex items-center gap-2 border-b border-line pl-3">
            <MagnifyingGlass size={18} className="shrink-0 text-mut" aria-hidden />
            {/* With answers to pick from, a phone keeps its keyboard away until somebody taps here. */}
            <input role="combobox" aria-expanded aria-controls={`${id}o`} aria-labelledby={`${id}l`} aria-autocomplete="list" aria-activedescendant={at >= 0 && at < items.length ? `${id}-${at}` : undefined}
              ref={(el) => { if (el && !el.dataset.met) { el.dataset.met = "1"; if (!choices.length || matchMedia("(pointer: fine)").matches) el.focus(); } }}
              value={q} maxLength={120} autoComplete="off" enterKeyHint="done" placeholder={venue ? "Name of the place" : own ? "Search, or type your own" : "Search"}
              onChange={(e) => { setQ(e.target.value); setAt(-1); }}
              onKeyDown={(e) => {
                if (e.key === "ArrowDown" || e.key === "ArrowUp") { e.preventDefault(); if (items.length) go((at + (e.key === "ArrowDown" ? 1 : at < 0 ? 0 : -1) + items.length) % items.length); }
                else if (e.key === "Enter") { e.preventDefault(); const i = items[at] ?? (word && !waiting ? items.find((x) => !x.map && isNamed(x.c, word)) ?? (items.length === 1 ? items[0] : null) : null); if (i) choose(i); }
                else if (e.key === "Tab") { flushSync(close); button.current?.focus(); }
                // Only this list closes, not the pop-up around it.
                else if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); close(); button.current?.focus(); }
              }}
              className="min-h-11 min-w-0 flex-1 bg-transparent text-base outline-none" />
            <button type="button" aria-label="Close" onClick={close} className="inline-flex size-11 shrink-0 items-center justify-center text-mut"><X size={16} /></button>
          </div>
          <ul ref={rows} id={`${id}o`} role="listbox" aria-labelledby={`${id}l`} className="max-h-64 overflow-y-auto overscroll-contain">
            {items.map(({ c, typed, map }, i) => {
              const on = !!value && !map && sameChoice(value, c);
              return (
                <li key={`${c.name}|${c.city ?? ""}|${typed ? 1 : map ? 2 : c.id ?? 0}`} id={`${id}-${i}`} role="option" aria-selected={on} tabIndex={-1} onClick={() => choose({ c, map })}
                  className={`flex min-h-12 cursor-pointer items-center gap-2 border-b border-line px-3 py-1.5 last:border-b-0 ${i === at ? "bg-segb" : "hover:bg-segb/60"}`}>
                  {c.type ? <CategoryTile categoryKey={c.type} size={32} />
                    : map ? <span className="inline-flex size-8 shrink-0 items-center justify-center rounded-tile bg-tint text-tk"><MapPin size={17} weight="bold" aria-hidden /></span>
                    : typed && venue ? <span className="inline-flex size-8 shrink-0 items-center justify-center rounded-tile border border-dashed border-ring text-mut"><Plus size={16} weight="bold" aria-hidden /></span>
                    : typed && <Plus size={18} weight="bold" className="shrink-0 text-acc" aria-hidden />}
                  <span className="min-w-0 flex-1">
                    <span className={`block break-words leading-snug ${typed && !venue ? "font-medium text-acc" : ""}`}>{map ? `Find “${c.name}” on the map` : typed ? `Use “${c.name}”` : c.name}{!map && !typed && !c.type && word && (c.was || alsoSaid(c, word)) && <span className="ml-2 text-[13px] text-mut">also {c.was ?? alsoSaid(c, word)}</span>}</span>
                    {((typed && hint) || map || c.line || c.city) && <span className="block text-[13px] text-mut">{map ? "Any place or address in the world" : typed ? hint : c.line ?? c.city}</span>}
                  </span>
                  {on && <Check size={18} weight="bold" className="shrink-0 text-acc" aria-hidden />}
                </li>
              );
            })}
          </ul>
          <p role="status" className={items.length && !waiting ? "sr-only" : "px-3 py-2.5 text-sm text-mut"}>
            {waiting ? "Searching" : items.length ? `${items.length} to pick from` : word ? "Nothing found." : "Type to search."}
          </p>
        </div>
      )}
    </div>
  );
}
