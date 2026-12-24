"use client";

import { useEffect, useState, useTransition } from "react";
import { MagnifyingGlass, Plus } from "@phosphor-icons/react";
import { findThings } from "@/app/own-list-actions";
import { maybeSame, suggestDouble, suggestEdit } from "@/app/suggest-actions";
import type { Same } from "@/lib/doubles";
import { distance } from "@/lib/spot";

const regions = new Intl.DisplayNames("en", { type: "region", fallback: "code" });
const country = (code: string | null) => (code && /^[A-Z]{2}$/.test(code) ? regions.of(code) ?? "" : "");
type Other = { id: string; name: string; line: string };

/**
 * "It is on here twice": tick the other one among what is close by, or find it by name. When it isn't found the name
 * goes along, and somebody looks for it in the back-end.
 */
export function SuggestDouble({ entityId, type, onSent }: { entityId: string; type: string | null; onSent: () => void }) {
  const [near, setNear] = useState<Other[] | null>(null);
  const [more, setMore] = useState<Other[]>([]);
  const [picked, setPicked] = useState<string[]>([]);
  const [find, setFind] = useState(false);
  const [q, setQ] = useState("");
  const [hits, setHits] = useState<{ q: string; rows: Other[] } | null>(null);
  const [note, setNote] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const input = "min-h-11 w-full rounded-tabs border border-cl bg-card px-3 py-2.5 text-base";

  useEffect(() => {
    let live = true;
    const show = (rows: Same[] | null) => {
      if (!live) return;
      setNear((rows ?? []).map((s) => ({ id: s.id, name: s.name, line: [s.place, `${distance(s.metres)} away`].filter(Boolean).join(", ") })));
      if (!rows?.length) setFind(true);
    };
    maybeSame(entityId).then(show, () => show(null));
    return () => { live = false; };
  }, [entityId]);

  const term = q.trim();
  useEffect(() => {
    if (term.length < 2) return;
    let live = true;
    const t = setTimeout(() => findThings(term).then((r) => {
      if (live) setHits({ q: term, rows: r.ok ? r.data.filter((h) => h.id !== entityId && (!type || h.type === type)).slice(0, 6).map((h) => ({ id: h.id, name: h.name, line: country(h.country) })) : [] });
    }, () => {}), 250);
    return () => { live = false; clearTimeout(t); };
  }, [term, entityId, type]);

  const rows = [...(near ?? []), ...more.filter((m) => !near?.some((x) => x.id === m.id))];
  const found = term.length >= 2 && hits ? hits.rows.filter((h) => !rows.some((r) => r.id === h.id)) : [];
  const add = (o: Other) => { setMore((m) => [...m, o]); setPicked((p) => [...p, o.id].slice(-5)); setQ(""); setFind(false); };
  // Only a name: somebody in the back-end looks for the thing.
  const byName = !picked.length && find && term.length >= 2;
  return (
    <form className="grid gap-4" onSubmit={(e) => {
      e.preventDefault();
      start(async () => {
        const r = await (byName ? suggestEdit({ kind: "double", entityId, value: term, note }) : suggestDouble(entityId, picked, note)).catch(() => ({ ok: false, error: "No connection. Try again." }));
        if (r.ok) onSent(); else setError(r.error ?? "That did not work.");
      });
    }}>
      <fieldset className="min-w-0">
        <legend className="mb-1.5 text-sm font-medium text-mut">Which one is the same?</legend>
        {!near ? <div className="h-32 animate-pulse rounded-tabs bg-card/60" role="status" aria-label="Loading" /> : (
          <div className="overflow-hidden rounded-tabs border border-cl bg-card">
            {rows.map((o) => (
              <label key={o.id} className="flex min-h-[60px] cursor-pointer items-center gap-3.5 border-b border-line px-3.5 py-2">
                <input type="checkbox" checked={picked.includes(o.id)} onChange={(e) => setPicked((p) => (e.target.checked ? [...p, o.id].slice(-5) : p.filter((x) => x !== o.id)))} className="box" />
                <span className="min-w-0"><span className="block break-words font-medium">{o.name}</span>{o.line && <span className="block break-words text-sm text-mut">{o.line}</span>}</span>
              </label>
            ))}
            {!find ? (
              <button type="button" onClick={() => setFind(true)} className="flex min-h-[52px] w-full items-center gap-3.5 px-3.5 text-left font-medium"><MagnifyingGlass size={24} aria-hidden className="text-mut" />Another one</button>
            ) : (
              <>
                <label className="relative block"><span className="sr-only">Find the other one by name</span>
                  <MagnifyingGlass size={24} aria-hidden className="absolute left-3.5 top-3.5 text-mut" />
                  <input autoFocus={rows.length > 0} value={q} maxLength={80} autoComplete="off" placeholder="What is the other one called?" onChange={(e) => setQ(e.target.value)} className="min-h-[52px] w-full bg-transparent pl-[52px] -outline-offset-2 pr-3 text-base placeholder:text-mut" /></label>
                {found.map((o) => (
                  <button key={o.id} type="button" onClick={() => add(o)} className="flex min-h-[52px] w-full items-center gap-3.5 border-t border-line px-3.5 text-left"><Plus size={24} aria-hidden className="shrink-0 text-mut" /><span className="min-w-0"><span className="block break-words">{o.name}</span>{o.line && <span className="block text-sm text-mut">{o.line}</span>}</span></button>
                ))}
                {term.length >= 2 && hits?.q === term && !found.length && <p role="status" className="border-t border-line px-3.5 py-3 text-sm text-mut">We don&rsquo;t find it under that name. Send it anyway and we look for it.</p>}
              </>
            )}
          </div>
        )}
      </fieldset>
      <label className="block"><span className="mb-1.5 block text-sm font-medium text-mut">Anything else?</span>
        <textarea rows={2} maxLength={1000} value={note} onChange={(e) => setNote(e.target.value)} className={input} /></label>
      {error && <p role="alert" className="text-sm text-[var(--motor-deep)]">{error}</p>}
      <button type="submit" disabled={pending || (!picked.length && !byName)} className="btn disabled:opacity-50">{pending ? "Sending" : "Send"}</button>
      <p className="text-sm text-mut">Nothing changes until we have looked. You see the answer under your suggestions.</p>
    </form>
  );
}
