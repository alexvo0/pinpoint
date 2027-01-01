"use client";

import { SpotField } from "@/components/admin/spot-pick";
import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { ArrowRight, CaretDown, CaretLeft, CaretRight, Check, X } from "@phosphor-icons/react";
import { decide, decideSet, mergeThings, reviewList, settleThing } from "@/app/admin/actions";
import type { DraftRow, RemovedDraft, Item, NewThing, Op, Option, Queue, Ref, Suggestion, WaitingList } from "@/lib/admin-types";
import { answersFor, answerText, answerValue, type SetAnswers } from "@/lib/answers";
import { AnswerPick } from "@/components/answer-pick";
import { detailLabel, factFields, factText, factValue, FIXED_CATEGORIES, parsePlace, placeText } from "@/lib/facts";
import type { Fields } from "@/lib/facts";
import { category } from "@/lib/categories";
import { CountryPick } from "@/components/country-pick";
import { CategoryTile } from "@/components/icon";
import { doubtText, ListChanges } from "@/components/admin/list-changes";
import { NameMatch, ThingPicker } from "@/components/admin/pick";
import { useAct } from "@/components/admin/shell";
import { When } from "@/components/admin/when";
import { Card, Choose, Field, inputClass, primary, secondary } from "@/components/admin/ui";
import { PutLiveBar, PutLiveDone, usePutLive } from "@/components/admin/put-live";
import type { Waiting } from "@/lib/put-live";
import { DraftRows, RemovedDrafts } from "@/components/admin/draft-inbox";
import { MissingReview } from "@/components/admin/missing-review";
import { AnswersReview } from "@/components/admin/answers-review";
import { NamesReview } from "@/components/admin/names-review";
import { DoublesTable } from "@/components/admin/doubles-table";

const KIND: Record<Suggestion["kind"], string> = {
  name: "The name", place: "The place on the map", fact: "A fact", double: "On here twice", missing: "New thing",
  not_here: "Does not belong", text: "The name or text", category: "The category", other: "Something else", report: "Reported",
};
const label = (s: Suggestion) => (s.kind === "fact" && s.field ? detailLabel(s.field, s.entity?.type ?? null) : KIND[s.kind]);
type Change = Suggestion["kind"] | "set" | "countries" | "aliases" | "summary" | "photo" | "again";
const CHANGE: Record<Change, string> = { ...KIND, place: "Place", name: "Name", text: "Name or text", category: "Category", countries: "Country", aliases: "Other names", summary: "Line about it", photo: "Photo", fact: "Fact", set: "Several edits", again: "Changed by its maker" };
/** Country, photo and so on are types of their own in the filter; all other facts are one. */
const changeOf = (kind: Suggestion["kind"] | "set", field: string | null): Change =>
  kind === "fact" && field && !field.startsWith("a.") ? (field as Change) : kind;
type Row = { key: string; about: About; group: Group; change: Change } & ({ s: Suggestion } | { set: Suggestion[] } | { l: WaitingList } | { t: NewThing });
type About = "lists" | "things";
type Group = "new" | "changes";

/** Something missing from a list is a new thing to check; every other suggestion changes what is there. */
const where = (thing: boolean, kind: Suggestion["kind"] | "set"): { about: About; group: Group } =>
  kind === "missing" ? { about: "things", group: "new" } : { about: thing ? "things" : "lists", group: "changes" };

/** Lists of our own that wait: each opens on its own page, above what people made. */
const groupOf = (d: Pick<DraftRow, "kind">): Group => (d.kind === "update" ? "changes" : "new");

