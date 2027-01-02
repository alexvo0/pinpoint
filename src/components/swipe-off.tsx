"use client";

import { useRef, useState, type PointerEvent, type ReactNode } from "react";
import { ArrowDown, ArrowUp, EyeSlash, Minus, SignOut, Trash } from "@phosphor-icons/react";

/** From here on, letting go does it. Before that the row slides back. */
const FAR = 104;
/** From here the word fits. */
const WORD = 96;
/** A finger that starts at the edge of the screen goes back a page on an iPhone. */
const EDGE = 24;
/** What a side does. `other` and `top` move a list down to Other lists and back, `hide` is for a part. `asks`: it opens a question, so the row slides back. */
export type Swipe = { does: "other" | "top" | "hide" | "unfollow" | "delete" | "leave"; asks?: boolean; run: () => void };
export const SWIPES = {
  other: { word: "Other lists", Icon: ArrowDown }, top: { word: "Move up", Icon: ArrowUp }, hide: { word: "Hide", Icon: EyeSlash },
  unfollow: { word: "Unfollow", Icon: Minus }, delete: { word: "Delete", Icon: Trash }, leave: { word: "Leave", Icon: SignOut },
} as const;

/** You no longer have it afterwards, so it is red. */
export const leaves = (s: Swipe) => !["other", "top", "hide"].includes(s.does);

/**
 * Swipe a row on Home with a finger: right moves it to Other lists or back up, left unfollows, leaves or deletes it (Alex, 29 Dec 2026 and 2 Jan 2027).
 * The word and a colour say which, red for what goes. A side that does nothing hardly moves. Up and down still scrolls the page.
 */
export function SwipeOff({ left, right, onStart, children }: { left?: Swipe; right?: Swipe; /** The row starts moving to the left: time to ask what the question needs. */ onStart?: () => void; children: ReactNode }) {
  const [x, setX] = useState(0);
  const [moving, setMoving] = useState(false);
  const from = useRef<{ x: number; y: number; swiping: boolean } | null>(null);
  const swiped = useRef(false);

  const down = (e: PointerEvent) => {
    swiped.current = false;
    const edge = e.clientX < EDGE || e.clientX > window.innerWidth - EDGE;
    from.current = e.pointerType === "mouse" || !e.isPrimary || edge ? null : { x: e.clientX, y: e.clientY, swiping: false };
  };
  const move = (e: PointerEvent<HTMLElement>) => {
    const f = from.current;
    if (!f) return;
    const dx = e.clientX - f.x, far = Math.abs(dx), dy = Math.abs(e.clientY - f.y);
    if (!f.swiping) {
      if (dy > 10) { from.current = null; return; }
      if (far < 10 || far < dy * 1.5) return;
      f.swiping = swiped.current = true;
      e.currentTarget.setPointerCapture(e.pointerId);
      setMoving(true);
      if (dx < 0) onStart?.();
    }
    setX((dx > 0 ? right : left) ? dx : dx * 0.12);
  };
  const end = (e: PointerEvent<HTMLElement>) => {
    const f = from.current;
    from.current = null;
    if (!f?.swiping) return;
    setMoving(false);
    const dx = e.clientX - f.x, side = dx > 0 ? right : left;
    if (e.type !== "pointerup" || !side || Math.abs(dx) < FAR) return setX(0);
    if (side.asks) { setX(0); side.run(); return; }
    setX(Math.sign(dx) * e.currentTarget.offsetWidth);
    // Back in place when it could not be done, or when Undo brings it back.
    setTimeout(() => { side.run(); setX(0); }, 160);
  };
  const side = x > 0 ? right : left, far = Math.abs(x) >= FAR;
  const { word, Icon } = SWIPES[side?.does ?? "other"], goes = !!side && leaves(side);
  const colour = far ? (goes ? "bg-bad text-card" : "bg-ink text-card") : goes ? "bg-[color-mix(in_srgb,var(--bad)_16%,var(--card))] text-bad" : "bg-rg text-ink";
  return (
    <div data-swipe className="relative touch-pan-y select-none overflow-hidden [-webkit-touch-callout:none]"
      onPointerDown={down} onPointerMove={move} onPointerUp={end} onPointerCancel={end}
      onClickCapture={(e) => { if (swiped.current) { e.preventDefault(); e.stopPropagation(); swiped.current = false; } }}>
      {x !== 0 && side && (
        <span aria-hidden className={`absolute inset-0 flex items-center gap-2 px-5 text-[15px] font-semibold ${x < 0 ? "flex-row-reverse" : ""} ${colour}`}>
          <Icon size={20} weight="bold" />{Math.abs(x) >= WORD && word}
        </span>
      )}
      <div style={x ? { transform: `translateX(${x}px)` } : undefined}
        className={`relative bg-card ${moving ? "" : "transition-transform duration-150 motion-reduce:transition-none"}`}>{children}</div>
    </div>
  );
}
