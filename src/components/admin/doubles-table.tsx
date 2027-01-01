"use client";

import Link from "next/link";
import { useState } from "react";
import { CaretDown, ChatCircleDots, Check, MagnifyingGlass, Prohibit, Trash } from "@phosphor-icons/react";
import { doubleThing, settleDoubles } from "@/app/admin/actions";
import type { Result, Settled } from "@/lib/admin-types";
import { plural } from "@/lib/categories";
import { CAN_CLOSE } from "@/lib/facts";
import { caseOf, metresApart, type Answer, type DoubleCase, type DoubleThing, type Know } from "@/lib/doubles";
import { advised } from "@/lib/doubles-advice";
import { distance } from "@/lib/spot";
import { CategoryTile } from "@/components/icon";
import { CaseMap, Pin } from "@/components/admin/case-map";
import { ThingPicker } from "@/components/admin/pick";
import { useAct } from "@/components/admin/shell";
import { When } from "@/components/admin/when";
import { Card, Choose, Field, inputClass, Pill, primary, secondary } from "@/components/admin/ui";

type Filter = "all" | "reported" | "merge" | "keep" | "remove" | "open";
/** Merge or keep, or one of them goes because it isn't there or doesn't belong here. */
type Choice = Answer | "remove";
type Gone = "closed" | "removed";
/** What somebody changed on a row; everything else is what we filled in. */
type Mine = { answer?: Choice | null; gone?: Record<string, Gone>; stays?: string; off?: string[]; on?: string[]; reply?: string; other?: DoubleThing };
/** A row as it stands now. `into` and `from` are only there when at least two are ticked. */
type Row = { c: DoubleCase; answer: Choice | null; gone: Record<string, Gone>; /** Answered, and nothing left to pick. */ ready: boolean; stays: string; ticked: Set<string>; reply: string; other?: DoubleThing };

function rowOf(base: DoubleCase, mine: Mine | undefined): Row {
  const c = mine?.other ? caseOf(base.key, [...base.things, mine.other], base.pairs, base.reports) : base;
  const gone = mine?.gone ?? {}, left = c.things.filter((t) => gone[t.id] !== "removed"), some = left.length < c.things.length;
  const ticked = new Set([c.things[0].id, ...c.same].filter((id) => !mine?.off?.includes(id)).concat(mine?.on ?? []).filter((id) => gone[id] !== "removed"));
  const stays = mine?.stays && ticked.has(mine.stays) ? mine.stays : (left.find((t) => ticked.has(t.id)) ?? left[0] ?? c.things[0]).id;
  const chosen = some && left.length < 2 ? "remove" : mine?.answer !== undefined ? mine.answer : c.things.length > 1 ? c.answer : null;
  const answer = chosen === "merge" && ticked.size < 2 ? null : chosen;
  return { c, answer, gone, ready: answer !== null && (answer !== "remove" || some), stays, ticked, reply: mine?.reply ?? "", other: mine?.other };
}
const which = (gone: Record<string, Gone>, what: Gone) => Object.keys(gone).filter((id) => gone[id] === what);
const settled = ({ c, answer, gone, stays, ticked, reply, other }: Row): Settled => ({
  remove: which(gone, "removed"), closed: which(gone, "closed").filter((id) => answer !== "merge" || !ticked.has(id) || id === stays),
  into: answer === "merge" ? stays : null, from: answer === "merge" ? [...ticked].filter((id) => id !== stays) : [],
  pairs: c.pairs.map((p) => p.id), reports: c.reports.map((r) => r.id), ...(other ? { other: other.id } : {}), reply,
});

/** A few at a time, because the database gives one question only some seconds. Undo takes all of them back. */
async function inPortions(cases: Settled[]): Promise<Result> {
  const edits: string[] = [];
  let note: string | undefined;
  for (let i = 0; i < cases.length; i += 10) {
    const r = await settleDoubles(cases.slice(i, i + 10)).catch((): Result => ({ ok: false, error: "No connection. Try again." }));
    if (r.ok) { edits.push(...(r.edits ?? [])); note ??= r.note; continue; }
    if (!edits.length) return r;
    note = `The rest is not saved: ${r.error}`;
    break;
  }
  return { ok: true, edit: null, edits, note };
}

