"use client";

import { useEffect, useId, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { CaretDown, Check, MagnifyingGlass, Plus, X } from "@phosphor-icons/react";
import { findChoices } from "@/app/log-actions";
import { isNamed, matchesChoice, sameChoice, uniqueChoices, type Choice } from "@/lib/choices";

/**
 * One answer out of the known ones. It opens in place with those of this thing; typing narrows them, finds more
 * (`shared`: a theatre another musical played in) and, with `own`, lets somebody keep what they typed.
 */
export function ChoicePick({ label, field, entityId, choices, shared, own, isPrivate = false, start = false, value, onChange }: {
  label: string; field: string; entityId: string; choices: Choice[]; shared: boolean; own: boolean;
  /** Typed answers of a private log never reach the back-end. */ isPrivate?: boolean;
  /** Opens at once, when somebody just asked for this detail. */ start?: boolean;
  value: Choice | null; onChange: (c: Choice | null) => void;
}) {
  const id = useId();
  const [open, setOpen] = useState(start), [q, setQ] = useState(""), [at, setAt] = useState(-1);
  const [found, setFound] = useState<{ q: string; items: Choice[] | null } | null>(null);
  const box = useRef<HTMLDivElement>(null), button = useRef<HTMLButtonElement>(null), rows = useRef<HTMLUListElement>(null);
  const word = q.replace(/\s+/g, " ").trim(), noun = label.toLowerCase();
  const asks = open && shared && word.length >= 2;

  useEffect(() => {
    if (!asks) return;
    let live = true;
    const t = setTimeout(() => {
      findChoices(entityId, field, word).then((items) => { if (live) setFound({ q: word, items }); }, () => { if (live) setFound({ q: word, items: null }); });
    }, 200);
    return () => { live = false; clearTimeout(t); };
  }, [asks, entityId, field, word]);

  const mine = word ? choices.filter((c) => matchesChoice(c, word)) : choices;
  // The answer to the words before stays until the new one is there, as far as it still fits.
  const more = asks ? (found?.items ?? []).filter((c) => matchesChoice(c, word) && !choices.some((m) => sameChoice(m, c))) : [];
  const items: { c: Choice; typed?: boolean }[] = uniqueChoices([...mine, ...more]).map((c) => ({ c }));
  const waiting = asks && found?.q !== word;
  if (own && word && !waiting && !items.some((i) => isNamed(i.c, word))) items.push({ c: { name: word }, typed: true });

  const close = () => { setOpen(false); setQ(""); setAt(-1); setFound(null); };
  const pick = (c: Choice) => { onChange(c); close(); button.current?.focus({ preventScroll: true }); };
  // After a tap elsewhere, not when it starts: closing moves what is below, and the tap would miss. Words still in the box
  // are kept, before that tap does its work: it may be the save button.
  useEffect(() => {
    if (!open) return;
    const away = (e: MouseEvent) => {
      if (!(e.target instanceof Node) || box.current?.contains(e.target)) return;
      flushSync(() => { if (own && word) onChange(items.find((i) => isNamed(i.c, word))?.c ?? { name: word }); close(); });
    };
    document.addEventListener("click", away, true);
    return () => document.removeEventListener("click", away, true);
  });
  const go = (n: number) => { setAt(n); rows.current?.children[n]?.scrollIntoView({ block: "nearest" }); };
  const look = "min-h-11 w-full rounded-tabs border border-cl bg-card text-base";
  const hint = isPrivate ? "Stays in your private log" : "New here. We check it, so others can pick it too";

  return (
    <div ref={box}>
      <span id={`${id}l`} className="mb-1 block text-sm font-medium text-mut">{label}</span>
      <div className={`flex items-center ${look} ${open ? "hidden" : ""}`}>
        <button ref={button} type="button" aria-haspopup="listbox" aria-expanded={open} aria-labelledby={`${id}l ${id}v`} onClick={() => setOpen(true)}
          className="flex min-h-11 min-w-0 flex-1 items-center gap-2 px-3 text-left">
          <span id={`${id}v`} className={`min-w-0 flex-1 truncate ${value ? "" : "text-mut"}`}>
            {value ? <>{value.name}{value.city && <span className="text-mut">, {value.city}</span>}</> : choices.length ? "Pick one" : own ? "Type it" : "Search"}
          </span>
          {!value && <CaretDown size={14} weight="bold" className="shrink-0 text-mut" aria-hidden />}
        </button>
        {value && <button type="button" aria-label={`Clear ${noun}`} onClick={() => onChange(null)} className="inline-flex size-11 shrink-0 items-center justify-center text-mut"><X size={16} /></button>}
      </div>
      {open && (
        <div className="overflow-hidden rounded-tabs border border-acc bg-card">
          <div className="flex items-center gap-2 border-b border-line pl-3">
            <MagnifyingGlass size={18} className="shrink-0 text-mut" aria-hidden />
            {/* With answers to pick from, a phone keeps its keyboard away until somebody taps here. */}
            <input role="combobox" aria-expanded aria-controls={`${id}o`} aria-labelledby={`${id}l`} aria-autocomplete="list" aria-activedescendant={at >= 0 && at < items.length ? `${id}-${at}` : undefined}
              ref={(el) => { if (el && !el.dataset.met) { el.dataset.met = "1"; if (!choices.length || matchMedia("(pointer: fine)").matches) el.focus(); } }}
              value={q} maxLength={120} autoComplete="off" enterKeyHint="done" placeholder={own ? "Search, or type your own" : "Search"}
              onChange={(e) => { setQ(e.target.value); setAt(-1); }}
              onKeyDown={(e) => {
                if (e.key === "ArrowDown" || e.key === "ArrowUp") { e.preventDefault(); if (items.length) go((at + (e.key === "ArrowDown" ? 1 : at < 0 ? 0 : -1) + items.length) % items.length); }
                else if (e.key === "Enter") { e.preventDefault(); const i = items[at] ?? (word && !waiting ? items.find((x) => isNamed(x.c, word)) ?? (items.length === 1 ? items[0] : null) : null); if (i) pick(i.c); }
                else if (e.key === "Tab") { flushSync(close); button.current?.focus(); }
                // Only this list closes, not the pop-up around it.
                else if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); close(); button.current?.focus(); }
              }}
              className="min-h-11 min-w-0 flex-1 bg-transparent text-base outline-none" />
            <button type="button" aria-label="Close" onClick={close} className="inline-flex size-11 shrink-0 items-center justify-center text-mut"><X size={16} /></button>
          </div>
          <ul ref={rows} id={`${id}o`} role="listbox" aria-labelledby={`${id}l`} className="max-h-64 overflow-y-auto overscroll-contain">
            {items.map(({ c, typed }, i) => {
              const on = !!value && sameChoice(value, c);
              return (
                <li key={`${c.name}|${c.city ?? ""}|${typed ? 1 : 0}`} id={`${id}-${i}`} role="option" aria-selected={on} tabIndex={-1} onClick={() => pick(c)}
                  className={`flex min-h-12 cursor-pointer items-center gap-2 border-b border-line px-3 py-1.5 last:border-b-0 ${i === at ? "bg-segb" : "hover:bg-segb/60"}`}>
                  {typed && <Plus size={18} weight="bold" className="shrink-0 text-acc" aria-hidden />}
                  <span className="min-w-0 flex-1">
                    <span className={`block break-words leading-snug ${typed ? "font-medium text-acc" : ""}`}>{typed ? `Use “${c.name}”` : c.name}</span>
                    {(typed || c.city) && <span className="block text-[13px] text-mut">{typed ? hint : c.city}</span>}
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
