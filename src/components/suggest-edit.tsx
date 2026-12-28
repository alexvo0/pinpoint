"use client";

import Link from "next/link";
import { useEffect, useState, useTransition } from "react";
import { usePathname } from "next/navigation";
import { ArrowsMerge, CaretLeft, Check, Minus, PencilSimple, Plus, Question, SquaresFour, X } from "@phosphor-icons/react";
import { loadDetails, suggestEdit } from "@/app/suggest-actions";
import { Panel } from "@/components/panel";
import { PhotoGrid } from "@/components/admin/photo-pick";
import { CountryPick } from "@/components/country-pick";
import { SuggestDouble } from "@/components/suggest-double";
import type { Detail, ThingDetails } from "@/lib/suggest-details";

type Choice = { kind: string; field?: string; label: string; Icon?: typeof Plus; ask: string; more: string; detail?: Detail };
const HOW = "How do you know? A link helps";
/** What a thing always has below its details. */
const THING: Choice[] = [
  { kind: "double", label: "It is on here twice", Icon: ArrowsMerge, ask: "What is the other one called?", more: "Anything else?" },
  { kind: "other", label: "Something else", Icon: Question, ask: "What should change?", more: "Anything else?" },
];
const LIST: Choice[] = [
  { kind: "missing", label: "Something is missing", Icon: Plus, ask: "What is missing?", more: "Why does it belong? A link helps" },
  { kind: "not_here", label: "Something does not belong", Icon: Minus, ask: "Which one?", more: "Why not?" },
  { kind: "category", label: "The category", Icon: SquaresFour, ask: "Which category fits better?", more: "Why?" },
  { kind: "text", label: "The name or text", Icon: PencilSimple, ask: "What should it say?", more: "Anything else?" },
  { kind: "other", label: "Something else", Icon: Question, ask: "What should change?", more: "Anything else?" },
];
const REPORT: Choice = { kind: "report", label: "Report this list", ask: "What is wrong with it?", more: "Anything else?" };
const ASK: Partial<Record<Detail["input"], string>> = {
  alias: "What else is it called?", countries: "Which country is it in?", place: "Where is it? An address or coordinates",
  category: "Which category fits better?", photo: "What is wrong with it, or where is a better one?", list: "What should it say? Put commas in between",
  hand: "What should change?",
};
const choiceOf = (d: Detail): Choice => ({
  // The name and the place on the map are types of their own; any other detail is a fact with its key.
  ...(d.key === "name" || d.key === "place" ? { kind: d.key } : { kind: "fact", field: d.key }),
  label: d.label, ask: ASK[d.input] ?? "What should it say?", more: HOW, detail: d,
});
/** Boxes that start with what is there, because most edits are small. */
const startOf = (d?: Detail) => (d && ["text", "number", "line", "list"].includes(d.input) ? d.now : "");

/** "Suggest an edit" for a thing or a list, opened from the menu behind the three dots. `open` makes it read a thing's details, `report` goes straight to reporting a list. */
export function SuggestEdit({ ref, entityId, listId, signedIn, open = false, report = false, onClose }: {
  ref: React.RefObject<HTMLDialogElement | null>; entityId?: string; listId?: string; signedIn: boolean; open?: boolean; report?: boolean; onClose?: () => void;
}) {
  const path = usePathname();
  // A new sheet every time it closes, so it starts empty again.
  const [round, setRound] = useState(0);
  return (
    <Panel ref={ref} onClose={() => { setRound((n) => n + 1); onClose?.(); }} aria-labelledby="suggest-title">
      <Sheet key={round} entityId={entityId} listId={listId} signedIn={signedIn} open={open} report={report} path={path} close={() => ref.current?.close()} />
    </Panel>
  );
}

