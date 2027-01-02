"use client";

import { startTransition, useEffect, useOptimistic, useRef, useState, type ReactNode } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { CaretDown, CaretRight, Check, DotsSixVertical, Eye, GearSix, SlidersHorizontal } from "@phosphor-icons/react";
import { arrangeProfile, countriesBeen, setFactPin, setListHidden, setPins, setWhoSees } from "@/app/profile-actions";
import { EditRows, OffRows } from "@/components/edit-rows";
import { CategoryTile } from "@/components/icon";
import { shiftOf, useDrag } from "@/components/make/drag";
import { PinEdit } from "@/components/profile/pin-edit";
import type { Person } from "@/components/profile/round";
import { Sheet } from "@/components/profile/sheet";
import { Switch } from "@/components/switch";
import { showToast } from "@/components/toast";
import { inOrder } from "@/lib/home-themes";
import type { PinnedFact } from "@/lib/list-facts";
import type { Audience } from "@/lib/nearby";
import type { Profile, ProfileList } from "@/lib/profile";
import { afterChoice, type FriendsGet, type OthersGet } from "@/lib/who-sees";
import { PARTS, pinned, withPart, type Layout, type Part, type Pinned } from "@/lib/profile-layout";

const ROUND = "inline-flex size-11 items-center justify-center rounded-full border border-edge bg-pill hover:bg-segb";
/** On a computer with its word beside it, on the band. */
export const WIDE = "desk:h-10 desk:w-auto desk:gap-2 desk:bg-[color-mix(in_srgb,var(--c0)_78%,transparent)] desk:px-4 desk:text-[14.5px] desk:font-medium desk:hover:bg-[var(--c0)]";
const HEAD = "px-1 text-sm font-medium text-mut", CARD = "rounded-card border border-edge bg-card";
const NAME: Record<Part, string> = { pins: "Pinned", lists: "My lists", map: "Map of where you’ve been", later: "For later", diary: "Diary" };
const WHO: Record<Audience, string> = { private: "Only you", friends: "Friends", public: "Everyone" };
/** Who may see the parts where somebody can choose that. For the lists it is the same choice as in Settings. */
const CHOICES: Partial<Record<Part, Audience[]>> = { lists: ["friends", "public", "private"], map: ["friends", "public", "private"] };
/** From so many countries a map says something. */
const ENOUGH = 2;

/** As on Home, arranging is `?edit=1` in the address, so the back button of a phone ends it too. */
const useEditing = () => useSearchParams().get("edit") === "1";

/** The buttons at the top of your own profile: share, arrange and settings. */
export function ProfileButtons({ share }: { share: ReactNode }) {
  return (
    <>
      {share}
      <span className="flex gap-2 desk:-order-1">
        <button type="button" aria-label="Arrange your profile" title="Arrange your profile" className={`${ROUND} ${WIDE}`}
          onClick={() => { window.history.pushState(null, "", "?edit=1"); window.scrollTo(0, 0); }}><SlidersHorizontal size={20} className="desk:size-[17px]" aria-hidden /><span aria-hidden className="hidden desk:inline">Arrange</span></button>
        <Link href="/settings" aria-label="Settings" className={`${ROUND} desk:hidden`}><GearSix size={22} aria-hidden /></Link>
      </span>
    </>
  );
}

/** What stands on your profile, away while you arrange it. */
export function NotWhileArranging({ children }: { children: ReactNode }) {
  return useEditing() ? null : children;
}

type Props = { path: string; who: Person; lists: ProfileList[]; facts: PinnedFact[]; layout: Layout; sees: NonNullable<Profile["sees"]>; pins: ReactNode };
/** Your profile while you arrange it: its parts and who sees them, then your pins and lists. Every change is kept at once. */
export function ArrangeProfile(props: Props) {
  return useEditing() ? <Arrange {...props} /> : null;
}

