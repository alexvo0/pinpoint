"use client";

import { ArrowDown, ArrowUp, DotsSixVertical, Minus, Plus } from "@phosphor-icons/react";
import { CategoryTile } from "@/components/icon";
import { shiftOf, useDrag } from "@/components/make/drag";
import type { ListLook } from "@/lib/categories";
import { fitList } from "@/lib/name-width";

const CARD = "rounded-card border border-edge bg-card";
type EditList = { id: string; name: string; categoryKey: string | null; look: ListLook; parts?: { name: string; own?: string | null }[] | null };

/** Lists to put in order and to take off a place (Home, your profile). The handle drags, so a finger anywhere else on a row scrolls the page. */
export function EditRows<L extends EditList>({ lists, place, onOrder, onOff }: { lists: L[]; place: string; onOrder: (ids: string[]) => void; onOff: (l: L) => void }) {
  const move = (from: number, to: number) => {
    if (to < 0 || to >= lists.length || to === from) return;
    const ids = lists.map((l) => l.id);
    ids.splice(to, 0, ...ids.splice(from, 1));
    onOrder(ids);
  };
  const { drag, grab } = useDrag(move);
  return (
    <ul className={CARD}>
      {lists.map((l, i) => {
        const held = drag?.from === i, shift = shiftOf(drag, i);
        return (
          <li key={l.id} style={drag && (shift || held) ? { transform: `translateY(${shift}px)` } : undefined}
            className={`flex min-h-[62px] items-center border-b border-line last:border-b-0 ${held ? "relative z-10 rounded-tabs bg-card shadow-xl" : ""}`}>
            <Turn on place={place} name={l.name} onClick={() => onOff(l)} />
            <Name list={l} />
            {lists.length > 1 && (
              <button type="button" aria-label={`Move ${l.name}, number ${i + 1} of ${lists.length}. Use the arrow keys`} onPointerDown={(e) => grab(e, i)}
                onKeyDown={(e) => { const by = e.key === "ArrowUp" ? -1 : e.key === "ArrowDown" ? 1 : 0; if (by) { e.preventDefault(); move(i, i + by); } }}
                className="flex min-h-[62px] w-12 shrink-0 cursor-grab touch-none select-none items-center justify-center text-mut"><DotsSixVertical size={22} weight="bold" aria-hidden /></button>
            )}
          </li>
        );
      })}
    </ul>
  );
}

/** The ones taken off, to put back. */
export function OffRows<L extends EditList>({ lists, place, onOn }: { lists: L[]; place: string; onOn: (l: L) => void }) {
  return (
    <ul className={`${CARD} overflow-hidden`}>
      {lists.map((l) => (
        <li key={l.id} className="flex min-h-[62px] items-center border-b border-line pr-4 last:border-b-0">
          <Turn on={false} place={place} name={l.name} onClick={() => onOn(l)} /><Name list={l} dim />
        </li>
      ))}
    </ul>
  );
}

function Turn({ on, name, place, onClick }: { on: boolean; name: string; place: string; onClick: () => void }) {
  const word = place === "Home" ? (on ? `Move ${name} to Other lists` : `Move ${name} up`) : on ? `Take ${name} off ${place}` : `Put ${name} on ${place}`, Icon = place === "Home" ? (on ? ArrowDown : ArrowUp) : on ? Minus : Plus;
  return (
    <button type="button" aria-label={word} title={word} onClick={onClick} className="flex min-h-[62px] w-12 shrink-0 items-center justify-center">
      <span className={`inline-flex size-6 items-center justify-center rounded-full ${on ? "bg-off text-ink" : "bg-[var(--b2)] text-white"}`}><Icon size={13} weight="bold" aria-hidden /></span>
    </button>
  );
}

function Name({ list: l, dim = false }: { list: EditList; dim?: boolean }) {
  const own = l.parts?.length === 1 ? l.parts[0].own : null;
  return (
    <span className="flex min-w-0 flex-1 items-center gap-3.5">
      <CategoryTile categoryKey={l.categoryKey} look={l.look} />
      <span className={`min-w-0 flex-1 py-2 [container-type:inline-size] font-medium leading-snug ${dim ? "text-mut" : ""}`}>
        <span className="line-clamp-2" style={{ fontSize: fitList(own ?? l.name) }}>{own ?? l.name}</span>
        {!own && l.parts && l.parts.length > 0 && <span className="block truncate text-sm font-normal text-mut">{l.parts.map((p) => p.name).join(", ")}</span>}
      </span>
    </span>
  );
}
