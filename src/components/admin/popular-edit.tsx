"use client";

import { useOptimistic, startTransition } from "react";
import { savePopular } from "@/app/admin/actions";
import { useAct } from "@/components/admin/shell";
import { EditRows, OffRows } from "@/components/edit-rows";
import type { getPopular } from "@/lib/admin";
import { REAL_FOLLOWERS } from "@/lib/popular";

type Row = Awaited<ReturnType<typeof getPopular>>[number];

/** The well-known lists under Popular in Explore: drag them in order, take one off or put one on. Every change is live at once. */
export function PopularEdit({ lists: now }: { lists: Row[] }) {
  const { act } = useAct();
  const [lists, setLists] = useOptimistic(now);
  const on = lists.filter((l) => l.on), off = lists.filter((l) => !l.on).sort((a, b) => a.name.localeCompare(b.name));
  const save = (next: Row[], done: string) => startTransition(() => {
    const ids = new Set(next.map((l) => l.id));
    setLists([...next.map((l) => ({ ...l, on: true })), ...lists.filter((l) => !ids.has(l.id)).map((l) => ({ ...l, on: false }))]);
    act(() => savePopular(next.map((l) => l.id)), done);
  });
  return (
    <div className="max-w-[620px]">
      <p className="mb-3 text-mut">People see these first, without the ones they follow. A list with {REAL_FOLLOWERS} followers goes above them, by how many follow it.</p>
      {on.length ? <EditRows place="Popular" lists={on} onOrder={(ids) => save(ids.flatMap((id) => on.find((l) => l.id === id) ?? []), "Order saved")} onOff={(l) => save(on.filter((x) => x.id !== l.id), `${l.name} taken off`)} />
        : <p className="card px-4 py-4 text-mut">Nothing chosen, so Explore shows one list per theme.</p>}
      <h2 className="mb-2 mt-6 heading">Put on Popular</h2>
      <OffRows place="Popular" lists={off} onOn={(l) => save([...on, l], `${l.name} added at the end`)} />
    </div>
  );
}
