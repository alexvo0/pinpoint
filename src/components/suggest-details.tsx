"use client";

import { useEffect, useState, useTransition } from "react";
import { CaretDown, PencilSimple, Plus } from "@phosphor-icons/react";
import { suggestEdits } from "@/app/suggest-actions";
import { CountryPick } from "@/components/country-pick";
import { detailGroups, shortLabel } from "@/lib/detail-groups";
import type { Detail, ThingDetails } from "@/lib/suggest-details";

const OTHER = "Something else";
const HINT: Partial<Record<Detail["input"], string>> = { alias: "What else is it called?", place: "Address or coordinates", photo: "What is wrong, or a link to a better one", list: "Put commas in between", hand: "What should change?" };
const input = "min-h-11 rounded-tabs border border-cl bg-card px-3 py-2 text-base placeholder:text-mut";
/** What somebody changed and didn't send yet, by the key of a detail. Countries are codes with commas. */
export type Drafts = Record<string, string>;
/** Boxes that start with what is there, because most edits are small. */
const startOf = (d: Detail) => (["text", "number", "line", "list"].includes(d.input) ? d.now : "");

/** All details of a thing in a few groups: change as many as you like, each in its place, and send them together. */
export function SuggestDetails({ entityId, all, drafts, setDrafts, why, setWhy, onSent, children }: {
  entityId: string; all: ThingDetails; drafts: Drafts; setDrafts: (d: Drafts) => void; why: string; setWhy: (v: string) => void; onSent: () => void; children: React.ReactNode;
}) {
  const [open, setOpen] = useState<string | null>(null), [error, setError] = useState<string | null>(null), [pending, start] = useTransition();
  const names = (d: Detail) => all.countries.filter((c) => drafts[d.key].split(",").includes(c.key)).map((c) => c.name);
  const text = (d: Detail) => (d.key in drafts ? d.input === "countries" ? names(d).join(", ") : drafts[d.key].trim() : d.now);
  const changed = (d: Detail) => !!text(d) && text(d) !== d.now;
  const edits = all.details.filter(changed);
  const set = (d: Detail, v: string) => { setError(null); setDrafts({ ...drafts, [d.key]: v }); };
  const undo = (d: Detail) => { setDrafts(Object.fromEntries(Object.entries(drafts).filter(([k]) => k !== d.key))); setOpen(null); };
  // The bar to send comes over the lower part with the first change: never over what somebody is typing in.
  const some = edits.length > 0;
  useEffect(() => { if (some) document.activeElement?.closest("li")?.scrollIntoView({ block: "nearest" }); }, [some, open]);
  const row = { all, text, changed, set, undo, drafts, open, setOpen };

  // The rows are only what there is. What isn't filled in is a button below them, and stands in its group once somebody adds it.
  const empty = (d: Detail) => !d.now && !(d.key in drafts) && open !== d.key;
  const ordered = detailGroups(all.details), more = ordered.flatMap((g) => g.details.filter(empty));
  const groups = ordered.map((g) => ({ ...g, details: g.details.filter((d) => !empty(d)) })).filter((g) => g.details.length > 0);

  const send = () => start(async () => {
    const r = await suggestEdits(entityId, edits.map((d) => ({
      ...(d.key === "name" || d.key === "place" ? { kind: d.key } : { kind: "fact", field: d.key }),
      value: d.input === "countries" ? names(d).join("\n") : text(d),
    })), why).catch(() => ({ ok: false, error: "No connection. Try again." }));
    if (r.ok) onSent(); else setError(r.error ?? "That did not work.");
  });
  return (
    <>
      {groups.map((g) => (
        <section key={g.key} aria-labelledby={`group-${g.key}`} className="mt-1.5">
          <h3 id={`group-${g.key}`} className="mb-1.5 text-sm font-medium text-mut">{g.label}</h3>
          <ul className="overflow-hidden rounded-tabs bg-card">{g.details.map((d) => <Row key={d.key} d={d} {...row} />)}</ul>
        </section>
      ))}
      {more.length > 0 && (
        <section aria-labelledby="group-empty" className="mt-1.5">
          <h3 id="group-empty" className="mb-1.5 text-sm font-medium text-mut">Not filled in yet</h3>
          <div className="flex flex-wrap gap-2">
            {more.map((d) => (
              <button key={d.key} type="button" onClick={() => setOpen(d.key)} className="tap-tall relative inline-flex min-h-10 items-center gap-1.5 rounded-full border border-dashed border-cl px-3.5 text-[15px] font-medium">
                <Plus size={14} weight="bold" aria-hidden />{shortLabel(d.label)}
              </button>
            ))}
          </div>
        </section>
      )}
      {children}
      {edits.length > 0 && (
        <div className="sticky bottom-0 z-10 -mx-5 -mb-5 grid gap-2.5 border-t border-line bg-card px-5 pb-5 pt-3">
          <input aria-label="How do you know?" value={why} maxLength={1000} onChange={(e) => setWhy(e.target.value)} placeholder="How do you know? A link helps" className={`${input} w-full`} />
          {error && <p role="alert" className="text-sm text-[var(--motor-deep)]">{error}</p>}
          <button type="button" disabled={pending} onClick={send} className="btn disabled:opacity-50">{pending ? "Sending" : edits.length === 1 ? "Send 1 edit" : `Send ${edits.length} edits`}</button>
        </div>
      )}
    </>
  );
}

