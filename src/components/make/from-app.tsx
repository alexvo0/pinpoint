"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { listsYouMade, undoImport } from "@/app/import-actions";
import { removeOwnList } from "@/app/own-list-actions";
import { intoOurs, intoOwn, planTitles, SameSheet, type Answers, type Plan } from "@/components/make/goes-to";
import { Sheet } from "@/components/profile/sheet";
import { Switch } from "@/components/switch";
import { showToast } from "@/components/toast";
import { appThings, columnsOf, rowsOf, togetherByName, type FileTable } from "@/lib/bring-in";
import { toldOf, yearsOf } from "@/lib/import-goes";
import { newKey } from "@/lib/waiting";

const NOUN: Record<string, [string, string]> = { film: ["film", "films"], book: ["book", "books"], series: ["series", "series"], video_game: ["game", "games"] };
const num = (n: number) => n.toLocaleString("en"), count = (n: number, [one, more]: [string, string]) => `${num(n)} ${n === 1 ? one : more}`;
const andThen = (all: string[]) => all.join(", ").replace(/, ([^,]*)$/, " and $1");

/** What somebody kept in Letterboxd, Goodreads and such: they say what comes along (Alex, 2 Jan 2027), and the rest we know. */
export function FromApp({ app, tables, onDone, onClose }: { app: string; tables: FileTable[]; onDone: () => void; onClose: () => void }) {
  const parts = useMemo(() => tables.filter((t) => t.app && t.kind).map((t) => {
    const things = appThings(t);
    return { kind: t.kind!, name: t.name, things, done: things.filter((x) => x.done.length), later: things.filter((x) => !x.done.length), years: yearsOf(t.cells, true, 0), told: toldOf(t.cells) };
  }), [tables]);
  const lists = useMemo(() => tables.filter((t) => !t.app), [tables]);
  const has = (test: (d: (typeof parts)[number]["things"][number]["done"][number]) => unknown) => (p: (typeof parts)[number]) => p.done.some((x) => x.done.some(test));
  const later = parts.reduce((n, p) => n + p.later.length, 0), notes = parts.reduce((n, p) => n + p.done.filter((x) => x.note).length, 0);
  const choices = [
    ...parts.filter((p) => p.done.length).map((p) => { const w = [has((d) => d.day)(p) && "dates", has((d) => d.rating)(p) && "stars"].filter(Boolean); return { key: p.kind, label: `${count(p.done.length, NOUN[p.kind])} you ${p.kind === "film" ? "saw" : p.kind === "book" ? "read" : p.kind === "series" ? "watched" : "played"}`, line: w.length ? `With ${w.join(" and ")}` : null }; }),
    ...(later ? [{ key: "later", label: parts.some((p) => p.kind === "book") ? `${num(later)} you want to read` : `${num(later)} on your watchlist`, line: "To For later" }] : []),
    ...(notes ? [{ key: "notes", label: count(notes, ["review", "reviews"]), line: "As notes, only you see them" }] : []),
    ...(lists.length ? [{ key: "lists", label: count(lists.length, ["list", "lists"]), line: "As lists of your own" }] : []),
  ];
  const [off, setOff] = useState<Set<string>>(() => new Set(["lists"])), on = (key: string) => !off.has(key) && choices.some((c) => c.key === key);
  const turn = (key: string) => setOff((was) => { const now = new Set(was); if (!now.delete(key)) now.add(key); return now; });
  const go = parts.map((p) => ({ ...p, things: [...(on(p.kind) ? p.done : []), ...(on("later") ? p.later : [])].map((x) => (on("notes") ? x : { ...x, note: undefined })) })).filter((p) => p.things.length);
  const total = go.reduce((n, p) => n + p.things.length, 0);

  // Looked up while they read what is in it, so that the button has little left to do.
  const plans = useRef(new Map<string, Promise<Plan | { error: string }>>());
  const planOf = (p: (typeof parts)[number]) => {
    const had = plans.current.get(p.kind);
    if (had) return had;
    const ask = planTitles(p.kind, parts.find((x) => x.kind === p.kind)!.things.map((t) => t.name), p.years, p.told);
    plans.current.set(p.kind, ask);
    void ask.then((r) => { if ("error" in r) plans.current.delete(p.kind); });
    return ask;
  };
  const first = useRef(planOf);
  useEffect(() => { for (const p of parts) void first.current(p); }, [parts]);

  const [busy, setBusy] = useState<string | null>(null), [error, setError] = useState<string | null>(null), router = useRouter();
  /** Names that come close, one kind after the other: a film and a series can have the same name. */
  const [ask, setAsk] = useState<{ at: number; go: typeof go; plans: Plan[]; said: Answers[] } | null>(null);
  // The same keys on a second try, so it goes on where it stopped.
  const keys = useRef(new Map<string, string>()), made = useRef<string[]>([]);
  const wrong = (words: string) => { setBusy(null); setError(words); };
  const start = async () => {
    setError(null); setBusy("Looking them up");
    const got: Plan[] = [], to: typeof go = [];
    for (const p of go) {
      const r = await planOf(p);
      if ("error" in r) return wrong(r.error);
      // Letterboxd has short series among its films ("The Queen's Gambit"): what is no film we know, but is such a series, goes to Series.
      const own = new Set(p.things.map((t) => t.name)), fresh = app === "Letterboxd" ? (r.sorted?.fresh ?? []).filter((n) => own.has(n)) : [], s = fresh.length ? await planTitles("series", fresh, p.years, p.told) : null;
      const series = s && !("error" in s) && s.sorted ? s : null, moved = (t: { name: string }) => !!series?.sorted?.sure.has(t.name), stays = p.things.filter((t) => !moved(t));
      if (stays.length) { to.push({ ...p, things: stays }); got.push(nearOf(r, stays.map((t) => t.name))); }
      if (series && stays.length < p.things.length) { to.push({ ...p, kind: "series", name: "Series", things: p.things.filter(moved) }); got.push(nearOf(series, [])); }
    }
    await next({ at: -1, go: to, plans: got, said: [] });
  };
  const next = async (now: NonNullable<typeof ask>, answer?: Answers) => {
    const said = answer ? [...now.said, answer] : now.said;
    let at = now.at + 1;
    for (; at < now.plans.length && !now.plans[at].sorted?.near.length; at++) said.push({});
    if (at < now.plans.length) { setBusy(null); return setAsk({ ...now, at, said }); }
    await add(now.go, now.plans, said);
  };
  const add = async (go: NonNullable<typeof ask>["go"], all: Plan[], said: Answers[]) => {
    setError(null); setBusy("Adding");
    let n = 0, before = 0, to: string | null = null;
    for (const [i, p] of go.entries()) {
      const plan = all[i], key = keys.current.get(p.kind) ?? newKey();
      keys.current.set(p.kind, key);
      const r = await intoOurs(key, plan, p.things, said[i], null, "", (done) => setBusy(`${num(before + done)} of ${num(total)}`));
      if ("error" in r) return wrong(r.error);
      n += r.n; before += p.things.length;
      if (plan.target.to === "ours") to ??= plan.target.list.slug;
    }
    let short = false, onto = false;
    if (on("lists")) {
      const mine = await listsYouMade().catch(() => null);
      if (!mine) return wrong("No connection. Try again.");
      for (const [i, t] of lists.entries()) {
        setBusy(`List ${i + 1} of ${lists.length}`);
        // The same file once more: what is new goes on the list they have.
        const had = mine.find((l) => l.name === t.name.slice(0, 120)), c = columnsOf(t);
        const r = await intoOwn(had ? { to: "mine", list: had } : { to: "new" }, togetherByName(rowsOf(t.cells, c)), t.name, /\b(top|rank(ed|ing)?)\b/i.test(t.name), () => {}, { kind: parts[0]?.kind ?? "film", years: yearsOf(t.cells, c.heading, c.name) });
        if ("error" in r) { if (!total && !made.current.length) return wrong(r.error); short = true; continue; }
        if (had) onto = true; else made.current.push(r.id);
        short ||= r.short; to ??= r.slug;
      }
    }
    setAsk(null); onDone(); onClose();
    if (to) router.push(`/l/${to}`);
    const back = { keys: [...keys.current.values()], lists: [...made.current] }, more = on("lists") ? count(lists.length, ["list", "lists"]) : "";
    const undo = async () => {
      const r = [];
      for (const key of back.keys) r.push(await undoImport(key));
      for (const id of back.lists) r.push(await removeOwnList(id));
      const no = r.find((x) => !x.ok);
      showToast(no && !no.ok ? { title: "That didn\u2019t work", line: no.error } : { title: "All of it is taken back", ...(onto && { line: "Except on lists you had already" }) });
    };
    showToast({ title: `${andThen([...(n ? [go.length === 1 ? count(n, NOUN[go[0].kind]) : num(n)] : []), ...(more ? [more] : [])])} added`, ...(short && { line: "Some of your lists did not come along" }), stay: 12_000,
      action: { label: "Undo", run: () => void undo().catch(() => showToast({ title: "No connection", line: "Try again" })) } });
  };
  const names = go.map((p) => p.name), label = names.length ? `Add to ${andThen(names)}` : on("lists") ? `Add ${count(lists.length, ["list", "lists"])}` : "Add";
  const near = ask?.plans[ask.at]?.sorted?.near ?? [];
  return (<>
    <Sheet title={`Your ${app}`} onClose={onClose} foot={() => <button type="button" disabled={!!busy || (!total && !on("lists"))} onClick={() => void start()} className="btn min-h-12 min-w-0 flex-1 px-5 disabled:opacity-50"><span aria-live="polite">{busy ?? label}</span></button>}>
      <ul className="mb-3 overflow-hidden rounded-card border border-edge bg-card">
        {choices.map((c) => (
          <li key={c.key} className="border-b border-line last:border-b-0">
            <button type="button" role="switch" aria-checked={on(c.key)} disabled={!!busy || (c.key === "notes" && !parts.some((p) => on(p.kind)))} onClick={() => turn(c.key)} className="flex min-h-[60px] w-full items-center gap-3 px-4 text-left focus-visible:-outline-offset-2 disabled:opacity-60">
              <span className="min-w-0 flex-1 py-2 leading-snug"><b className="block font-medium">{c.label}</b>{c.line && <span className="block text-sm text-mut">{c.line}</span>}</span><Switch on={on(c.key)} />
            </button>
          </li>
        ))}
      </ul>
      {error && !ask && <p role="alert" className="mb-3 px-1 text-sm font-medium text-bad">{error}</p>}
    </Sheet>
    {ask && <SameSheet key={ask.at} near={near} count={total} verb={ask.plans.slice(ask.at + 1).some((p) => p.sorted?.near.length) ? "Next" : undefined} busy={busy} error={error} onAdd={(said) => void next(ask, said)} onClose={() => { setAsk(null); setBusy(null); }} />}
  </>);
}

/** Only names that come along are asked about. */
function nearOf(plan: Plan, names: string[]): Plan {
  const here = new Set(names);
  return plan.sorted ? { ...plan, sorted: { ...plan.sorted, near: plan.sorted.near.filter((n) => here.has(n.name)) } } : plan;
}
