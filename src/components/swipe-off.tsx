"use client";

import { useRef, useState, type PointerEvent, type ReactNode } from "react";
import { X } from "@phosphor-icons/react";

/** From here on, letting go takes it off. */
const FAR = 96;

/** Swipe what is inside to the right with a finger to take it off Home. Up and down still scrolls the page. */
export function SwipeOff({ onOff, children }: { onOff: () => void; children: ReactNode }) {
  const [x, setX] = useState(0);
  const [moving, setMoving] = useState(false);
  const from = useRef<{ x: number; y: number; swiping: boolean } | null>(null);
  const swiped = useRef(false);

  const down = (e: PointerEvent) => {
    swiped.current = false;
    from.current = e.pointerType === "mouse" || !e.isPrimary ? null : { x: e.clientX, y: e.clientY, swiping: false };
  };
  const move = (e: PointerEvent<HTMLElement>) => {
    const f = from.current;
    if (!f) return;
    const dx = e.clientX - f.x, dy = Math.abs(e.clientY - f.y);
    if (!f.swiping) {
      if (dx < 8 || dx < dy) return;
      f.swiping = swiped.current = true;
      e.currentTarget.setPointerCapture(e.pointerId);
      setMoving(true);
    }
    setX(Math.max(0, dx));
  };
  const end = (e: PointerEvent<HTMLElement>) => {
    const f = from.current;
    from.current = null;
    if (!f?.swiping) return;
    setMoving(false);
    if (e.type === "pointerup" && e.clientX - f.x >= FAR) {
      setX(e.currentTarget.offsetWidth);
      // Back in place when it could not be taken off, or when Undo brings it back.
      setTimeout(() => { onOff(); setX(0); }, 160);
    } else setX(0);
  };
  return (
    <div className="relative touch-pan-y select-none overflow-hidden [-webkit-touch-callout:none]"
      onPointerDown={down} onPointerMove={move} onPointerUp={end} onPointerCancel={end}
      onClickCapture={(e) => { if (swiped.current) { e.preventDefault(); e.stopPropagation(); swiped.current = false; } }}>
      {x > 0 && (
        <span aria-hidden className={`absolute inset-0 flex items-center gap-1.5 pl-4 text-sm font-medium transition-colors ${x >= FAR ? "bg-[var(--b2)] text-white" : "bg-tint text-tk"}`}>
          <X size={15} weight="bold" />Take off
        </span>
      )}
      <div style={x ? { transform: `translateX(${x}px)` } : undefined}
        className={`relative bg-card ${moving ? "" : "transition-transform duration-150 motion-reduce:transition-none"}`}>{children}</div>
    </div>
  );
}
