"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { CaretRight, Check, Eye } from "@phosphor-icons/react";
import { answerDraft, answerPair, draftThings, saveDraft } from "@/app/admin/draft-actions";
import type { Draft, DraftGroup, DraftPair, DraftQuestion, DraftResult, DraftShow, DraftThing, Option } from "@/lib/admin-types";
import { catalogueName, category, plural } from "@/lib/categories";
import type { Heading } from "@/lib/own-lists";
import { Answers, Bar, button, Line, LookUp, Name, num, Part, Progress, Small, useSteps } from "@/components/admin/draft-parts";
import { inputClass } from "@/components/admin/ui";
import { Panel } from "@/components/panel";
import { RemoveDraft, RemovedBar } from "@/components/admin/remove-draft";
import { CategoryLine, newCategory } from "@/components/admin/category-pick";
import { ContentCheck } from "@/components/admin/content-check";
import { BackToReview, DraftHead } from "@/components/admin/draft-head";

type Answer = "on" | "off";
type Tell = (run: () => Promise<DraftResult>) => Promise<boolean>;

/** A new list of ours that nobody sees yet: choices for the whole list, what needs a look, and all the rest. */
export function DraftReview({ first, rest, hosts, categories, headings, themes }: { first: Draft; rest: DraftShow; hosts: DraftShow; categories: Option[]; headings: Heading[]; themes: Option[] }) {
  const [draft, setDraft] = useState(first), [seen, setSeen] = useState(first);
  // What the server sends after going live or being taken back wins.
  if (first !== seen) { setSeen(first); setDraft(first); }
  const [error, setError] = useState<string | null>(null);
  const [asking, setAsking] = useState(false);
  const last = useRef(0);
  const { going, start, again } = useSteps(first);
  /** Answers may come in out of order when somebody is quick; the newest one counts. */
  const tell: Tell = async (run) => {
    const nr = ++last.current;
    setError(null);
    const r = await run().catch((): DraftResult => ({ ok: false, error: "No connection. Try again." }));
    if (!r.ok) setError(r.error);
    else if (nr === last.current) setDraft(r.draft);
    return r.ok;
  };
  const save = (f: Parameters<typeof saveDraft>[1]) => tell(() => saveDraft(draft.id, f));

  const look = draft.new_category, key = draft.category;
  const things = (n: number) => (look ? (n === 1 ? look.name?.toLowerCase() : look.plural) : plural(key, n)) ?? "things";
  const live = draft.status === "live", away = first.status === "removed";
  const place = typeof location === "undefined" ? "a" : new URLSearchParams(location.search).get("look") ?? "a";
  const flagged = draft.groups.reduce((n, g) => n + g.n, 0), groups = draft.groups.filter((g) => g.n > 0 || !live);
  const pages = (n: number) => `${num(n)} ${(draft.score ?? "").replace(/^Wikipedia /, "") || "points"}`;
  const title = draft.yours_first ? (look?.plural ? look.plural[0].toUpperCase() + look.plural.slice(1) : catalogueName(key, draft.name)) : draft.name;
  const go = async (yes: boolean) => { setAsking(false); setError(await start(yes)); };

  return (
    <div className="pb-24 desk:pb-0">
      <BackToReview />
      <DraftHead icon={draft.new_under?.icon ?? look?.icon ?? null} hue={draft.new_under?.hue ?? look?.hue ?? null} type={key} name={title} at={draft.prepared} line={live ? "Live since you checked it. From " : draft.yours_first ? "New catalogue, prepared from " : "New list, prepared from "} source={draft.source}>
        {live ? draft.slug && <Link href={`/l/${draft.slug}`} className={button.secondary}><Eye size={20} aria-hidden />Open the list</Link>
          : <Link href={`/admin/drafts/${draft.id}/preview`} className={button.secondary}><Eye size={20} aria-hidden />See it in the app</Link>}
        {place === "b" && first.status === "waiting" && <RemoveDraft draft={draft} />}
      </DraftHead>
      <fieldset disabled={!!going || away} className="min-w-0">
        {!live && !draft.yours_first && <ContentCheck draft={draft} things={(n) => things(n) ?? "things"} save={(check) => save({ check })} />}
        {!live && (
          <Part title="Your choices">
            {draft.questions.map((q) => <Ask key={q.key} q={q} things={things} pick={(v) => save({ questions: { [q.key]: v } })} />)}
            <Line side={<NameField key={first.name} name={first.name} save={(name) => save({ name })} />}><Name>{draft.yours_first ? "People follow it as" : "Name of the list"}</Name></Line>
            <CategoryLine draft={draft} headings={headings} themes={themes} pick={(under) => save({ under })} />
            <KindLine draft={draft} categories={categories} pick={(c) => save({ category: c })} />
          </Part>
        )}
        {(groups.length > 0 || draft.pairs.length > 0) && (
          <Part title={live ? "Still to decide" : "Needs a look"} note={`${num(flagged)} ${things(flagged)} in ${draft.groups.length === 1 ? "one group" : `${draft.groups.length} groups`}${draft.pairs.length ? `, and ${draft.pairs.length} possible ${draft.pairs.length === 1 ? "double" : "doubles"}` : ""}`}>
            {groups.map((g) => <Group key={g.key} draft={draft} g={g} pages={pages} pick={(v) => save({ groups: { [g.key]: v } })} tell={tell} />)}
            {draft.pairs.length > 0 && <Pairs draft={draft} pages={pages} tell={tell} />}
          </Part>
        )}
        {!live && <Rest draft={draft} first={rest} pages={pages} word={things(1)} tell={tell} />}
        {!live && hosts.total > 0 && <Rest hosts draft={draft} first={hosts} pages={pages} word={things(1)} tell={tell} />}
      </fieldset>
      <Bar>
        {error && <p role="alert" className="mb-2 text-sm font-medium text-[var(--motor-deep)]">{error}</p>}
        {going ? <Progress going={going} back={first.status === "leaving" || live} again={again} /> : away ? <RemovedBar draft={first} /> : (
          <div className="flex items-center justify-between gap-4">
            <div className="min-w-0" aria-live="polite">
              <p className="font-semibold">{live && !draft.todo ? `${draft.name} is live` : `${num(live ? draft.todo : draft.on - draft.hosts)} ${things(live ? draft.todo : draft.on - draft.hosts)}`}{live && draft.todo ? " to add" : !live && <span className="hidden desk:inline"> {draft.yours_first ? "in the catalogue" : "on the list"}</span>}</p>
              {first.names ? <p className="text-sm text-mut">{num(first.names)} to search by name</p> : null}
              <p className="text-sm text-mut">{draft.open ? <>{num(draft.open)} to decide. <span className="desk:hidden">Those stay off</span><span className="hidden desk:inline">What you leave open stays off</span></> : "Everything is decided"}</p>
            </div>
            <span className="flex shrink-0 gap-2">
              {live && !draft.fixed && <button type="button" onClick={() => go(false)} className={button.secondary}>Undo</button>}
              {place === "a" && first.status === "waiting" && <RemoveDraft draft={draft} />}
              {(!live || draft.todo > 0) && <button type="button" onClick={() => (live ? go(true) : setAsking(true))} disabled={!draft.todo} className={button.primary}>{live ? "Add them" : "Put live"}</button>}
            </span>
          </div>
        )}
      </Bar>
      {asking && (
        <Panel shown onClose={() => setAsking(false)} aria-labelledby="live-q">
          <div className="p-5 pt-2 desk:pt-5">
            <h2 id="live-q" className="mb-4 font-display text-[22px] font-semibold tracking-[-0.02em]">Put {title} live?</h2>
            <ul className="mb-5 grid gap-2.5">
              <Point>{num(draft.on - draft.hosts)} {things(draft.on - draft.hosts)}{draft.countries > 0 && ` in ${num(draft.countries)} ${draft.countries === 1 ? "country" : "countries"}`}, for everybody to see</Point>
              {draft.yours_first && <Point>A catalogue: people follow {draft.name}, which opens on what they logged. The rest shows when they search or make a list</Point>}
              {first.names ? <Point>{num(first.names)} {things(first.names)} can be found by name. Each joins the catalogue when somebody picks it</Point> : null}
              {newCategory(draft) && <Point>A new category: {newCategory(draft)!.name}</Point>}
              {draft.open > 0 && <Point>The {num(draft.open)} you left open stay off, and keep waiting here</Point>}
              {draft.pairs.some((p) => !p.answer) && <Point>The possible doubles you left open go to Doubles</Point>}
              <Point>You can undo it from History for a month. What people logged by then stays.</Point>
            </ul>
            <div className="grid grid-cols-2 gap-2.5">
              <button type="button" onClick={() => setAsking(false)} className={button.secondary}>Not yet</button>
              <button type="button" onClick={() => go(true)} className={button.primary}>Put live</button>
            </div>
          </div>
        </Panel>
      )}
    </div>
  );
}
const Point = ({ children }: { children: React.ReactNode }) => <li className="flex gap-2.5"><Check size={20} weight="bold" aria-hidden className="mt-0.5 shrink-0 text-[var(--nature-deep)]" /><span>{children}</span></li>;

