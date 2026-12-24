"use client";

import { startTransition, useEffect, useOptimistic, useRef, type ReactNode } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { ArrowDown, ArrowUp, GearSix, Minus, Plus, SlidersHorizontal } from "@phosphor-icons/react";
import { arrangeProfile, setFactPin, setListHidden, setPins } from "@/app/profile-actions";
import { EditRows, OffRows } from "@/components/edit-rows";
import { showToast } from "@/components/toast";
import { inOrder } from "@/lib/home-themes";
import type { PinnedFact } from "@/lib/list-facts";
import type { ProfileList } from "@/lib/profile";
import { PARTS, pinned, type Layout, type Part } from "@/lib/profile-layout";

const ROUND = "inline-flex size-11 items-center justify-center rounded-full border border-cl bg-card hover:bg-bg";
const HEAD = "px-1 text-sm font-medium text-mut", NOTE = "rounded-card border border-cl bg-card px-4 py-4 text-sm text-mut";
const NAME: Record<Part, string> = { lists: "My lists", later: "For later", diary: "Diary" };

/** As on Home, arranging is `?edit=1` in the address, so the back button of a phone ends it too. */
const useEditing = () => useSearchParams().get("edit") === "1";

/** The buttons at the top of your own profile: share, arrange and settings, or Done while you arrange it. */
export function ProfileButtons({ share }: { share: ReactNode }) {
  const editing = useEditing(), was = useRef(editing), button = useRef<HTMLButtonElement>(null);
  // The button you pressed is gone afterwards, so the one in its place takes the focus.
  useEffect(() => { if (was.current !== editing) { was.current = editing; button.current?.focus(); } }, [editing]);
  if (editing) return (
    <span className="ml-auto">
      <button key="done" ref={button} type="button" onClick={() => { window.history.replaceState(null, "", window.location.pathname); window.scrollTo(0, 0); }} className="btn min-h-11 px-5">Done</button>
    </span>
  );
  return (
    <>
      {share}
      <span className="flex gap-2">
        <button key="start" ref={button} type="button" aria-label="Arrange your profile" title="Arrange your profile" className={ROUND}
          onClick={() => { window.history.pushState(null, "", "?edit=1"); window.scrollTo(0, 0); }}><SlidersHorizontal size={20} aria-hidden /></button>
        <Link href="/settings" aria-label="Settings" className={ROUND}><GearSix size={22} aria-hidden /></Link>
      </span>
    </>
  );
}

/** What stands on your profile, away while you arrange it. */
export function NotWhileArranging({ children }: { children: ReactNode }) {
  return useEditing() ? null : children;
}