export function ReviewQueue({ queue, drafts, themes, removed, categories, countries, set }: { set: SetAnswers; queue: Queue; drafts: Waiting[]; themes: Option[]; removed: RemovedDraft[]; categories: Option[]; countries: Option[] }) {
  const rows: Row[] = [
    ...queue.lists.map((l): Row => ({ key: `l${l.id}`, about: "lists", group: l.again ? "changes" : "new", change: "again", l })),
    ...queue.things.map((t): Row => ({ key: `t${t.id}`, about: "things", group: "new", change: "missing", t })),
    ...queue.suggestions.filter((s, i, all) => !s.set || all.findIndex((x) => x.set === s.set) === i).map((s): Row => (s.set ? { key: `g${s.set}`, about: "things", group: "changes", change: "set", set: queue.suggestions.filter((x) => x.set === s.set) } : { key: `s${s.id}`, ...where(!!s.entity, s.kind), change: changeOf(s.kind, s.field), s })),
  ];
  const tally = [
    ...queue.lists.map((l) => ({ about: "lists" as About, group: (l.again ? "changes" : "new") as Group, change: "again" as Change, n: 1 })),
    ...queue.counts.map((c) => ({ ...where(c.thing, c.kind), change: changeOf(c.kind, c.field), n: c.n })),
    { about: "things" as About, group: "new" as Group, change: "missing" as Change, n: queue.things.length },
  ].filter((t) => t.n > 0);
  const waits = (about: About, group?: Group, change?: Change) => tally
    .filter((t) => t.about === about && (!group || t.group === group) && (!change || t.change === change)).reduce((n, t) => n + t.n, 0);
  const count = (about: About, group?: Group) => waits(about, group) + (about === "lists" ? drafts.filter((d) => !group || groupOf(d) === group).length : 0);

  const live = usePutLive();
  const missing = queue.missing.length + queue.names.length, answers = queue.answers.length;
  // Until you choose, it opens where something waits.
  const [tabPick, setTab] = useState<About | "answers" | "doubles" | "missing" | null>(null);
  const [groupPick, setGroup] = useState<Group | null>(null);
  const [changePick, setChange] = useState<Change | "all">("all");
  const [sel, setSel] = useState<string | null>(null);
  // Its place in the row, so the next one comes after an answer, not the first again.
  const [at, setAt] = useState(0);
  const go = (i: number) => { setSel(shown[i].key); setAt(i); };
  const tab = tabPick ?? (count("lists") ? "lists" : answers ? "answers" : count("things") ? "things" : missing ? "missing" : queue.doubles.length ? "doubles" : "lists");
  const about: About = tab === "lists" ? "lists" : "things", apart = tab !== "lists" && tab !== "things";
  const group = groupPick ?? (count(about, "new") || !count(about, "changes") ? "new" : "changes");
  const changes = group === "changes" ? (Object.keys(CHANGE) as Change[]).filter((c) => waits(about, group, c)) : [];
  const change = changePick !== "all" && changes.includes(changePick) ? changePick : "all";

  const shown = rows.filter((r) => r.about === about && r.group === group && (change === "all" || r.change === change));
  const total = waits(about, group, change === "all" ? undefined : change);
  const ours = tab === "lists" ? drafts.filter((d) => groupOf(d) === group) : [];
  const gone = removed.filter((d) => groupOf(d) === group);
  const cur = shown.find((r) => r.key === sel) ?? shown[Math.min(at, shown.length - 1)];
  // On a phone they come one at a time, the next after each answer; "All" shows them in a list.
  const [listed, setListed] = useState<boolean | null>(null);
  const open = !!cur && !(listed ?? ours.length > 0);
  const nr = cur ? shown.indexOf(cur) : 0;
  return (
    <>
      <h1 className="mb-4 font-display text-[32px] font-semibold leading-none tracking-[-0.03em]">To review</h1>
      <div className={`mb-4 grid gap-1 ${open && !apart ? "hidden desk:grid" : ""}`}>
        <Choose big label="Lists, answers, things, what is missing or doubles" on={tab} pick={(k) => { setTab(k); setGroup(null); setChange("all"); setSel(null); setAt(0); }}
          items={[{ key: "lists", label: "Lists", n: count("lists") }, { key: "answers", label: "Answers", n: answers }, { key: "things", label: "Things", n: count("things") }, { key: "missing", label: "Missing", n: missing }, { key: "doubles", label: "Doubles", n: queue.doubles.length }]} />
        {!apart && <Choose label="New or changes" on={group} pick={(k) => { setTab(about); setGroup(k); setChange("all"); setSel(null); setAt(0); }}
          items={[{ key: "new", label: "New", n: count(about, "new") }, { key: "changes", label: "Changes", n: count(about, "changes") }]} />}
        {!apart && changes.length > 1 && (
          <label className="mt-1 block max-w-[320px]"><span className="sr-only">Type of change</span>
            <select value={change} onChange={(e) => { setChange(e.target.value as Change | "all"); setSel(null); setAt(0); }} className={inputClass}>
              <option value="all">All types of changes</option>
              {changes.map((c) => <option key={c} value={c}>{CHANGE[c]} ({waits(about, group, c)})</option>)}
            </select></label>
        )}
      </div>
      {live.run?.over && tab === "lists" && <PutLiveDone run={live.run} close={live.close} />}
      {ours.length > 0 && <div className={open ? "hidden desk:block" : ""}><DraftRows key={group} drafts={ours.filter((d) => d.status === "live" || !live.run?.done.some((x) => x.id === d.id))} themes={themes} busy={live.busy} putLive={(ids) => void live.start(ids, drafts)} /></div>}
      {tab === "answers" ? <AnswersReview answers={queue.answers} /> : tab === "missing" ? <>{queue.names.length > 0 && <NamesReview start={queue.names} lists={queue.nameLists} />}{(queue.missing.length > 0 || !queue.names.length) && <MissingReview places={queue.missing} />}</> : tab === "doubles" ? <DoublesTable cases={queue.doubles} /> : !cur ? ours.length === 0 && (
        <Card className="px-4 py-14 text-center text-mut">
          {tally.length + drafts.length + missing + answers === 0 ? "All done. New suggestions land here." : `No ${group === "new" ? `new ${about}` : `changes to ${about}`} to review.`}
        </Card>
      ) : (
      <div className="grid items-start gap-5 desk:grid-cols-[320px_minmax(0,1fr)]">
        <Card className={`overflow-hidden ${open ? "hidden desk:block" : ""}`}>
          <ul>
            {shown.map((r) => {
              if ("t" in r) return <QueueRow key={r.key} on={r.key === cur.key} type={r.t.type} name={r.t.name} line={`On ${r.t.list}, ${r.t.who ?? "someone"}`} open={() => { go(shown.indexOf(r)); setListed(false); }} />;
              if ("set" in r) return <QueueRow key={r.key} on={r.key === cur.key} type={r.set[0].entity?.type ?? null} name={r.set[0].entity?.name ?? ""} line={`${r.set.length} edits, ${r.set[0].who ?? "someone"}`} open={() => { go(shown.indexOf(r)); setListed(false); }} />;
              const who = ("l" in r ? r.l.who : r.s.who) ?? "someone";
              const isNew = "s" in r && r.s.kind === "missing";
              const name = "l" in r ? r.l.name : isNew ? r.s.value : (r.s.entity?.name ?? r.s.list?.name ?? "");
              const line = "l" in r ? (r.l.again ? `Changed since you checked it, ${who}` : `${r.l.followers === 1 ? "1 follower" : `${r.l.followers} followers`}, by ${who}`)
                : isNew ? `For ${r.s.list?.name ?? r.s.entity?.name}, ${who}` : `${label(r.s)}, ${who}`;
              return (
                <QueueRow key={r.key} on={r.key === cur.key} type={"l" in r ? r.l.type : (r.s.entity?.type ?? r.s.list?.type ?? null)} name={name} line={line}
                  open={() => { go(shown.indexOf(r)); setListed(false); }} />
              );
            })}
          </ul>
          {total > shown.length && <p className="border-t border-line px-4 py-3 text-sm text-mut">The oldest {shown.length} of {total}. The rest follow as you go.</p>}
        </Card>
        <div className={open ? "" : "hidden desk:block"}>
          <div className="mb-3 flex items-center justify-between desk:hidden">
            <button type="button" onClick={() => setListed(true)} className={secondary}><CaretLeft size={16} aria-hidden />All</button>
            <span className="flex items-center gap-1 text-sm text-mut">
              {nr + 1} of {total}
              {shown.length > 1 && <button type="button" aria-label="Skip to the next one" onClick={() => go((nr + 1) % shown.length)} className="inline-flex size-11 items-center justify-center text-ink"><CaretRight size={18} aria-hidden /></button>}
            </span>
          </div>
          {"l" in cur ? <ListAsk key={cur.key} l={cur.l} /> : "t" in cur ? <ThingAsk key={cur.key} t={cur.t} /> : "set" in cur ? <SetAsk key={cur.key} edits={cur.set} categories={categories} countries={countries} set={set} />
            : <Ask key={cur.key} s={cur.s} categories={categories} countries={countries} set={set} />}
        </div>
      </div>
      )}
      {tab === "lists" && gone.length > 0 && <div className={open ? "hidden desk:block" : ""}><RemovedDrafts drafts={gone} /></div>}
      {live.busy && live.run && <PutLiveBar run={live.run} stop={live.stop} />}
    </>
  );
}