function Ask({ q, things, pick }: { q: DraftQuestion; things: (n: number) => string; pick: (v: string | number) => void }) {
  const line = q.kind === "score"
    ? `${q.options.filter((o) => o !== q.answer).map((o) => `With ${o}: ${num(q.counts[o])}`).join(". ")} ${things(2)}`
    : `${num(q.n)} ${q.things} ${q.answer === "on" ? "are on it" : "stay off"}, such as ${q.such}`;
  return (
    <Line side={q.kind === "score"
      ? <Answers label={q.label} items={q.options.map((o) => [o, String(o)] as const)} on={q.answer} pick={pick} />
      // What it starts with stands first.
      : <Answers<Answer> label={q.label} items={q.key === "closed" || q.on.startsWith("Keep") ? [["on", q.on], ["off", q.off, q.offShort]] : [["off", q.off, q.offShort], ["on", q.on]]} on={q.answer} pick={pick} />}>
      <Name>{q.label}</Name><Small>{line}</Small>
    </Line>
  );
}

function NameField({ name, save }: { name: string; save: (n: string) => void }) {
  const [text, setText] = useState(name);
  return (
    <input value={text} onChange={(e) => setText(e.target.value)} maxLength={120} aria-label="Name of the list" className={`${inputClass} desk:max-w-[320px]`}
      onKeyDown={(e) => { if (e.key === "Enter") e.currentTarget.blur(); }}
      onBlur={() => { const t = text.trim(); if (!t) setText(name); else if (t !== name) save(t); }} />
  );
}

