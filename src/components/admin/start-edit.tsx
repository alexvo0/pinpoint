"use client";

import { startTransition, useOptimistic } from "react";
import { DotsSixVertical } from "@phosphor-icons/react";
import { saveStartLists } from "@/app/admin/actions";
import { Chips } from "@/components/admin/paging";
import { useAct } from "@/components/admin/shell";
import { CategoryTile } from "@/components/icon";
import { shiftOf, useDrag } from "@/components/make/drag";
import type { StartRow } from "@/lib/admin";
import { headingOf } from "@/lib/categories";
import { firstLists, placedAfter } from "@/lib/start-order";

const COUNT = ["", "Second in ", "Third in "];
type Theme = { id: number; key: string; name: string; lists: StartRow[] };

/** What new people can pick from, theme by theme (Alex, 30 Dec 2026): the six they see first, one per category, then the rest. Every drag is live at once. */
export function StartEdit({ themes, on }: { themes: Theme[]; on: string | null }) {
  const t = themes.find((x) => x.key === on) ?? themes[0];
  if (!t) return null;
  return (
    <div className="max-w-[620px]">
      <Chips base="/admin/lists" keep={{ f: "start" }} name="t" items={themes.map((x) => [x.key, x.name] as const)} on={t.key} />
      <Order key={t.id} theme={t} />
    </div>
  );
}

function Order({ theme }: { theme: Theme }) {
  const { act } = useAct(), [lists, setLists] = useOptimistic(theme.lists);
  const first = firstLists(lists), rows = [...first, ...lists.filter((l) => !first.includes(l))];
  const move = (from: number, to: number) => {
    if (to < 0 || to >= rows.length || to === from) return;
    const ids = placedAfter(rows, from, to);
    startTransition(() => {
      setLists([...ids.flatMap((id) => rows.find((l) => l.id === id) ?? []).map((l) => ({ ...l, placed: true })), ...rows.filter((l) => !ids.includes(l.id))]);
      act(() => saveStartLists(theme.id, ids), "Order saved");
    });
  };
  const { drag, grab } = useDrag(move);
  return (
    <>
      <h2 className="mb-2 mt-4 heading">Shown first, one per category</h2>
      <ol>
        {rows.map((l, i) => {
          const held = drag?.from === i, shift = shiftOf(drag, i), rest = i === first.length, before = rows.slice(0, i).filter((x) => x.category === l.category).length;
          const about = [l.category ? `${before && l.category ? COUNT[before] ?? "" : ""}${headingOf(l.category)}` : null, l.followers ? `${l.followers.toLocaleString("en")} following` : null].filter(Boolean).join(", ");
          return (
            <li key={l.id} style={drag && (shift || held) ? { transform: `translateY(${shift}px)` } : undefined}
              className={`relative flex min-h-[62px] items-center border-b border-line bg-card pl-3 ${i === 0 || rest ? "rounded-t-card" : ""} ${i === first.length - 1 || i === rows.length - 1 ? "rounded-b-card border-b-0" : ""} ${rest ? "mt-14" : ""} ${held ? "z-10 rounded-tabs shadow-xl" : ""}`}>
              {rest && <span className="heading absolute -top-9 left-0">Behind “Show all”</span>}
              <span aria-hidden className="w-7 shrink-0 text-sm tabular-nums text-mut">{i + 1}</span>
              <CategoryTile categoryKey={l.categoryKey} look={l.look} />
              <span className="ml-3.5 min-w-0 flex-1 py-2 leading-snug"><span className="line-clamp-2 font-medium">{l.name}</span>{about && <span className="block truncate text-sm text-mut">{about}</span>}</span>
              <button type="button" aria-label={`Move ${l.name}, number ${i + 1} of ${rows.length}. Use the arrow keys`} onPointerDown={(e) => grab(e, i)}
                onKeyDown={(e) => { const by = e.key === "ArrowUp" ? -1 : e.key === "ArrowDown" ? 1 : 0; if (by) { e.preventDefault(); move(i, i + by); } }}
                className="flex min-h-[62px] w-12 shrink-0 cursor-grab touch-none select-none items-center justify-center text-mut"><DotsSixVertical size={22} weight="bold" aria-hidden /></button>
            </li>
          );
        })}
      </ol>
    </>
  );
}