function QueueRow({ on, type, name, line, open }: { on: boolean; type: string | null; name: string; line: string; open: () => void }) {
  return (
    <li className="border-b border-line last:border-b-0">
      <button type="button" aria-current={on ? "true" : undefined} onClick={open}
        className={`flex min-h-16 w-full items-center gap-3 px-4 py-2 text-left ${on ? "desk:bg-tint" : "hover:bg-bg"}`}>
        <CategoryTile categoryKey={type} />
        <span className="min-w-0 flex-1"><span className="block truncate font-medium">{name}</span>
          <span className="block truncate text-sm text-mut">{line}</span></span>
      </button>
    </li>
  );
}

/** A accepts and D declines, unless you are typing. */
function useKeys(yes: (() => void) | null, no: () => void) {
  useEffect(() => {
    const on = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey || e.repeat || (e.target as HTMLElement).closest("input,textarea,select")) return;
      if (e.key.toLowerCase() === "a" && yes) yes();
      if (e.key.toLowerCase() === "d") no();
    };
    window.addEventListener("keydown", on);
    return () => window.removeEventListener("keydown", on);
  }, [yes, no]);
}
/** The answers stay above your thumb on a phone, however long the suggestion is. */
const ANSWER = "sticky bottom-2 z-10 flex flex-wrap gap-2.5 rounded-tabs bg-card/90 py-2 backdrop-blur [&>button]:min-h-12 [&>button]:flex-1 desk:static desk:p-0 desk:[&>button]:min-h-11 desk:[&>button]:flex-none";
const Kbd = ({ k }: { k: string }) => <kbd className="hidden rounded-md border border-current px-1.5 font-sans text-xs desk:inline">{k}</kbd>;

