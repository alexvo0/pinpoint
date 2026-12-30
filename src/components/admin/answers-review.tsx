"use client";

import Link from "next/link";
import { useId, useState } from "react";
import { CaretDown, CaretLeft, Check, Plus, X } from "@phosphor-icons/react";
import { settleAnswers } from "@/app/admin/actions";
import { useAct } from "@/components/admin/shell";
import { Card, Field, inputClass, primary, secondary } from "@/components/admin/ui";
import { ChoicePick } from "@/components/choice-pick";
import { CategoryTile } from "@/components/icon";
import { Sheet } from "@/components/profile/sheet";
import type { ChoiceScope, TypedAnswer } from "@/lib/admin-types";
import { category } from "@/lib/categories";
import { sameChoice, type Choice } from "@/lib/choices";
import { firstAnswer, many, peopleText, placeOf, scopeOf, sorted, tables, toSend, type Said } from "@/lib/typed-answers";

const keyOf = (a: TypedAnswer) => `${a.field} ${a.entity} ${a.key}`;
const COLS = "desk:grid-cols-[minmax(0,1fr)_minmax(0,1.4fr)_minmax(0,1fr)]";

/** What people typed when they logged, a table per detail, with the answer filled in where it is clear (Alex, 29 Dec 2026). */
export function AnswersReview({ answers }: { answers: TypedAnswer[] }) {
  const { act, pending } = useAct();
  const [mine, setMine] = useState<Record<string, Said>>({}), [open, setOpen] = useState<string | null>(null), [all, setAll] = useState<string[]>([]);
  if (!answers.length) return <Card className="px-4 py-14 text-center text-mut">No new answers.</Card>;
  const said = (a: TypedAnswer) => mine[keyOf(a)] ?? firstAnswer(a);
  const ready = answers.flatMap((a) => { const s = said(a); return s ? [toSend(a, s)] : []; }), at = answers.find((a) => keyOf(a) === open);
  const save = () => act(() => settleAnswers(ready), ready.length === 1 ? "Saved" : `${ready.length} saved`);
  return (
    <section>
      {tables(answers).map(({ key, rows, have }) => (
        <section key={key} className="mb-6">
          <h2 className="heading mb-1 flex items-center gap-2"><CategoryTile categoryKey={rows[0].type} size={28} />{many(rows[0].label)} <span className="text-base font-normal text-mut">{rows.length} new</span></h2>
          {have.length > 0 && (
            <p className="mb-1 flex items-center text-sm text-mut desk:mb-2">
              <span className={`min-w-0 flex-1 ${all.includes(key) ? "py-2" : "truncate desk:whitespace-normal"}`}>{!rows[0].wide && "Everywhere: "}{have.join(", ")}</span>
              {have.length > 3 && !all.includes(key) && <button type="button" onClick={() => setAll([...all, key])} className="min-h-11 shrink-0 pl-3 font-medium text-acc desk:hidden">All {have.length}</button>}
            </p>
          )}
          <ul className="overflow-hidden rounded-card border border-cl bg-card">
            {rows.map((a) => {
              const s = said(a), one = !s ? "Choose" : s.answer === "same" ? s.into.name : s.answer === "add" ? "Add" : "Decline";
              return (
                <li key={keyOf(a)} className={`flex min-h-[60px] items-center gap-3 border-b border-line px-4 py-2 last:border-b-0 desk:grid desk:min-h-14 desk:gap-0 desk:px-5 ${COLS}`}>
                  <span className="min-w-0 flex-1 leading-snug desk:contents">
                    <b className="block font-medium [overflow-wrap:anywhere] desk:pr-3">{a.answer}</b>
                    <span className="block text-sm text-mut desk:pr-3 desk:text-base"><Link href={`/admin/things/${a.entity}`} className="hover:underline">{placeOf(a)}</Link>, {peopleText(a.people)}</span>
                  </span>
                  <span className="min-w-0 shrink-0"><button type="button" aria-haspopup="dialog" aria-label={`${a.answer}: ${s?.answer === "same" ? "same as " : ""}${one}`} onClick={() => setOpen(keyOf(a))}
                    className={`tap-tall relative inline-flex min-h-9 max-w-[185px] items-center gap-1.5 rounded-full px-3 text-sm font-medium desk:max-w-full ${!s ? "border border-cl" : s.answer === "add" ? "bg-tint text-tk" : "bg-segb"}`}>
                    <span className="truncate">{s?.answer === "same" && <><span className="desk:hidden">= </span><span className="hidden desk:inline">Same as </span></>}{one}</span><CaretDown size={12} className="shrink-0" aria-hidden /></button></span>
                </li>
              );
            })}
          </ul>
        </section>
      ))}
      <div className="sticky bottom-0 z-10 -mx-4 flex items-center justify-between gap-4 border-t border-cl bg-bg px-4 py-3 desk:mx-0">
        <p className="text-sm text-mut">{answers.length - ready.length ? `${answers.length - ready.length} still open` : ""}</p>
        <button type="button" disabled={pending || !ready.length} onClick={save} className={`${primary} shrink-0`}>{pending ? "Saving" : `Save ${ready.length}`}</button>
      </div>
      {at && <Answer key={open} a={at} said={said(at)} onClose={() => setOpen(null)} onSay={(s) => setMine((m) => ({ ...m, [keyOf(at)]: s }))} />}
    </section>
  );
}

