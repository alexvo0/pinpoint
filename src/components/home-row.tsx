"use client";

import { startTransition, useId, useOptimistic } from "react";
import Link from "next/link";
import { CaretDown, X } from "@phosphor-icons/react";
import { setListOnHome, setPartFollow, setPartsFolded } from "@/app/actions";
import type { Scope } from "@/lib/countries";
import type { Count, HomeList } from "@/lib/data";
import { followedName, listHref, partKey, partQuery, type PartCount, type PartRef } from "@/lib/list-parts";
import { showsTotal, type TotalRule } from "@/lib/total";
import { CategoryTile } from "@/components/icon";
import { Flag } from "@/components/flag";
import { PartLine } from "@/components/list-name";
import { CountRing, OfTotal } from "@/components/progress";
import { SwipeOff } from "@/components/swipe-off";
import { showToast } from "@/components/toast";

/**
 * One list on Home, with a few of its parts below it. Without its count yet, the name stands there already.
 * The arrow beside the name folds the parts away, and that is remembered. Swiping a part to the right takes it off, and
 * swiping the list itself takes the whole list off Home: you still follow it. `own`: this part is all you follow of
 * the list, so the row is about that part (a type by its own name, "Ferrari cars"), and swiping it stops following it. Of several parts the row counts them together.
 */
export function HomeRow({ list: l, own = null, count, lines: now = [], scope, pick, part, only }: {
  list: HomeList; own?: PartRef | null; count?: Count; lines?: PartCount[]; /** Said of a whole list that has parts below it. */ scope?: Scope; pick: string | undefined; part: string | null; /** The theme or category Home is narrowed to. */ only?: string;
}) {
  const id = useId();
  const [gone, setGone] = useOptimistic(false);
  const [folded, setFolded] = useOptimistic(l.folded);
  const [lines, setLine] = useOptimistic(now, (some, { p, shown }: { p: PartCount; shown: boolean }) => {
    const others = some.filter((x) => x.id !== p.id);
    return shown ? [...others, p].sort((a, b) => b.done - a.done || a.name.localeCompare(b.name)) : others;
  });
  const here = pick === l.slug && (!own || partKey(own) === part);
  // A line is lit when you look at that part, otherwise the list itself. A folded line can't be.
  const lit = here && !folded ? lines.find((p) => partKey(p) === part)?.id : undefined;
  const on = here && !lit;

  const fold = () => startTransition(async () => { setFolded(!folded); failed(await setPartsFolded(l.id, !folded)); });
  const show = (p: PartCount, shown: boolean) => startTransition(async () => {
    setLine({ p, shown });
    failed(await setPartFollow(l.id, p.id, shown, "/"));
  });
  const takeOff = (p: PartCount) => {
    show(p, false);
    showToast({ title: l.parts ? `You don\u2019t follow ${followedName(l.name, [p])} any more` : `${followedName(l.name, [p])} is off Home`, action: { label: "Undo", run: () => show(p, true) } });
  };

  const partOff = (p: PartRef) => startTransition(async () => {
    setGone(true);
    const r = await setPartFollow(l.id, p.id, false, "/");
    if (!r.ok) return failed(r);
    showToast({
      title: `You don\u2019t follow ${followedName(l.name, [p])} any more`, line: "What you ticked stays",
      action: { label: "Undo", run: () => startTransition(async () => failed(await setPartFollow(l.id, p.id, true, "/", r.position, r.way))) },
    });
  });
  const listOff = () => {
    if (own) return partOff(own);
    startTransition(async () => { setGone(true); failed(await setListOnHome(l.id, false)); });
    showToast({
      title: `${l.name} is off Home`, line: "You still follow it",
      action: { label: "Undo", run: () => startTransition(async () => failed(await setListOnHome(l.id, true))) },
    });
  };
  if (gone) return null;

  // The whole row opens the list; the arrow lies on top of it.
  const link = "after:absolute after:inset-0 focus-visible:outline-none focus-visible:after:outline-2 focus-visible:after:-outline-offset-2 focus-visible:after:outline-acc";
  const name = <span className="line-clamp-2">{own?.own ?? l.name}</span>;
  return (
    <li className="border-b border-line last:border-b-0">
      <SwipeOff onOff={listOff}>
        <div className={`relative flex min-h-[62px] items-center gap-3.5 px-4 ${on ? "desk:bg-tint/50" : "desk:hover:bg-bg"}`}>
          <CategoryTile categoryKey={l.categoryKey} look={l.look} />
          <div className="min-w-0 flex-1 py-2">
            <div className="flex items-center text-base font-medium leading-snug">
              <Link href={listHref(l.slug, own)} draggable={false} className={`min-w-0 desk:hidden ${link}`}>{name}</Link>
              <Link href={homeHref(l.slug, own, only)} scroll={false} aria-current={on ? "true" : undefined} className={`hidden min-w-0 desk:block ${link}`}>{name}</Link>
              {lines.length > 0 && (
                <button type="button" aria-expanded={!folded} aria-controls={id} aria-label={`Parts of ${l.name}`} onClick={fold}
                  className="relative z-[1] -my-3 inline-flex size-11 shrink-0 items-center justify-center rounded-full text-mut hover:text-ink">
                  <CaretDown size={14} weight="bold" className={`transition-transform motion-reduce:transition-none ${folded ? "" : "rotate-180"}`} aria-hidden />
                </button>
              )}
            </div>
            {own && !own.own ? (
              <span className="flex min-w-0 items-center gap-1.5 text-sm text-mut"><PartLine part={own} />{count && <span className="shrink-0"><OfTotal {...count} rule={l.rule} categoryKey={l.categoryKey} word={l.word} /></span>}</span>
            ) : count && scope && lines.length > 0 ? (
              <span className="flex min-w-0 items-center gap-1.5 text-sm text-mut">
                {scope.code && <Flag code={scope.code} size={16} />}<span className="truncate">{scope.name}</span>
                <span className="shrink-0"><OfTotal {...count} rule={l.rule} categoryKey={l.categoryKey} word={l.word} /></span>
              </span>
            ) : count ? (
              <OfTotal {...count} rule={l.rule} categoryKey={l.categoryKey} word={l.word} note={l.parts && !own ? `, ${l.parts.length} parts` : ""} />
            ) : <span aria-hidden className="my-1 block h-3 w-12 animate-pulse rounded-full bg-off" />}
          </div>
          <CountRing done={count?.done} total={count?.total ?? 0} rule={l.rule} categoryKey={l.categoryKey} look={l.look} />
        </div>
      </SwipeOff>
      {lines.length > 0 && (
        <div id={id} inert={folded}
          className={`grid transition-[grid-template-rows] duration-200 motion-reduce:transition-none ${folded ? "grid-rows-[0fr]" : "grid-rows-[1fr]"}`}>
          <ul aria-label={`Parts of ${l.name}`} className="min-h-0 overflow-hidden">
            {lines.map((p) => <PartRow key={p.id} rule={l.rule} slug={l.slug} only={only} part={p} lit={lit === p.id} onTakeOff={() => takeOff(p)} />)}
            <li aria-hidden className="h-2" />
          </ul>
        </div>
      )}
    </li>
  );
}

