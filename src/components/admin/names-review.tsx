"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { CaretDown, CaretLeft, CaretRight } from "@phosphor-icons/react";
import { lookNamesUp, settleNames } from "@/app/admin/actions";
import { ThingPicker } from "@/components/admin/pick";
import { useAct } from "@/components/admin/shell";
import { inputClass, primary } from "@/components/admin/ui";
import { CategoryTile } from "@/components/icon";
import { Sheet } from "@/components/profile/sheet";
import type { NameList, NewName } from "@/lib/admin-types";
import { category } from "@/lib/categories";
import { plain } from "@/lib/list-words";
import { firstAnswer, toSend, type Said } from "@/lib/name-answers";

const keyOf = (n: NewName) => `${n.list_id} ${n.type} ${plain(n.name)}`;
/** "Musical, 2015", "The Band's Visit, 2016", "We have Moulin Rouge!" */
function foundText(n: NewName, said: Said | null, looking: boolean): string {
  if (said?.answer === "have" && said.into) return `We have ${said.into.name}`;
  const f = n.found;
  if (f) return [f.name && plain(f.name) !== plain(n.name) || (f.name && /['\u2019]/.test(f.name) && f.name !== n.name) ? f.name : category(f.type).label, f.year].filter(Boolean).join(", ");
  return n.looked ? "Not found" : looking ? "Looking it up" : "Not looked up yet";
}
const verdict = (s: Said | null, list: string) => (!s ? "Choose" : s.answer === "add" ? `Add to ${list}` : s.answer === "have" ? "Same as ours" : s.answer === "move" ? `Put on ${s.into?.name}` : "Leave it");
const COLS = "desk:grid-cols-[minmax(0,1.3fr)_minmax(0,1.3fr)_minmax(0,.6fr)_minmax(0,1fr)]";

/** Names from files that we don't have, per list, with the answer filled in where we know it (Alex, 29 Dec 2026). */
export function NamesReview({ start, lists }: { start: NewName[]; lists: NameList[] }) {
  const { act, pending } = useAct();
  // What was looked up since the page came; a new page brings its own.
  const [fresh, setFresh] = useState<{ of: NewName[]; names: NewName[] } | null>(null), names = fresh?.of === start ? fresh.names : start;
  const [looking, setLooking] = useState(true), [mine, setMine] = useState<Record<string, Said>>({}), [open, setOpen] = useState<string | null>(null);
  useEffect(() => {
    if (!start.some((n) => !n.looked)) return;
    let live = true;
    void (async () => {
      setLooking(true);
      for (let more = true; more && live;) {
        const r = await lookNamesUp().catch(() => null);
        if (!live || !r) break;
        setFresh({ of: start, names: r.names }); more = r.more;
      }
      if (live) setLooking(false);
    })();
    return () => { live = false; };
  }, [start]);
  const rows = names.map((n) => ({ n, said: mine[keyOf(n)] ?? firstAnswer(n, lists) })), ready = rows.filter((r) => r.said);
  const save = () => act(() => settleNames(ready.map((r) => toSend(r.n, r.said!))), ready.length === 1 ? "Saved" : `${ready.length} saved`);
  const groups = [...new Set(rows.map((r) => r.n.list_id))], at = rows.find((r) => keyOf(r.n) === open);
  return (
    <section className="mb-8">
      {groups.map((id) => {
        const of = rows.filter((r) => r.n.list_id === id), { list, type } = of[0].n;
        return (
          <section key={id} className="mb-6">
            <h2 className="heading mb-2 flex items-center gap-2"><CategoryTile categoryKey={type} size={28} />{list} <span className="text-base font-normal text-mut">{of.length} new</span></h2>
            <div className="overflow-hidden rounded-card border border-cl bg-card">
              <div aria-hidden className={`hidden border-b border-line px-5 py-3 text-sm text-mut desk:grid ${COLS}`}><span>In the file</span><span>What we found</span><span>Added by</span><span>Answer</span></div>
              <ul>
                {of.map(({ n, said }) => (
                  <li key={keyOf(n)} className={`flex min-h-16 items-center gap-3 border-b border-line px-4 py-2 last:border-b-0 desk:grid desk:min-h-14 desk:gap-0 desk:px-5 ${COLS}`}>
                    <span className="min-w-0 flex-1 leading-snug desk:pr-3"><Link href={`/admin/things/${n.things[0]}`} className="block font-medium hover:underline [overflow-wrap:anywhere]">{n.name}</Link>
                      <span className="block text-sm text-mut desk:hidden">{foundText(n, said, looking)} &middot; {n.people === 1 ? "1 person" : `${n.people} people`}</span></span>
                    <span className={`hidden pr-3 desk:block ${n.found || said?.into ? "" : "text-mut"}`}>{foundText(n, said, looking)}</span>
                    <span className="hidden text-mut desk:block">{n.people === 1 ? "1 person" : `${n.people} people`}</span>
                    <span className="shrink-0"><button type="button" aria-haspopup="dialog" aria-label={`${n.name}: ${verdict(said, list)}`} onClick={() => setOpen(keyOf(n))}
                      className={`tap-tall relative inline-flex min-h-9 max-w-[170px] items-center gap-1.5 rounded-full px-3 text-sm font-medium desk:max-w-full ${!said ? "border border-cl" : said.answer === "add" ? "bg-tint text-tk" : "bg-segb"}`}>
                      <span className="truncate">{said?.answer === "add" ? <><span className="desk:hidden">Add</span><span className="hidden desk:inline">{verdict(said, list)}</span></> : verdict(said, list)}</span><CaretDown size={12} className="shrink-0" aria-hidden /></button></span>
                  </li>
                ))}
              </ul>
            </div>
          </section>
        );
      })}
      <div className="sticky bottom-0 z-10 -mx-4 flex items-center justify-between gap-4 border-t border-cl bg-bg px-4 py-3 desk:mx-0">
        <p className="text-sm text-mut">{rows.length - ready.length ? `${rows.length - ready.length} still open` : ""}</p>
        <button type="button" disabled={pending || !ready.length} onClick={save} className={`${primary} shrink-0`}>{pending ? "Saving" : `Save ${ready.length}`}</button>
      </div>
      {at && <Answer key={open} n={at.n} said={at.said} lists={lists} onClose={() => setOpen(null)} onSay={(s) => setMine((m) => ({ ...m, [keyOf(at.n)]: s }))} />}
    </section>
  );
}

function Answer({ n, said, lists, onSay, onClose }: { n: NewName; said: Said | null; lists: NameList[]; onSay: (s: Said) => void; onClose: () => void }) {
  const [now, setNow] = useState<Said | null>(said), [step, setStep] = useState<"have" | "move" | null>(null), others = lists.filter((l) => l.id !== n.list_id);
  const line = (key: Said["answer"], title: string, sub: string | null, tap: () => void, more = false) => (
    <li className="border-b border-line last:border-b-0"><button type="button" role="radio" aria-checked={now?.answer === key} onClick={tap} className="flex min-h-[60px] w-full items-center gap-3 px-4 text-left hover:bg-bg focus-visible:-outline-offset-2">
      <span aria-hidden className={`grid size-[22px] shrink-0 place-items-center rounded-full border-2 ${now?.answer === key ? "border-acc after:size-2.5 after:rounded-full after:bg-acc" : "border-ring"}`} />
      <span className="min-w-0 flex-1 py-2 leading-snug"><b className="block font-medium">{title}</b>{sub && <span className="block text-sm text-mut">{sub}</span>}</span>
      {more && <CaretRight size={16} className="shrink-0 text-mut" aria-hidden />}</button></li>
  );
  const pick = (s: Said) => { setNow(s); setStep(null); };
  return (
    <Sheet title={n.name} sub={n.found ? `On Wikidata: ${[category(n.found.type).label.toLowerCase(), n.found.year].filter(Boolean).join(", ")}` : undefined} onClose={onClose}
      foot={step ? null : (end) => <button type="button" disabled={!now} onClick={(e) => { onSay(now!); end(e); }} className="btn min-h-12 flex-1 px-5 disabled:opacity-50">Done</button>}>
      {step && <button type="button" onClick={() => setStep(null)} className="mb-2 inline-flex min-h-11 items-center gap-1 font-medium text-mut"><CaretLeft size={16} aria-hidden />Back</button>}
      {!step ? (
        <ul role="radiogroup" aria-label={`What to do with ${n.name}`} className="mb-2 overflow-hidden rounded-card border border-edge bg-card">
          {line("add", `Add to ${n.list}`, null, () => pick({ answer: "add" }))}
          {line("have", "Same as one we have", now?.answer === "have" ? now.into?.name ?? null : null, () => setStep("have"), true)}
          {others.length > 0 && line("move", "Put on another list", now?.answer === "move" ? now.into?.name ?? null : null, () => setStep("move"), true)}
          {line("leave", "Leave it with them", "They keep it, nobody else sees it", () => pick({ answer: "leave" }))}
        </ul>
      ) : step === "move" ? (
        <label className="mb-3 block"><span className="mb-1.5 block text-sm font-medium text-mut">Which list</span>
          <select value={now?.answer === "move" ? now.into?.id : ""} onChange={(e) => { const l = others.find((x) => x.id === e.target.value); if (l) pick({ answer: "move", into: l }); }} className={inputClass}>
            <option value="" disabled>Choose a list</option>{others.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}
          </select></label>
      ) : (
        <div className="mb-3 grid gap-3">
          {n.same.length > 0 && <ul className="overflow-hidden rounded-card border border-edge bg-card">{n.same.map((s) => <li key={s.id} className="border-b border-line last:border-b-0"><button type="button" onClick={() => pick({ answer: "have", into: s })} className="flex min-h-14 w-full items-center gap-3 px-4 text-left hover:bg-bg"><CategoryTile categoryKey={s.type} size={32} /><span className="min-w-0 flex-1 py-2 font-medium [overflow-wrap:anywhere]">{s.name}</span></button></li>)}</ul>}
          <ThingPicker label="Search" type={null} onPick={(r) => pick({ answer: "have", into: r })} />
        </div>
      )}
    </Sheet>
  );
}