/** "Akiba Kart Shibuya / Shinjuku": two names, without saying twice what they share. */
function title(things: DoubleThing[]): string {
  const [a, b] = things;
  if (things.length !== 2 || a.name.toLowerCase() === b.name.toLowerCase()) return a.name;
  const x = a.name.split(" "), y = b.name.split(" ");
  let n = 0;
  while (n < x.length && n < y.length && x[n].toLowerCase() === y[n].toLowerCase()) n++;
  return `${a.name} / ${y.slice(n).join(" ").replace(/^[^\p{L}\p{N}(]+/u, "") || b.name}`;
}
function towns(things: DoubleThing[]): string {
  const seen = new Map<string, string>();
  // Sources shout now and then: the same town in normal letters wins.
  for (const { city } of things) if (city && (!seen.has(city.toLowerCase()) || city !== city.toUpperCase())) seen.set(city.toLowerCase(), city);
  return [...(things.length > 2 ? [`${things.length} times`] : []), [...seen.values()].join(" / ")].filter(Boolean).join(", ");
}
function apartText(apart: [number, number] | null): string {
  if (!apart) return "";
  const [a, b] = apart.map(distance);
  if (a === b) return a;
  const [n, unit] = a.split(" ");
  return `${unit === b.split(" ")[1] ? n : a} to ${b}`;
}
const KNOW: Record<Know, { text: string; same: boolean }> = {
  name: { text: "Name", same: true }, address: { text: "Address", same: true }, street: { text: "Street", same: true }, website: { text: "Website", same: true },
  other_name: { text: "Other name", same: false }, one_closed: { text: "One is closed", same: false },
};
const day = (at: string) => new Date(at).toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: "UTC" });

export function DoublesTable({ cases }: { cases: DoubleCase[] }) {
  const { act, pending } = useAct();
  const [mine, setMine] = useState<Record<string, Mine>>({});
  const [filter, setFilter] = useState<Filter>("all");
  const [open, setOpen] = useState<string | null>(null);
  // A row you answer stays where it is until you pick another filter.
  const [held, setHeld] = useState<string[]>([]);
  const change = (key: string, to: Mine) => { setMine((m) => ({ ...m, [key]: { ...m[key], ...to } })); setHeld((h) => (h.includes(key) ? h : [...h, key])); };

  const rows = cases.map((c) => rowOf(c, { ...advised(c), ...mine[c.key] }));
  const fits = (r: Row, f: Filter) => f === "all" || (f === "reported" ? r.c.reports.length > 0 : f === "open" ? !r.ready : r.answer === f);
  const n = (f: Filter) => rows.filter((r) => fits(r, f)).length;
  const shown = rows.filter((r) => fits(r, filter) || held.includes(r.c.key));
  const reported = shown.filter((r) => r.c.reports.length), found = shown.filter((r) => !r.c.reports.length);
  const types = [...new Set(found.map((r) => r.c.type))];
  const ready = rows.filter((r) => r.ready);
  const save = () => act(() => inPortions(ready.map(settled)), ready.length === 1 ? "Saved" : `${ready.length} saved`, { then: () => { setHeld([]); setOpen(null); } });

  if (!cases.length) return <Card className="px-4 py-14 text-center text-mut">Nothing is on here twice, as far as we know. New ones come from imports and from what people report.</Card>;
  const draw = (r: Row) => (
    <CaseRow key={r.c.key} r={r} open={open === r.c.key} show={() => setOpen(r.c.key)} toggle={() => setOpen(open === r.c.key ? null : r.c.key)} change={(to) => change(r.c.key, to)} />
  );
  return (
    <>
      <div className="mb-3">
        <Choose label="Which ones" on={filter} pick={(k) => { setFilter(k); setHeld([]); setOpen(null); }}
          items={([["all", "All"], ["reported", "Reported"], ["merge", "Merge"], ["keep", "Keep both"], ...(n("remove") ? [["remove", "Remove"]] : []), ["open", "Open"]] as [Filter, string][]).map(([key, label]) => ({ key, label, n: n(key) }))} />
      </div>
      <div className="desk:rounded-card desk:border desk:border-cl desk:bg-card">
        <div aria-hidden className={`${COLS} hidden border-b border-line px-4 py-3 text-sm font-medium text-mut desk:grid`}><span>Thing</span><span>Apart</span><span>What we know</span><span>What to do</span></div>
        {!shown.length && <p className="rounded-card border border-cl bg-card px-4 py-14 text-center text-mut desk:rounded-none desk:border-0">None of these.</p>}
        <ul className="grid gap-2.5 desk:gap-0">{reported.map(draw)}</ul>
        {types.map((t) => {
          const of = found.filter((r) => r.c.type === t);
          return (
            <section key={t}>
              <h2 className="px-1 pb-2 pt-5 text-sm font-semibold desk:border-b desk:border-line desk:bg-bg desk:px-4 desk:py-3">Found by us, in {plural(t, 2)} <span className="ml-1 font-normal tabular-nums text-mut">{of.length}</span></h2>
              <ul className="grid gap-2.5 desk:gap-0">{of.map(draw)}</ul>
            </section>
          );
        })}
        <div className="sticky bottom-0 z-10 -mx-4 mt-4 flex items-center justify-between gap-4 border-t border-cl bg-bg px-4 py-3 desk:mx-0 desk:mt-0 desk:rounded-b-card desk:bg-card">
          <p className="text-sm desk:text-base"><b className="font-semibold">{ready.length} filled in</b><span className="text-mut">, {rows.length - ready.length} still open.<span className="hidden desk:inline"> Nothing changes until you save.</span></span></p>
          <button type="button" disabled={pending || !ready.length} onClick={save} className={`${primary} shrink-0`}>{pending ? "Saving" : `Save ${ready.length}`}</button>
        </div>
      </div>
    </>
  );
}
const COLS = "desk:grid-cols-[minmax(0,1.25fr)_112px_minmax(0,1fr)_304px] desk:items-center desk:gap-4";

