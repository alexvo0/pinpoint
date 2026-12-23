"use client";

import { startTransition, useId, useOptimistic, useRef, useState, type PointerEvent } from "react";
import Link from "next/link";
import { CaretDown, X } from "@phosphor-icons/react";
import { setPartOnHome, setPartsFolded } from "@/app/actions";
import type { Count, HomeList } from "@/lib/data";
import { listHref, type PartCount } from "@/lib/list-parts";
import { CategoryTile } from "@/components/icon";
import { PartLine } from "@/components/list-name";
import { Bar, Count as CountText, Ring } from "@/components/progress";
import { showToast } from "@/components/toast";

/**
 * One list on Home, with a few of its parts below it. Without its count yet, the name stands there already.
 * The arrow beside the name folds the parts away, and that is remembered. Swiping a part to the right takes it off.
 */
export function HomeRow({ list: l, count, lines: now = [], pick, part }: {
  list: HomeList; count?: Count; lines?: PartCount[]; pick: string | undefined; part: string | null;
}) {
  const id = useId();
  const [folded, setFolded] = useOptimistic(l.folded);
  const [lines, setLine] = useOptimistic(now, (some, { p, shown }: { p: PartCount; shown: boolean }) => {
    const others = some.filter((x) => x.id !== p.id);
    return shown ? [...others, p].sort((a, b) => b.done - a.done || a.name.localeCompare(b.name)) : others;
  });
  const here = pick === l.slug;
  // A line is lit when you look at that part, otherwise the list itself. A folded line can't be.
  const lit = here && !folded ? lines.find((p) => p.id === part)?.id : undefined;
  const on = here && !lit;
  const c = count ?? { done: 0, total: 0 };

  const fold = () => startTransition(async () => { setFolded(!folded); failed(await setPartsFolded(l.id, !folded)); });
  const show = (p: PartCount, shown: boolean) => startTransition(async () => {
    setLine({ p, shown });
    failed(await setPartOnHome(l.id, p.id, shown, "/"));
  });
  const takeOff = (p: PartCount) => {
    show(p, false);
    showToast({ title: `${p.name} is off Home`, line: l.name, action: { label: "Undo", run: () => show(p, true) } });
  };

  // The whole row opens the list; the arrow lies on top of it.
  const link = "after:absolute after:inset-0 focus-visible:outline-none focus-visible:after:outline-2 focus-visible:after:-outline-offset-2 focus-visible:after:outline-acc";
  const name = <span className="line-clamp-2">{l.name}</span>;
  return (
    <li className="border-b border-line last:border-b-0">
      <div className={`relative flex min-h-[62px] items-center gap-3.5 px-4 ${on ? "desk:bg-tint/50" : "desk:hover:bg-bg"}`}>
        <CategoryTile categoryKey={l.categoryKey} look={l.look} />
        <div className="min-w-0 flex-1">
          <div className="flex items-center text-base font-medium leading-snug">
            <Link href={`/l/${l.slug}`} className={`min-w-0 py-2 desk:hidden ${link}`}>{name}</Link>
            <Link href={`/?l=${l.slug}`} scroll={false} aria-current={on ? "true" : undefined} className={`hidden min-w-0 desk:block ${link}`}>{name}</Link>
            {lines.length > 0 && (
              <button type="button" aria-expanded={!folded} aria-controls={id} aria-label={`Parts of ${l.name}`} onClick={fold}
                className="relative z-[1] -my-2 inline-flex size-11 shrink-0 items-center justify-center rounded-full text-mut hover:text-ink desk:-my-3">
                <CaretDown size={14} weight="bold" className={`transition-transform motion-reduce:transition-none ${folded ? "" : "rotate-180"}`} aria-hidden />
              </button>
            )}
          </div>
          <div className="mt-1.5 hidden desk:block"><Bar {...c} /></div>
        </div>
        {count ? <CountText {...count} /> : <span aria-hidden className="h-4 w-14 animate-pulse rounded-full bg-off" />}
        <span className="desk:hidden"><Ring {...c} categoryKey={l.categoryKey} look={l.look} size={36} /></span>
      </div>
      {lines.length > 0 && (
        <div id={id} inert={folded}
          className={`grid transition-[grid-template-rows] duration-200 motion-reduce:transition-none ${folded ? "grid-rows-[0fr]" : "grid-rows-[1fr]"}`}>
          <ul aria-label={`Parts of ${l.name}`} className="min-h-0 overflow-hidden">
            {lines.map((p) => <PartRow key={p.id} slug={l.slug} part={p} lit={lit === p.id} onTakeOff={() => takeOff(p)} />)}
            <li aria-hidden className="h-2" />
          </ul>
        </div>
      )}
    </li>
  );
}

function failed(res: { ok: boolean } | undefined) {
  if (res && !res.ok) showToast({ title: "That didn\u2019t work", line: "Try again in a moment" });
}

/** From here on, letting go takes the part off. */
const FAR = 96;

/** A part, small and below its list. Swipe it to the right with a finger, or use the cross with a mouse, to take it off Home. */
function PartRow({ slug, part: p, lit, onTakeOff }: { slug: string; part: PartCount; lit: boolean; onTakeOff: () => void }) {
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
      setTimeout(onTakeOff, 160);
    } else setX(0);
  };

  const inner = (
    <>
      <PartLine part={p} className="flex-1" />
      <span className="whitespace-nowrap text-sm text-mut">
        <span className="font-semibold text-ink">{p.done.toLocaleString("en")}</span> of {p.total.toLocaleString("en")}
      </span>
    </>
  );
  const row = "min-h-10 items-center gap-3 pl-[70px] pr-4 [-webkit-touch-callout:none]";
  return (
    // Up and down still scrolls the page; sideways is ours.
    <li className="group/part relative touch-pan-y select-none overflow-hidden"
      onPointerDown={down} onPointerMove={move} onPointerUp={end} onPointerCancel={end}
      onClickCapture={(e) => { if (swiped.current) { e.preventDefault(); e.stopPropagation(); swiped.current = false; } }}>
      {x > 0 && (
        <span aria-hidden className={`absolute inset-0 flex items-center gap-1.5 pl-4 text-sm font-medium transition-colors ${x >= FAR ? "bg-[var(--b2)] text-white" : "bg-tint text-tk"}`}>
          <X size={15} weight="bold" />Take off
        </span>
      )}
      <div style={x ? { transform: `translateX(${x}px)` } : undefined}
        className={`relative bg-card ${moving ? "" : "transition-transform duration-150 motion-reduce:transition-none"}`}>
        <Link href={listHref(slug, p.id)} draggable={false} className={`flex desk:hidden ${row}`}>{inner}</Link>
        <Link href={`/?l=${slug}&part=${p.id}`} scroll={false} draggable={false} aria-current={lit ? "true" : undefined}
          className={`hidden desk:flex ${row} ${lit ? "bg-tint/50" : "hover:bg-bg"}`}>{inner}</Link>
        <button type="button" aria-label={`Take ${p.name} off Home`} title="Take off Home" onClick={onTakeOff}
          className="absolute left-5 top-1/2 hidden size-8 -translate-y-1/2 items-center justify-center rounded-full text-mut opacity-0 hover:bg-segb hover:text-ink focus-visible:opacity-100 group-hover/part:opacity-100 desk:inline-flex">
          <X size={14} weight="bold" aria-hidden />
        </button>
      </div>
    </li>
  );
}