function Arrange({ path, who, pins, ...now }: Props) {
  const [lists, setLists] = useOptimistic(now.lists);
  const [facts, setFacts] = useOptimistic(now.facts);
  const [layout, setLayout] = useOptimistic(now.layout);
  const [sees, setSees] = useOptimistic(now.sees);
  const [asking, setAsking] = useState<Part | null>(null);
  const [countries, setCountries] = useState(0);
  const done = useRef<HTMLButtonElement>(null);
  useEffect(() => { done.current?.focus({ preventScroll: true }); countriesBeen().then(setCountries, () => null); }, []);

  const save = (show: () => void, work: () => Promise<{ ok: boolean }>) => startTransition(async () => {
    show();
    const r = await work().catch(() => ({ ok: false }));
    if (!r.ok) showToast({ title: "That didn’t work", line: "Try again in a moment" });
  });
  const row = pinned(lists, facts, layout.pins);
  const unpin = ({ key, list, fact }: Pinned) => {
    if (fact) save(() => setFacts(facts.filter((f) => f !== fact)), () => setFactPin(fact.list.id, fact.key, false));
    else save(() => setLists(lists.map((l) => (l === list ? { ...l, pin: null } : l))), () => setPins(row.flatMap((r) => (r.list && r.key !== key ? r.key : []))));
  };
  const orderPins = (keys: string[]) => save(() => setLayout({ ...layout, pins: keys }), () => arrangeProfile({ pins: keys }));
  const orderLists = (ids: string[]) => { const next = inOrder(lists, ids); save(() => setLists(next), () => arrangeProfile({ lists: next.map((l) => l.id) })); };
  const hide = (l: ProfileList, hidden: boolean) => save(() => setLists(lists.map((x) => (x === l ? { ...x, hidden, pin: hidden ? null : x.pin } : x))), () => setListHidden(l.id, hidden));
  const setParts = (parts: Part[]) => save(() => setLayout({ ...layout, parts }), () => arrangeProfile({ parts }));
  const turn = (p: Part, on: boolean) => setParts(on ? withPart(layout.parts, p) : layout.parts.filter((x) => x !== p));
  const move = (from: number, to: number) => { const next = [...layout.parts]; next.splice(to, 0, ...next.splice(from, 1)); setParts(next); };
  const closed = sees.others === "nothing";
  const seen = (p: Part): Audience => {
    if (p === "pins") return closed ? "friends" : "public";
    if (p === "lists") return sees.others === "counts" ? "public" : sees.friends === "pins" ? "private" : "friends";
    // The map says which countries, so friends only get it when they see which.
    if (p === "map") return layout.mapFor === "public" ? (closed ? "friends" : "public") : layout.mapFor === "friends" && sees.friends === "ticks" ? "friends" : "private";
    return "private";
  };
  const listsFor = (to: Audience): { friends?: FriendsGet; others?: OthersGet } => (to === "public" ? { others: "counts" }
    : { friends: to === "private" ? "pins" : sees.friends === "pins" ? "counts" : sees.friends, others: closed ? "nothing" : "pins" });
  const show = (p: Part, to: Audience) => {
    setAsking(null);
    if (p === "map") save(() => setLayout({ ...layout, mapFor: to }), () => arrangeProfile({ mapFor: to }));
    else save(() => setSees(afterChoice(sees, listsFor(to))), () => setWhoSees(listsFor(to)));
  };
  const { drag, grab } = useDrag((from, to) => move(from, Math.min(to, layout.parts.length - 1)));
  const shown = lists.filter((l) => !l.hidden), off = lists.filter((l) => l.hidden), away = PARTS.filter((p) => p !== "map" && !layout.parts.includes(p));
  const mapOff = !layout.parts.includes("map");

  const partRow = (p: Part, i: number, on: boolean) => {
    const held = on && drag?.from === i, shift = on ? shiftOf(drag && { ...drag, to: Math.min(drag.to, layout.parts.length - 1) }, i) : 0, choices = on ? CHOICES[p] : undefined;
    const eye = <><Eye size={14} aria-hidden />{WHO[seen(p)]}</>;
    return (
      <li key={p} style={shift || held ? { transform: `translateY(${shift}px)` } : undefined}
        className={`flex min-h-[62px] items-center border-b border-line pr-4 last:border-b-0 ${held ? "relative z-10 rounded-tabs bg-card shadow-xl" : ""}`}>
        {on ? (
          <button type="button" aria-label={`Move ${NAME[p]}, number ${i + 1} of ${layout.parts.length}. Use the arrow keys`} onPointerDown={(e) => grab(e, i)}
            onKeyDown={(e) => { const by = e.key === "ArrowUp" ? -1 : e.key === "ArrowDown" ? 1 : 0; if (by) { e.preventDefault(); if (layout.parts[i + by]) move(i, i + by); } }}
            className="flex min-h-[62px] w-12 shrink-0 cursor-grab touch-none select-none items-center justify-center text-mut"><DotsSixVertical size={22} weight="bold" aria-hidden /></button>
        ) : <span className="w-12 shrink-0" />}
        <span className="min-w-0 flex-1 py-1 leading-snug">
          <span className={`block font-medium ${on ? "" : "text-mut"}`}>{NAME[p]}</span>
          {choices ? <button type="button" onClick={() => setAsking(p)} aria-label={`Who sees ${NAME[p]}: ${WHO[seen(p)]}`} className="-my-2 -ml-1 inline-flex min-h-9 items-center gap-1 px-1 text-sm text-mut">{eye}<CaretDown size={12} aria-hidden /></button>
            : <span className="flex items-center gap-1 text-sm text-mut">{on ? eye : "Off"}</span>}
        </span>
        <button type="button" role="switch" aria-checked={on} aria-label={`${NAME[p]} on your profile`} onClick={() => turn(p, !on)} className="grid min-h-11 place-items-center"><Switch on={on} /></button>
      </li>
    );
  };

  return (
    <div className="mx-auto max-w-2xl pb-4 desk:pt-8">
      <div className="flex min-h-11 items-center justify-between gap-3">
        <h1 className="font-display text-[30px] font-semibold tracking-[-0.03em]">Arrange</h1>
        <button ref={done} type="button" onClick={() => { window.history.replaceState(null, "", window.location.pathname); window.scrollTo(0, 0); }} className="btn min-h-11! px-5 text-base!">Done</button>
      </div>
      <Link href={`${path}?look=everyone`} className={`${CARD} mt-5 flex min-h-12 items-center gap-3 px-4 font-medium text-acc hover:bg-bg`}>
        <Eye size={21} aria-hidden /><span className="flex-1">See what others see</span><CaretRight size={16} className="text-mut" aria-hidden />
      </Link>
      <h2 id="edit-parts" className={`${HEAD} mb-2 mt-7`}>On your profile</h2>
      <ul aria-labelledby="edit-parts" className={CARD}>
        {layout.parts.map((p, i) => partRow(p, i, true))}
        {away.map((p) => partRow(p, -1, false))}
      </ul>
      {mapOff && countries >= ENOUGH && (
        <section aria-labelledby="edit-extra" className="mt-6">
          <h2 id="edit-extra" className={`${HEAD} mb-2`}>Extra</h2>
          <button type="button" role="switch" aria-checked={false} onClick={() => turn("map", true)} className={`${CARD} flex min-h-[62px] w-full items-center gap-3 px-4 text-left`}>
            <CategoryTile categoryKey="country" />
            <span className="min-w-0 flex-1 leading-snug"><span className="block font-medium">{NAME.map}</span><span className="block text-sm text-mut">{countries} countries</span></span>
            <Switch on={false} />
          </button>
        </section>
      )}
      {layout.parts.includes("pins") && lists.length > 0 && (
        <section aria-labelledby="edit-pins" className="mt-6">
          <div className="mb-1 flex min-h-11 items-center justify-between"><h2 id="edit-pins" className={HEAD}>Order of your pins</h2>{row.length > 0 && pins}</div>
          {row.length ? <PinEdit pins={row} who={who} onOrder={orderPins} onOff={unpin} /> : pins}
        </section>
      )}
      {layout.parts.includes("lists") && lists.length > 0 && (
        <section aria-labelledby="edit-lists" className="mt-6">
          <h2 id="edit-lists" className={`${HEAD} mb-2`}>Order of your lists</h2>
          {shown.length ? <EditRows place="your profile" lists={shown} onOrder={orderLists} onOff={(l) => hide(l, true)} />
            : <p className={`${CARD} px-4 py-4 text-sm text-mut`}>Your lists are all off your profile. Put one back below.</p>}
          {off.length > 0 && (
            <>
              <h3 className={`${HEAD} mt-4`}>Not on your profile</h3>
              <p className="mb-2 mt-0.5 px-1 text-sm text-mut">Nobody else sees these</p>
              <OffRows place="your profile" lists={off} onOn={(l) => hide(l, false)} />
            </>
          )}
        </section>
      )}
      {asking && (
        <Sheet title="Who sees it" sub={NAME[asking]} onClose={() => setAsking(null)}>
          <div role="radiogroup" aria-label={`Who sees ${NAME[asking]}`} className={`${CARD} mb-1 overflow-hidden`}>
            {CHOICES[asking]!.map((w) => (
              <button key={w} type="button" role="radio" aria-checked={seen(asking) === w} onClick={() => show(asking, w)}
                className="flex min-h-[52px] w-full items-center border-b border-line px-4 text-left font-medium last:border-b-0">
                <span className="flex-1">{WHO[w]}</span>{seen(asking) === w && <Check size={18} weight="bold" className="text-acc" aria-hidden />}
              </button>
            ))}
          </div>
        </Sheet>
      )}
    </div>
  );
}