/** A new thing on a list we approved: checked, the same as one of ours, or left out of search. */
function ThingAsk({ t }: { t: NewThing }) {
  const { act, pending } = useAct();
  const yes = useCallback(() => act(() => settleThing(t.id, true), `${t.name} is checked`), [act, t]);
  const no = useCallback(() => act(() => settleThing(t.id, false), `${t.name} stays out of search`, { noUndo: true }), [act, t]);
  useKeys(pending ? null : yes, () => { if (!pending) no(); });
  return (
    <Card className="grid gap-4 p-4 desk:p-5">
      <div className="flex items-center gap-3.5">
        <CategoryTile categoryKey={t.type} size={52} />
        <div className="min-w-0"><h2 className="font-display text-2xl font-semibold leading-tight tracking-[-0.03em] [overflow-wrap:anywhere]">{t.name}</h2>
          <p className="text-mut">{category(t.type).label} on <Link className="underline" href={`/admin/lists/${t.list_id}`}>{t.list}</Link>, by {t.who ?? "someone"}, <When at={t.at} /></p></div>
      </div>
      {t.doubts && <p className="rounded-tabs bg-bg px-3.5 py-3">It {doubtText(t.doubts)}.</p>}
      {!!t.doubts?.same.length && (
        <ul className="overflow-hidden rounded-card border border-cl">
          {t.doubts.same.map((s) => (
            <li key={s.id} className="flex min-h-14 items-center gap-3 border-b border-line px-4 py-2 last:border-b-0">
              <span className="min-w-0 flex-1"><Link className="block font-medium underline" href={`/admin/things/${s.id}`}>{s.name}</Link>{s.place && <span className="block text-sm text-mut">{s.place}</span>}</span>
              <button type="button" disabled={pending} onClick={() => act(() => mergeThings(t.id, s.id), `${t.name} is merged into ${s.name}`)} className={secondary}>The same</button>
            </li>
          ))}
        </ul>
      )}
      <div className={ANSWER}>
        <button type="button" disabled={pending} onClick={yes} className={primary}><Check size={18} weight="bold" aria-hidden />It is fine <Kbd k="A" /></button>
        <Link href={`/admin/things/${t.id}`} className={secondary}>Open and edit</Link>
        <button type="button" disabled={pending} onClick={no} className={secondary}><X size={18} aria-hidden />Keep out of search <Kbd k="D" /></button>
      </div>
    </Card>
  );
}

/** Why a list isn't approved yet, as its maker reads it. */
const WHY: [string, string][] = [["The name", "The name is not clear"], ["Things that don\u2019t belong", "Some things don\u2019t belong on it"], ["We have this list", "We have this list already"]];

function ListAsk({ l }: { l: WaitingList }) {
  const { act, pending } = useAct();
  const [why, setWhy] = useState<string[]>([]), [own, setOwn] = useState<string | null>(null), [ask, setAsk] = useState(false), box = useRef<HTMLDivElement>(null);
  const reason = [...WHY.map(([, said]) => said).filter((said) => why.includes(said)), own?.trim()].filter(Boolean).join(". ");
  const yes = useCallback(() => act(() => reviewList(l.id, true), `${l.name} is approved`), [act, l]);
  // The maker has to know what to change, so no without a reason asks for one.
  const no = useCallback(() => (reason ? act(() => reviewList(l.id, false, reason), `${l.name} is not approved`) : (setAsk(true), requestAnimationFrame(() => box.current?.scrollIntoView({ block: "center" })))), [act, l, reason]);
  useKeys(pending ? null : yes, no);
  const chip = (on: boolean) => `tap-tall relative min-h-10 rounded-full px-3.5 text-sm font-medium ${on ? "bg-ink text-bg" : "border border-cl"}`;
  return (
    <Card className="grid gap-4 p-4 desk:p-5">
      <div className="flex items-center gap-3.5">
        <CategoryTile categoryKey={l.type} size={52} />
        <div className="min-w-0"><h2 className="font-display text-2xl font-semibold leading-tight tracking-[-0.03em]">{l.name}</h2>
          <p className="text-mut">{l.things} things, by {l.who ?? "someone"}, {l.followers === 1 ? "1 follower" : `${l.followers} followers`}{l.again && ". Changed since you last checked it"}</p></div>
      </div>
      <p className={l.description ? "" : "text-mut"}>{l.description ?? "No line about it yet."}</p>
      <ListChanges id={l.id} again={l.again} />
      <div ref={box} className="scroll-mb-40">
        <h3 id="why-not" className="mb-1.5 text-sm font-medium text-mut">Why not yet? Its maker reads this</h3>
        <div role="group" aria-labelledby="why-not" className="flex flex-wrap gap-2">
          {WHY.map(([name, said]) => <button key={name} type="button" aria-pressed={why.includes(said)} onClick={() => setWhy(why.includes(said) ? why.filter((x) => x !== said) : [...why, said])} className={chip(why.includes(said))}>{name}</button>)}
          <button type="button" aria-pressed={own !== null} onClick={() => setOwn(own === null ? "" : null)} className={chip(own !== null)}>Own words</button>
        </div>
        {own !== null && <input autoFocus value={own} maxLength={300} aria-label="In your own words" onChange={(e) => setOwn(e.target.value)} className={`${inputClass} mt-2 scroll-mb-40`} />}
        {ask && !reason && <p role="alert" className="mt-2 text-sm font-medium text-[var(--motor-deep)]">Choose why first, then decline.</p>}
      </div>
      <div className={ANSWER}>
        <button type="button" disabled={pending} onClick={yes} className={primary}><Check size={18} weight="bold" aria-hidden />Approve list <Kbd k="A" /></button>
        <Link href={`/admin/lists/${l.id}`} className={secondary}>Open and edit</Link>
        <button type="button" disabled={pending} onClick={no} className={secondary}><X size={18} aria-hidden />Decline <Kbd k="D" /></button>
      </div>
    </Card>
  );
}