function Sheet({ entityId, listId, signedIn, open, report, path, close }: {
  entityId?: string; listId?: string; signedIn: boolean; open: boolean; report: boolean; path: string; close: () => void;
}) {
  const [thing, setThing] = useState<ThingDetails | null | "failed">(null);
  const [pick, setPick] = useState<Choice | null>(report ? REPORT : null);
  const [value, setValue] = useState("");
  const [codes, setCodes] = useState<string[]>([]);
  const [photo, setPhoto] = useState<string | null>(null);
  const [note, setNote] = useState("");
  const [sent, setSent] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const input = "min-h-11 w-full rounded-tabs border border-cl bg-card px-3 py-2.5 text-base";
  const icon = "inline-flex size-11 shrink-0 items-center justify-center rounded-tile text-mut";
  const body = "grid gap-2.5 px-5 pb-5 pt-2 desk:pt-4";

  const load = open && signedIn ? entityId : undefined;
  useEffect(() => {
    if (!load) return;
    let live = true;
    loadDetails(load).then((d) => { if (live) setThing(d ?? "failed"); }, () => { if (live) setThing("failed"); });
    return () => { live = false; };
  }, [load]);

  const all = thing && thing !== "failed" ? thing : null;
  const choose = (c: Choice) => { setPick(c); setValue(startOf(c.detail)); setCodes(all?.codes ?? []); setError(null); };
  const detail = pick?.detail;
  const names = (all?.countries ?? []).filter((c) => codes.includes(c.key)).map((c) => c.name);
  const answer = detail?.input === "countries" ? names.join("\n") : value.trim();
  const same = detail?.input === "countries" ? [...codes].sort().join() === [...(all?.codes ?? [])].sort().join() : !!detail && answer === detail.now;

  if (sent) {
    return (
      <div className={`${body} justify-items-center text-center`} role="status">
        <span className="inline-flex size-12 items-center justify-center rounded-full bg-tint text-tk"><Check size={24} weight="bold" aria-hidden /></span>
        <h2 id="suggest-title" className="font-display text-2xl font-semibold tracking-[-0.03em]">Thank you</h2>
        <p className="text-mut">See what happens with it under <Link href="/suggestions" className="underline">your suggestions</Link>.</p>
        <button type="button" onClick={close} className="min-h-11 rounded-tabs bg-segb px-6 font-medium">Close</button>
      </div>
    );
  }
  return (
    <div className={body}>
      <div className="flex items-center gap-1">
        {pick && !report && <button type="button" aria-label="Back" onClick={() => { setPick(null); setError(null); }} className={`${icon} -ml-3`}><CaretLeft size={20} /></button>}
        <h2 id="suggest-title" className="flex-1 font-display text-2xl font-semibold tracking-[-0.03em]">{pick?.label ?? "What should change?"}</h2>
        <button type="button" aria-label="Close" onClick={close} className={`${icon} -mr-3`}><X size={20} /></button>
      </div>
      {!signedIn ? (
        <>
          <p className="text-mut">Sign in to {report ? "report this list" : "suggest an edit"}, so you can see what happens with it.</p>
          <Link href={`/login?next=${encodeURIComponent(path)}`} className="btn inline-flex items-center justify-center">Sign in</Link>
        </>
      ) : !pick ? (
        <>
          {entityId && !thing && <div className="h-72 animate-pulse rounded-tabs bg-card/60" role="status" aria-label="Loading" />}
          {thing === "failed" && <p role="alert" className="text-mut">The details did not load. Close this and try again, or pick one below.</p>}
          {all && (
            <ul className="overflow-hidden rounded-tabs bg-card">
              {all.details.map((d) => (
                <li key={d.key} className="border-b border-line last:border-b-0">
                  <button type="button" onClick={() => choose(choiceOf(d))} className="flex min-h-[52px] w-full items-center justify-between gap-4 px-4 py-2 text-left">
                    <span className="shrink-0 font-medium">{d.label}</span>
                    <span className="line-clamp-2 min-w-0 break-words text-right text-sm text-mut">{d.now || "Not filled in yet"}</span>
                  </button>
                </li>
              ))}
            </ul>
          )}
          {(listId ? LIST : thing ? THING : []).map((c) => (
            <button key={c.kind} type="button" onClick={() => choose(c)} className="flex min-h-[52px] items-center gap-3 rounded-tabs bg-card px-4 text-left font-medium">
              {c.Icon && <c.Icon size={20} aria-hidden />}{c.label}
            </button>
          ))}
        </>
      ) : pick.kind === "double" && entityId ? (
        <SuggestDouble entityId={entityId} type={all?.type ?? null} onSent={() => setSent(true)} />
      ) : (
        <form className="grid gap-4" onSubmit={(e) => {
          e.preventDefault();
          start(async () => {
            const r = await suggestEdit({ kind: pick.kind, field: pick.field, entityId, listId, value: answer, note }).catch(() => ({ ok: false, error: "No connection. Try again." }));
            if (r.ok) setSent(true); else setError(r.error ?? "That did not work.");
          });
        }}>
          {detail?.input === "photo" && all && <div><span className="mb-1.5 block text-sm font-medium text-mut">Tap a better one</span><PhotoGrid q={all.details[0].now} qid={null} most={6} on={photo ?? undefined} pick={(p) => { setPhoto(p.id); setValue(p.page); }} /></div>}
          {detail && !startOf(detail) && detail.input !== "photo" && detail.input !== "countries" && <p className="break-words text-mut">{detail.now ? `Now: ${detail.now}` : "Not filled in yet."}</p>}
          {detail?.input === "countries" ? (
            <CountryPick label={pick.ask} countries={all?.countries ?? []} value={codes} onChange={setCodes} />
          ) : photo ? null : (
            <label className="block"><span className="mb-1.5 block text-sm font-medium text-mut">{detail?.input === "photo" ? "Or say what is wrong with it" : pick.ask}</span>
              {detail?.input === "category" ? (
                <select autoFocus required value={value} onChange={(e) => setValue(e.target.value)} className={input}>
                  <option value="" disabled>Pick a category</option>
                  {all?.categories.filter((c) => c.name !== detail.now).map((c) => <option key={c.key} value={c.name}>{c.name}</option>)}
                </select>
              ) : detail && ["text", "number", "alias"].includes(detail.input) ? (
                <input autoFocus required maxLength={500} inputMode={detail.input === "number" ? "decimal" : "text"} value={value} onChange={(e) => setValue(e.target.value)} className={input} />
              ) : (
                <textarea autoFocus={detail?.input !== "photo"} required rows={2} maxLength={500} value={value} onChange={(e) => setValue(e.target.value)} className={input} />
              )}</label>
          )}
          <label className="block"><span className="mb-1.5 block text-sm font-medium text-mut">{pick.more}</span>
            <textarea rows={2} maxLength={1000} value={note} onChange={(e) => setNote(e.target.value)} className={input} /></label>
          {error && <p role="alert" className="text-sm text-[var(--motor-deep)]">{error}</p>}
          <button type="submit" disabled={pending || !answer || same} className="btn disabled:opacity-50">{pending ? "Sending" : "Send"}</button>
        </form>
      )}
    </div>
  );
}
