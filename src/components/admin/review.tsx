"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { CaretLeft, CaretRight, Check, X } from "@phosphor-icons/react";
import { addChoice, decide, declineAnswer, reviewList } from "@/app/admin/actions";
import type { ChoiceScope, DraftRow, Item, Op, Option, Queue, Ref, Suggestion, TypedAnswer, WaitingList } from "@/lib/admin-types";
import { detailLabel, factFields, factText, factValue, FIXED_CATEGORIES, parsePlace, placeText } from "@/lib/facts";
import { category } from "@/lib/categories";
import { ChoicePick } from "@/components/choice-pick";
import { ScopePick } from "@/components/admin/choices";
import { CountryPick } from "@/components/country-pick";
import { CategoryTile } from "@/components/icon";
import { ListChanges } from "@/components/admin/list-changes";
import { NameMatch, ThingPicker } from "@/components/admin/pick";
import { useAct } from "@/components/admin/shell";
import { When } from "@/components/admin/when";
import { DraftRows } from "@/components/admin/draft-inbox";
import { Card, Field, inputClass, primary, secondary } from "@/components/admin/ui";

const KIND: Record<Suggestion["kind"], string> = {
  name: "The name", place: "The place on the map", fact: "A fact", double: "On here twice", missing: "New thing",
  not_here: "Does not belong", text: "The name or text", category: "The category", other: "Something else", report: "Reported",
};
const label = (s: Suggestion) => (s.kind === "fact" && s.field ? detailLabel(s.field, s.entity?.type ?? null) : KIND[s.kind]);
type Change = Suggestion["kind"] | "countries" | "aliases" | "summary" | "photo" | "again" | "answer" | "source";
const CHANGE: Record<Change, string> = { ...KIND, place: "Place", name: "Name", text: "Name or text", category: "Category", countries: "Country", aliases: "Other names", summary: "Line about it", photo: "Photo", fact: "Fact", again: "Changed by its maker", source: "Update from a source", answer: "New answer when logging" };
/** Country, photo and so on are types of their own in the filter; all other facts are one. */
const changeOf = (kind: Suggestion["kind"], field: string | null): Change =>
  kind === "fact" && field && !field.startsWith("a.") ? (field as Change) : kind;
type Row = { key: string; about: About; group: Group; change: Change } & ({ s: Suggestion } | { l: WaitingList } | { a: TypedAnswer });
type About = "lists" | "things";
type Group = "new" | "changes";

/** Something missing from a list is a new thing to check; every other suggestion changes what is there. */
const where = (thing: boolean, kind: Suggestion["kind"]): { about: About; group: Group } =>
  kind === "missing" ? { about: "things", group: "new" } : { about: thing ? "things" : "lists", group: "changes" };

/** Lists of our own that wait: each opens on its own page, above the rest. */
const groupOf = (d: DraftRow): Group => (d.kind === "update" ? "changes" : "new");

function Choose<T extends string>({ label, items, on, pick, big }: { label: string; items: { key: T; label: string; n: number }[]; on: T; pick: (k: T) => void; big?: boolean }) {
  return (
    <div role="group" aria-label={label} className="flex flex-wrap gap-2">
      {items.map((i) => (
        <button key={i.key} type="button" aria-pressed={i.key === on} onClick={() => pick(i.key)}
          className={`inline-flex min-h-11 items-center gap-2 rounded-tabs px-4 font-medium ${big ? "font-display text-xl tracking-[-0.02em]" : "text-sm"} ${i.key === on ? "bg-segb text-ink" : "text-mut hover:text-ink"}`}>
          {i.label}<span className={`tabular-nums ${big ? "text-base" : ""} ${i.n ? "" : "font-normal"}`}>{i.n}</span>
        </button>
      ))}
    </div>
  );
}

