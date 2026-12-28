"use client";

import { useEffect, useRef, useState, type KeyboardEvent, type PointerEvent as Press } from "react";
import { Minus } from "@phosphor-icons/react";
import { PIN_BOX, PIN_LOOK, PinFace } from "@/components/profile/pins";
import type { Person } from "@/components/profile/round";
import type { Pinned } from "@/lib/profile-layout";

type Spot = { x: number; y: number };
type Drag = { from: number; to: number; by: Spot; spots: Spot[] };

/**
 * Your pins while you arrange them: they look as on your profile. The whole pin drags, to any side. All of them show, so with
 * many there is a second row instead of one that scrolls. They only change places for real when you let go.
 */
export function PinEdit({ pins, who, onOrder, onOff }: { pins: Pinned[]; who: Person; onOrder: (keys: string[]) => void; onOff: (p: Pinned) => void }) {
  const [drag, setDrag] = useState<Drag | null>(null);
  const stop = useRef<(() => void) | null>(null);
  useEffect(() => () => stop.current?.(), []);
  const move = (from: number, to: number) => {
    if (to < 0 || to >= pins.length || to === from) return;
    const keys = pins.map((p) => p.key);
    keys.splice(to, 0, ...keys.splice(from, 1));
    onOrder(keys);
  };
  const grab = (e: Press<HTMLButtonElement>, from: number) => {
    const row = e.currentTarget.closest("ul");
    if (e.button !== 0 || !row || pins.length < 2) return;
    const id = e.pointerId, start = { x: e.pageX, y: e.pageY };
    const spots = [...row.children].map((li) => { const b = li.getBoundingClientRect(); return { x: b.left, y: b.top }; });
    let at: Drag = { from, to: from, by: { x: 0, y: 0 }, spots };
    const go = (m: PointerEvent) => {
      if (m.pointerId !== id) return;
      const by = { x: m.pageX - start.x, y: m.pageY - start.y };
      const far = (s: Spot) => Math.hypot(s.x - spots[from].x - by.x, s.y - spots[from].y - by.y);
      at = { from, to: spots.reduce((best, s, i) => (far(s) < far(spots[best]) ? i : best), from), by, spots };
      setDrag(at);
    };
    const end = (m: PointerEvent) => {
      if (m.pointerId !== id) return;
      stop.current?.();
      if (m.type === "pointerup") move(from, at.to);
    };
    const esc = (k: globalThis.KeyboardEvent) => { if (k.key === "Escape") stop.current?.(); };
    stop.current?.();
    stop.current = () => {
      stop.current = null; setDrag(null);
      window.removeEventListener("pointermove", go); window.removeEventListener("pointerup", end);
      window.removeEventListener("pointercancel", end); window.removeEventListener("keydown", esc);
    };
    window.addEventListener("pointermove", go); window.addEventListener("pointerup", end);
    window.addEventListener("pointercancel", end); window.addEventListener("keydown", esc);
    setDrag(at);
  };
  const keys = (e: KeyboardEvent, i: number) => {
    const by = e.key === "ArrowLeft" || e.key === "ArrowUp" ? -1 : e.key === "ArrowRight" || e.key === "ArrowDown" ? 1 : 0;
    if (by) { e.preventDefault(); move(i, i + by); }
  };
  /** Where a pin stands while another one goes over it. */
  const shift = (i: number): Spot => {
    if (!drag) return { x: 0, y: 0 };
    if (i === drag.from) return drag.by;
    const to = i > drag.from && i <= drag.to ? i - 1 : i < drag.from && i >= drag.to ? i + 1 : i;
    return { x: drag.spots[to].x - drag.spots[i].x, y: drag.spots[to].y - drag.spots[i].y };
  };
  return (
    <ul aria-label="Pinned" className="flex flex-wrap gap-y-4">
      {pins.map((p, i) => {
        const held = drag?.from === i, s = shift(i), name = p.list ? p.list.name : `${p.fact.label}, ${p.fact.list.name}`;
        return (
          <li key={p.key} className={`relative ${PIN_BOX} ${held ? "z-10" : drag ? "transition-transform duration-150 motion-reduce:transition-none" : ""}`}
            style={drag ? { transform: `translate(${s.x}px, ${s.y}px)${held ? " scale(1.06)" : ""}` } : undefined}>
            <button type="button" aria-label={`Move ${name}, number ${i + 1} of ${pins.length}. Use the arrow keys`} onPointerDown={(e) => grab(e, i)} onKeyDown={(e) => keys(e, i)}
              className={`${PIN_LOOK} touch-none select-none ${held ? "cursor-grabbing" : "cursor-grab"}`}><PinFace pin={p} who={who} /></button>
            <button type="button" aria-label={`Take ${name} off your pins`} title="Take off your pins" onClick={() => onOff(p)}
              className="absolute -left-2 -top-3 inline-flex size-11 items-center justify-center">
              <span className="inline-flex size-6 items-center justify-center rounded-full border border-cl bg-off text-ink shadow-sm"><Minus size={13} weight="bold" aria-hidden /></span>
            </button>
          </li>
        );
      })}
    </ul>
  );
}
