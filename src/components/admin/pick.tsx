"use client";

import { useEffect, useRef, useState } from "react";
import { MagnifyingGlass } from "@phosphor-icons/react";
import { find, matchNames } from "@/app/admin/actions";
import { category } from "@/lib/categories";
import type { Item, Match, Ref } from "@/lib/admin-types";
import { inputClass, Pill } from "@/components/admin/ui";

const flag = (cc: string | null | undefined) =>
  cc && /^[A-Z]{2}$/.test(cc) ? String.fromCodePoint(...[...cc].map((c) => 0x1f1a5 + c.charCodeAt(0))) : null;
export const RefLine = ({ r }: { r: Ref }) => (
  <span className="min-w-0 flex-1">
    <span className="block truncate font-medium">{r.name}</span>
    <span className="text-sm text-mut">{flag(r.country)} {category(r.type).label}{r.draft ? ", in a draft" : ""}</span>
  </span>
);

/** Runs `load` a moment after `key` stops changing, and drops answers that come back too late. */
function useLater<T>(key: string, load: () => Promise<T>, empty: T): { value: T; busy: boolean } {
  const [got, setGot] = useState<{ key: string; value: T }>({ key: "", value: empty });
  const fn = useRef(load);
  useEffect(() => { fn.current = load; });
  useEffect(() => {
    if (!key) return;
    let live = true;
    const t = setTimeout(() => fn.current().then((value) => { if (live) setGot({ key, value }); }, () => {}), 250);
    return () => { live = false; clearTimeout(t); };
  }, [key]);
  return { value: key ? got.value : empty, busy: key !== "" && got.key !== key };
}

/** Finds one thing by name. */
export function ThingPicker({ label, type, start = "", onPick, not }: {
  label: string; type?: string | null; start?: string; onPick: (r: Ref) => void; not?: string;
}) {
  const [q, setQ] = useState(start);
  const term = q.trim().length >= 2 ? q.trim() : "";
  const { value: hits, busy } = useLater<Ref[]>(term && `${type ?? ""} ${term}`, () => find(term, type ?? null), []);
  const shown = hits.filter((h) => h.id !== not);
  return (
    <div>
      <label className="relative block">
        <span className="sr-only">{label}</span>
        <MagnifyingGlass size={18} aria-hidden className="absolute left-3 top-3.5 text-mut" />
        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder={label} autoComplete="off" className={`${inputClass} pl-9`} />
      </label>
      {term && (
        <ul className="mt-2 overflow-hidden rounded-card border border-cl bg-card">
          {shown.map((h) => (
            <li key={h.id} className="border-b border-line last:border-b-0">
              <button type="button" onClick={() => { onPick(h); setQ(""); }} className="flex min-h-14 w-full items-center gap-3 px-4 py-2 text-left hover:bg-bg"><RefLine r={h} /></button>
            </li>
          ))}
          {!shown.length && <li className="px-4 py-4 text-sm text-mut">{busy ? "Looking" : "Nothing found with that name"}</li>}
        </ul>
      )}
    </div>
  );
}

/** Splits pasted text into names: one per line, without bullets or numbers in front. */
export const splitNames = (text: string) =>
  [...new Set(text.split(/\r?\n/).map((l) => l.replace(/^\s*(?:[-*•]|\d{1,4}[.)])\s+/, "").trim()).filter(Boolean))].slice(0, 2000);

/** Looks pasted names up and lets you settle each one. `onItems` gets null while a name still needs a choice. */
export function NameMatch({ text, type, onItems }: { text: string; type: string; onItems: (items: Item[] | null) => void }) {
  const names = splitNames(text);
  const key = names.length ? `${type}\n${names.join("\n")}` : "";
  const { value: rows, busy } = useLater<Match[]>(key, () => matchNames(names, type), []);
  const [picked, setPicked] = useState<Record<string, string>>({});
  const auto = (m: Match) => (m.exact?.length === 1 ? m.exact[0].id : !m.exact && !m.like ? "new" : "");
  const value = (m: Match) => picked[`${type}/${m.name}`] ?? auto(m);
  const items = busy || rows.some((m) => !value(m)) ? null
    : rows.flatMap((m): Item[] => (value(m) === "skip" ? [] : value(m) === "new" ? [{ name: m.name }] : [{ id: value(m) }]));
  const sig = JSON.stringify(items);
  const report = useRef(onItems);
  useEffect(() => { report.current = onItems; });
  useEffect(() => { report.current(JSON.parse(sig) as Item[] | null); }, [sig]);

  if (!names.length) return <p className="px-4 py-8 text-center text-sm text-mut">Each name is looked up as you paste, so nothing gets in twice.</p>;
  const open = rows.filter((m) => !value(m)).length;
  const fresh = rows.filter((m) => value(m) === "new").length;
  return (
    <div aria-busy={busy}>
      <p className="px-4 pb-2 pt-4 text-sm font-medium text-mut" role="status">
        {busy ? "Looking them up" : `${rows.length - open - fresh} found, ${open} to check, ${fresh} new`}
      </p>
      <ul className="max-h-[60vh] overflow-y-auto">
        {rows.map((m) => {
          const v = value(m), options = m.exact ?? m.like ?? [];
          return (
            <li key={m.name} className="flex min-h-14 flex-wrap items-center gap-x-3 gap-y-1.5 border-t border-line px-4 py-2">
              <span className="min-w-0 flex-1 font-medium">{m.name}</span>
              {options.length > 1 || !m.exact ? (
                options.length ? (
                  <select aria-label={`What is ${m.name}?`} value={v} onChange={(e) => setPicked((p) => ({ ...p, [`${type}/${m.name}`]: e.target.value }))}
                    className={`min-h-10 max-w-full rounded-xl border bg-card px-2 text-[15px] ${v ? "border-cl" : "border-acc"}`}>
                    <option value="" disabled>Which one?</option>
                    {options.map((o) => <option key={o.id} value={o.id}>{o.name}{o.country ? ` (${o.country})` : ""}</option>)}
                    <option value="new">Something new</option>
                    <option value="skip">Leave out</option>
                  </select>
                ) : <Pill tone="violet">New</Pill>
              ) : <Pill tone="green">Found</Pill>}
            </li>
          );
        })}
      </ul>
    </div>
  );
}
