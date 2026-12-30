"use client";

import Link from "next/link";
import { saveList } from "@/app/admin/actions";
import { useAct } from "@/components/admin/shell";
import { Card, secondary } from "@/components/admin/ui";
import { CategoryTile } from "@/components/icon";
import type { LoneList } from "@/lib/admin-types";
import { loneGroups } from "@/lib/content-check";

/** Our lists that are part of nothing: what could move today, which catalogues would take the rest, and what stands by itself. */
export function LoneLists({ lists }: { lists: LoneList[] }) {
  const { act, pending } = useAct();
  const { ready, make, open, alone } = loneGroups(lists);
  const row = (l: LoneList) => (
    <li key={l.id} className="flex flex-wrap items-center gap-x-3 border-b border-line pr-3.5 last:border-b-0">
      <Link href={`/admin/lists/${l.id}`} className="flex min-h-16 min-w-0 flex-1 items-center max-sm:basis-full gap-3 py-2.5 pl-4 hover:underline">
        <CategoryTile categoryKey={l.type} look={{ icon: l.icon, hue: l.hue }} />
        <span className="min-w-0"><span className="block truncate font-medium">{l.name}</span><span className="block text-sm text-mut">{l.things.toLocaleString("en")} things</span></span>
      </Link>
      {ready.includes(l) && l.match && (
        <button type="button" disabled={pending} className={`${secondary} my-2 max-sm:mb-3 max-sm:ml-[68px] max-sm:mt-0`} onClick={() => act(() => saveList(l.id, { part_of_id: Number(l.match!.id), bigger: null }), `${l.name} is part of ${l.match!.name}`)}>Make part of {l.match.name}</button>
      )}
    </li>
  );
  const group = (title: string, note: string | null, rows: LoneList[]) => !!rows.length && (
    <section key={title} className="mb-6">
      <h2 className="mb-2 heading">{title}{note && <span className="ml-3 font-sans text-sm font-normal tracking-normal text-mut">{note}</span>}</h2>
      <Card className="overflow-hidden"><ul>{rows.map(row)}</ul></Card>
    </section>
  );
  return (
    <div className="max-w-[760px]">
      {group("Can move now", null, ready)}
      {make.map(([name, rows]) => group(name, "Catalogue still to make", rows))}
      {group("Not decided", null, open)}
      {!!alone.length && (
        <details>
          <summary className="flex min-h-11 cursor-pointer items-center font-medium">{alone.length} stand by themselves</summary>
          <Card className="mt-2 overflow-hidden"><ul>{alone.map(row)}</ul></Card>
        </details>
      )}
      {!lists.length && <p className="card px-4 py-10 text-center text-mut">Every list has a catalogue.</p>}
    </div>
  );
}
