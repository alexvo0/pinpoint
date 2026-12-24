"use client";

import { useEffect, useId, useState } from "react";
import { Plus, X } from "@phosphor-icons/react";
import { findArtists } from "@/app/log-actions";
import { isNamed, sameChoice, type Choice } from "@/lib/choices";

/** Who you saw at a festival, as chips. An artist we have is ticked too; a typed name stays words. */
export function ActsPick({ label, value, onChange }: { label: string; value: Choice[]; onChange: (all: Choice[]) => void }) {
  const id = useId();
  const [q, setQ] = useState(""), [found, setFound] = useState<{ q: string; items: Choice[] } | null>(null);
  const word = q.replace(/\s+/g, " ").trim();
  useEffect(() => {
    if (word.length < 2) return;
    let live = true;
    const t = setTimeout(() => findArtists(word).then((items) => { if (live) setFound({ q: word, items: items ?? [] }); }, () => { if (live) setFound({ q: word, items: [] }); }), 200);
    return () => { live = false; clearTimeout(t); };
  }, [word]);
  const ready = word.length >= 2 && found?.q === word;
  const hits = ready ? found.items.filter((c) => !value.some((v) => sameChoice(v, c))) : [];
  const add = (c: Choice) => { if (!value.some((v) => sameChoice(v, c))) onChange([...value, c].slice(0, 100)); setQ(""); };
  const typed = () => { if (word) add((ready ? found.items : []).find((c) => isNamed(c, word)) ?? { name: word.slice(0, 120) }); };
  return (
    <div onBlur={(e) => { if (!e.currentTarget.contains(e.relatedTarget)) typed(); }}>
      <label htmlFor={id} className="mb-1 block text-sm font-medium text-mut">{label}</label>
      <div className="rounded-tabs border border-cl bg-card focus-within:border-acc">
        {value.length > 0 && (
          <ul className="flex flex-wrap gap-1.5 px-2 pt-2">
            {value.map((c) => (
              <li key={c.id ?? c.name} className="inline-flex max-w-full items-center rounded-full bg-tint pl-3 text-sm font-medium text-tk">
                <span className="truncate">{c.name}</span>
                <button type="button" aria-label={`Take ${c.name} off`} onClick={() => onChange(value.filter((v) => v !== c))} className="relative inline-flex size-8 shrink-0 items-center justify-center after:absolute after:-inset-1.5"><X size={13} weight="bold" aria-hidden /></button>
              </li>
            ))}
          </ul>
        )}
        <input id={id} value={q} maxLength={120} autoComplete="off" enterKeyHint="done" placeholder={value.length ? "Add another" : "Name of an artist"} onChange={(e) => setQ(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" || e.key === ",") { e.preventDefault(); typed(); }
            else if (e.key === "Backspace" && !q && value.length) onChange(value.slice(0, -1));
          }}
          className="min-h-11 w-full bg-transparent px-3 text-base outline-none placeholder:text-mut focus-visible:outline-none" />
        {word && (
          <ul aria-label="Artists" className="border-t border-line">
            {hits.map((c) => (
              <li key={c.id} className="border-b border-line last:border-b-0"><button type="button" onClick={() => add(c)} className="flex min-h-11 w-full items-center px-3 text-left hover:bg-segb/60">{c.name}</button></li>
            ))}
            {!hits.some((c) => isNamed(c, word)) && (
              <li><button type="button" onClick={() => add({ name: word })} className="flex min-h-11 w-full items-center gap-2 px-3 text-left font-medium text-acc hover:bg-segb/60"><Plus size={16} weight="bold" aria-hidden />Add “{word}”</button></li>
            )}
          </ul>
        )}
      </div>
    </div>
  );
}