/** Your profile while you arrange it: your pins, and the parts below them with your lists. Every change is kept at once. */
export function ArrangeProfile(now: { lists: ProfileList[]; facts: PinnedFact[]; layout: Layout; pins: ReactNode }) {
  const editing = useEditing();
  const [lists, setLists] = useOptimistic(now.lists);
  const [facts, setFacts] = useOptimistic(now.facts);
  const [layout, setLayout] = useOptimistic(now.layout);
  if (!editing) return null;

  const save = (show: () => void, work: () => Promise<{ ok: boolean }>) => startTransition(async () => {
    show();
    const r = await work().catch(() => ({ ok: false }));
    if (!r.ok) showToast({ title: "That didn\u2019t work", line: "Try again in a moment" });
  });
  const row = pinned(lists, facts, layout.pins).map((p) => {
    const l = p.list ?? p.fact.list;
    return { id: p.key, name: p.list ? p.list.name : p.fact.label.charAt(0).toUpperCase() + p.fact.label.slice(1), categoryKey: l.categoryKey, look: l.look, parts: p.fact ? [{ name: p.fact.list.name }] : null, pin: p };
  });
  const unpin = (key: string) => {
    const { list, fact } = row.find((r) => r.id === key)!.pin;
    if (fact) save(() => setFacts(facts.filter((f) => f !== fact)), () => setFactPin(fact.list.id, fact.key, false));
    else save(() => setLists(lists.map((l) => (l === list ? { ...l, pin: null } : l))), () => setPins(row.flatMap((r) => (r.pin.list && r.id !== key ? r.id : []))));
  };
  const orderPins = (pins: string[]) => save(() => setLayout({ ...layout, pins }), () => arrangeProfile({ pins }));
  const orderLists = (ids: string[]) => { const next = inOrder(lists, ids); save(() => setLists(next), () => arrangeProfile({ lists: next.map((l) => l.id) })); };
  const hide = (l: ProfileList, hidden: boolean) => save(() => setLists(lists.map((x) => (x === l ? { ...x, hidden, pin: hidden ? null : x.pin } : x))), () => setListHidden(l.id, hidden));
  const setParts = (parts: Part[]) => save(() => setLayout({ ...layout, parts }), () => arrangeProfile({ parts }));
  const movePart = (i: number, by: number) => { const next = [...layout.parts]; [next[i], next[i + by]] = [next[i + by], next[i]]; setParts(next); };
  const shown = lists.filter((l) => !l.hidden), off = lists.filter((l) => l.hidden), away = PARTS.filter((p) => !layout.parts.includes(p));

  return (
    <div className="mx-auto mt-6 max-w-2xl pb-4">
      <section aria-labelledby="edit-pins">
        <div className="mb-1 flex min-h-11 items-center justify-between"><h2 id="edit-pins" className={HEAD}>Pinned</h2>{row.length > 0 && now.pins}</div>
        {row.length ? <EditRows place="your pins" lists={row} onOrder={orderPins} onOff={(r) => unpin(r.id)} /> : now.pins}
      </section>
      {layout.parts.map((part, i) => (
        <section key={part} aria-labelledby={`edit-${part}`} className="mt-4">
          <div className="mb-1 flex min-h-11 items-center">
            <h2 id={`edit-${part}`} className={`${HEAD} flex-1`}>{NAME[part]}</h2>
            {([[-1, "up", ArrowUp], [1, "down", ArrowDown]] as const).map(([by, word, Arrow]) => (
              <button key={by} type="button" aria-label={`Move ${NAME[part]} ${word}`} title={`Move ${word}`} disabled={!layout.parts[i + by]} onClick={() => movePart(i, by)}
                className="inline-flex size-11 items-center justify-center rounded-full text-mut hover:text-ink disabled:opacity-30"><Arrow size={18} weight="bold" aria-hidden /></button>
            ))}
            <button type="button" aria-label={`Take ${NAME[part]} off your profile`} title="Take off your profile" onClick={() => setParts(layout.parts.filter((p) => p !== part))}
              className="inline-flex size-11 items-center justify-center"><span className="inline-flex size-6 items-center justify-center rounded-full bg-off text-ink"><Minus size={13} weight="bold" aria-hidden /></span></button>
          </div>
          {part === "later" ? <p className={NOTE}>One line, with how many things you keep for later. Only you see it.</p>
            : part === "diary" ? <p className={NOTE}>Your newest logs. Only you see them.</p>
            : shown.length ? <EditRows place="your profile" lists={shown} onOrder={orderLists} onOff={(l) => hide(l, true)} />
            : <p className={NOTE}>{lists.length ? "Your lists are all off your profile. Put one back below." : "Lists you follow stand here."}</p>}
          {part === "lists" && off.length > 0 && (
            <>
              <h3 className={`${HEAD} mt-4`}>Not on your profile</h3>
              <p className="mb-2 mt-0.5 px-1 text-sm text-mut">You still follow these. Nobody else sees them, friends included.</p>
              <OffRows place="your profile" lists={off} onOn={(l) => hide(l, false)} />
            </>
          )}
        </section>
      ))}
      {away.length > 0 && (
        <section aria-labelledby="edit-away" className="mt-6">
          <h2 id="edit-away" className={HEAD}>Parts you took off</h2>
          <div className="mt-2 flex flex-wrap gap-2">
            {away.map((p) => (
              <button key={p} type="button" onClick={() => setParts([...layout.parts, p])} aria-label={`Put ${NAME[p]} back on your profile`}
                className="inline-flex min-h-11 items-center gap-1.5 rounded-full border border-dashed border-ring px-3.5 text-[15px] font-medium text-mut"><Plus size={14} weight="bold" aria-hidden />{NAME[p]}</button>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}
