"use client";

import Link from "next/link";
import { useState } from "react";
import { CaretDown, CaretRight } from "@phosphor-icons/react";
import type { DraftRow, RemovedDraft } from "@/lib/admin-types";
import { CategoryTile } from "@/components/icon";
import { catalogueName } from "@/lib/categories";
import { Card, Pill } from "@/components/admin/ui";
import { PutBack, RemoveDraft } from "@/components/admin/remove-draft";
import { When } from "@/components/admin/when";

const num = (n: number) => n.toLocaleString("en");
/** What a waiting list of ours is about, in one line. */
function line(d: DraftRow): string {
  if (d.status === "going" || d.status === "leaving") return "Half way. Open it to go on";
  if (d.kind === "update") return `An update from its source: ${[d.new && `${num(d.new)} new`, d.changed && `${num(d.changed)} changed`, d.gone && `${num(d.gone)} gone`, d.aside && `${num(d.aside)} only when added`].filter(Boolean).join(", ")}`;
  if (d.status === "live") return `${num(d.open)} left to decide`;
  return `${d.yours_first && catalogueName(d.type, d.name) !== d.name ? `Followed as ${d.name}, ` : ""}${num(d.on - d.aside)} ${d.yours_first ? "in it" : "on it"}${d.names ? `, ${num(d.names)} to search` : ""}, ${d.questions + 2} choices, ${d.open ? `${num(d.open)} to decide` : "nothing left to decide"}`;
}

/** Lists of our own that wait, each on a page of its own. */
export function DraftRows({ drafts }: { drafts: DraftRow[] }) {
  const look = typeof location === "undefined" ? "a" : new URLSearchParams(location.search).get("look");
  return (
    <Card className="mb-5 overflow-hidden">
      <ul>{drafts.map((d) => (
        <li key={d.id} className="flex items-center border-b border-line last:border-b-0">
          <Link href={`/admin/drafts/${d.id}`} className="flex min-h-16 min-w-0 flex-1 items-center gap-3 px-4 py-2.5 hover:bg-bg">
            <CategoryTile categoryKey={d.type} look={{ icon: d.icon, hue: d.hue }} />
            <span className="min-w-0 flex-1 desk:flex desk:items-center desk:justify-between desk:gap-4">
              <span className="block min-w-0"><span className="block font-medium">{d.yours_first ? catalogueName(d.type, d.name) : d.name}</span><span className="block text-sm text-mut">{line(d)}</span></span>
              <Pill tone={d.kind === "update" ? "amber" : d.status === "live" ? "green" : "violet"}>{d.kind === "update" ? "Update" : d.status === "live" ? "Live" : d.yours_first ? "New catalogue" : "New list"}</Pill>
            </span>
            <CaretRight size={18} aria-hidden className="shrink-0 text-mut" />
          </Link>
          {look === "c" && d.status === "waiting" && <RemoveDraft draft={d} small />}
        </li>
      ))}</ul>
    </Card>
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