function Diff({ now, next }: { now: string; next: React.ReactNode }) {
  return (
    <div className="grid grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-stretch gap-2">
      <div className="rounded-tabs bg-[var(--motor-tint)] px-3.5 py-3 text-[var(--motor-deep)]"><span className="block text-sm">Now</span><span className="break-words font-semibold">{now || "Empty"}</span></div>
      <CaretRight size={16} aria-hidden className="self-center text-mut" />
      <div className="rounded-tabs bg-[var(--nature-tint)] px-3.5 py-3 text-[var(--nature-deep)]"><span className="block text-sm">Becomes</span><span className="break-words font-semibold">{next || "Not filled in yet"}</span></div>
    </div>
  );
}

type Known = { set: SetAnswers; categories: Option[]; countries: Option[] };
/** One suggestion as an edit: what it changes, and the form to change it first. `byHand`: nothing here can do it. */
function useEdit(s: Suggestion, { categories, countries, set }: Known) {
  const e = s.entity, l = s.list;
  const name = e?.name ?? l?.name ?? "";
  const facts = e ? factFields(e.type, { ...(s.field?.startsWith("a.") ? { [s.field]: "" } : {}), ...e.fields }).filter((f) => f.kind !== "hand") : [];
  const [text, setText] = useState(s.kind === "place" ? (parsePlace(s.value) ? s.value : "") : s.value);
  const [as, setAs] = useState<"name" | "alias">(s.field === "aliases" ? "alias" : "name");
  const [fact, setFact] = useState(s.field ?? (facts.length === 1 ? facts[0].key : ""));
  const [twin, setTwin] = useState<Ref | null>(null);
  const [items, setItems] = useState<Item[] | null>(null);
  const [cat, setCat] = useState(categories.find((c) => c.name.toLowerCase() === s.value.trim().toLowerCase())?.key ?? "");
  const [codes, setCodes] = useState(countries.filter((c) => s.value.split("\n").includes(c.name)).map((c) => c.key));
  const wasCities = Array.isArray(e?.fields.cities) ? e.fields.cities.map(String) : [];
  const [moved, setMoved] = useState<{ countries?: string[]; cities?: string[] }>({});
  const names = (cc: string[]) => cc.map((k) => countries.find((c) => c.key === k)?.name ?? k).join(", ");

  let op: Op | null = null, form: React.ReactNode = null, byHand = false, why = "";
  if ((s.kind === "name" || s.field === "aliases") && e) {
    const aliases = (e.fields.aliases as string[] | undefined) ?? [];
    if (text.trim()) op = { op: "entity", id: e.id, fields: as === "name" ? { name: text.trim() } : { aliases: [...aliases, text.trim()] } };
    form = (
      <>
        <Diff now={as === "name" ? e.name : aliases.join(", ") || "No other names"} next={as === "name" ? text : [...aliases, text].join(", ")} />
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Change it first, if you like"><input value={text} onChange={(x) => setText(x.target.value)} className={inputClass} /></Field>
          <Field label="Use it as"><select value={as} onChange={(x) => setAs(x.target.value as "name" | "alias")} className={inputClass}><option value="name">The name</option><option value="alias">Another name, for search</option></select></Field>
        </div>
      </>
    );
  } else if (s.kind === "place" && e) {
    const p = parsePlace(text);
    if (p) op = { op: "entity", id: e.id, fields: { place: p, ...moved } };
    form = (
      <>
        <SpotField name={e.name} ask={parsePlace(s.value) ? undefined : s.value} value={p ?? parsePlace(placeText(e.fields.place)) ?? null} was={parsePlace(placeText(e.fields.place)) ?? null} countries={countries} inCountries={e.parts ? [] : moved.countries ?? e.countries.map((c) => c.code)}
          change={(x) => { setText(x ? placeText(x.map((n) => Math.round(n * 1e5) / 1e5)) : ""); setMoved({}); }} setCountries={(c) => setMoved((m) => ({ ...m, countries: c }))}
          wasCities={wasCities} cities={moved.cities ?? wasCities} setCities={(c) => setMoved((m) => ({ ...m, cities: c }))} />
        {moved.countries && <p className="font-medium">Country: {names(moved.countries)}</p>}
      </>
    );
  } else if (s.field === "countries" && e && !e.parts) {
    if (codes.length) op = { op: "entity", id: e.id, fields: { countries: codes } };
    form = (
      <>
        <Diff now={e.countries.map((c) => c.name).join(", ")} next={names(codes)} />
        <CountryPick label="Change it first, if you like" countries={countries} value={codes} onChange={setCodes} />
      </>
    );
  } else if (s.field === "summary" && e) {
    if (text.trim()) op = { op: "entity", id: e.id, fields: { summary: text.trim() } };
    form = (
      <>
        <Diff now={factText(e.fields.summary)} next={text} />
        <Field label="Change it first, if you like"><textarea rows={2} value={text} onChange={(x) => setText(x.target.value)} className={`${inputClass} py-2.5`} /></Field>
      </>
    );
  } else if (s.field === "category" && e && !FIXED_CATEGORIES.includes(e.type)) {
    if (cat && cat !== e.type) op = { op: "entity", id: e.id, fields: { category: cat } };
    form = (
      <>
        <Diff now={category(e.type).label} next={categories.find((c) => c.key === cat)?.name ?? ""} />
        <Field label="The category of this thing"><select value={cat} onChange={(x) => setCat(x.target.value)} className={inputClass}><option value="" disabled>Pick a category</option>{categories.filter((c) => !FIXED_CATEGORIES.includes(c.key)).map((c) => <option key={c.key} value={c.key}>{c.name}</option>)}</select></Field>
      </>
    );
  } else if (s.kind === "fact" && e && facts.length && (!s.field || facts.some((f) => f.key === s.field))) {
    const f = facts.find((x) => x.key === fact), picks = f && answersFor(set, e.type, f.key);
    const next = !f ? null : picks ? answerValue(text, picks) : factValue(f.kind, text);
    if (f && next != null) op = { op: "entity", id: e.id, fields: { [f.key]: next } };
    form = (
      <>
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Which fact"><select value={fact} onChange={(x) => setFact(x.target.value)} className={inputClass}><option value="" disabled>Pick one</option>{facts.map((x) => <option key={x.key} value={x.key}>{x.label}</option>)}</select></Field>
          {picks ? <AnswerPick key={fact} label="What it should be" answers={picks} value={text} onChange={setText} /> : <Field label="What it should be"><input value={text} onChange={(x) => setText(x.target.value)} className={inputClass} /></Field>}
        </div>
        {f && <Diff now={answerText(e.fields[f.key], picks ?? null)} next={next === undefined ? "This should be a number" : text} />}
      </>
    );
  } else if (s.kind === "missing" && l?.type) {
    if (items?.length) op = { op: "add", list: l.id, items };
    form = (
      <>
        <Field label="Add to the list"><textarea rows={2} value={text} onChange={(x) => setText(x.target.value)} className={`${inputClass} py-2.5`} /></Field>
        <div className="overflow-hidden rounded-card border border-cl"><NameMatch text={text} type={l.type} onItems={setItems} /></div>
      </>
    );
  } else if (s.kind === "not_here" && l) {
    if (twin) op = { op: "remove", list: l.id, entity: twin.id };
    form = (
      <>
        <ThingPicker label="Which one" start={s.value} onPick={setTwin} />
        {twin && <p><b className="font-semibold">{twin.name}</b> comes off {l.name}. Logs stay.</p>}
      </>
    );
  } else if (s.kind === "category" && l && l.type !== "whs") {
    if (cat && cat !== l.type) op = { op: "list", id: l.id, fields: { category: cat } };
    form = (
      <>
        <Field label="The category of this list"><select value={cat} onChange={(x) => setCat(x.target.value)} className={inputClass}><option value="" disabled>Pick a category</option>{categories.map((c) => <option key={c.key} value={c.key}>{c.name}</option>)}</select></Field>
        <Diff now={category(l.type).label} next={categories.find((c) => c.key === cat)?.name ?? ""} />
      </>
    );
  } else if (s.kind === "report" && l) {
    op = { op: "take_down", id: l.id };
    form = <p>If you accept, only its maker still sees {l.name}, and it cannot be public again. You can undo that under History. <Link className="font-medium underline" href={`/admin/lists/${l.id}`}>Look at the list first</Link></p>;
  } else {
    byHand = true;
    if (s.field === "countries") why = "It is made of parts, and its countries follow from them. Change the country of the part instead. ";
    form = (
      <p>{why}Make the change yourself, then mark it as done: {" "}
        <Link className="font-medium underline" href={e ? `/admin/things/${e.id}` : `/admin/lists/${l?.id}`}>open {name}</Link></p>
    );
  }
  return { op, form, byHand, text, name, codes: names(codes) };
}