function Row({ d, all, text, changed, set, undo, drafts, open, setOpen }: {
  d: Detail; all: ThingDetails; text: (d: Detail) => string; changed: (d: Detail) => boolean; set: (d: Detail, v: string) => void; undo: (d: Detail) => void;
  drafts: Drafts; open: string | null; setOpen: (k: string | null) => void;
}) {
  const answers = d.input === "category" ? all.categories.map((c) => c.name) : d.answers;
  const mine = d.key in drafts, value = mine ? drafts[d.key] : d.input === "countries" ? all.codes.join(",") : startOf(d);
  const [own, setOwn] = useState(mine && !!answers && !answers.includes(value));
  const on = open === d.key, name = shortLabel(d.label), label = <span className="shrink-0 font-medium">{name}</span>;
  const was = changed(d) && d.now && !["photo", "place"].includes(d.input) && <span className="block truncate text-sm text-mut line-through">{d.now}</span>;
  const line = "flex min-h-[52px] w-full items-center justify-between gap-4 px-4 py-1.5 text-left", item = "scroll-mb-44 border-b border-line last:border-b-0";
  const back = mine && <button type="button" onClick={() => { setOwn(false); undo(d); }} className="min-h-11 shrink-0 text-[15px] font-medium text-acc">Undo</button>;

  // A set of answers is picked right beside its name, without opening the row first.
  if (answers) {
    const now = own ? OTHER : mine ? value : answers.find((a) => a === d.now) ?? "";
    return (
      <li className={item}>
        <div className={line}>
          <span className="min-w-0 flex-1"><label htmlFor={`d-${d.key}`} className="block font-medium">{name}</label>{was}</span>
          <span className="flex shrink-0 items-center gap-3">
            {own && back}
            <span className="relative min-w-0">
              <select id={`d-${d.key}`} autoFocus={on && !d.now} value={now} className={`min-h-11 w-full max-w-[150px] appearance-none truncate rounded-tabs border border-cl bg-card pl-3 pr-8 text-base ${changed(d) ? "font-semibold text-tk" : ""}`}
                onChange={(e) => { const v = e.target.value; setOwn(v === OTHER); if (v === d.now) undo(d); else set(d, v === OTHER ? "" : v); }}>
                {!now && <option value="" disabled>{d.now || "Pick one"}</option>}
                {answers.map((a) => <option key={a}>{a}</option>)}
                {d.input !== "category" && <option>{OTHER}</option>}
              </select>
              <CaretDown size={13} weight="bold" className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-mut" aria-hidden />
            </span>
          </span>
        </div>
        {own && <div className="px-4 pb-3"><input autoFocus aria-label={`${name}, in your own words`} maxLength={100} value={value} onChange={(e) => set(d, e.target.value)} className={`${input} w-full`} /></div>}
      </li>
    );
  }
  if (!on) {
    return (
      <li className={item}>
        <button type="button" aria-expanded={false} onClick={() => setOpen(d.key)} className={line}>
          {label}
          <span className="flex min-w-0 items-center gap-2.5">
            <span className="min-w-0 text-right"><span className={`line-clamp-2 break-words ${changed(d) ? "font-semibold text-tk" : "text-[15px] text-mut"}`}>{text(d)}</span>{was}</span>
            <PencilSimple size={17} className="shrink-0 text-mut" aria-hidden />
          </span>
        </button>
      </li>
    );
  }
  const props = { autoFocus: true, "aria-label": name, value, placeholder: HINT[d.input], onChange: (e: { target: { value: string } }) => set(d, e.target.value) };
  // A number is short enough to stand beside its name as well.
  if (d.input === "number") {
    return <li className={item}><div className={line}>{label}<span className="flex items-center gap-3">{back}<input {...props} inputMode="decimal" maxLength={20} className={`${input} w-28 text-right tabular-nums`} /></span></div></li>;
  }
  return (
    <li className={item}>
      <div className={line}>
        <button type="button" aria-expanded onClick={() => setOpen(null)} className="min-h-11 flex-1 text-left">{label}</button>
        {back || <button type="button" aria-label={`Close ${name.toLowerCase()}`} onClick={() => setOpen(null)} className="-mr-3 grid size-11 place-items-center text-mut"><CaretDown size={15} className="rotate-180" aria-hidden /></button>}
      </div>
      <div className="px-4 pb-4">
        {d.input === "countries" ? <CountryPick quiet label={name} countries={all.countries} value={value.split(",").filter(Boolean)} onChange={(c) => set(d, c.join(","))} />
          : ["line", "photo", "list", "hand"].includes(d.input) ? <textarea {...props} rows={2} maxLength={500} className={`${input} block w-full`} />
          : <input {...props} maxLength={500} className={`${input} w-full`} />}
      </div>
    </li>
  );
}