function CaseRow({ r, open, show, toggle, change }: { r: Row; open: boolean; show: () => void; toggle: () => void; change: (to: Mine) => void }) {
  const { c } = r, alone = c.things.length < 2, name = title(c.things), sub = towns(c.things), apart = apartText(c.apart);
  const panel = `double-${c.key}`, off = which(r.gone, "removed").length, shut = which(r.gone, "closed").length;
  const answer = (to: Choice | null) => {
    // Another answer takes back what was to go, unless at least two are left to merge or keep.
    const back = to !== "remove" && c.things.length - off < 2;
    change({ answer: to, ...(back ? { gone: Object.fromEntries(Object.entries(r.gone).filter(([, g]) => g !== "removed")) } : {}) });
    if (to === "remove" && !off) show();
  };
  return (
    <li className="rounded-card border border-cl bg-card desk:rounded-none desk:border-0 desk:border-b desk:border-line desk:last:border-b-0">
      <div className={`grid gap-2.5 p-3.5 desk:px-4 desk:py-2.5 ${COLS}`}>
        <button type="button" aria-expanded={open} aria-controls={panel} onClick={toggle} className="flex min-h-11 min-w-0 items-center gap-3 text-left">
          <span className="hidden desk:block"><CategoryTile categoryKey={c.type} /></span>
          <span className="min-w-0 flex-1"><span className="line-clamp-2 break-words font-medium desk:line-clamp-1">{name}</span>
            <span className="block text-sm text-mut desk:truncate">{sub}{apart && <span className="desk:hidden">{sub && ", "}{apart}</span>}</span></span>
          <CaretDown size={18} aria-hidden className={`shrink-0 text-mut transition-transform ${open ? "rotate-180" : ""}`} />
        </button>
        <span className="hidden tabular-nums desk:block">{apart}</span>
        <span className="flex flex-wrap gap-1.5">
          {c.reports.length > 0 && <Pill tone="violet"><ChatCircleDots size={15} aria-hidden className="-mt-0.5 mr-1 inline" />{c.reports.length === 1 ? "1 report" : `${c.reports.length} reports`}</Pill>}
          {c.kept && <Pill tone="amber">You kept both, {day(c.kept)}</Pill>}
          {alone ? <Pill tone="grey">Other one not found</Pill> : c.know.map((k) => (
            <Pill key={k} tone={KNOW[k].same ? "green" : "grey"}>{KNOW[k].same && <><Check size={13} weight="bold" aria-hidden className="-mt-0.5 mr-1 inline" /><span className="sr-only">Same </span></>}{KNOW[k].text}</Pill>
          ))}
          {off > 0 && <Pill tone="amber">{off} to remove</Pill>}
          {shut > 0 && <Pill tone="amber">{shut} to mark as closed</Pill>}
        </span>
        {alone && r.answer === "remove" ? <Pill tone="grey">It goes</Pill> : alone && r.answer === null ? (
          !open && <button type="button" onClick={toggle} className={`${secondary} desk:justify-self-start`}><MagnifyingGlass size={17} aria-hidden />Find the other</button>
        ) : alone ? <Pill tone="grey">There is no other one</Pill> : <Switch label={name} value={r.answer} set={answer} />}
      </div>
      {open && <Details id={panel} r={r} change={change} />}
    </li>
  );
}