function Ask({ s, ...known }: Known & { s: Suggestion }) {
  const { act, pending } = useAct();
  const { op, form, byHand, name } = useEdit(s, known), e = s.entity, l = s.list;
  const [reply, setReply] = useState("");
  const sig = JSON.stringify(op);
  const ready = !pending && (byHand || op !== null);
  const send = useCallback((ok: boolean) => act(() => decide(s.id, ok, ok ? (JSON.parse(sig) as Op | null) : null, reply), ok ? `Accepted: ${name}` : `Declined: ${name}`, { suggestion: s.id }),
    [act, s.id, sig, reply, name]);
  const yes = useCallback(() => send(true), [send]);
  const no = useCallback(() => { if (!pending) send(false); }, [send, pending]);
  useKeys(ready ? yes : null, no);

  return (
    <Card className="grid gap-4 p-4 desk:p-5">
      <div className="flex items-center gap-3.5">
        <CategoryTile categoryKey={e?.type ?? l?.type ?? null} size={52} />
        <div className="min-w-0"><h2 className="font-display text-2xl font-semibold leading-tight tracking-[-0.03em]">{s.kind === "missing" ? <span className="line-clamp-2 break-words">{s.value}</span> : name}</h2>
          <p className="text-mut">{s.kind === "missing" ? `New thing for ${name}` : label(s)}, from {s.who ?? "someone"}, <When at={s.at} /></p></div>
      </div>
      {(s.kind !== "missing" || s.note) && <div className="rounded-tabs bg-bg px-3.5 py-3">
        {s.kind !== "missing" && <p className="whitespace-pre-line break-words">{s.value}</p>}
        {s.note && <p className="mt-1 whitespace-pre-line break-words text-mut">{s.note}</p>}
      </div>}
      {form}
      {e && <About e={e} />}
      <Field label={`Reply to ${s.who ?? "them"}, if you like`}><input value={reply} maxLength={500} onChange={(x) => setReply(x.target.value)} className={inputClass} /></Field>
      <div className={ANSWER}>
        <button type="button" disabled={!ready} onClick={yes} className={primary}><Check size={18} weight="bold" aria-hidden />{byHand ? "Done" : s.kind === "report" ? "Take it out of sight" : "Accept"} <Kbd k="A" /></button>
        <button type="button" disabled={pending} onClick={no} className={secondary}><X size={18} aria-hidden />Decline <Kbd k="D" /></button>
      </div>
    </Card>
  );
}

