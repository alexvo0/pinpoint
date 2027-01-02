"use client";

import { useEffect, useRef, useState } from "react";

/** Up to so many rows can be dragged; in a longer list you type the number. */
export const DRAG_MAX = 30;
type Drag = { from: number; to: number; dy: number; height: number };

/** How far a row stands from its own place while one is dragged over it. */
export function shiftOf(d: Drag | null, i: number): number {
  if (!d) return 0;
  if (i === d.from) return d.dy;
  return i > d.from && i <= d.to ? -d.height : i < d.from && i >= d.to ? d.height : 0;
}

/** Drags a row of a list by its handle, and scrolls the page near the edges, or on a computer the column of Home it stands in. The rows only move for real when you let go. */
export function useDrag(drop: (from: number, to: number) => void) {
  const [drag, setDrag] = useState<Drag | null>(null);
  const stop = useRef<(() => void) | null>(null);
  useEffect(() => () => stop.current?.(), []);
  const grab = (e: React.PointerEvent<HTMLElement>, from: number) => {
    const li = e.currentTarget.closest("li");
    if (e.button !== 0 || !li?.parentElement) return;
    e.preventDefault();
    const column = li.closest("[data-left]"), box = column && getComputedStyle(column).overflowY === "auto" ? column : null;
    const gone = () => (box ? box.scrollTop : window.scrollY);
    const mids = [...li.parentElement.children].map((x) => { const b = x.getBoundingClientRect(); return b.top + gone() + b.height / 2; });
    const height = li.offsetHeight, start = e.clientY + gone();
    let y = e.clientY, at: Drag = { from, to: from, dy: 0, height }, frame = 0;
    const place = () => {
      const dy = y + gone() - start, mid = mids[from] + dy;
      // Past the middle of a neighbour, on the way there: that is its new place.
      const to = dy > 0 ? mids.reduce((k, m, i) => (i > from && mid + height / 2 > m ? i : k), from) : mids.reduceRight((k, m, i) => (i < from && mid - height / 2 < m ? i : k), from);
      at = { from, to, dy, height };
      setDrag(at);
    };
    const tick = () => {
      const by = y < (box ? 130 : 90) ? -9 : y > window.innerHeight - 110 ? 9 : 0;
      if (by) { (box ?? window).scrollBy(0, by); place(); }
      frame = requestAnimationFrame(tick);
    };
    const move = (m: PointerEvent) => { y = m.clientY; place(); };
    const end = (m: Event) => {
      stop.current?.();
      if (m.type === "pointerup" && at.to !== from) drop(from, at.to);
    };
    const esc = (k: KeyboardEvent) => { if (k.key === "Escape") stop.current?.(); };
    stop.current = () => {
      cancelAnimationFrame(frame); stop.current = null; setDrag(null);
      window.removeEventListener("pointermove", move); window.removeEventListener("pointerup", end);
      window.removeEventListener("pointercancel", end); window.removeEventListener("keydown", esc);
    };
    window.addEventListener("pointermove", move); window.addEventListener("pointerup", end);
    window.addEventListener("pointercancel", end); window.addEventListener("keydown", esc);
    setDrag(at); tick();
  };
  return { drag, grab };
}