/** Tapping the one that is on takes the answer off again. */
function Switch({ label, value, set }: { label: string; value: Choice | null; set: (to: Choice | null) => void }) {
  return (
    <div role="group" aria-label={`What to do with ${label}`} className="grid grid-cols-[1fr_1.2fr_1.35fr] rounded-tabs border border-cl bg-bg p-1 desk:bg-segb">
      {([["merge", "Merge"], ["keep", "Keep both"], ["remove", "Remove one"]] as const).map(([key, text]) => (
        <button key={key} type="button" aria-pressed={value === key} onClick={() => set(value === key ? null : key)}
          className={`min-h-11 rounded-[10px] px-1 text-[15px] desk:min-h-9 ${value === key ? "bg-sel font-semibold text-ink shadow-sm" : "font-medium text-mut hover:text-ink"}`}>{text}</button>
      ))}
    </div>
  );
}

/** A small button that stays on until it is tapped again. */
function Mark({ on, text, name, Icon, set }: { on: boolean; text: string; name: string; Icon: typeof Trash; set: () => void }) {
  return (
    <button type="button" aria-pressed={on} aria-label={`${text}: ${name}`} onClick={set} className={`inline-flex min-h-11 items-center gap-1.5 rounded-xl border px-3 text-sm font-medium desk:min-h-9 ${on ? "border-transparent bg-[var(--cycling-tint)] text-[var(--cycling-deep)]" : "border-cl bg-card text-ink"}`}>
      <Icon size={16} aria-hidden />{text}</button>
  );
}