function About({ e }: { e: NonNullable<Suggestion["entity"]> }) {
  return <p className="text-sm text-mut">{category(e.type).label}{e.lists.length ? ` on ${e.lists.join(", ")}` : ", on no list"}. {e.logs === 0 ? "Nobody has logged it yet." : e.logs === 1 ? "1 person has logged it. The log stays." : `${e.logs} people have logged it. Their logs stay.`}</p>;
}

/** What a row of several edits says to the card around it. */
type Said = { fields: Fields | null; ready: boolean };

/** Several edits somebody sent together: untick what you don't use, and one tap answers all of them. */
function SetAsk({ edits, ...known }: Known & { edits: Suggestion[] }) {
  const { act, pending } = useAct();
  const first = edits[0], e = first.entity!, id = first.set!;
  const [off, setOff] = useState<string[]>([]), [said, setSaid] = useState<Record<string, Said>>({}), [open, setOpen] = useState<string | null>(null), [reply, setReply] = useState("");
  const say = useCallback((key: string, what: Said) => setSaid((o) => ({ ...o, [key]: what })), []);
  const use = edits.filter((s) => !off.includes(s.id)), stuck = use.some((s) => !said[s.id]?.ready);
  const fields: Fields = {};
  for (const s of use) {
    for (const [k, v] of Object.entries(said[s.id]?.fields ?? {})) {
      // The old name kept as another name and a new other name are both added.
      fields[k] = k === "aliases" && Array.isArray(fields[k]) && Array.isArray(v) ? [...new Set([...(fields[k] as string[]), ...(v as string[])])] : v;
    }
  }
  const sig = JSON.stringify([use.map((s) => s.id), fields]);
  const send = useCallback((none: boolean) => {
    const [ids, all] = none ? [[], {}] : JSON.parse(sig) as [string[], Fields];
    act(() => decideSet(id, ids, all, reply), ids.length ? `Used ${ids.length} of ${edits.length}: ${e.name}` : `Declined: ${e.name}`, { suggestion: first.id });
  }, [act, id, sig, reply, e.name, edits.length, first.id]);
  const yes = useCallback(() => send(false), [send]), no = useCallback(() => { if (!pending) send(true); }, [send, pending]);
  const ready = !pending && use.length > 0 && !stuck;
  useKeys(ready ? yes : null, no);
  const n = edits.length;
  return (
    <Card className="grid gap-4 p-4 desk:p-5">
      <div className="flex items-center gap-3.5">
        <CategoryTile categoryKey={e.type} size={52} />
        <div className="min-w-0"><h2 className="font-display text-2xl font-semibold leading-tight tracking-[-0.03em]">{e.name}</h2>
          <p className="text-mut">{n} edits, from {first.who ?? "someone"}, <When at={first.at} /></p></div>
      </div>
      {first.note && <p className="whitespace-pre-line break-words rounded-tabs bg-bg px-3.5 py-3">{first.note}</p>}
      <ul className="overflow-hidden rounded-card border border-cl">
        {edits.map((s) => (
          <SetRow key={s.id} s={s} {...known} on={!off.includes(s.id)} flip={() => setOff(off.includes(s.id) ? off.filter((x) => x !== s.id) : [...off, s.id])}
            open={open === s.id} toggle={() => setOpen(open === s.id ? null : s.id)} say={say} />
        ))}
      </ul>
      <About e={e} />
      <Field label={`Reply to ${first.who ?? "them"}, if you like`}><input value={reply} maxLength={500} onChange={(x) => setReply(x.target.value)} className={inputClass} /></Field>
      <div className={ANSWER}>
        {use.length > 0 && <button type="button" disabled={!ready} onClick={yes} className={primary}><Check size={18} weight="bold" aria-hidden />{use.length === n ? `Use all ${n}` : `Use ${use.length}, decline ${n - use.length}`} <Kbd k="A" /></button>}
        {(use.length === n || !use.length) && <button type="button" disabled={pending} onClick={no} className={secondary}><X size={18} aria-hidden />Decline all <Kbd k="D" /></button>}
      </div>
    </Card>
  );
}