/** What people tick: a golf course. The category, Golf, is chosen above it. */
function KindLine({ draft, categories, pick }: { draft: Draft; categories: Option[]; pick: (key: string | null) => void }) {
  const [open, setOpen] = useState(false);
  const fresh = draft.new_category;
  return (
    <Line side={open ? (
      <select autoFocus aria-label="What people tick" value={fresh ? "" : (draft.category ?? "")} onChange={(e) => { pick(e.target.value || null); setOpen(false); }} className={`${inputClass} desk:max-w-[320px]`}>
        {(fresh || !categories.some((c) => c.key === draft.category)) && <option value="">{fresh?.name ?? "As it came"}, a new one</option>}
        {!fresh && <option value="">As it came</option>}
        {categories.map((c) => <option key={c.key} value={c.key}>{c.name}</option>)}
      </select>
    ) : <button type="button" onClick={() => setOpen(true)} className={button.secondary}>Change</button>}>
      <Name>What people tick</Name>
      <Small>{fresh ? `${fresh.name}, a new kind` : category(draft.category).label}</Small>
    </Line>
  );
}

function Group({ draft, g, pages, pick, tell }: { draft: Draft; g: DraftGroup; pages: (n: number) => string; pick: (v: string) => void; tell: Tell }) {
  const [open, setOpen] = useState(false);
  return (
    <div className="border-b border-line last:border-b-0">
      <Line side={<Answers label={g.label} items={[["on", g.on ?? "Keep all"], ["off", "Leave off"], ["each", "One by one"]] as const} on={g.answer} pick={(v) => { pick(v); setOpen(v === "each"); }} />}>
        <button type="button" aria-expanded={open} onClick={() => setOpen(!open)} className="flex min-h-11 w-full items-center gap-2 text-left">
          <CaretRight size={18} aria-hidden className={`shrink-0 text-mut transition-transform ${open ? "rotate-90" : ""}`} />
          <span className="min-w-0"><span className="block font-medium">{g.label} <span className="font-normal text-mut">{num(g.n)}{g.answer === "each" ? g.open ? `, ${num(g.open)} to decide` : ", decided" : ""}</span></span>
            <span className="block truncate text-sm text-mut">{g.examples.join(", ") || "None left with these choices"}</span></span>
        </button>
      </Line>
      {/* The rows follow the choices for the whole list and for this group. */}
      {open && g.n > 0 && <div className="bg-bg"><Things key={JSON.stringify([draft.questions.map((q) => q.answer), g.answer])} draft={draft} show={g.key} q="" pages={pages} tell={tell} inside /></div>}
    </div>
  );
}

