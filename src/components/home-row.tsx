"use client";

import { startTransition, useId, useOptimistic, useState } from "react";
import Link from "next/link";
import { CaretDown, X } from "@phosphor-icons/react";
import { followAgain, setListOnHome, setPartFollow, setPartsFolded, unfollow } from "@/app/actions";
import { removeUnheld } from "@/app/own-list-actions";
import type { Scope } from "@/lib/countries";
import type { Count, HomeList, Leaves } from "@/lib/data";
import { followedName, listHref, type PartCount, type PartRef } from "@/lib/list-parts";
import { fitList } from "@/lib/name-width";
import { showsTotal, type TotalRule } from "@/lib/total";
import { CategoryTile } from "@/components/icon";
import { Flag } from "@/components/flag";
import { PartLine } from "@/components/list-name";
import { CountRing, OfTotal } from "@/components/progress";
import { MoreMenu } from "@/components/more-menu";
import { Ask, AskDelete, askHeld, heldOf } from "@/components/swipe-ask";
import { leaves, SWIPES, SwipeOff, type Swipe } from "@/components/swipe-off";
import { showToast } from "@/components/toast";

/**
 * One list on Home, with a few of its parts below it. Without its count yet, the name stands there already.
 * The arrow beside the name folds the parts away, and that is remembered. Swiping to the right moves it to Other lists at the bottom, and from there
 * back up. To the left you unfollow it, or your own list is deleted after a question. A computer has both behind three dots.
 * `own`: this part is all you follow of the list, so the row is about that part (a type by its own name, "Ferrari cars"). Of several parts the row counts them together.
 */
