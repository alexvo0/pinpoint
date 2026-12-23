"use client";

import { useState, useTransition } from "react";
import { FileArrowUp } from "@phosphor-icons/react";
import { guessColumns, readFile, rowsOf, type Columns, type FileRow, type FileTable } from "@/lib/bring-in";
import { Sheet } from "@/components/profile/sheet";
import { Field, inputClass } from "@/components/admin/ui";

/** Brings names in from a file: a spreadsheet, or what Google Maps gives you of your saved places. */
export function BringIn({ onRows, onClose }: { onRows: (rows: FileRow[]) => void; onClose: () => void }) {
  const [tables, setTables] = useState<FileTable[] | null>(null);
  const [at, setAt] = useState(0);
  const [cols, setCols] = useState<Columns | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, start] = useTransition();
  const show = (all: FileTable[], i: number) => { setTables(all); setAt(i); setCols(guessColumns(all[i].cells)); };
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
  const width = table ? Math.max(0, ...table.cells.slice(0, 200).map((r) => r.length)) : 0;
  const label = (i: number) => (cols?.heading && table?.cells[0][i]) || `Column ${i + 1}: ${(table?.cells[cols?.heading ? 1 : 0]?.[i] ?? "").slice(0, 30) || "empty"}`;
  const column = (k: "name" | "note", none: string | null) => (
    <select value={cols?.[k]} onChange={(e) => cols && setCols({ ...cols, [k]: Number(e.target.value) })} className={inputClass}>
      {none && <option value={-1}>{none}</option>}
      {Array.from({ length: width }, (_, i) => <option key={i} value={i}>{label(i)}</option>)}
    </select>
  );
  return (
    <Sheet title="Bring in a file" onClose={onClose}>
      {!table || !cols ? (
        <div className="grid gap-4 px-1 pb-1">
          <label className="btn relative flex min-h-12 cursor-pointer items-center justify-center gap-2 px-5 has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-acc">
            <FileArrowUp size={21} aria-hidden />{busy ? "Reading" : "Choose a file"}
            <input type="file" disabled={busy} accept=".csv,.tsv,.txt,.xlsx,.zip,.json,.geojson,.kml" onChange={(e) => { pick(e.target.files?.[0]); e.target.value = ""; }} className="absolute inset-0 cursor-pointer opacity-0" />
          </label>
          {error && <p role="alert" className="text-sm font-medium text-[var(--motor-deep)]">{error}</p>}
          <div>
            <h3 className="font-medium">A spreadsheet</h3>
            <p className="mt-1 text-sm text-mut">Excel or CSV, with one thing on each line. From Google Sheets: File, Download, CSV.</p>
          </div>
          <div>
            <h3 className="font-medium">Your places in Google Maps</h3>
            <ol className="mt-1 grid list-decimal gap-1 pl-5 text-sm text-mut">
              <li>Open <a href="https://takeout.google.com" target="_blank" rel="noopener noreferrer" className="font-medium text-acc">takeout.google.com</a> and tap Deselect all.</li>
              <li>Tick Saved for your own lists, and Maps (your places) for starred places.</li>
              <li>Make the export. Google mails you a file; choose that one here.</li>
            </ol>
          </div>
        </div>
      ) : (
        <div className="grid gap-4 px-1 pb-1">
          {tables!.length > 1 && (
            <Field label="Which list"><select value={at} onChange={(e) => show(tables!, Number(e.target.value))} className={inputClass}>{tables!.map((t, i) => <option key={i} value={i}>{t.name}</option>)}</select></Field>
          )}
          {width > 1 && <Field label="The names">{column("name", null)}</Field>}
          {width > 1 && <Field label="The line below each name">{column("note", "Leave out")}</Field>}
          <ul className="overflow-hidden rounded-card border border-cl bg-card">
            {rows.slice(0, 4).map((r, i) => (
              <li key={i} className="border-b border-line px-4 py-2.5 last:border-b-0"><span className="line-clamp-1 font-medium">{r.name}</span>{r.note && <span className="line-clamp-1 text-sm text-mut">{r.note}</span>}</li>
            ))}
            {rows.length > 4 && <li className="px-4 py-2.5 text-sm text-mut">And {(rows.length - 4).toLocaleString("en")} more</li>}
            {!rows.length && <li className="px-4 py-4 text-sm text-mut">No names in this column</li>}
          </ul>
          <div className="flex gap-2">
            <button type="button" onClick={() => setTables(null)} className="min-h-12 rounded-button bg-segb px-5 font-medium">Other file</button>
            <button type="button" disabled={!rows.length} onClick={() => onRows(rows)} className="btn min-w-0 flex-1 px-5 disabled:opacity-50">Look them up</button>
          </div>
        </div>
      )}
    </Sheet>
  );
}
