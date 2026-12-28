"use client";

import { useRef, useState } from "react";
import { CaretRight, Plus, X } from "@phosphor-icons/react";
import { CategoryTile } from "@/components/icon";
import { change, useDraft } from "@/components/start/draft";
import { TickRow } from "@/components/start/tick-row";
import { examples, guessLook, guessWord, MAX_NAMES, splitNames } from "@/lib/own-lists";

const TITLE = "font-display text-[32px] font-semibold leading-[1.05] tracking-[-0.03em]";

/** Lists to start with when no theme fits, with their icon, colour and word right at once (Alex, 28 Dec 2026). */
export function Examples({ onPick }: { onPick: () => void }) {
  const d = useDraft(), [year] = useState(() => new Date(Date.now() + 14 * 86_400_000).getFullYear());
  const pick = (name: string) => { change({ own: { name, items: d.own?.items ?? [] } }); onPick(); };
  return (
    <>
      <h1 className={`mt-4 text-balance px-1 ${TITLE}`}>Start with one of these</h1>
      <ul className="mt-5 overflow-hidden rounded-card border border-edge bg-card">
        {examples(year).map((name) => (
          <li key={name} className="border-b border-line last:border-b-0">
            <button type="button" onClick={() => pick(name)} className="flex min-h-[70px] w-full items-center gap-3.5 px-4 text-left focus-visible:-outline-offset-2">
              <CategoryTile categoryKey="other" look={guessLook(name, "other")} size={44} />
              <span className="min-w-0 flex-1 leading-snug"><b className="block font-medium">{name}</b><span className="block text-sm text-mut">Counts what you’ve {guessWord(name) ?? "done"}</span></span>
              <CaretRight size={16} className="shrink-0 text-mut" aria-hidden />
            </button>
          </li>
        ))}
      </ul>
      <button type="button" onClick={() => pick("")} className="mt-3 flex min-h-[62px] w-full items-center gap-3.5 rounded-card border border-dashed border-ring px-4 text-left font-medium"><Plus size={22} className="shrink-0 text-tk" aria-hidden />Something of my own</button>
    </>
  );
}

/** Their list, before there is an account: a name, things typed or pasted, and what is ticked. It stays on this device. */
export function OwnList() {
  const own = useDraft().own, [text, setText] = useState(""), field = useRef<HTMLTextAreaElement>(null);
  if (!own) return null;
  const put = (items: typeof own.items) => change({ own: { ...own, items } });
  const add = (from: string) => {
    const have = new Set(own.items.map((x) => x.name.toLowerCase())), fresh = splitNames(from).map((n) => n.slice(0, 200)).filter((n) => !have.has(n.toLowerCase()) && have.add(n.toLowerCase()));
    if (fresh.length) put([...own.items, ...fresh.map((name) => ({ name, on: false }))].slice(0, MAX_NAMES));
    setText("");
  };
  return (
    <>
      <h1 className="mt-4 px-1"><textarea rows={1} value={own.name} maxLength={120} autoFocus={!own.name} aria-label="Name of your list" placeholder="Name your list" onChange={(e) => change({ own: { ...own, name: e.target.value.replace(/\n/g, " ") } })}
        onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); field.current?.focus(); } }}
        className={`block w-full resize-none bg-transparent outline-none [field-sizing:content] placeholder:text-mut focus-visible:outline-none ${TITLE}`} /></h1>
      <form className="mt-4 flex min-h-12 items-center gap-2.5 rounded-tabs border border-cl bg-card pl-3.5 focus-within:border-acc" onSubmit={(e) => { e.preventDefault(); add(text); field.current?.focus(); }}>
        <Plus size={20} className="shrink-0 text-tk" aria-hidden />
        <textarea ref={field} rows={1} value={text} placeholder="Add one, or paste a list" aria-label="Add things: type a name, or paste names, one per line" enterKeyHint="done"
          onBlur={() => { if (text.trim()) add(text); }}
          onChange={(e) => (e.target.value.includes("\n") ? add(e.target.value) : setText(e.target.value))}
          onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); add(text); } }}
          className="min-w-0 flex-1 resize-none bg-transparent py-3 text-base outline-none placeholder:text-mut focus-visible:outline-none" />
        {text.trim() && <button type="submit" className="min-h-12 px-4 font-semibold text-acc">Add</button>}
      </form>
      {own.items.length > 0 && (
        <ul aria-label="On your list" className="mt-4 overflow-hidden rounded-card border border-edge bg-card">
          {own.items.map((x, i) => (
            <li key={x.name} className="flex items-center border-b border-line last:border-b-0">
              <div className="min-w-0 flex-1"><TickRow name={x.name} on={x.on} onTap={() => put(own.items.map((y, k) => (k === i ? { ...y, on: !y.on } : y)))} /></div>
              <button type="button" aria-label={`Take ${x.name} off`} onClick={() => put(own.items.filter((_, k) => k !== i))} className="-ml-2 mr-1 grid size-11 shrink-0 place-items-center text-mut"><X size={16} aria-hidden /></button>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}