const Dot = ({ on }: { on: boolean }) => <span aria-hidden className={`grid size-[22px] shrink-0 place-items-center rounded-full border-2 ${on ? "border-acc after:size-2.5 after:rounded-full after:bg-acc" : "border-ring"}`} />;
function Radios<T>({ title, of, on, text, sub, pick }: { title: string; of: T[]; on: (x: T) => boolean; text: (x: T) => string; sub?: (x: T) => string | undefined; pick: (x: T) => void }) {
  const id = useId();
  if (!of.length) return null;
  return (
    <div className="mb-4">
      <h3 id={id} className="mb-2 pl-1 text-sm font-medium text-mut">{title}</h3>
      <ul role="radiogroup" aria-labelledby={id} className="overflow-hidden rounded-card border border-edge bg-card">
        {of.map((x, i) => (
          <li key={i} className="border-b border-line last:border-b-0"><button type="button" role="radio" aria-checked={on(x)} onClick={() => pick(x)} className={`flex min-h-[46px] w-full items-center gap-3 px-4 text-left focus-visible:-outline-offset-2 ${on(x) ? "bg-tint" : "hover:bg-bg"}`}>
            <Dot on={on(x)} /><span className="min-w-0 flex-1 py-2 leading-snug"><span className="font-medium">{text(x)}</span>{sub?.(x) && <span className="text-mut">, {sub(x)}</span>}</span></button></li>
        ))}
      </ul>
    </div>
  );
}

function Answer({ a, said, onSay, onClose }: { a: TypedAnswer; said: Said | null; onSay: (s: Said) => void; onClose: () => void }) {
  const { near, rest } = sorted(a), was = said?.answer === "add" ? said : null, where = a.field === "version" || a.field === "generation" ? "of" : "at";
  const [into, setInto] = useState<Choice | null>(said?.answer === "same" ? said.into : null), [adding, setAdding] = useState(!!was);
  const [name, setName] = useState(was?.name ?? a.answer), [city, setCity] = useState(was?.city ?? ""), [scope, setScope] = useState<ChoiceScope>(was?.scope ?? scopeOf(a));
  const on = (c: Choice) => !!into && sameChoice(c, into), row = { on, text: (c: Choice) => c.name, sub: (c: Choice) => c.city, pick: setInto };
  const elsewhere = into && ![...near, ...rest].some(on) ? into : null, full = `${secondary} min-h-12 flex-1`;
  return (
    <Sheet title={a.answer} sub={`${a.label} ${where} ${placeOf(a)}, ${peopleText(a.people)}`} onClose={onClose}
      foot={(end) => adding ? (
        <button type="button" disabled={!name.trim()} onClick={(e) => { onSay({ answer: "add", name: name.trim(), city: city.trim(), scope }); end(e); }} className={`${primary} min-h-12 flex-1`}><Check size={18} weight="bold" aria-hidden />Add</button>
      ) : (
        <div className="grid w-full gap-2">
          <button type="button" disabled={!into} onClick={(e) => { onSay({ answer: "same", into: into! }); end(e); }} className={`${primary} min-h-12`}>{into && <Check size={18} weight="bold" aria-hidden />}<span className="truncate">{into ? `Same as ${into.name}` : "Pick one"}</span></button>
          <div className="flex gap-2">
            <button type="button" onClick={() => setAdding(true)} className={full}><Plus size={17} aria-hidden />Add as new</button>
            <button type="button" onClick={(e) => { onSay({ answer: "decline" }); end(e); }} className={full}><X size={17} aria-hidden />Decline</button>
          </div>
        </div>
      )}>
      {adding ? (
        <div className="mb-4 grid gap-3">
          <button type="button" onClick={() => setAdding(false)} className="inline-flex min-h-11 items-center gap-1 justify-self-start font-medium text-mut"><CaretLeft size={16} aria-hidden />Back</button>
          <Field label="Name"><input value={name} maxLength={120} onChange={(e) => setName(e.target.value)} className={inputClass} /></Field>
          {a.field === "venue" && <Field label="City"><input value={city} maxLength={80} onChange={(e) => setCity(e.target.value)} className={inputClass} /></Field>}
          {a.field === "stand" && !a.wide && <Radios title="Where people can pick it" of={["thing", "all"] as ChoiceScope[]} on={(s) => s === scope} pick={setScope} text={(s) => (s === "thing" ? `At ${a.name}` : `At every ${category(a.type).label.toLowerCase()}`)} />}
        </div>
      ) : (
        <>
          <Radios title="Comes close" of={near} {...row} />
          <Radios title={near.length ? "Also there" : "There now"} of={rest} {...row} />
          {a.shared && <div className="mb-4"><ChoicePick label={near.length + rest.length ? "Another one" : "One we have"} field={a.field} entityId={a.entity} choices={[]} shared own={false} onlyOurs value={elsewhere} onChange={setInto} /></div>}
          {!near.length && !rest.length && !a.shared && <p className="mb-4 pl-1 text-mut">Nothing to pick there yet.</p>}
        </>
      )}
    </Sheet>
  );
}
