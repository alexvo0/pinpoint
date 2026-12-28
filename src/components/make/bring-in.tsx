"use client";

import { useState, useTransition, type ReactNode } from "react";
import { CaretDown, CaretLeft, CaretRight, Check, FileArrowUp, GoogleLogo, MapTrifold, type Icon } from "@phosphor-icons/react";
import { answersOf, guessColumns, orderOf, readFile, rowsOf, scalesOf, togetherByName, type Columns, type FileRow, type FileTable } from "@/lib/bring-in";
import { Sheet } from "@/components/profile/sheet";
import { Field, inputClass } from "@/components/admin/ui";
import { RatingStars } from "@/components/rating";
import { logDate } from "@/lib/log-lines";

const away = (href: string, name: string) => <a href={href} target="_blank" rel="noopener noreferrer" className="font-medium text-acc">{name}</a>;
/** Everything but a spreadsheet. A new kind of file is one more entry here, and its reader in lib/bring-in.ts. */
const SOURCES: { name: string; line: string; Icon: Icon; accept: string; steps: ReactNode[] }[] = [
  { name: "Google Maps", line: "Your saved and starred places", Icon: GoogleLogo, accept: ".zip,.csv,.json", steps: [
    <>Open {away("https://takeout.google.com", "takeout.google.com")} and tap Deselect all.</>,
    "Tick Saved for your own lists, and Maps (your places) for starred places.",
    "Make the export. Google mails you a file; choose that one here.",
  ] },
  { name: "A map file", line: "KML or GeoJSON, such as from Google My Maps", Icon: MapTrifold, accept: ".kml,.kmz,.json,.geojson", steps: [
    <>In {away("https://www.google.com/maps/d/", "Google My Maps")}, open your map and tap the three dots next to its name.</>,
    "Tap Export to KML/KMZ and download it.",
    "Choose that file here. Files from other map apps work too.",
  ] },
];

/** One detail of what comes in, with the column it comes from. */
function Detail({ label, value, onPick, options }: { label: string; value: string; onPick: (v: string) => void; options: [string, string][] }) {
  return (
    <li className="relative flex min-h-14 items-center gap-3 border-b border-line px-4 last:border-b-0 has-[:focus-visible]:outline-2 has-[:focus-visible]:-outline-offset-2 has-[:focus-visible]:outline-acc">
      <span className="w-16 shrink-0 text-mut" aria-hidden>{label}</span>
      <span className="min-w-0 flex-1 truncate font-medium" aria-hidden>{options.find(([v]) => v === value)?.[1] ?? options[0]?.[1]}</span>
      <CaretDown size={14} className="shrink-0 text-mut" aria-hidden />
      <select aria-label={label} value={value} onChange={(e) => onPick(e.target.value)} className="absolute inset-0 w-full cursor-pointer text-base opacity-0">
        {options.map(([v, text]) => <option key={v} value={v}>{text}</option>)}
      </select>
    </li>
  );
}
const MOST = 5000, EXAMPLE = /^\d{1,2}[/.-]\d{1,2}[/.-]\d{2,4}/;