/** Rows of twenty, each to keep or to leave off. */
function Things({ draft, show, q, first, pages, tell, inside }: { draft: Draft; show: string; q: string; first?: DraftShow; pages: (n: number) => string; tell: Tell; inside?: boolean }) {
  const [list, setList] = useState<DraftShow | null>(first ?? null);
  const [failed, setFailed] = useState(false);
  const [mine, setMine] = useState<Partial<Record<string, Answer>>>({});
  const more = async (from: number) => {
    const r = await draftThings(draft.id, show, q, from).catch(() => null);
    setFailed(!r);
    if (r) setList((l) => (from && l ? { total: r.total, rows: [...l.rows, ...r.rows.filter((x) => !l.rows.some((y) => y.id === x.id))] } : r));
  };
  useEffect(() => {
    if (first) return;
    let on = true;
    draftThings(draft.id, show, q, 0).catch(() => null).then((r) => { if (on) { setFailed(!r); if (r) setList(r); } });
    return () => { on = false; };
  }, [draft.id, show, q, first]);
  const answer = async (t: DraftThing, a: Answer) => {
    setMine((m) => ({ ...m, [t.id]: a }));
    if (!(await tell(() => answerDraft(draft.id, t.id, a)))) setMine((m) => { const rest = { ...m }; delete rest[t.id]; return rest; });
  };
  if (failed && !list) return <p className="px-4 py-6 text-mut">It did not load. <button type="button" onClick={() => more(0)} className="min-h-11 font-medium text-tk underline">Try again</button></p>;
  if (!list) return <div className="h-40 animate-pulse bg-segb/50" aria-label="Loading" />;
  return (
    <>
      {list.rows.map((t) => {
        const s = mine[t.id] ?? t.state;
        return (
          <Line key={t.id} inside={inside} side={
            <span className="flex items-center gap-2">
              <span className="order-last desk:order-first"><LookUp qid={t.qid} name={t.name} /></span>
              <span className="flex-1"><Answers<Answer> label={t.name} items={[["on", "Keep"], ["off", "Leave off"]]} on={s === "open" ? null : s} pick={(a) => answer(t, a)} /></span>
            </span>}>
            <Name>{t.name}</Name>
            <Small>{[t.place, t.what, t.closed ? "Closed" : "", draft.score ? pages(t.score) : ""].filter(Boolean).join(". ")}</Small>
          </Line>
        );
      })}
      {!list.rows.length && <p className="px-4 py-8 text-center text-mut">{q ? `Nothing here is called ${q}.` : "Nothing here."}</p>}
      {list.total > list.rows.length && (
        <button type="button" onClick={() => more(list.rows.length)} className={`min-h-12 w-full text-left font-medium text-tk ${inside ? "pl-4 desk:pl-10" : "px-4"}`}>
          {q || inside ? `Show ${Math.min(20, list.total - list.rows.length)} more of ${num(list.total)}` : `Show more of ${num(list.total)}`}</button>
      )}
    </>
  );
}

