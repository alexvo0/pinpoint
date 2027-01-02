"use client";

import { createContext, use, useEffect, useOptimistic, useRef, useState, useTransition } from "react";
import { Star, StarHalf, X } from "@phosphor-icons/react";
import { setRatingOutOf } from "@/app/profile-actions";
import { showToast } from "@/components/toast";
import { inStars, leftStars, ratingText, ratingWords, scrollsPage, slideGives, slideTo, type OutOf } from "@/lib/rating";

const Scale = createContext<Promise<OutOf> | OutOf>(5);

/** How the person who looks wants ratings: in stars or out of 10. Comes as a promise, so no page waits for it. */
export function RatingScale({ outOf, children }: { outOf: Promise<OutOf>; children: React.ReactNode }) {
  return <Scale value={outOf}>{children}</Scale>;
}
function useOutOf(): OutOf {
  const v = use(Scale);
  return typeof v === "number" ? v : use(v);
}

/** A rating in a row, small: a star with "4.5" beside it, or "9/10". */
export function Rating({ value }: { value: number }) {
  const outOf = useOutOf();
  return (
    <span className="inline-flex items-center gap-1 tabular-nums">
      {outOf === 5 && <Star size={14} weight="fill" className="text-acc" aria-hidden />}{ratingText(value, outOf)}
    </span>
  );
}

/** The stars drawn one by one, or "9/10". `outline` is a little larger, with the empty stars there too. */
export function RatingStars({ value, outline = false }: { value: number; outline?: boolean }) {
  const outOf = useOutOf();
  const half = Math.round(value);
  if (outOf === 10) return <span className="shrink-0 text-sm font-medium tabular-nums text-acc">{ratingText(value, 10)}</span>;
  return (
    <span role="img" aria-label={ratingWords(value, 5)} className="flex shrink-0 gap-0.5 text-acc">
      {outline ? [2, 4, 6, 8, 10].map((n) => <StarShape key={n} n={n} value={half} size={16} />) : (
        <>
          {Array.from({ length: Math.floor(half / 2) }, (_, i) => <Star key={i} size={12} weight="fill" />)}
          {half % 2 === 1 && <StarHalf size={12} weight="fill" />}
        </>
      )}
    </span>
  );
}

/** One of five stars: full, half or empty. `n` is what a full one stands for: 2, 4, 6, 8 or 10. */
function StarShape({ n, value, size }: { n: number; value: number; size: number }) {
  return (
    <span className="relative grid place-items-center" aria-hidden>
      <Star size={size} weight={value >= n ? "fill" : "regular"} className={value >= n - 1 ? "text-acc" : "text-ring"} />
      {value === n - 1 && <span className="absolute inset-0 grid place-items-center text-acc [clip-path:inset(0_50%_0_0)]"><Star size={size} weight="fill" /></span>}
    </span>
  );
}

/** A star to slide over, filled from the left as far as the finger is: `part` is 0 to 1. Once it lets go the star settles on a half. */
function FillStar({ part, size, sliding }: { part: number; size: number; sliding: boolean }) {
  return (
    <span className={`relative grid place-items-center ${part > 0 ? "text-acc" : "text-ring"}`} aria-hidden>
      <Star size={size} />
      <span className={`absolute inset-0 text-acc ${sliding ? "" : "motion-safe:transition-[clip-path] motion-safe:duration-150"}`} style={{ clipPath: `inset(0 ${100 - part * 100}% 0 0)` }}><Star size={size} weight="fill" /></span>
    </span>
  );
}

const STEP: Record<string, number> = { ArrowRight: 1, ArrowUp: 1, ArrowLeft: -1, ArrowDown: -1 };
/** What an arrow key makes of it: a half star, or a half point out of 10. Below 1 there is only no rating. */
const stepped = (value: number, by: number, outOf: OutOf) => {
  const to = outOf === 5 ? Math.round(value) + by : value + by / 2;
  return to >= 1 ? Math.min(10, to) : by > 0 ? 1 : 0;
};

/**
 * Giving a rating, 1 to 10 with 0 for none: tap, or slide along the row and let go. The left half of a star is a half
 * star. Out of 10 a tap is a whole point and the button beside the rating makes it a half more (Alex, 29 Dec 2026).
 * The stars fill up to the finger while it slides. A slide is never straight, and the browser took a crooked one for
 * scrolling, so the row keeps the finger unless its first move is clearly up or down (Alex, 2 Jan 2027).
 * `alone`: only the stars, for right after a tick.
 */