/** The list on Home itself, for a computer. */
const homeHref = (slug: string, part: PartRef | null, only?: string) =>
  `/?${new URLSearchParams({ l: slug, ...(part && { ...partQuery(partKey(part)), own: "1" }), ...(only && { show: only }) })}`;

function failed(res: { ok: boolean } | undefined) {
  if (res && !res.ok) showToast({ title: "That didn\u2019t work", line: "Try again in a moment" });
}

/** A part, small and below its list. Swipe it to the right with a finger, or use the cross with a mouse, to take it off Home. */
function PartRow({ slug, rule, only, part: p, lit, onTakeOff }: { slug: string; rule: TotalRule; only?: string; part: PartCount; lit: boolean; onTakeOff: () => void }) {
  const inner = (
    <>
      <PartLine part={p} className="flex-1" />
      <span className="whitespace-nowrap text-sm text-mut">
        <span className="font-semibold text-ink">{p.done.toLocaleString("en")}</span>{showsTotal(p, rule) && ` of ${p.total.toLocaleString("en")}`}
      </span>
    </>
  );
  const row = "min-h-10 items-center gap-3 pl-[70px] pr-4";
  return (
    <li className="group/part">
      <SwipeOff onOff={onTakeOff}>
        <Link href={listHref(slug, p)} draggable={false} className={`flex desk:hidden ${row}`}>{inner}</Link>
        <Link href={homeHref(slug, p, only)} scroll={false} draggable={false} aria-current={lit ? "true" : undefined}
          className={`hidden desk:flex ${row} ${lit ? "bg-tint/50" : "hover:bg-bg"}`}>{inner}</Link>
        <button type="button" aria-label={`Take ${p.name} off Home`} title="Take off Home" onClick={onTakeOff}
          className="absolute left-5 top-1/2 hidden size-8 -translate-y-1/2 items-center justify-center rounded-full text-mut opacity-0 hover:bg-segb hover:text-ink focus-visible:opacity-100 group-hover/part:opacity-100 desk:inline-flex">
          <X size={14} weight="bold" aria-hidden />
        </button>
      </SwipeOff>
    </li>
  );
}
