"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import { usePathname } from "next/navigation";
import { Check, GlobeHemisphereWest, MagnifyingGlass, MapPin, X } from "@phosphor-icons/react";
import { followChoices, setFollow } from "@/app/actions";
import { Flag } from "@/components/flag";
import { Panel } from "@/components/panel";
import { showToast } from "@/components/toast";
import type { FollowChoices, FollowPart } from "@/lib/list-parts";

/**
 * What do you follow of this list: one or more parts, or all of it. Opens when Follow has to ask first (`choices.followed`
 * is off), and from the three dots of the list. On a list where the whole is fine too, it only offers the part on screen.
 */
export function FollowSheet({ listId, name, part = null, choices, onClose, onSaved }: {
  listId: string; name: string; /** The part on screen. */ part?: string | null; choices: FollowChoices; onClose: () => void; onSaved?: () => void;
}) {
  const path = usePathname();
  const first = !choices.followed, short = first && choices.mode === "both";
  const start = short ? choices.parts.filter((p) => p.id === part) : choices.parts;
  const [whole, setWhole] = useState(choices.whole);
  const [picked, setPicked] = useState<FollowPart[]>(() => (first ? start.filter((p) => p.near).slice(0, 1) : choices.parts.filter((p) => p.on)));
  const [q, setQ] = useState("");
  const [found, setFound] = useState<{ q: string; parts: FollowPart[] | null } | null>(null);
  const [pending, run] = useTransition();
  const box = useRef<HTMLDialogElement>(null);
  const term = q.trim();

  useEffect(() => {
    if (term.length < 2) return;
    let old = false;
    const t = setTimeout(() => followChoices(listId, null, term).catch(() => null).then((r) => { if (!old) setFound({ q: term, parts: r?.parts ?? null }); }), 250);
    return () => { old = true; clearTimeout(t); };
  }, [listId, term]);

  const searching = term.length > 1;
  // What you picked from the search stays in sight.
  const rows = searching ? (found?.parts ?? []) : [...start, ...picked.filter((p) => !start.some((x) => x.id === p.id))];
  const has = (p: FollowPart) => !whole && picked.some((x) => x.id === p.id);
  const toggle = (p: FollowPart) => {
    setPicked(whole ? [p] : has(p) ? picked.filter((x) => x.id !== p.id) : [...picked, p]);
    setWhole(false);
    setQ("");
  };
  const none = !whole && !picked.length;
  const label = none ? (first ? "Choose a part" : "Stop following")
    : !first ? "Save" : whole ? `Follow all ${choices.total.toLocaleString("en")}` : picked.length === 1 ? `Follow ${picked[0].name}` : `Follow ${picked.length} parts`;
  const save = () => run(async () => {
    const r = await setFollow(listId, whole, whole ? [] : picked.map((p) => p.id), path).catch(() => ({ ok: false }));
    if (!r.ok) return showToast({ title: "That didn\u2019t work", line: "Try again in a moment" });
    onSaved?.();
    box.current?.close();
  });

  const row = "flex min-h-[52px] w-full items-center gap-3 px-4 text-left";
  const mark = (on: boolean) => (
    <span aria-hidden className={`inline-flex size-[26px] shrink-0 items-center justify-center rounded-tick border-2 ${on ? "border-done bg-done text-white" : "border-ring text-transparent"}`}><Check size={16} weight="bold" /></span>
  );
  return (
    <Panel ref={box} shown aria-label={`What do you follow of ${name}?`} onClose={onClose}>
      <div className="px-5 pb-5 pt-2 desk:pt-5">
        <div className="flex items-start justify-between gap-3">
          <h2 className="pt-1 font-display text-[22px] font-semibold leading-[1.1] tracking-[-0.03em] [overflow-wrap:anywhere]">{first ? `Follow ${name}` : `What you follow of ${name}`}</h2>
          <button type="button" aria-label="Close" onClick={() => box.current?.close()} className="-mr-2 -mt-1 inline-flex size-11 shrink-0 items-center justify-center rounded-full text-mut"><X size={20} aria-hidden /></button>
        </div>
        {!short && (
          <label className="mt-3 flex min-h-11 items-center gap-2 rounded-tabs border border-cl bg-card px-3 text-mut focus-within:border-acc">
            <MagnifyingGlass size={19} aria-hidden />
            <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="City, country or continent" aria-label="Find a city, country or continent" autoComplete="off" enterKeyHint="search"
              className="min-w-0 flex-1 bg-transparent text-base text-ink outline-none focus-visible:outline-none placeholder:text-mut" />
          </label>
        )}
        <ul className="mt-3 overflow-hidden rounded-card border border-cl bg-card">
          {rows.map((p) => (
            <li key={p.id} className="border-b border-line last:border-b-0">
              <button type="button" aria-pressed={has(p)} onClick={() => toggle(p)} className={row}>
                <span aria-hidden className="grid w-6 shrink-0 place-items-center text-mut">{p.code ? <Flag code={p.code} size={20} /> : <MapPin size={20} />}</span>
                <span className="min-w-0 flex-1 font-medium">{p.name}</span>
                <span className="text-sm tabular-nums text-mut">{p.total.toLocaleString("en")}</span>{mark(has(p))}
              </button>
            </li>
          ))}
          {searching ? !rows.length && (
            <li role="status" className="px-4 py-4 text-sm text-mut">{found?.q !== term ? "Searching" : found.parts ? "No part with that name and at least ten things" : "This didn\u2019t load. Try again in a moment."}</li>
          ) : (
            <li>
              <button type="button" aria-pressed={whole} onClick={() => setWhole(!whole)} className={row}>
                <span aria-hidden className="grid w-6 shrink-0 place-items-center text-mut"><GlobeHemisphereWest size={20} /></span>
                <span className="min-w-0 flex-1 font-medium">The whole list</span>
                <span className="text-sm tabular-nums text-mut">{choices.total.toLocaleString("en")}</span>{mark(whole)}
              </button>
            </li>
          )}
        </ul>
        <button type="button" disabled={pending || (first && none)} onClick={save} className="btn mt-4 w-full disabled:opacity-50">{label}</button>
      </div>
    </Panel>
  );
}