export function RatingInput({ label, value, onChange, alone = false }: { label: string; value: number; onChange: (v: number) => void; alone?: boolean }) {
  const outOf = useOutOf();
  /** Where the finger is, 0 to 10. */
  const [sliding, setSliding] = useState<number | null>(null);
  const row = useRef<HTMLDivElement>(null), from = useRef<{ x: number; y: number } | null>(null);
  const shown = sliding === null ? value : slideGives(sliding);
  const follow = (e: React.PointerEvent) => {
    const f = from.current, r = row.current!.getBoundingClientRect();
    return !f || leftStars(e.clientX - f.x, e.clientY - f.y) ? null : slideTo(e.clientX, r.left, r.width);
  };
  const letGo = () => { from.current = null; setSliding(null); };
  // React listens to touches without being able to stop the scrolling, so this one is ours.
  useEffect(() => {
    const el = row.current!;
    let start: Touch | null = null, ours: boolean | null = null;
    const down = (e: TouchEvent) => { start = e.touches[0]; ours = e.touches.length > 1 ? false : null; };
    const move = (e: TouchEvent) => {
      const t = e.touches[0];
      ours ??= !!start && !scrollsPage(t.clientX - start.clientX, t.clientY - start.clientY);
      if (ours && e.cancelable) e.preventDefault();
    };
    el.addEventListener("touchstart", down, { passive: true });
    el.addEventListener("touchmove", move, { passive: false });
    return () => { el.removeEventListener("touchstart", down); el.removeEventListener("touchmove", move); };
  }, []);
  // Out of 10 needs the whole width for its numbers, so there the rating stands above them once it is given.
  const beside = alone && outOf === 5;
  return (
    <div className={beside ? "flex items-center gap-2" : undefined}>
      <div className={beside ? "order-last flex items-center gap-2 text-sm" : alone && !value ? "hidden" : "flex min-h-11 items-center gap-2 text-sm"}>
        <span className={beside ? "hidden" : "flex-1 font-medium text-mut"}>{label}</span>
        {shown ? (
          <>
            <span className="text-base font-semibold tabular-nums">{ratingText(shown, outOf)}</span>
            {outOf === 10 && shown < 10 && (
              <button type="button" aria-label="Half a point more" aria-pressed={shown % 1 > 0} onClick={() => onChange(shown % 1 ? Math.floor(shown) : shown + 0.5)}
                className={`relative ml-1 h-9 rounded-full px-3.5 text-[15px] font-medium after:absolute after:-inset-1 ${shown % 1 ? "bg-acc text-bg" : "bg-tint text-tk"}`}>+ ½</button>
            )}
            <button type="button" aria-label="Take the rating off" onClick={() => { onChange(0); row.current?.focus({ preventScroll: true }); }}
              className="-mr-3 inline-flex size-11 items-center justify-center rounded-full text-mut hover:text-ink"><X size={16} aria-hidden /></button>
          </>
        ) : alone ? null : <span className="text-[13px] text-mut">{outOf === 5 ? "Tap or slide, half stars too" : "Tap or slide"}</span>}
      </div>
      <div ref={row} role="slider" tabIndex={0} aria-label={label} aria-valuemin={0} aria-valuemax={outOf} aria-valuenow={outOf === 5 ? inStars(shown) : shown}
        aria-valuetext={shown ? ratingWords(shown, outOf) : "No rating"}
        onPointerDown={(e) => { if (e.button || !e.isPrimary) return; e.currentTarget.setPointerCapture(e.pointerId); from.current = { x: e.clientX, y: e.clientY }; setSliding(follow(e)); }}
        onPointerMove={(e) => { if (from.current && e.isPrimary) setSliding(follow(e)); }}
        onPointerUp={(e) => { if (!from.current || !e.isPrimary) return; const at = follow(e); letGo(); if (at !== null) onChange(slideGives(at)); }}
        onPointerCancel={letGo}
        onKeyDown={(e) => {
          const to = e.key === "Home" ? 0 : e.key === "End" ? 10 : e.key in STEP ? stepped(value, STEP[e.key], outOf) : null;
          if (to !== null) { e.preventDefault(); onChange(to); }
        }}
        className={`cursor-pointer touch-pan-y select-none rounded-tabs ${outOf === 5 ? `-ml-1 flex ${alone ? "w-[200px]" : "w-[230px]"}` : `grid grid-cols-10 border border-cl bg-segb p-1`}`}>
        {outOf === 5 ? [2, 4, 6, 8, 10].map((n) => (
          <span key={n} className="grid h-11 flex-1 place-items-center"><FillStar part={Math.min(1, Math.max(0, ((sliding ?? Math.round(value)) - n + 2) / 2))} size={alone ? 32 : 38} sliding={sliding !== null} /></span>
        )) : Array.from({ length: 10 }, (_, i) => i + 1).map((n) => (
          <span key={n} aria-hidden className={`grid h-10 place-items-center text-[15px] font-medium tabular-nums ${n === 1 ? "rounded-l-[11px]" : ""} ${n === Math.floor(shown) ? "rounded-r-[11px] bg-acc text-bg" : n < shown ? "bg-tint text-tk" : "text-mut"}`}>{n}</span>
        ))}
      </div>
    </div>
  );
}

/** In Settings. Kept with the account, so it is the same on every device. */
export function RatingChoice({ outOf }: { outOf: OutOf }) {
  const [now, setNow] = useOptimistic(outOf);
  const [, start] = useTransition();
  const pick = (to: OutOf) => start(async () => {
    setNow(to);
    const res = await setRatingOutOf(to).catch(() => ({ ok: false }));
    if (!res.ok) showToast({ title: "That didn't save", line: "Please try again" });
  });
  return (
    <div role="radiogroup" aria-label="Ratings" className="grid grid-cols-2 gap-1 rounded-full border border-cl bg-segb p-1">
      {([[5, "Stars"], [10, "Out of 10"]] as const).map(([k, name]) => (
        <button key={k} type="button" role="radio" aria-checked={now === k} onClick={() => pick(k)}
          className={`relative min-h-9 rounded-full after:absolute after:-inset-y-1 after:inset-x-0 px-1 text-sm font-medium ${now === k ? "bg-sel text-ink shadow-sm" : "text-mut"}`}>
          {name}
        </button>
      ))}
    </div>
  );
}