function Details({ id, r, change }: { id: string; r: Row; change: (to: Mine) => void }) {
  const { c } = r, alone = c.things.length < 2, stay = c.things.find((t) => t.id === r.stays)!;
  const [missing, setMissing] = useState(false);
  // What to tick and which one stays only matters for a merge.
  const merging = !alone && r.answer !== "keep" && r.answer !== "remove";
  const tick = (t: string, on: boolean) => {
    const now = new Set(r.ticked);
    if (on) now.add(t); else now.delete(t);
    change({ on: [...now], off: c.things.map((x) => x.id).filter((x) => !now.has(x)), ...(now.size > 1 ? {} : { answer: null }) });
  };
  const mark = (t: string, to: Gone) => {
    const { [t]: was, ...rest } = r.gone, gone = was === to ? rest : { ...rest, [t]: to };
    // One that closed and the other are two things, unless you said something else.
    change({ gone, ...(to === "closed" && was !== to && !(r.answer === "merge" && (t === stay.id || !r.ticked.has(t))) && !alone ? { answer: "keep" as const }
      : was === "removed" && r.answer === "remove" ? { answer: null } : {}) });
  };
  const people = new Set(c.reports.map((x) => x.who)).size;
  const pick = async (other: string) => {
    const t = await doubleThing(other).catch(() => null);
    setMissing(!t);
    if (t) change({ other: t, answer: null });
  };
  return (
    <div id={id} className="grid items-start gap-4 border-t border-line p-3.5 desk:grid-cols-2 desk:gap-6 desk:bg-bg desk:p-4">
      <CaseMap things={c.things} className="order-2 h-[210px] desk:order-1 desk:h-[300px]" />
      <div className="contents desk:order-2 desk:grid desk:gap-3">
        {c.reports.length > 0 && (
          <ul className="order-1 grid gap-2.5 rounded-tabs bg-tint px-3.5 py-3">
            {c.reports.map((x) => (
              <li key={x.id}>
                {alone && <p className="break-words">The other one: {x.value}</p>}
                {x.note && <p className="whitespace-pre-line break-words">&ldquo;{x.note}&rdquo;</p>}
                <p className="text-sm text-mut">{x.who ?? "Someone"}, <When at={x.at} /></p>
              </li>
            ))}
          </ul>
        )}
        {r.answer === "remove" && !r.ready && <p role="status" className="order-2 font-medium desk:order-none">Which one goes? Tap Remove below it.</p>}
        <ul className="order-3">
          {c.things.map((t, i) => {
            const gone = r.gone[t.id], out = gone === "removed", on = r.ticked.has(t.id), stays = !alone && on && t.id === stay.id, m = metresApart(stay, t);
            return (
              <li key={t.id} className="flex items-start gap-3 border-b border-line py-2.5 last:border-b-0">
                {merging && <label className="-m-3 p-3"><span className="sr-only">{t.name}, number {i + 1}, is the same one</span>
                  <input type="checkbox" checked={on} disabled={out} onChange={(e) => tick(t.id, e.target.checked)} className="box" /></label>}
                <Pin n={i + 1} off={out || (merging && !on)} />
                <span className="min-w-0 flex-1">
                  <Link href={`/admin/things/${t.id}`} target="_blank" className={`break-words font-medium hover:underline ${out ? "text-mut line-through" : ""}`}>{t.name}</Link>
                  <span className="block break-words text-sm text-mut">{[t.city, t.address].filter(Boolean).join(", ") || "No address"}{t.logs > 0 && `. Logged by ${t.logs === 1 ? "1 person" : `${t.logs} people`}`}</span>
                  <span className="flex flex-wrap items-center gap-x-2 text-sm text-mut">
                    {t.closed && <Pill tone="amber">Closed</Pill>}
                    {t.website && /^https?:\/\//i.test(t.website) && <a href={t.website} target="_blank" rel="noopener noreferrer nofollow" className="min-w-0 truncate underline">{t.website.replace(/^https?:\/\/(www\.)?/i, "").replace(/\/$/, "")}</a>}
                  </span>
                  <span className="mt-2 flex flex-wrap gap-2">
                    {CAN_CLOSE.includes(t.type) && !t.closed && <Mark on={gone === "closed"} text={gone === "closed" ? "Will say closed" : "Closed"} name={t.name} Icon={Prohibit} set={() => mark(t.id, "closed")} />}
                    <Mark on={out} text={out ? "Will be removed" : "Remove"} name={t.name} Icon={Trash} set={() => mark(t.id, "removed")} />
                  </span>
                  {out && t.logs > 0 && <span className="mt-1.5 block text-sm">It stays in the diary of who logged it, but goes off our lists.</span>}
                </span>
                {merging && !out && (
                  <span className="shrink-0 text-right text-sm">
                    {stays ? <span className="font-semibold text-tk">Stays</span> : m !== null && <span className="tabular-nums text-mut">{distance(m)}</span>}
                    {!stays && on && <button type="button" onClick={() => change({ stays: t.id })} className="-mb-2 -mr-2 block min-h-9 px-2 font-medium underline">Keep this one</button>}
                  </span>
                )}
              </li>
            );
          })}
        </ul>
        {alone && (
          <div className="order-4 grid gap-2.5">
            <ThingPicker label="Find the other one" type={c.type} not={c.things[0].id} start={c.reports[0]?.value} onPick={(x) => void pick(x.id)} />
            {missing && <p role="alert" className="text-sm text-[var(--motor-deep)]">That one did not load. Try again.</p>}
            <label className="flex min-h-11 items-center gap-3"><input type="checkbox" checked={r.answer === "keep"} onChange={(e) => change({ answer: e.target.checked ? "keep" : null })} className="box" />There is no other one</label>
          </div>
        )}
        {!alone && c.things.length > 2 && r.answer === "merge" && r.ticked.size < c.things.length && <p className="order-4 text-sm text-mut">What is not ticked stays a thing of its own.</p>}
        {merging && r.ticked.size < 2 && <p role="status" className="order-4 text-sm text-mut">Tick at least two to merge them.</p>}
        {c.reports.length > 0 && <div className="order-5"><Field label={people > 1 ? `Reply to the ${people} people, if you like` : `Reply to ${c.reports[0].who ?? "them"}, if you like`}>
          <input value={r.reply} maxLength={500} onChange={(e) => change({ reply: e.target.value })} className={inputClass} /></Field></div>}
      </div>
    </div>
  );
}