function SetRow({ s, on, flip, open, toggle, say, ...known }: Known & { s: Suggestion; on: boolean; flip: () => void; open: boolean; toggle: () => void; say: (id: string, what: Said) => void }) {
  const { op, form, byHand, text, codes } = useEdit(s, known), e = s.entity!;
  const sig = JSON.stringify(op?.op === "entity" ? op.fields : null), ready = byHand || op !== null;
  useEffect(() => say(s.id, { fields: JSON.parse(sig) as Fields | null, ready }), [say, s.id, sig, ready]);
  const now = s.kind === "name" ? e.name : s.kind === "place" ? "" : s.field === "category" ? category(e.type).label : s.field === "countries" ? e.countries.map((c) => c.name).join(", ")
    : s.field ? answerText(e.fields[s.field], answersFor(known.set, e.type, s.field)) : "";
  const next = s.field === "countries" ? codes || s.value.split("\n").join(", ") : s.kind === "place" ? s.value : text || s.value;
  return (
    <li className="border-b border-line last:border-b-0">
      <div className="flex min-h-16 items-center gap-3 pl-3.5">
        <input type="checkbox" className="box shrink-0" checked={on} onChange={flip} aria-label={`Use ${label(s).toLowerCase()}`} />
        <button type="button" aria-expanded={open} onClick={toggle} className="flex min-w-0 flex-1 items-center gap-3 py-2.5 pr-3.5 text-left">
          <span className={`min-w-0 flex-1 ${on ? "" : "opacity-50"}`}>
            <span className="block text-sm text-mut">{label(s)}</span>
            <span className="flex flex-wrap items-center gap-x-1.5">
              {s.kind !== "place" && <><span className="text-mut [overflow-wrap:anywhere]">{now || "Empty"}</span><ArrowRight size={14} className="shrink-0 text-mut" aria-label="becomes" /></>}
              <span className="font-semibold [overflow-wrap:anywhere]">{next}</span>
            </span>
            {on && (byHand || !ready) && <span className="block text-sm font-medium text-[var(--cycling-deep)]">{byHand ? "You make this change yourself" : s.kind === "place" ? "Choose the spot first" : "Look at this one first"}</span>}
          </span>
          <CaretDown size={15} className={`shrink-0 text-mut ${open ? "rotate-180" : ""}`} aria-hidden />
        </button>
      </div>
      {open && <div className="grid gap-3 border-t border-line bg-bg p-3.5">{form}</div>}
    </li>
  );
}
