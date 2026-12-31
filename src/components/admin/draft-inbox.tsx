"use client";

import Link from "next/link";
import { useState } from "react";
import { CaretDown, CaretRight, MagnifyingGlass } from "@phosphor-icons/react";
import type { DraftRow, Option, RemovedDraft } from "@/lib/admin-types";
import { CategoryTile } from "@/components/icon";
import { catalogueName } from "@/lib/categories";
import { FilterPick } from "@/components/admin/filter-pick";
import { hasWords } from "@/lib/admin-lists";
import { inTurn, needsLook, type Waiting } from "@/lib/put-live";
import { Bar } from "@/components/admin/draft-parts";
import { Card, check, inputClass, Pill, primary } from "@/components/admin/ui";
import { PutBack } from "@/components/admin/remove-draft";
import { When } from "@/components/admin/when";

const num = (n: number) => n.toLocaleString("en");
/** What a waiting list of ours is about, in one line. */
function line(d: DraftRow): string {
  if (d.status === "going" || d.status === "leaving") return "Half way. Open it to go on";
  if (d.kind === "update") return `An update from its source: ${[d.new && `${num(d.new)} new`, d.changed && `${num(d.changed)} changed`, d.gone && `${num(d.gone)} gone`, d.aside && `${num(d.aside)} only when added`].filter(Boolean).join(", ")}`;
  if (d.status === "live") return `${num(d.open)} left to decide`;
  return `${d.yours_first && catalogueName(d.type, d.name) !== d.name ? `Followed as ${d.name}, ` : ""}${num(d.on - d.aside)} ${d.yours_first ? "in it" : "on it"}${d.names ? `, ${num(d.names)} to search` : ""}, ${d.questions + 2} choices, ${d.open ? `${num(d.open)} to decide` : "nothing left to decide"}`;
}

/** Up to this many are read at a glance, without a search. */
const FEW = 8;