export function HomeRow({ list: l, own = null, count, lines: now = [], scope, small = false }: {
  list: HomeList; own?: PartRef | null; count?: Count; lines?: PartCount[]; /** Said of a whole list that has parts below it. */ scope?: Scope; /** Under Other lists: one line, without its parts. */ small?: boolean;
}) {
  const id = useId();
  /** What is asked before it goes: who has your list, or why leaving somebody else's is for good. */
  const [ask, setAsk] = useState<ReturnType<typeof heldOf> | Leaves | null>(null);
  const [gone, setGone] = useOptimistic(false);
  const [folded, setFolded] = useOptimistic(l.folded);
  const [lines, setLine] = useOptimistic(now, (some, { p, shown }: { p: PartCount; shown: boolean }) => {
    const others = some.filter((x) => x.id !== p.id);
    return shown ? [...others, p].sort((a, b) => b.done - a.done || a.name.localeCompare(b.name)) : others;
  });

  const fold = () => startTransition(async () => { setFolded(!folded); failed(await setPartsFolded(l.id, !folded)); });
  const show = (p: PartCount, shown: boolean) => startTransition(async () => {
    setLine({ p, shown });
    failed(await setPartFollow(l.id, p.id, shown, "/"));
  });
  const takeOff = (p: PartCount) => {
    show(p, false);
    showToast({ title: l.parts ? `You don\u2019t follow ${followedName(l.name, [p])} any more` : `${followedName(l.name, [p])} is hidden`, action: { label: "Undo", run: () => show(p, true) } });
  };

  const called = own ? followedName(l.name, [own]) : l.name;
  /** Undo of unfollowing: under Other lists again when it stood there. */
  const back = async (r: { ok: boolean }) => failed(r.ok && !l.onHome ? await setListOnHome(l.id, false) : r);
  const partOff = (p: PartRef) => startTransition(async () => {
    setGone(true);
    const r = await setPartFollow(l.id, p.id, false, "/");
    if (!r.ok) return failed(r);
    showToast({
      title: `You don\u2019t follow ${followedName(l.name, [p])} any more`, line: "What you ticked stays",
      action: { label: "Undo", run: () => startTransition(async () => back(await setPartFollow(l.id, p.id, true, "/", r.position, r.way))) },
    });
  });
  const listOff = () => {
    startTransition(async () => { setGone(true); failed(await setListOnHome(l.id, false)); });
    showToast({
      title: `${called} moved to Other lists`,
      action: { label: "Undo", run: () => startTransition(async () => failed(await setListOnHome(l.id, true))) },
    });
  };
  const listOn = () => {
    startTransition(async () => { setGone(true); failed(await setListOnHome(l.id, true)); });
    showToast({ title: `${called} moved up`, action: { label: "Undo", run: () => startTransition(async () => failed(await setListOnHome(l.id, false))) } });
  };
  const listAway = (left = false) => startTransition(async () => {
    setGone(true);
    const { ok, was } = await unfollow(l.id).catch((): Awaited<ReturnType<typeof unfollow>> => ({ ok: false }));
    if (!ok || !was) return failed({ ok: false });
    showToast({ title: left ? "You left" : "Unfollowed", line: l.name, action: left ? undefined : { label: "Undo", run: () => startTransition(async () => back(await followAgain(l.id, was))) } });
  });
  const remove = () => startTransition(async () => {
    setGone(true);
    const r = await removeUnheld(l.id).catch((): Awaited<ReturnType<typeof removeUnheld>> => ({ ok: false }));
    if (r.held) return showToast({ title: "This list stays", line: "Somebody follows it now" });
    if (!r.ok) return failed(r);
    showToast({ title: "Deleted", line: l.name });
  });
  const away: Swipe = l.away === "delete" ? { does: "delete", asks: true, run: () => setAsk(heldOf(l.id)) }
    : l.away !== "unfollow" ? { does: "leave", asks: true, run: () => setAsk(l.away as Leaves) }
    : { does: "unfollow", run: () => (own ? partOff(own) : listAway()) };
  const move: Swipe = l.onHome ? { does: "other", run: listOff } : { does: "top", run: listOn };
  if (gone) return null;

  // The whole row opens the list; the arrow lies on top of it.
  const link = "after:absolute after:inset-0 focus-visible:outline-none focus-visible:after:outline-2 focus-visible:after:-outline-offset-2 focus-visible:after:outline-acc";
  const name = <span className="line-clamp-2" style={{ fontSize: fitList(own?.own ?? l.name, lines.length > 0 ? 44 : 0) }}>{own?.own ?? l.name}</span>;
  return (
    <li className="border-b border-line last:border-b-0">
      {typeof ask === "string" ? <Ask title={`Leave ${called}?`} sub={LEAVES[ask]} yes="Leave list" goes onYes={() => listAway(true)} onClose={() => setAsk(null)} />
        : ask && <AskDelete name={l.name} held={ask} onDelete={remove} onOther={l.onHome ? listOff : undefined} onClose={() => setAsk(null)} />}
      <div className="group/row relative">
      <SwipeOff left={away} right={move} onStart={l.away === "delete" ? () => askHeld(l.id) : undefined}>
        {small ? (
          <div className="relative flex min-h-[48px] items-center gap-3 px-4 desk:hover:bg-bg">
            <span className="grid w-10 shrink-0 place-items-center"><CategoryTile categoryKey={l.categoryKey} look={l.look} size={28} /></span>
            <Link href={listHref(l.slug, own)} draggable={false} className={`min-w-0 flex-1 truncate text-[15px] font-medium ${link}`}>{called}</Link>
            {count && <span className="shrink-0 whitespace-nowrap text-sm text-mut desk:group-hover/row:pr-8"><span className="font-semibold text-ink">{count.done.toLocaleString("en")}</span>{showsTotal(count, l.rule) && ` of ${count.total.toLocaleString("en")}`}</span>}
          </div>
        ) : <div className={`relative flex min-h-[62px] items-center gap-3.5 px-4 desk:hover:bg-bg`}>
          <CategoryTile categoryKey={l.categoryKey} look={l.look} />
          <div className="min-w-0 flex-1 py-2 [container-type:inline-size]">
            <div className="flex items-center text-base font-medium leading-snug">
              <Link href={listHref(l.slug, own)} draggable={false} className={`min-w-0 ${link}`}>{name}</Link>
              {lines.length > 0 && (
                <button type="button" aria-expanded={!folded} aria-controls={id} aria-label={`Parts of ${l.name}`} onClick={fold}
                  className="relative z-[1] -my-3 inline-flex size-11 shrink-0 items-center justify-center rounded-full text-mut hover:text-ink">
                  <CaretDown size={14} weight="bold" className={`transition-transform motion-reduce:transition-none ${folded ? "" : "rotate-180"}`} aria-hidden />
                </button>
              )}
            </div>
            {own && !own.own ? (
              <span className="flex min-w-0 items-center gap-1.5 text-sm text-mut"><PartLine part={own} />{count && <span className="shrink-0"><OfTotal bare {...count} rule={l.rule} categoryKey={l.categoryKey} word={l.word} /></span>}</span>
            ) : count && scope && lines.length > 0 && !folded ? (
              <span className="flex min-w-0 items-center gap-1.5 text-sm text-mut">
                {scope.code && <Flag code={scope.code} size={16} />}<span className="truncate">{scope.name}</span>
                <span className="shrink-0"><OfTotal bare {...count} rule={l.rule} categoryKey={l.categoryKey} word={l.word} /></span>
              </span>
            ) : count ? (
              <OfTotal bare {...count} rule={l.rule} categoryKey={l.categoryKey} word={l.word} note={l.parts && !own ? `, ${l.parts.length} parts` : ""} />
            ) : <span aria-hidden className="my-1 block h-3 w-12 animate-pulse rounded-full bg-off" />}
          </div>
          <CountRing done={count?.done} total={count?.total ?? 0} rule={l.rule} categoryKey={l.categoryKey} look={l.look} />
          <span aria-hidden className="-ml-3.5 hidden w-0 transition-[width] desk:pointer-fine:block group-hover/row:w-8 group-focus-within/row:w-8 motion-reduce:transition-none" />
        </div>}
      </SwipeOff>
      <div className="absolute right-3 top-1/2 hidden -translate-y-1/2 opacity-0 focus-within:opacity-100 group-hover/row:opacity-100 has-[[aria-expanded=true]]:z-40 has-[[aria-expanded=true]]:opacity-100 desk:pointer-fine:block">
        <MoreMenu label={`More about ${called}`} items={[move, away].map((w) => { const { word, Icon } = SWIPES[w.does]; return { label: MENU[w.does] ?? word, icon: <Icon size={20} />, ends: leaves(w), onSelect: w.run }; })} />
      </div>
      </div>
      {!small && lines.length > 0 && (
        <div id={id} inert={folded}
          className={`grid transition-[grid-template-rows] duration-200 motion-reduce:transition-none ${folded ? "grid-rows-[0fr]" : "grid-rows-[1fr]"}`}>
          <ul aria-label={`Parts of ${l.name}`} className="min-h-0 overflow-hidden">
            {lines.map((p) => <PartRow key={p.id} rule={l.rule} slug={l.slug} part={p} stops={!!l.parts} onTakeOff={() => takeOff(p)} />)}
            <li aria-hidden className="h-2" />
          </ul>
        </div>
      )}
    </li>
  );
}

