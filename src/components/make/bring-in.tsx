"use client";

import { useMemo, useRef, useState, useTransition, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { CaretDown, CaretLeft, CaretRight, Check, FileArrowUp, GoogleLogo, MapTrifold, type Icon } from "@phosphor-icons/react";
import { answersOf, columnsOf, orderOf, readFile, rowsOf, scalesOf, togetherByName, type Columns, type FileRow, type FileTable } from "@/lib/bring-in";
import { undoImport } from "@/app/import-actions";
import { answersFor, ChangeSheet, GoesCard, intoOurs, intoOwn, SameSheet, useGoes, type Answers } from "@/components/make/goes-to";
import { countWord } from "@/lib/categories";
import { isRanked, toldOf, yearsOf } from "@/lib/import-goes";
import { pastedTable } from "@/lib/paste";
import { TITLES } from "@/lib/own-lists";
import { newKey } from "@/lib/waiting";
import { wayOptions, type Way } from "@/lib/ways";
import { showToast } from "@/components/toast";
import { Sheet } from "@/components/profile/sheet";
import { FromApp } from "@/components/make/from-app";
import { Field, inputClass } from "@/components/admin/ui";
import { RatingStars } from "@/components/rating";
import { logDate } from "@/lib/log-lines";

const away = (href: string, name: string) => <a href={href} target="_blank" rel="noopener noreferrer" className="font-medium text-acc">{name}</a>;
/** Other apps and kinds of files. A new one is one more entry here, and its reader in lib/bring-in.ts or lib/history.ts. Apps of
    others have a letter in a colour of ours, never their logo. */
const SOURCES: { name: string; mark: Icon | { letter: string; colour: string }; accept: string; steps: ReactNode[] }[] = [
  { name: "Letterboxd", mark: { letter: "L", colour: "#3f7d4e" }, accept: ".zip,.csv", steps: [
    <>Open {away("https://letterboxd.com/settings/data/", "your Letterboxd data")} and sign in</>, "Tap Export your data", "Choose the zip here, without opening it",
  ] },
  { name: "Goodreads", mark: { letter: "G", colour: "#8a6a3f" }, accept: ".csv", steps: [
    <>Open {away("https://www.goodreads.com/review/import", "Import and export")} on a computer. The app can\u2019t do it</>, "Tap Export Library and wait for the link", "Choose that file here",
  ] },
  { name: "StoryGraph", mark: { letter: "S", colour: "#2f7f86" }, accept: ".csv", steps: [
    <>Open {away("https://app.thestorygraph.com", "StoryGraph")} and go to Manage account</>, "Make an export of your library and download it", "Choose that file here",
  ] },
  { name: "IMDb", mark: { letter: "I", colour: "#7d6a14" }, accept: ".csv", steps: [
    <>Open {away("https://www.imdb.com/list/ratings", "your IMDb ratings")} and sign in</>, "Tap the three dots, then Export, and download it", "Choose that file here. Your watchlist is a file of its own",
  ] },
  { name: "Google Maps", mark: GoogleLogo, accept: ".zip,.csv,.json", steps: [
    <>Open {away("https://takeout.google.com", "takeout.google.com")} and tap Deselect all.</>,
    "Tick Saved for your own lists, and Maps (your places) for starred places.",
    "Make the export. Google mails you a file; choose that one here.",
  ] },
  { name: "A map file", mark: MapTrifold, accept: ".kml,.kmz,.json,.geojson", steps: [
    <>In {away("https://www.google.com/maps/d/", "Google My Maps")}, open your map and tap the three dots next to its name.</>,
    "Tap Export to KML/KMZ and download it.",
    "Choose that file here. Files from other map apps work too.",
  ] },
];

function Mark({ of }: { of: (typeof SOURCES)[number]["mark"] }) {
  const box = "grid size-[30px] shrink-0 place-items-center rounded-tile";
  if ("letter" in of) return <span aria-hidden className={`${box} text-sm font-semibold text-white`} style={{ background: of.colour }}>{of.letter}</span>;
  const Sign = of;
  return <span aria-hidden className={`${box} bg-segb text-mut`}><Sign size={18} /></span>;
}

/** A column of the file and what it becomes. The name can't be left out: another column takes it over. */
function ColumnLine({ head, value, now, options, onPick }: { head: string; value: string; now: string; options: [string, string][]; onPick: (v: string) => void }) {
  const said = options.find(([v]) => v === now)?.[1] ?? "Leave out", look = `inline-flex min-h-9 max-w-[60%] shrink-0 items-center gap-1.5 rounded-full px-3.5 text-sm font-medium ${now ? "bg-tint text-tk" : "bg-segb text-mut"}`;
  return (
    <li className="relative flex min-h-14 items-center gap-3 border-b border-line px-4 py-1.5 last:border-b-0 has-[:focus-visible]:outline-2 has-[:focus-visible]:-outline-offset-2 has-[:focus-visible]:outline-acc">
      <span className="min-w-0 flex-1 leading-snug"><span className="block truncate text-xs text-mut">{head}</span><span className="block truncate font-medium">{value || "Empty"}</span></span>
      <span className={look} aria-hidden={now !== "name"}><span className="truncate">{said}</span>{now !== "name" && <CaretDown size={12} className="shrink-0" />}</span>
      {now !== "name" && (
        <select aria-label={`${head}: what is it?`} value={now} onChange={(e) => onPick(e.target.value)} className="absolute inset-0 w-full cursor-pointer text-base opacity-0">
          {options.map(([v, text]) => <option key={v} value={v}>{text}</option>)}
        </select>
      )}
    </li>
  );
}

/** Which lines somebody has done. We think so from the file, they decide (Alex, 29 Dec 2026). */
const whichDone = (word: string) => (word === "owned" ? "Which do you own?" : `Which have you ${word}?`);
function Ask({ title, options, now, onPick }: { title: string; options: { key: string; label: string; line?: string }[]; now: string; onPick: (key: string) => void }) {
  return (
    <fieldset className="rounded-card bg-tint p-1.5 text-tk">
      <legend className="float-left w-full px-3 pb-2 pt-2 text-[17px] font-semibold">{title}</legend>
      <div className="clear-both overflow-hidden rounded-[14px] bg-card text-ink">
        {options.map((o) => (
          <label key={o.key} className="flex min-h-[52px] cursor-pointer items-center gap-3 border-b border-line px-3.5 py-2 last:border-b-0 has-[:focus-visible]:outline-2 has-[:focus-visible]:-outline-offset-2 has-[:focus-visible]:outline-acc">
            <input type="radio" name={title} checked={now === o.key} onChange={() => onPick(o.key)} className="peer sr-only" />
            <span aria-hidden className="grid size-[22px] shrink-0 place-items-center rounded-full border-2 border-ring after:size-2.5 after:rounded-full peer-checked:border-acc peer-checked:after:bg-acc" />
            <span className="min-w-0 leading-snug"><span className="block font-medium">{o.label}</span>{o.line && <span className="block text-sm text-mut">{o.line}</span>}</span>
          </label>
        ))}
      </div>
    </fieldset>
  );
}
const PARTS = ["name", "date", "stars", "where", "city", "with", "note", "lat", "lng", "address", "url"] as const;
/** What a column is now, as the choice in "Advanced set-up": "date", "stars 10", "done yes". "" is left out. */
const partOf = (c: Columns, by: { at: number; is: string } | null, i: number): string => {
  if (by?.at === i) return `done ${by.is}`;
  const part = PARTS.find((k) => c[k] === i);
  return part === "stars" ? `stars ${c.outOf}` : part ?? "";
};
/** What somebody calls a list of things that are still to come. */
const LATER = /\b(to (see|watch|read|do|visit|try|play)|watch ?list|wish ?list|want|bucket|later|nog)\b/i;
const MOST = 5000, EXAMPLE = /^\d{1,2}[/.-]\d{1,2}[/.-]\d{2,4}/;

/** A file that may go to a list of ours. typed: the name of the list in the making. onOwn: the lines go to that one, as onSheet does; without it a new list gets the name of the file. */
export type Goes = { typed?: string; /** They were making a list of their own already, so that stays the first choice. */ own?: boolean; onOwn?: boolean; /** The list of ours they are on, and its kind: everything goes there. */ here?: { id: string; kind: string }; /** It is all in, just before its list opens. */ onDone: () => void };

/** Brings names in from a file: a spreadsheet, or one step further, a file from another app. */
export function BringIn({ onRows, onSheet, onClose, word: wordFor, goes, pasted }: { /** What they pasted already (lib/paste.ts). */ pasted?: FileTable; goes?: Goes; /** What a tick means there: "seen" for musicals. Gets what the file is called. */ word?: (file: string) => string; /** Lines to look up and check first. */ onRows?: (rows: FileRow[]) => void; /** Puts the lines of a spreadsheet on the list and says how far it is. Gives back what went wrong. */ onSheet?: (rows: FileRow[], say: (done: number) => void, /** What the file is called. */ name: string) => Promise<string | null>; onClose: () => void }) {
  const [tables, setTables] = useState<FileTable[] | null>(pasted ? [pasted] : null);
  const [at, setAt] = useState(0);
  const [cols, setCols] = useState<Columns | null>(() => (pasted ? columnsOf(pasted) : null));
  /** What stands in the field to paste in, and whether that is what is on screen now. */
  const [text, setText] = useState(""), [isText, setIsText] = useState(!!pasted);
  /** Past the spreadsheets: the choice of other files, or one of them. */
  const [other, setOther] = useState<"all" | (typeof SOURCES)[number] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, start] = useTransition();
  /** The column that says which are done. It stays an answer after somebody picked another. */
  const [byColumn, setByColumn] = useState<{ at: number; is: string } | null>(() => (typeof cols?.done === "object" ? cols.done : null));
  const show = (all: FileTable[], i: number) => {
    const guess = columnsOf(all[i]);
    // With only a name found, what each column is stands open by itself.
    setWide(guess.date < 0 && guess.stars < 0 && guess.where < 0 && guess.with < 0 && guess.note < 0 && !guess.done);
    setByColumn(typeof guess.done === "object" ? guess.done : null);
    setTables(all); setAt(i); setCols(guess);
  };
  const paste = (words: string) => { const got = pastedTable(words); if (got) { setError(null); setIsText(true); show([got.table], 0); } return !!got; };
  const pick = (file: File | undefined) => file && start(async () => {
    setError(null); setIsText(false);
    try {
      const { rows, tables: all } = await readFile(file);
      // Several lists in one file: starred places come as one of them.
      const some = [...all, ...(rows.length && all.length ? [{ name: "Starred places", cells: [] }] : [])];
      if (all.length) { setStarred(rows); show(some, 0); } else if (onRows) onRows(rows); else { setStarred(rows); show([{ name: file.name.replace(/\.[^.]+$/, ""), cells: [] }], 0); }
    } catch (e) { setError(e instanceof Error ? e.message : "This file does not open."); }
  });
  const [starred, setStarred] = useState<FileRow[]>([]);
  const table = tables?.[at];
  /** A file of Letterboxd and such, which says by itself what it all is. On a list of their own it comes in like a spreadsheet. */
  const app = goes ? tables?.find((t) => t.app)?.app : undefined;
  const names = useMemo(() => (!table || !cols ? [] : togetherByName(table.cells.length ? rowsOf(table.cells, cols) : starred).slice(0, MOST)), [table, cols, starred]);
  const width = table ? Math.max(0, ...table.cells.slice(0, 200).map((r) => r.length)) : 0, columns = Array.from({ length: width }, (_, i) => i);
  // Where they go: a list of ours when we recognise it.
  const called = goes?.typed?.trim() || table?.name || "", says = { names: [goes?.typed?.trim() ?? "", table?.name ?? ""].filter(Boolean), ranked: !!table && !!cols && isRanked(table.cells, cols.heading), heads: !table || !cols?.heading ? [] : [table.cells[0][cols.name] ?? "", ...table.cells[0].filter((_, i) => i !== cols.name)], kind: goes?.here?.kind ?? table?.kind };
  const years = useMemo(() => (table && cols ? yearsOf(table.cells, cols.heading, cols.name) : new Map<string, number>()), [table, cols]);
  const byApp = useMemo(() => (table?.app ? toldOf(table.cells) : null), [table]);
  const to = useGoes(names.map((t) => t.name), says, years, !!goes?.own, !!goes && !app && names.length > 0, goes?.here?.id, byApp), ours = to.plan?.target.to === "ours" ? to.plan.target.list : null;
  const word = ours ? countWord(ours.type) : to.plan?.target.to === "new" || !goes ? wordFor?.(table?.name ?? "") ?? "done" : goes?.here ? countWord(goes.here.kind) : "done", ways = ours && !ours.followed ? wayOptions(ours.ways) : null;
  const [picked, setPicked] = useState<Way | null>(null), way = ours?.followed ? ((ours.way ?? null) as Way | null) : ways ? picked : null;
  // The year behind a pasted name is that of the film, or when they saw the band. On a list of their own it stays as a note.
  const yearAt = isText && table && cols?.heading ? table.cells[0].indexOf("Year") : -1, asYear: Partial<Columns> = !cols || yearAt < 0 || PARTS.some((k) => cols[k] === yearAt) ? {} : ours ? (!TITLES.includes(ours.type) && cols.date < 0 ? { date: yearAt } : {}) : cols.note < 0 ? { note: yearAt } : {};
  // Only names, for a list of ours: then it is what they have done. They see it asked, and can say otherwise.
  const bareDone = !!ours && !!table?.cells.length && cols?.done === null && !names.some((t) => t.done.length) && !LATER.test(called);
  const rows = !table || !cols ? [] : table.cells.length ? rowsOf(table.cells, { ...cols, ...asYear, ...(bareDone && !("date" in asYear) && { done: "all" as const }) }) : starred;
  const things = togetherByName(rows).slice(0, MOST);
  const [sheet, setSheet] = useState<"change" | "same" | null>(null), again = useRef({ key: "", of: "" }), router = useRouter();
  // Lines that show what comes along best: the first with a date or stars, and one that is not done.
  const full = (t: (typeof things)[number]) => t.done.reduce((n, d) => Math.max(n, (d.day ? 2 : 0) + (d.rating ? 2 : 0) + (d.venue ? 1 : 0) + (d.with.length ? 1 : 0) + 1), 0);
  const some = [...things].sort((x, y) => full(y) - full(x)).slice(0, 2), open = things.find((t) => !t.done.length && !some.includes(t));
  const shown = things.filter((t) => some.includes(t) || t === open || (!open && t === things.find((x) => !some.includes(x))));
  const both = !!onSheet || !!goes, asks = both && !!table?.cells.length, now = { ...cols, ...asYear } as Columns;
  // What we recognised is one line; what each column is stands under "Advanced set-up".
  const said = !cols ? [] : ["name", cols.date >= 0 && "date", cols.stars >= 0 && "stars", cols.where >= 0 && "where", cols.where >= 0 && cols.city >= 0 && cols.city !== cols.where && "city", cols.with >= 0 && "who with", byColumn && word, cols.note >= 0 && "note"].filter(Boolean);
  const [wide, setWide] = useState(false);
  // Which are done: how many lines each answer gives.
  const doneWith = (done: Columns["done"]) => (table ? togetherByName(rowsOf(table.cells, { ...now, done })).slice(0, MOST).filter((t) => t.done.length).length : 0);
  const all = things.length, dated = !asks || byColumn ? 0 : doneWith(null), told = byColumn && asks ? doneWith(byColumn) : 0, sure = byColumn ? told : dated;
  const rest = all - sure === 1 ? "The other one stays open" : `The other ${(all - sure).toLocaleString("en")} stay open`;
  const why = now?.date >= 0 && now.stars >= 0 ? "a date or stars" : now?.date >= 0 ? "a date" : "stars", heads = byColumn && ((now.heading && table?.cells[0][byColumn.at]) || `Column ${byColumn.at + 1}`);
  const answers = [
    ...(sure > 0 && sure < all ? [{ key: "file", label: byColumn ? `The ${told.toLocaleString("en")} where \u201c${heads}\u201d ${byColumn.is ? `says ${byColumn.is}` : "is filled in"}` : `The ${dated.toLocaleString("en")} with ${why}`, line: rest }] : []),
    { key: sure === all ? "file" : "all", label: all === 1 ? "This one" : `All ${all.toLocaleString("en")}`, line: sure < all ? undefined : byColumn ? `\u201c${heads}\u201d ${byColumn.is ? `says ${byColumn.is}` : "is filled in"} everywhere` : all === 1 ? undefined : `They all have ${why}` },
    { key: "none", label: "None yet", line: dated > 0 ? "Dates and stars stay out" : undefined },
  ];
  const answer = bareDone && !sure ? "all" : !cols || cols.done === "none" ? "none" : cols.done === "all" ? "all" : sure > 0 ? "file" : "none";
  // What a column can become. What only a file of places has (a spot, a link) shows, but isn't offered.
  const partsFor = (i: number): [string, string][] => {
    const is = partOf(now, byColumn, i), scales = both ? scalesOf(table!.cells, now.heading, i) : [];
    return [["", "Leave out"], ["name", "Name"], ...(both ? [["date", "Date"], ...scales.map((n) => [`stars ${n}`, `Stars, out of ${n}`]), ["where", "Where"], ...(now.where >= 0 ? [["city", "City"]] : []), ["with", "Who with"],
      ...answersOf(table!.cells, now.heading, i).map((v) => [`done ${v}`, `${word[0].toUpperCase()}${word.slice(1)} when \u201c${v}\u201d`])] as [string, string][] : []), ["note", "Note"],
      ...(["lat", "lng", "address", "url"].includes(is) ? [[is, { lat: "Latitude", lng: "Longitude", address: "Address", url: "Link" }[is]!] as [string, string]] : is === "city" && now.where < 0 ? [["city", "City"] as [string, string]] : [])];
  };
  const become = (i: number, v: string) => {
    const was = byColumn?.at === i, next = { ...now, done: was && typeof now.done === "object" ? null : now.done };
    for (const k of PARTS) if (next[k] === i) next[k] = -1;
    if (was) setByColumn(null);
    const [part, rest] = [v.split(" ")[0], v.slice(v.indexOf(" ") + 1)];
    if (part === "done") { const by = { at: i, is: rest }; setByColumn(by); next.done = by; }
    else if (part) next[part as (typeof PARTS)[number]] = i;
    if (part === "stars") next.outOf = Number(rest);
    next.order = next.date < 0 ? "dmy" : part === "date" ? orderOf(table!.cells, next.heading, i) : next.order;
    setCols(next);
  };
  const [done, setDone] = useState<number | null>(null);
  const add = (said: Answers) => start(async () => {
    const plan = to.plan;
    if (!plan) return;
    setError(null);
    if (plan.target.to !== "ours") {
      const r = await intoOwn(plan.target, things, called || "My list", says.ranked, setDone);
      setDone(null);
      if ("error" in r) return setError(r.error);
      goes?.onDone(); onClose();
      router.push(`/l/${r.slug}`);
      return showToast(r.short ? { title: "Some did not come along", line: "Bring in the file again on the list" } : { title: `${things.length.toLocaleString("en")} added` });
    }
    // A second try with the same file and list goes on where the first one stopped.
    const of = `${plan.target.list.id} ${way} ${things.length} ${called}`;
    if (again.current.of !== of) again.current = { key: newKey(), of };
    const { key } = again.current, r = await intoOurs(key, plan, things, said, way, called, setDone);
    setDone(null);
    if ("error" in r) return setError(r.error);
    goes?.onDone(); onClose();
    router.push(`/l/${plan.target.list.slug}`);
    showToast({ title: `${r.n.toLocaleString("en")} added`, stay: 12_000, action: { label: "Undo", run: () => void undoImport(key).then((u) => showToast(u.ok ? { title: "All of it is taken back" } : { title: "That didn\u2019t work", line: u.error }), () => showToast({ title: "No connection", line: "Try again" })) } });
  });
  const near = to.plan?.sorted?.near ?? [];
  const bring = () => {
    if (goes && !(goes.onOwn && to.plan?.target.to === "new")) return near.length ? setSheet("same") : add(answersFor(near));
    if (!onSheet) return onRows?.(rows);
    const names = new Set(things.map((t) => t.name));
    start(async () => {
      setError(null);
      const wrong = await onSheet(rows.filter((r) => names.has(r.name)), setDone, table?.name ?? "");
      setDone(null);
      if (wrong) setError(wrong); else onClose();
    });
  };
  const upload = (accept: string, words = "Choose a file") => (
    <>
      <label className="btn relative flex min-h-12 cursor-pointer items-center justify-center gap-2 px-5 has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-acc">
        <FileArrowUp size={21} aria-hidden />{busy ? "Reading" : words}
        <input type="file" disabled={busy} accept={accept} onChange={(e) => { pick(e.target.files?.[0]); e.target.value = ""; }} className="absolute inset-0 cursor-pointer opacity-0" />
      </label>
      {error && <p role="alert" className="text-sm font-medium text-[var(--motor-deep)]">{error}</p>}
    </>
  );
  const go = (to: typeof other) => { setError(null); setOther(to); };
  const back = (to: typeof other) => <button type="button" onClick={() => go(to)} className="-my-2 inline-flex min-h-11 items-center gap-1 justify-self-start font-medium text-mut"><CaretLeft size={16} aria-hidden />Back</button>;
  if (app && goes) return <FromApp app={app} tables={tables!} onDone={goes.onDone} onClose={onClose} />;
  return (<>
    <Sheet title={table ? (isText ? "Bring in your list" : table.cells.length ? "Bring in a spreadsheet" : "Bring in a file") : !other ? "Bring in a lot at once" : other === "all" ? "From another app" : other.name} onClose={onClose} foot={table && cols ? () => (
      <>
        <button type="button" disabled={busy} onClick={() => (pasted && isText ? onClose() : setTables(null))} className="min-h-12 rounded-button bg-segb px-5 font-medium">{isText ? (pasted ? "Cancel" : "Back") : "Other file"}</button>
        <button type="button" disabled={!things.length || busy || (!!goes && !to.plan) || to.looking || (both && now.order === null)} onClick={bring} className="btn min-w-0 flex-1 px-5 disabled:opacity-50">
          {busy ? (done ? `${done.toLocaleString("en")} of ${things.length.toLocaleString("en")}` : goes ? "Adding" : "Bringing them in") : `${goes ? "Add" : "Bring in"} ${things.length.toLocaleString("en")}`}</button>
      </>
    ) : null}>
      {(!table || !cols) && !other ? (
        <div className="grid gap-4 px-1 pb-1">
          <label className="grid gap-1.5"><span className="font-medium">Paste your list</span>
            <textarea rows={5} value={text} onChange={(e) => setText(e.target.value)} onPaste={(e) => { const words = e.clipboardData.getData("text/plain"); if (!text.trim() && paste(words)) { e.preventDefault(); setText(words); } }}
              placeholder={"One on each line, such as\nParasite 9\nPast Lives 8.5"} autoComplete="off" className={`${inputClass} py-2.5`} /></label>
          {text.trim().includes("\n") && <button type="button" onClick={() => paste(text)} className="btn min-h-12 px-5">Next</button>}
          <div className="grid gap-1.5"><span className="font-medium">Or a spreadsheet</span>{upload(".csv,.tsv,.txt,.xlsx,.zip")}</div>
          <button type="button" onClick={() => go("all")} className="-my-1 flex min-h-11 items-center justify-center gap-1 text-sm font-medium text-acc">From Letterboxd, Goodreads or another app<CaretRight size={14} className="shrink-0" aria-hidden /></button>
        </div>
      ) : (!table || !cols) && other === "all" ? (
        <div className="grid gap-4 px-1 pb-1">
          {back(null)}
          <ul className="overflow-hidden rounded-card border border-edge bg-card">
            {SOURCES.map((s) => (
              <li key={s.name} className="border-b border-line last:border-b-0">
                <button type="button" onClick={() => go(s)} className="flex min-h-[54px] w-full items-center gap-3 px-4 text-left hover:bg-bg focus-visible:-outline-offset-2">
                  <Mark of={s.mark} /><span className="min-w-0 flex-1 font-medium">{s.name}</span>
                  <CaretRight size={16} className="shrink-0 text-mut" aria-hidden />
                </button>
              </li>
            ))}
          </ul>
        </div>
      ) : (!table || !cols) && other && other !== "all" ? (
        <div className="grid gap-4 px-1 pb-1">
          {back("all")}
          <ol className="grid gap-3.5">{other.steps.map((s, i) => <li key={i} className="flex gap-3"><span aria-hidden className="grid size-7 shrink-0 place-items-center rounded-full bg-tint text-sm font-semibold text-tk">{i + 1}</span><span className="min-w-0 flex-1 pt-0.5 leading-snug">{s}</span></li>)}</ol>
          {upload(other.accept, "Choose the file")}
        </div>
      ) : (
        <div className="grid gap-4 px-1 pb-1">
          {tables!.length > 1 && (
            <Field label="Which list"><select value={at} onChange={(e) => show(tables!, Number(e.target.value))} className={inputClass}>{tables!.map((t, i) => <option key={i} value={i}>{t.name}</option>)}</select></Field>
          )}
          {goes && things.length > 0 && <GoesCard plan={to.plan} name={called || "My list"} count={things.length} looking={to.looking} onChange={() => setSheet("change")} />}
          {goes && to.error && <p role="alert" className="-mt-2 px-1 text-sm font-medium text-bad">{to.error}</p>}
          {!goes && asks && said.length > 1 && (
            <div className="rounded-card border border-edge bg-card px-4 py-2.5 leading-snug"><b className="block font-medium">We found {said.length} details</b><span className="block text-sm text-mut first-letter:uppercase">{said.join(", ")}</span></div>
          )}
          {asks && now.date >= 0 && orderOf(table!.cells, now.heading, now.date) === null && (
            <div className="rounded-card bg-tint p-3.5 text-tk">
              <p className="mb-2 font-medium" id="which-way">What is {EXAMPLE.exec(table!.cells.map((r) => r[now.date] ?? "").find((v) => EXAMPLE.test(v) && !/^(\d+)\D\1\D/.test(v)) ?? "")?.[0] ?? "3/4/2026"}?</p>
              <div className="flex gap-2" role="group" aria-labelledby="which-way">{(["dmy", "mdy"] as const).map((o) => <button key={o} type="button" aria-pressed={now.order === o} onClick={() => setCols({ ...now, order: o })} className={`min-h-11 flex-1 rounded-button px-3 font-medium ${now.order === o ? "btn" : "bg-card text-ink"}`}>{o === "dmy" ? "Day first" : "Month first"}</button>)}</div>
            </div>
          )}
          {ways && all > 0 && <Ask title="What did you do with them?" options={ways.map((w) => ({ key: w.way ?? "", label: w.label }))} now={picked ?? ""} onPick={(k) => setPicked((k || null) as Way | null)} />}
          {asks && all > 0 && now.order !== null && !(ways && sure === all) && <Ask title={whichDone(word)} options={answers} now={answer} onPick={(k) => setCols({ ...now, done: k === "all" || k === "none" ? k : byColumn })} />}
          <section aria-labelledby="comes-in">
            <h3 id="comes-in" className="mb-1.5 px-1 text-sm font-medium text-mut">This is how it comes in</h3>
            <ul className="overflow-hidden rounded-card border border-edge bg-card">
              {shown.map((t) => {
                const [d] = t.done, day = d?.day && now.order !== null ? logDate({ year: d.day.year, month: d.day.month ?? null, day: d.day.day ?? null }) : null;
                return (
                  <li key={t.name} className="flex min-h-[60px] items-center gap-3 border-b border-line px-4 py-2 last:border-b-0">
                    <span className="min-w-0 flex-1 leading-snug"><b className="line-clamp-1 font-medium">{t.name}</b>
                      {asks && (day || d?.rating) && <span className="flex items-center gap-2 text-sm text-mut">{day}{d?.rating && <RatingStars value={d.rating} />}</span>}
                      {asks && d?.venue && <span className="line-clamp-1 text-sm text-mut">{[d.venue.name, d.venue.city].filter(Boolean).join(", ")}</span>}
                      {asks && !!d?.with.length && <span className="line-clamp-1 text-sm text-mut">With {d.with.join(", ")}</span>}
                      {t.note && <span className="line-clamp-1 text-sm text-mut">{t.note}</span>}</span>
                    {asks && <span role="img" aria-label={d ? "Done" : "Not done"} className={`grid size-[26px] shrink-0 place-items-center rounded-tick border-2 ${d ? "ticked" : "border-ring text-transparent"}`}><Check size={16} weight="bold" aria-hidden /></span>}
                  </li>
                );
              })}
              {!things.length && <li className="px-4 py-4 text-sm text-mut">No names in this column</li>}
            </ul>
          </section>
          {rows.length > 0 && things.length === MOST && <p className="px-1 text-sm text-mut">A list holds up to 5,000 things, so these are the first.</p>}
          {error && <p role="alert" className="px-1 text-sm font-medium text-bad">{error}</p>}
          {width > 1 && table && (
            <details open={wide} onToggle={(e) => setWide(e.currentTarget.open)} className="group">
              <summary className="flex min-h-11 cursor-pointer list-none items-center px-1 font-medium [&::-webkit-details-marker]:hidden"><span className="flex-1">Advanced set-up</span><CaretDown size={16} className="text-mut group-open:rotate-180" aria-hidden /></summary>
              <p className="mb-2 px-1 text-sm text-mut">The first line, and what each part becomes</p>
              <ul className="overflow-hidden rounded-card border border-edge bg-card">
                {columns.map((i) => <ColumnLine key={i} head={(now.heading && table.cells[0][i]) || `Column ${i + 1}`} value={table.cells[now.heading ? 1 : 0]?.[i] ?? ""} now={partOf(now, byColumn, i)} options={partsFor(i)} onPick={(v) => become(i, v)} />)}
              </ul>
            </details>
          )}
        </div>
      )}
    </Sheet>
    {sheet === "change" && to.plan && <ChangeSheet plan={to.plan} first={to.first} onGo={(t) => void to.go(t)} onClose={() => setSheet(null)} />}
    {sheet === "same" && <SameSheet near={near} count={things.length} busy={busy ? (done ? `${done.toLocaleString("en")} of ${things.length.toLocaleString("en")}` : "Adding") : null} error={error} onAdd={add} onClose={() => setSheet(null)} />}
  </>);
}