/** Lists of our own that wait, each on a page of its own. Several can go live in one go. */
export function DraftRows({ drafts, themes, busy, putLive }: { drafts: Waiting[]; themes: Option[]; /** Some are going live now. */ busy: boolean; putLive: (ids: string[]) => void }) {
  const [q, setQ] = useState(""), [theme, setTheme] = useState(""), [ticked, setTicked] = useState<string[] | null>(null);
  const themesOf = (d: Waiting) => d.ready?.themes ?? [];
  const called = drafts.filter((d) => hasWords(d.name, q)), shown = called.filter((d) => !theme || themesOf(d).includes(theme));
  const answers = themes.map((t) => ({ ...t, n: called.filter((d) => themesOf(d).includes(t.key)).length })).filter((t) => t.n || t.key === theme);
  const picking = ticked !== null && !busy, can = shown.filter((d) => !needsLook(d)), chosen = drafts.filter((d) => ticked?.includes(d.id)).map((d) => d.id);
  const { order, out } = inTurn(chosen, drafts), late = new Map(out.map((o) => [o.id, o.why]));
  return (
    <>
      {drafts.length > FEW && <div className="mb-3 flex gap-2">
        <label className="relative min-w-0 flex-1"><span className="sr-only">Find a waiting list</span><MagnifyingGlass size={18} aria-hidden className="absolute left-3 top-3.5 text-mut" />
          <input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Find a waiting list" autoComplete="off" className={`${inputClass} pl-9`} /></label>
        {(answers.length > 1 || theme) && <FilterPick label="Theme" value={theme} pick={setTheme} items={answers} />}
      </div>}
      {drafts.length > 1 && !busy && <div className="mb-1 flex min-h-11 items-center justify-between gap-3 text-[15px]">
        <span className="text-sm text-mut">{num(can.length)} of {num(shown.length)} can go live as they are</span>
        <button type="button" onClick={() => setTicked(picking ? null : [])} className="min-h-11 shrink-0 font-medium">{picking ? "Stop selecting" : "Select"}</button>
      </div>}
      <Card className="mb-5 overflow-hidden">
        <ul>{!shown.length && <li className="px-4 py-10 text-center text-mut">Nothing found</li>}{shown.map((d) => {
          const why = needsLook(d) ?? late.get(d.id), look = !!needsLook(d);
          const inside = (
            <>
              <CategoryTile categoryKey={d.type} look={{ icon: d.icon, hue: d.hue }} />
              <span className="min-w-0 flex-1 desk:flex desk:items-center desk:justify-between desk:gap-4">
                <span className="block min-w-0"><span className="block font-medium">{d.yours_first ? catalogueName(d.type, d.name) : d.name}</span>
                  <span className={`block text-sm ${picking && why ? "text-[var(--motor-deep)]" : "text-mut"}`}>{picking && why ? why : line(d)}</span></span>
                <Pill tone={d.kind === "update" ? "amber" : d.status === "live" ? "green" : "violet"}>{d.kind === "update" ? "Update" : d.status === "live" ? "Live" : d.yours_first ? "New catalogue" : "New list"}</Pill>
              </span>
            </>
          ), row = "flex min-h-16 flex-1 items-center gap-3 py-2.5";
          return (
            <li key={d.id} className="flex items-center border-b border-line last:border-b-0 hover:bg-bg">
              {picking && !look ? <label className={`${row} min-w-0 cursor-pointer pl-4`}><input type="checkbox" className={check} checked={ticked.includes(d.id)} onChange={(e) => setTicked(e.target.checked ? [...ticked, d.id] : ticked.filter((x) => x !== d.id))} />{inside}</label>
                : <Link href={`/admin/drafts/${d.id}`} className={`${row} min-w-0 pl-4 ${picking ? "" : "pr-4"}`}>{picking && <span aria-hidden className="size-5 shrink-0" />}{inside}{!picking && <CaretRight size={18} aria-hidden className="shrink-0 text-mut" />}</Link>}
              {/* Its own page stays one tap away while choosing. */}
              {picking && <Link href={`/admin/drafts/${d.id}`} aria-label={`Open ${d.name}`} className="inline-flex size-12 shrink-0 items-center justify-center text-mut"><CaretRight size={18} aria-hidden /></Link>}
            </li>
          );
        })}</ul>
      </Card>
      {picking && (
        <Bar>
          <div className="flex items-center justify-between gap-3">
            <div className="min-w-0"><p className="font-semibold">{chosen.length === 1 ? "1 list" : `${num(chosen.length)} lists`}{out.length > 0 && <span className="font-normal text-mut">, {num(out.length)} must wait</span>}</p>
              <button type="button" className="min-h-8 text-[15px] font-medium text-tk underline" onClick={() => setTicked(chosen.length ? [] : can.map((d) => d.id))}>{chosen.length ? "None" : `All ${num(can.length)} that can`}</button></div>
            <button type="button" disabled={!order.length} className={primary} onClick={() => { putLive(chosen); setTicked(null); }}>{order.length ? `Put ${num(order.length)} live` : "Put live"}</button>
          </div>
        </Bar>
      )}
    </>
  );
}

/** What was removed from To review, folded, to put back. */
export function RemovedDrafts({ drafts }: { drafts: RemovedDraft[] }) {
  const [open, setOpen] = useState(false);
  return (
    <div className="mt-5">
      <button type="button" aria-expanded={open} onClick={() => setOpen(!open)} className="inline-flex min-h-11 items-center gap-1.5 font-medium text-mut hover:text-ink">Removed ({num(drafts.length)})<CaretDown size={16} aria-hidden className={open ? "rotate-180" : ""} /></button>
      {open && <Card className="mt-1 overflow-hidden"><ul>{drafts.map((d) => (
        <li key={d.id} className="flex min-h-16 items-center gap-3 border-b border-line px-4 py-2.5 last:border-b-0">
          <CategoryTile categoryKey={d.type} look={{ icon: d.icon, hue: d.hue }} />
          <Link href={`/admin/drafts/${d.id}`} className="min-w-0 flex-1"><span className="block font-medium">{d.name}</span><span className="block text-sm text-mut"><When at={d.at} /></span></Link>
          <PutBack id={d.id} />
        </li>
      ))}</ul></Card>}
    </div>
  );
}