const MENU: Partial<Record<Swipe["does"], string>> = { other: "Move to Other lists", delete: "Delete list", leave: "Leave list" };
const LEAVES: Record<Leaves, string> = { gone: "You can\u2019t get it back", link: "You can\u2019t find it again without the link", help: "You won\u2019t help with it any more" };

function failed(res: { ok: boolean } | undefined) {
  if (res && !res.ok) showToast({ title: "That didn\u2019t work", line: "Try again in a moment" });
}

/** A part, small and below its list. Swipe it to the right with a finger, or use the cross with a mouse, to hide it. When you follow only parts, `stops`: to the left, and you unfollow it. */
function PartRow({ slug, rule, part: p, stops, onTakeOff }: { stops: boolean; slug: string; rule: TotalRule; part: PartCount; onTakeOff: () => void }) {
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
      <SwipeOff {...(stops ? { left: { does: "unfollow", run: onTakeOff } } : { right: { does: "hide", run: onTakeOff } })}>
        <Link href={listHref(slug, p)} draggable={false} className={`flex desk:hover:bg-bg ${row}`}>{inner}</Link>
        <button type="button" aria-label={stops ? `Unfollow ${p.name}` : `Hide ${p.name}`} title={stops ? "Unfollow" : "Hide"} onClick={onTakeOff}
          className="absolute left-5 top-1/2 hidden size-8 -translate-y-1/2 items-center justify-center rounded-full text-mut opacity-0 hover:bg-segb hover:text-ink focus-visible:opacity-100 group-hover/part:opacity-100 desk:inline-flex">
          <X size={14} weight="bold" aria-hidden />
        </button>
      </SwipeOff>
    </li>
  );
}
