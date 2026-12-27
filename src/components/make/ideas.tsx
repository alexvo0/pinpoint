"use client";

import { useEffect, useRef, useState } from "react";
import { Lightbulb, Plus } from "@phosphor-icons/react";
import { ideasFor } from "@/app/own-list-actions";
import { CategoryTile } from "@/components/icon";
import { Flag } from "@/components/flag";
import { category } from "@/lib/categories";
import { kindLook, pickKey, type Ideas as Answer, type Pick } from "@/lib/own-lists";

const upper = (s: string) => s[0].toUpperCase() + s.slice(1);

/**
 * What a list with this name could have on it. Ideas look like nothing else on the page: a teal ground and a bulb
 * (Alex, 26 Dec 2026), so nobody takes them for something that is on the list.
 */
export function Ideas({ name, has, onAdd, onLooked, show = 4, pending = false }: { /** Looked for with this name, and how many there are. */ onLooked?: (name: string, n: number) => void; name: string; has: (p: Pick) => boolean; onAdd: (p: Pick) => void; show?: number; pending?: boolean }) {
  const key = name.trim().length >= 4 ? name.trim() : "";
  const [got, setGot] = useState<{ key: string; answer: Answer | null }>({ key: "", answer: null });
  const tell = useRef(onLooked);
  useEffect(() => { tell.current = onLooked; });
  useEffect(() => {
    if (!key) return;
    let live = true;
    const t = setTimeout(() => ideasFor(key).then((r) => { if (!live) return; setGot({ key, answer: r.ok ? r.data : null }); tell.current?.(key, r.ok ? r.data.ideas.length : 0); }, () => {}), 600);
    return () => { live = false; clearTimeout(t); };
  }, [key]);
  // Those of the last name stay while the next are looked up, so the page doesn't jump.
  const { from = null, ideas = [] } = (key && got.answer) || {};
  const open = ideas.filter((i) => !has(i.pick)).slice(0, show);
  if (!open.length) return null;
  return (
    <section aria-labelledby="ideas" className="mt-4 rounded-card bg-[color-mix(in_srgb,var(--thr)_55%,transparent)] pb-1.5">
      <h2 id="ideas" className="flex items-center gap-1.5 px-3.5 pb-1 pt-3 text-sm font-semibold text-thr-ink"><Lightbulb size={17} weight="fill" className="shrink-0" aria-hidden /><span className="truncate">{from ? `Ideas from ${from}` : "Ideas"}</span></h2>
      <ul>
        {open.map(({ pick: p, line, kind }) => (
          <li key={pickKey(p)}>
            <button type="button" disabled={pending} aria-label={`Add ${p.name}`} onClick={() => onAdd(p)} className="flex min-h-14 w-full items-center gap-3 px-3.5 text-left">
              <CategoryTile categoryKey={p.type ?? "other"} look={kindLook(p.type ?? "other", kind)} size={32} />
              <span className="min-w-0 flex-1 py-2"><span className="block truncate font-medium">{p.name}</span>
                <span className="flex items-center gap-1.5 text-sm text-mut">{p.id !== undefined && p.country && p.type !== "country" && <Flag code={p.country} size={16} />}<span className="truncate">{[kind ? upper(kind) : category(p.type).label, line].filter(Boolean).join(" · ")}</span></span></span>
              <span aria-hidden className="grid size-8 shrink-0 place-items-center rounded-full bg-thr text-thr-ink"><Plus size={16} weight="bold" /></span>
            </button>
          </li>
        ))}
      </ul>
      {ideas.some((i) => i.kind) && <p className="px-3.5 pb-1.5 pt-1 text-xs text-mut">Places from <a href="https://docs.overturemaps.org/attribution/" target="_blank" rel="noopener noreferrer" className="underline">Overture Maps</a></p>}
    </section>
  );
}