/** Brings names in from a file: a spreadsheet, or one step further, a file from another app. */
export function BringIn({ onRows, onSheet, onClose }: { /** Lines to look up and check first. */ onRows: (rows: FileRow[]) => void; /** Puts the lines of a spreadsheet on the list and says how far it is. Gives back what went wrong. */ onSheet?: (rows: FileRow[], say: (done: number) => void, /** What the file is called. */ name: string) => Promise<string | null>; onClose: () => void }) {
  const [tables, setTables] = useState<FileTable[] | null>(null);
  const [at, setAt] = useState(0);
  const [cols, setCols] = useState<Columns | null>(null);
  /** Past the spreadsheets: the choice of other files, or one of them. */
  const [other, setOther] = useState<"all" | (typeof SOURCES)[number] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, start] = useTransition();
  const show = (all: FileTable[], i: number) => { setMore(false); setWide(false); setTables(all); setAt(i); setCols(guessColumns(all[i].cells)); };
  const pick = (file: File | undefined) => file && start(async () => {
    setError(null);
    try {
      const { rows, tables: all } = await readFile(file);
      // Several lists in one file: starred places come as one of them.
      const some = [...all, ...(rows.length && all.length ? [{ name: "Starred places", cells: [] }] : [])];
      if (all.length) { setStarred(rows); show(some, 0); } else onRows(rows);
    } catch (e) { setError(e instanceof Error ? e.message : "This file does not open."); }
  });
  const [starred, setStarred] = useState<FileRow[]>([]);
  const table = tables?.[at];
  const rows = !table || !cols ? [] : table.cells.length ? rowsOf(table.cells, cols) : starred;
  const width = table ? Math.max(0, ...table.cells.slice(0, 200).map((r) => r.length)) : 0, columns = Array.from({ length: width }, (_, i) => i);
  const label = (i: number) => (cols?.heading && table?.cells[0][i]) || `Column ${i + 1}: ${(table?.cells[cols?.heading ? 1 : 0]?.[i] ?? "").slice(0, 30) || "empty"}`;
  const things = togetherByName(rows).slice(0, MOST);
  // Lines that show what comes along best: the first with a date or stars, and one that is not done.
  const full = (t: (typeof things)[number]) => t.done.reduce((n, d) => Math.max(n, (d.day ? 2 : 0) + (d.rating ? 2 : 0) + (d.venue ? 1 : 0) + (d.with.length ? 1 : 0) + 1), 0);
  const some = [...things].sort((x, y) => full(y) - full(x)).slice(0, 2), open = things.find((t) => !t.done.length && !some.includes(t));
  const shown = things.filter((t) => some.includes(t) || t === open || (!open && t === things.find((x) => !some.includes(x))));
  const asks = !!onSheet && width > 1, now = cols as Columns;
  // Where and who with stand there when the file has them; for any other file they are one tap away.
  // What we recognised is one line; the columns behind it open by themselves when there is only a name.
  const said = !cols ? [] : ["name", cols.date >= 0 && "date", cols.stars >= 0 && "stars", cols.where >= 0 && "where", cols.where >= 0 && cols.city >= 0 && cols.city !== cols.where && "city", cols.with >= 0 && "who with", typeof cols.done === "object" && cols.done && "done", cols.note >= 0 && "tip"].filter(Boolean);
  const [wide, setWide] = useState(false), folded = asks && !wide && said.length > 1;
  const [more, setMore] = useState(false), rest = asks && !more && (now.where < 0 || now.with < 0);
  const choose = (not: number[]): [string, string][] => [["-1", "Leave out"], ...columns.filter((i) => !not.includes(i)).map((i): [string, string] => [String(i), label(i)])];
  const [done, setDone] = useState<number | null>(null);
  const bring = () => {
    if (!onSheet) return onRows(rows);
    const names = new Set(things.map((t) => t.name));
    start(async () => {
      setError(null);
      const wrong = await onSheet(rows.filter((r) => names.has(r.name)), setDone, table?.name ?? "");
      setDone(null);
      if (wrong) setError(wrong); else onClose();
    });
  };
  const upload = (accept: string) => (
    <>
      <label className="btn relative flex min-h-12 cursor-pointer items-center justify-center gap-2 px-5 has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-acc">
        <FileArrowUp size={21} aria-hidden />{busy ? "Reading" : "Choose a file"}
        <input type="file" disabled={busy} accept={accept} onChange={(e) => { pick(e.target.files?.[0]); e.target.value = ""; }} className="absolute inset-0 cursor-pointer opacity-0" />
      </label>
      {error && <p role="alert" className="text-sm font-medium text-[var(--motor-deep)]">{error}</p>}
    </>
  );
  const go = (to: typeof other) => { setError(null); setOther(to); };
  const back = (to: typeof other) => <button type="button" onClick={() => go(to)} className="-my-2 inline-flex min-h-11 items-center gap-1 justify-self-start font-medium text-mut"><CaretLeft size={16} aria-hidden />Back</button>;
  return (
    <Sheet title={table ? (table.cells.length ? "Bring in a spreadsheet" : "Bring in a file") : !other ? "Bring in a spreadsheet" : other === "all" ? "Import other files" : other.name} onClose={onClose}>
      {(!table || !cols) && !other ? (
        <div className="grid gap-4 px-1 pb-1">
          <p className="text-mut">Excel or CSV, with one thing on each line. From Google Sheets: File, Download, CSV.</p>
          {upload(".csv,.tsv,.txt,.xlsx")}
          <button type="button" onClick={() => go("all")} className="-my-1 min-h-11 text-sm font-medium text-mut">Import other files (e.g. Google Maps)</button>
        </div>
      ) : (!table || !cols) && other === "all" ? (
        <div className="grid gap-4 px-1 pb-1">
          {back(null)}
          <ul className="overflow-hidden rounded-card border border-edge bg-card">
            {SOURCES.map((s) => (
              <li key={s.name} className="border-b border-line last:border-b-0">
                <button type="button" onClick={() => go(s)} className="flex min-h-16 w-full items-center gap-3 px-4 text-left hover:bg-bg">
                  <s.Icon size={22} className="shrink-0 text-mut" aria-hidden />
                  <span className="min-w-0 flex-1 py-2"><span className="block font-medium">{s.name}</span><span className="block text-sm text-mut">{s.line}</span></span>
                  <CaretRight size={16} className="shrink-0 text-mut" aria-hidden />
                </button>
              </li>
            ))}
          </ul>
        </div>
      ) : (!table || !cols) && other && other !== "all" ? (
        <div className="grid gap-4 px-1 pb-1">
          {back("all")}
          <ol className="grid list-decimal gap-1.5 pl-5 text-mut">{other.steps.map((s, i) => <li key={i}>{s}</li>)}</ol>
          {upload(other.accept)}
        </div>
      ) : (
        <div className="grid gap-4 px-1 pb-1">
          {tables!.length > 1 && (
            <Field label="Which list"><select value={at} onChange={(e) => show(tables!, Number(e.target.value))} className={inputClass}>{tables!.map((t, i) => <option key={i} value={i}>{t.name}</option>)}</select></Field>
          )}
          {folded && (
            <div className="flex min-h-14 items-center gap-3 rounded-card border border-edge bg-card px-4 py-2.5">
              <span className="min-w-0 flex-1 leading-snug"><b className="block font-medium">We found {said.length} details</b><span className="block text-sm text-mut first-letter:uppercase">{said.join(", ")}</span></span>
              <button type="button" onClick={() => setWide(true)} className="-mr-2 min-h-11 shrink-0 px-2 font-medium text-acc">Change</button>
            </div>
          )}
          {!folded && width > 1 && table && (
            <ul className="overflow-hidden rounded-card border border-edge bg-card">
              <Detail label="Name" value={String(now.name)} options={columns.map((i) => [String(i), label(i)])} onPick={(v) => setCols({ ...now, name: Number(v) })} />
              {onSheet && <Detail label="Date" value={String(now.date)} options={[["-1", "Leave out"], ...columns.filter((i) => i !== now.name).map((i): [string, string] => [String(i), label(i)])]}
                onPick={(v) => setCols({ ...now, date: Number(v), order: Number(v) < 0 ? "dmy" : orderOf(table.cells, now.heading, Number(v)) })} />}
              {onSheet && <Detail label="Stars" value={now.stars < 0 ? "-1" : `${now.stars} ${now.outOf}`}
                options={[["-1", "Leave out"], ...columns.filter((i) => i !== now.name && i !== now.date).flatMap((i) => scalesOf(table.cells, now.heading, i).map((n): [string, string] => [`${i} ${n}`, `${label(i)}, out of ${n}`]))]}
                onPick={(v) => { const [stars, outOf] = v.split(" ").map(Number); setCols({ ...now, stars, outOf: outOf ?? 5 }); }} />}
              {onSheet && <Detail label="Done" value={now.done === null ? "none" : now.done === "all" ? "all" : JSON.stringify(now.done)}
                options={[["none", now.date >= 0 || now.stars >= 0 ? "Lines with a date or stars" : "None of them yet"], ["all", "All of them"],
                  ...columns.filter((i) => i !== now.name && i !== now.date && i !== now.stars).flatMap((i) => answersOf(table.cells, now.heading, i).map((is): [string, string] => [JSON.stringify({ at: i, is }), `${label(i)} is \u201c${is}\u201d`]))]}
                onPick={(v) => setCols({ ...now, done: v === "none" ? null : v === "all" ? "all" : JSON.parse(v) })} />}
              {onSheet && (more || now.where >= 0) && <Detail label="Where" value={String(now.where)} options={choose([now.name]).map(([v, t]) => [v, Number(v) >= 0 && now.city >= 0 && Number(v) !== now.city ? `${t}, ${label(now.city)}` : t])} onPick={(v) => setCols({ ...now, where: Number(v) })} />}
              {onSheet && (more || now.with >= 0) && <Detail label="With" value={String(now.with)} options={choose([now.name])} onPick={(v) => setCols({ ...now, with: Number(v) })} />}
              <Detail label="Tip" value={String(now.note)} options={[["-1", "Leave out"], ...columns.filter((i) => i !== now.name).map((i): [string, string] => [String(i), label(i)])]} onPick={(v) => setCols({ ...now, note: Number(v) })} />
              {rest && <li><button type="button" onClick={() => setMore(true)} className="min-h-12 w-full px-4 text-left font-medium text-acc">{now.where < 0 && now.with < 0 ? "Where and who with" : now.where < 0 ? "Where" : "Who with"}</button></li>}
            </ul>
          )}
          {asks && now.date >= 0 && orderOf(table!.cells, now.heading, now.date) === null && (
            <div className="rounded-card bg-tint p-3.5 text-tk">
              <p className="mb-2 font-medium" id="which-way">What is {EXAMPLE.exec(table!.cells.map((r) => r[now.date] ?? "").find((v) => EXAMPLE.test(v) && !/^(\d+)\D\1\D/.test(v)) ?? "")?.[0] ?? "3/4/2026"}?</p>
              <div className="flex gap-2" role="group" aria-labelledby="which-way">{(["dmy", "mdy"] as const).map((o) => <button key={o} type="button" aria-pressed={now.order === o} onClick={() => setCols({ ...now, order: o })} className={`min-h-11 flex-1 rounded-button px-3 font-medium ${now.order === o ? "btn" : "bg-card text-ink"}`}>{o === "dmy" ? "Day first" : "Month first"}</button>)}</div>
            </div>
          )}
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
          <div className="flex gap-2">
            <button type="button" disabled={busy} onClick={() => setTables(null)} className="min-h-12 rounded-button bg-segb px-5 font-medium">Other file</button>
            <button type="button" disabled={!things.length || busy || (!!onSheet && now.order === null)} onClick={bring} className="btn min-w-0 flex-1 px-5 disabled:opacity-50">
              {busy ? (done ? `${done.toLocaleString("en")} of ${things.length.toLocaleString("en")}` : "Bringing them in") : `Bring in ${things.length.toLocaleString("en")}`}</button>
          </div>
        </div>
      )}
    </Sheet>
  );
}
