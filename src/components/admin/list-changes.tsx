"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { listChanges } from "@/app/admin/actions";
import type { Doubts, ListChanges as Changes } from "@/lib/admin-types";
import { category } from "@/lib/categories";
import { EXTRA_DETAILS } from "@/lib/own-lists";
import { APP_NAME } from "@/lib/site";

const FIELD: Record<string, string> = { name: "Name", description: "Line about it", category: "Category", themes: "Theme in Explore", default_order: "Opens sorted by", tick_word: "A tick means", follow_mode: "What people can follow", follow_parts: "Parts people can follow", details: "Extra log details" };
const ORDER: Record<string, string> = { rank: "Ranking", newest: "Newest first", oldest: "Oldest first", az: "A to Z", logged: "Logged last", stars: "Your rating" };
const MANY = 12;

const show = (key: string, v: unknown): string =>
  v == null || v === "" ? "Empty" : Array.isArray(v) ? v.map((x) => EXTRA_DETAILS.find((d) => key === "details" && d.key === x)?.label ?? String(x).replace(/^./, (c) => c.toUpperCase())).join(", ") || "Empty"
    : key === "category" ? category(String(v)).label : key === "default_order" ? ORDER[String(v)] ?? String(v) : String(v);

function Names({ title, items }: { title: string; items: { key: string; node: React.ReactNode }[] }) {
  const [all, setAll] = useState(false);
  if (!items.length) return null;
  return (
    <div>
      <h3 className="text-sm font-medium text-mut">{title}</h3>
      <ul className="mt-1 flex flex-wrap gap-x-4 gap-y-1">{(all ? items : items.slice(0, MANY)).map((i) => <li key={i.key} className="font-medium [overflow-wrap:anywhere]">{i.node}</li>)}</ul>
      {!all && items.length > MANY && <button type="button" onClick={() => setAll(true)} className="min-h-11 text-sm font-medium text-acc">Show all {items.length}</button>}
    </div>
  );
}

/** Why a new thing is looked at by itself, after its name. */
export const doubtText = (d: Doubts) => [d.no_place && "has no place on the map", d.same.length > 0 && `looks like ${d.same.map((s) => s.name + (s.place ? ` (${s.place})` : "")).join(", ")}`].filter(Boolean).join(" and ");

/** What the maker changed since the last check, several edits as one, and the new things a yes also approves. */
export function ListChanges({ id, again }: { id: string; again: boolean }) {
  const [c, setC] = useState<Changes | null | "wait">("wait");
  useEffect(() => {
    let live = true;
    listChanges(id).then((d) => { if (live) setC(d); }, () => { if (live) setC(null); });
    return () => { live = false; };
  }, [id]);
  if (c === "wait") return <p className="text-sm text-mut" role="status">Loading what changed</p>;
  if (!c) return <p role="alert" className="text-sm font-medium text-[var(--motor-deep)]">What changed did not load. Reload to try again.</p>;
  const names = (n: string[]) => n.map((x, i) => ({ key: `${i} ${x}`, node: x }));
  const doubted = c.new.filter((n) => n.doubts), sound = c.new.filter((n) => !n.doubts);
  const nothing = again && !c.added.length && !c.removed.length && !c.fields.length && !c.reordered && !c.notes.length;
  return (
    <div className="grid gap-4 empty:hidden">
      {again && c.fields.map((f) => (
        <div key={f.key}>
          <h3 className="text-sm font-medium text-mut">{FIELD[f.key] ?? f.key}</h3>
          <p className="[overflow-wrap:anywhere]"><del className="text-mut">{show(f.key, f.was)}</del> <ins className="font-medium no-underline">{show(f.key, f.now)}</ins></p>
        </div>
      ))}
      {again && <Names title={`Added (${c.added.length})`} items={names(c.added)} />}
      {again && <Names title={`Taken off (${c.removed.length})`} items={names(c.removed)} />}
      {again && c.reordered && <p className="font-medium">The order changed</p>}
      <Names title={`Lines by the maker (${c.notes.length})`} items={c.notes.map((n) => ({ key: n.name, node: `${n.name}: ${n.note ?? "line removed"}` }))} />
      {nothing && <p className="text-mut">Everything is back to how you approved it.</p>}
      {doubted.length > 0 && (
        <div className="rounded-tabs border border-line px-3.5 py-3">
          <h3 className="font-medium">{doubted.length === 1 ? "1 new thing to check apart" : `${doubted.length} new things to check apart`}</h3>
          <ul className="mt-1 grid gap-1 text-[15px] text-mut">{doubted.map((n) => <li key={n.id} className="[overflow-wrap:anywhere]"><Link className="font-medium text-ink underline" href={`/admin/things/${n.id}`}>{n.name}</Link> {doubtText(n.doubts!)}</li>)}</ul>
        </div>
      )}
      <Names title={`New on ${APP_NAME}, approved together with the list (${sound.length})`}
        items={sound.map((n) => ({ key: n.id, node: <Link className="underline" href={`/admin/things/${n.id}`}>{n.name}</Link> }))} />
    </div>
  );
}