export function ReviewQueue({ queue, drafts, categories, countries }: { queue: Queue; drafts: DraftRow[]; categories: Option[]; countries: Option[] }) {
  const rows: Row[] = [
    ...queue.lists.map((l): Row => ({ key: `l${l.id}`, about: "lists", group: l.again ? "changes" : "new", change: "again", l })),
    ...queue.suggestions.map((s): Row => ({ key: `s${s.id}`, ...where(!!s.entity, s.kind), change: changeOf(s.kind, s.field), s })),
    ...queue.answers.map((a): Row => ({ key: `a${a.entity}-${a.field}-${a.key}`, about: "things", group: "changes", change: "answer", a })),
  ];
  const tally = [
    ...queue.lists.map((l) => ({ about: "lists" as About, group: (l.again ? "changes" : "new") as Group, change: "again" as Change, n: 1 })),
    ...drafts.map((d) => ({ about: "lists" as About, group: groupOf(d), change: "source" as Change, n: 1 })),
    ...queue.counts.map((c) => ({ ...where(c.thing, c.kind), change: changeOf(c.kind, c.field), n: c.n })),
    { about: "things" as About, group: "changes" as Group, change: "answer" as Change, n: queue.answers.length },
  ].filter((t) => t.n > 0);
  const count = (about: About, group?: Group, change?: Change) => tally
    .filter((t) => t.about === about && (!group || t.group === group) && (!change || t.change === change)).reduce((n, t) => n + t.n, 0);

  // Until you choose, it opens where something waits.
  const [aboutPick, setAbout] = useState<About | null>(null);
  const [groupPick, setGroup] = useState<Group | null>(null);
  const [changePick, setChange] = useState<Change | "all">("all");
  const [sel, setSel] = useState<string | null>(null);
  // Its place in the row, so the next one comes after an answer, not the first again.
  const [at, setAt] = useState(0);
  const go = (i: number) => { setSel(shown[i].key); setAt(i); };
  const about = aboutPick ?? (count("lists") || !count("things") ? "lists" : "things");
  const group = groupPick ?? (count(about, "new") || !count(about, "changes") ? "new" : "changes");
  const changes = group === "changes" ? (Object.keys(CHANGE) as Change[]).filter((c) => count(about, group, c)) : [];
  const change = changePick !== "all" && changes.includes(changePick) ? changePick : "all";

  const shown = rows.filter((r) => r.about === about && r.group === group && (change === "all" || r.change === change));
  const ours = about === "lists" && (change === "all" || change === "source") ? drafts.filter((d) => groupOf(d) === group) : [];
  const total = count(about, group, change === "all" ? undefined : change) - ours.length;
  const cur = shown.find((r) => r.key === sel) ?? shown[Math.min(at, shown.length - 1)];
  // On a phone they come one at a time, the next after each answer; "All" shows them in a list.
  const [listed, setListed] = useState(drafts.length > 0);
  const open = !!cur && !listed;
  const nr = cur ? shown.indexOf(cur) : 0;
  return (
    <>
      <h1 className="mb-4 font-display text-[32px] font-semibold leading-none tracking-[-0.03em]">To review</h1>
      <div className={`mb-4 grid gap-1 ${open ? "hidden desk:grid" : ""}`}>
        <Choose big label="Lists or things" on={about} pick={(k) => { setAbout(k); setGroup(null); setChange("all"); setSel(null); setAt(0); }}
          items={[{ key: "lists", label: "Lists", n: count("lists") }, { key: "things", label: "Things", n: count("things") }]} />
        <Choose label="New or changes" on={group} pick={(k) => { setAbout(about); setGroup(k); setChange("all"); setSel(null); setAt(0); }}
          items={[{ key: "new", label: "New", n: count(about, "new") }, { key: "changes", label: "Changes", n: count(about, "changes") }]} />
        {changes.length > 1 && (
          <label className="mt-1 block max-w-[320px]"><span className="sr-only">Type of change</span>
            <select value={change} onChange={(e) => { setChange(e.target.value as Change | "all"); setSel(null); setAt(0); }} className={inputClass}>
              <option value="all">All types of changes</option>
              {changes.map((c) => <option key={c} value={c}>{CHANGE[c]} ({count(about, group, c)})</option>)}
            </select></label>
        )}
      </div>
      {ours.length > 0 && <div className={open ? "hidden desk:block" : ""}><DraftRows drafts={ours} /></div>}
      {!cur ? ours.length === 0 && (
        <Card className="px-4 py-14 text-center text-mut">
          {tally.length === 0 ? "All done. New suggestions land here." : `No ${group === "new" ? `new ${about}` : `changes to ${about}`} to review.`}
        </Card>
      ) : (
      <div className="grid items-start gap-5 desk:grid-cols-[320px_minmax(0,1fr)]">
        <Card className={`overflow-hidden ${open ? "hidden desk:block" : ""}`}>
          <ul>
            {shown.map((r) => {
              if ("a" in r) return <QueueRow key={r.key} on={r.key === cur.key} type={r.a.type} name={r.a.name} line={`${r.a.label}: ${r.a.answer}`} open={() => { go(shown.indexOf(r)); setListed(false); }} />;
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
          {"l" in cur ? <ListAsk key={cur.key} l={cur.l} /> : "a" in cur ? <AnswerAsk key={cur.key} a={cur.a} /> : <Ask key={cur.key} s={cur.s} categories={categories} countries={countries} />}
        </div>
      </div>
      )}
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

/** Something people typed when they logged, such as a theatre that nobody could pick yet. */
function AnswerAsk({ a }: { a: TypedAnswer }) {
  const { act, pending } = useAct();
  const [name, setName] = useState(a.answer), [city, setCity] = useState(""), [scope, setScope] = useState<ChoiceScope>("thing");
  const said = name.trim(), what = a.label.toLowerCase();
  const yes = useCallback(() => act(() => addChoice(a.entity, a.field, said, city, scope, a.key), `Added: ${said}`), [act, a, said, city, scope]);
  const no = useCallback(() => act(() => declineAnswer(a.entity, a.field, a.key), `Not used: ${a.answer}`), [act, a]);
  useKeys(pending || !said ? null : yes, () => { if (!pending) no(); });
  return (
    <Card className="grid gap-4 p-4 desk:p-5">
      <div className="flex items-center gap-3.5">
        <CategoryTile categoryKey={a.type} size={52} />
        <div className="min-w-0"><h2 className="font-display text-2xl font-semibold leading-tight tracking-[-0.03em]"><Link href={`/admin/things/${a.entity}`} className="hover:underline">{a.name}</Link></h2>
          <p className="text-mut">{a.label}, typed by {a.people === 1 ? "1 person" : `${a.people} people`}, <When at={a.at} /></p></div>
      </div>
      <p className="break-words rounded-tabs bg-bg px-3.5 py-3">{a.answer}</p>
      {a.shared && (
        <ChoicePick label="Do we have it under another name?" field={a.field} entityId={a.entity} choices={[]} shared own={false} value={null}
          onChange={(c) => { if (c) { setName(c.name); setCity(c.city ?? ""); } }} />
      )}
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Add it as"><input value={name} maxLength={120} onChange={(x) => setName(x.target.value)} className={inputClass} /></Field>
        {a.field === "venue" && <Field label="City"><input value={city} maxLength={80} onChange={(x) => setCity(x.target.value)} className={inputClass} /></Field>}
        <Field label="Where people can pick it"><ScopePick value={scope} onChange={setScope} name={a.name} type={a.type} shared={a.shared} /></Field>
      </div>
      <p className="text-sm text-mut">The logs keep what people typed. If you decline, this {what} stays in their logs only.</p>
      <div className={ANSWER}>
        <button type="button" disabled={pending || !said} onClick={yes} className={primary}><Check size={18} weight="bold" aria-hidden />Add <Kbd k="A" /></button>
        <button type="button" disabled={pending} onClick={no} className={secondary}><X size={18} aria-hidden />Decline <Kbd k="D" /></button>
      </div>
    </Card>
  );
}

function ListAsk({ l }: { l: WaitingList }) {
  const { act, pending } = useAct();
  const yes = useCallback(() => act(() => reviewList(l.id, true), `${l.name} is approved`), [act, l]);
  const no = useCallback(() => act(() => reviewList(l.id, false), `${l.name} is not approved`), [act, l]);
  useKeys(pending ? null : yes, no);
  return (
    <Card className="grid gap-4 p-4 desk:p-5">
      <div className="flex items-center gap-3.5">
        <CategoryTile categoryKey={l.type} size={52} />
        <div className="min-w-0"><h2 className="font-display text-2xl font-semibold leading-tight tracking-[-0.03em]">{l.name}</h2>
          <p className="text-mut">{l.things} things, by {l.who ?? "someone"}, {l.followers === 1 ? "1 follower" : `${l.followers} followers`}{l.again && ". Changed since you last checked it"}</p></div>
      </div>
      <p className={l.description ? "" : "text-mut"}>{l.description ?? "No line about it yet."}</p>
      <ListChanges id={l.id} again={l.again} />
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

function Ask({ s, categories, countries }: { s: Suggestion; categories: Option[]; countries: Option[] }) {
  const { act, pending } = useAct();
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
  const [reply, setReply] = useState("");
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
    if (p) op = { op: "entity", id: e.id, fields: { place: p } };
    form = (
      <>
        <Diff now={placeText(e.fields.place)} next={p ? placeText(p) : ""} />
        <Field label="Latitude, longitude"><input value={text} onChange={(x) => setText(x.target.value)} className={inputClass} /></Field>
        {!p && <a className="text-sm underline" target="_blank" rel="noreferrer" href={`https://www.openstreetmap.org/search?query=${encodeURIComponent(s.value)}`}>Look up the address on the map</a>}
        {p && <a className="text-sm underline" target="_blank" rel="noreferrer" href={`https://www.openstreetmap.org/?mlat=${p[0]}&mlon=${p[1]}#map=14/${p[0]}/${p[1]}`}>See it on the map</a>}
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
    const f = facts.find((x) => x.key === fact);
    const next = f ? factValue(f.kind, text) : null;
    if (f && next != null) op = { op: "entity", id: e.id, fields: { [f.key]: next } };
    form = (
      <>
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Which fact"><select value={fact} onChange={(x) => setFact(x.target.value)} className={inputClass}><option value="" disabled>Pick one</option>{facts.map((x) => <option key={x.key} value={x.key}>{x.label}</option>)}</select></Field>
          <Field label="What it should be"><input value={text} onChange={(x) => setText(x.target.value)} className={inputClass} /></Field>
        </div>
        {f && <Diff now={factText(e.fields[f.key])} next={next === undefined ? "This should be a number" : text} />}
      </>
    );
  } else if (s.kind === "double" && e) {
    if (twin) op = { op: "merge", from: twin.id, into: e.id };
    form = (
      <>
        <ThingPicker label="Find the other one" type={e.type} not={e.id} start={s.value} onPick={setTwin} />
        {twin && <p><b className="font-semibold">{twin.name}</b> goes into {e.name}. Logs and lists move along.</p>}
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
      {e && <p className="text-sm text-mut">{category(e.type).label}{e.lists.length ? ` on ${e.lists.join(", ")}` : ", on no list"}. {e.logs === 0 ? "Nobody has logged it yet." : e.logs === 1 ? "1 person has logged it. The log stays." : `${e.logs} people have logged it. Their logs stay.`}</p>}
      <Field label={`Reply to ${s.who ?? "them"}, if you like`}><input value={reply} maxLength={500} onChange={(x) => setReply(x.target.value)} className={inputClass} /></Field>
      <div className={ANSWER}>
        <button type="button" disabled={!ready} onClick={yes} className={primary}><Check size={18} weight="bold" aria-hidden />{byHand ? "Done" : s.kind === "report" ? "Take it out of sight" : "Accept"} <Kbd k="A" /></button>
        <button type="button" disabled={pending} onClick={no} className={secondary}><X size={18} aria-hidden />Decline <Kbd k="D" /></button>
      </div>
    </Card>
  );
}
