"use client";

import { useState } from "react";
import Link from "next/link";
import { CaretDown, CaretRight } from "@phosphor-icons/react";
import { CategoryTile } from "@/components/icon";
import { Flag } from "@/components/flag";
import { ListName } from "@/components/list-name";
import { CountRing, OfTotal } from "@/components/progress";
import { FollowRow } from "@/components/follow-plus";
import type { SearchGroup, SearchList } from "@/lib/data";
import { sizeText } from "@/lib/explore";

/** beside: on a computer a list opens beside the results, at this address. on: it stands there now. */
type Row = SearchList & { beside?: string; on?: boolean };
export type Group = Omit<SearchGroup, "lead" | "parts"> & { lead: Row; parts: Row[] };

const LINE = "border-b border-line last:border-b-0";
const toggle = "relative z-[1] -my-3 inline-flex min-h-11 items-center gap-1 text-sm font-medium text-tk";

/**
 * The lists a search found, one row per subject (Alex, 2 Jan 2027): the bigger list first, its parts below it without an icon,
 * because that is the same one. The first subject is open, the others say how many parts they have. Lists have Follow here; a
 * place or a brand ("In the Netherlands", "Ferrari cars") opens, and has Follow on its own page. `quick`: while somebody types.
 */
export function ListGroups({ groups, few, quick = false, onOpen }: { groups: Group[]; few: number; quick?: boolean; onOpen?: () => void }) {
  const [all, setAll] = useState(false), left = groups.length - few;
  return (
    <>
      <ul className="overflow-hidden rounded-card border border-edge bg-card">
        {(all ? groups : groups.slice(0, few)).map((g, i) => <Subject key={g.lead.key} g={g} first={i === 0} quick={quick} onOpen={onOpen} />)}
      </ul>
      {!all && left > 0 && !quick && (
        <button type="button" onClick={() => setAll(true)} className="mt-1 min-h-11 px-1 text-sm font-medium text-tk">Show {left} more {left === 1 ? "list" : "lists"}</button>
      )}
    </>
  );
}

function Subject({ g, first, quick, onOpen }: { g: Group; first: boolean; quick: boolean; onOpen?: () => void }) {
  const [open, setOpen] = useState(false);
  const { lead } = g, parts = open ? g.parts : g.parts.slice(0, g.shown), left = g.parts.length - parts.length;
  const place = lead.part && !lead.part.own ? lead.part : null, where = place ?? lead.scope ?? null, size = sizeText(lead, where?.name);
  const line = lead.mine ? <OfTotal done={lead.done} total={lead.total} rule={lead.rule} categoryKey={lead.categoryKey} word={lead.word} /> : null;
  const inside = (
    <>
      <CategoryTile categoryKey={lead.categoryKey} look={lead.look} size={32} mark={lead.mark} />
      <span className="min-w-0 flex-1 py-2">
        <ListName name={lead.name} part={lead.mine ? (where ? { id: lead.key, name: where.name, code: where.code } : null) : size ? { id: lead.key, name: size, code: where?.code ?? null } : null} total={line} />
        {/* The button itself lies over this, so a tap on the rest of the row opens the list. */}
        {!first && left > 0 && !parts.length && <span aria-hidden className="invisible block h-5" />}
      </span>
      {lead.mine ? <CountRing done={lead.done} total={lead.total} rule={lead.rule} categoryKey={lead.categoryKey} look={lead.look} />
        : lead.part ? <CaretRight size={16} weight="bold" className="mr-1 shrink-0 text-mut" aria-hidden /> : null}
    </>
  );
  const closed = !first && left > 0 && !parts.length;
  const more = <button type="button" onClick={() => setOpen(true)} className={toggle}>{parts.length ? `${left} more ${left === 1 ? "part" : "parts"}` : `${left} ${left === 1 ? "part" : "parts"}`}<CaretDown size={13} weight="bold" aria-hidden /></button>;
  const on = lead.on ? "desk:bg-tint" : "", can = lead.can && !lead.mine && !quick;
  return (
    <li className={LINE}>
      <div className="relative">
        {can ? <ul><FollowRow listId={lead.id} name={lead.name} long={!lead.catalogue && lead.total > 4000} stay className={on}><Links l={lead} pad="" onOpen={onOpen}>{inside}</Links></FollowRow></ul>
          : <div className={`flex hover:bg-bg ${on}`}><Links l={lead} pad="px-4" onOpen={onOpen}>{inside}</Links></div>}
        {closed && <span className="absolute bottom-2 left-[60px]">{more}</span>}
      </div>
      {parts.length > 0 && <ul aria-label={`Parts of ${lead.name}`}>{parts.map((p) => <Part key={p.key} p={p} quick={quick} onOpen={onOpen} />)}</ul>}
      {!closed && left > 0 && <div className="ml-[60px] border-t border-line py-3">{more}</div>}
    </li>
  );
}

function Part({ p, quick, onOpen }: { p: Row; quick: boolean; onOpen?: () => void }) {
  const size = sizeText(p), name = p.short ?? p.name;
  const inside = (
    <span className="min-w-0 flex-1 py-1.5">
      <span className="flex items-center gap-1.5 text-[15px] font-medium">{p.part?.code && <Flag code={p.part.code} size={16} />}<span className="line-clamp-2">{name}</span></span>
      {p.mine ? <span className="block text-sm text-mut"><OfTotal done={p.done} total={p.total} rule={p.rule} categoryKey={p.categoryKey} word={p.word} /></span> : size && <span className="block truncate text-sm text-mut">{size}</span>}
    </span>
  );
  const end = p.mine ? <CountRing done={p.done} total={p.total} rule={p.rule} categoryKey={p.categoryKey} look={p.look} /> : p.part ? <CaretRight size={16} weight="bold" className="mr-1 shrink-0 text-mut" aria-hidden /> : null;
  const box = `ml-[60px] border-t border-line ${p.on ? "desk:bg-tint" : ""}`;
  return p.can && !p.mine && !quick
    ? <li className={box}><ul><FollowRow listId={p.id} name={p.name} stay small><Links l={p} pad="" small onOpen={onOpen}>{inside}</Links></FollowRow></ul></li>
    : <li className={`${box} flex hover:bg-bg`}><Links l={p} pad="pr-4" small onOpen={onOpen}>{inside}{end}</Links></li>;
}

function Links({ l, pad, small = false, onOpen, children }: { l: Row; pad: string; small?: boolean; onOpen?: () => void; children: React.ReactNode }) {
  const row = `${small ? "min-h-[52px]" : "min-h-[58px]"} min-w-0 flex-1 items-center gap-3 ${pad}`;
  return (
    <>
      <Link href={l.href} prefetch={onOpen ? false : undefined} onClick={onOpen} className={`flex ${row} ${l.beside ? "desk:hidden" : ""}`}>{children}</Link>
      {l.beside && <Link href={l.beside} scroll={false} aria-current={l.on ? "true" : undefined} className={`hidden ${row} desk:flex`}>{children}</Link>}
    </>
  );
}