function Rest({ draft, first, pages, word, tell, hosts = false }: { /** Those that are only there when somebody adds them. */ hosts?: boolean; draft: Draft; first: DraftShow; pages: (n: number) => string; word?: string; tell: Tell }) {
  const [text, setText] = useState(""), [q, setQ] = useState("");
  useEffect(() => { const t = setTimeout(() => setQ(text.trim()), 250); return () => clearTimeout(t); }, [text]);
  const choices = JSON.stringify(draft.questions.map((x) => x.answer));
  const [opened] = useState(choices);
  return (
    <Part title={hosts ? "Only when somebody adds it" : "The rest of the list"} note={hosts ? "No home of this sport, so not on the list. Who saw it there can add it" : "Best known first"}>
      <div className="border-b border-line p-3"><input type="search" value={text} onChange={(e) => setText(e.target.value)} placeholder={`Find a ${word ?? "thing"}, city or country`} aria-label="Find on this list" className={inputClass} /></div>
      <Things key={q + choices} draft={draft} show={hosts ? "hosts" : "rest"} q={q} first={!q && choices === opened ? first : undefined} pages={pages} tell={tell} />
    </Part>
  );
}

function Pairs({ draft, pages, tell }: { draft: Draft; pages: (n: number) => string; tell: Tell }) {
  const [open, setOpen] = useState(false);
  const [mine, setMine] = useState<Record<string, "one" | "two">>({});
  const left = draft.pairs.filter((p) => !(mine[p.a + p.b] ?? p.answer)).length;
  const side = (what: string, score: number, closed: boolean, name: string) => `${name}, ${[what.toLowerCase(), closed ? "closed" : "", pages(score)].filter(Boolean).join(", ")}`;
  const answer = async (p: DraftPair, a: "one" | "two") => {
    const k = p.a + p.b;
    setMine((m) => ({ ...m, [k]: a }));
    if (!(await tell(() => answerPair(draft.id, p.a, p.b, a)))) setMine((m) => { const rest = { ...m }; delete rest[k]; return rest; });
  };
  return (
    <div>
      <button type="button" aria-expanded={open} onClick={() => setOpen(!open)} className="flex min-h-16 w-full items-center gap-2 px-4 py-2 text-left">
        <CaretRight size={18} aria-hidden className={`shrink-0 text-mut transition-transform ${open ? "rotate-90" : ""}`} />
        <span className="min-w-0"><span className="block font-medium">Same name, same city <span className="font-normal text-mut">{draft.pairs.length}{left ? `, ${left} to decide` : ", decided"}</span></span>
          <span className="block truncate text-sm text-mut">{draft.pairs.slice(0, 2).map((p) => `${p.name} in ${p.place.split(",")[0]}`).join(", ")}</span></span>
      </button>
      {open && <div className="border-t border-line bg-bg">
        {draft.pairs.map((p) => (
          <Line key={p.a + p.b} inside side={<Answers label={p.name} items={[["one", "One place"], ["two", "Two places"]] as const} on={mine[p.a + p.b] ?? p.answer} pick={(a) => answer(p, a)} />}>
            <Name>{p.name} <span className="font-normal text-mut">{p.place}{p.km != null && `, ${p.km < 0.1 ? "on the same spot" : `${p.km} km apart`}`}</span></Name>
            <span className="flex flex-wrap items-center gap-x-2">
              <Small>{side(p.what_a, p.score_a, p.closed_a, "The first")}. {side(p.what_b, p.score_b, p.closed_b, "The second")}</Small>
              <span className="-my-2 flex"><LookUp qid={p.qid_a} name={`the first ${p.name}`} /><LookUp qid={p.qid_b} name={`the second ${p.name}`} /></span>
            </span>
          </Line>
        ))}
      </div>}
    </div>
  );
}
