"use client";

import { useEffect, useId, useOptimistic, useRef, useState, useTransition, type KeyboardEvent } from "react";
import { usePathname, useRouter } from "next/navigation";
import { CaretDown } from "@phosphor-icons/react";
import { followOrAsk, setFollow, setListOnHome, setPartFollow, setShowTotal } from "@/app/actions";
import { FollowSheet } from "@/components/follow-sheet";
import { Switch } from "@/components/switch";
import { showToast } from "@/components/toast";
import { followedName, type FollowChoices, type OnScreen } from "@/lib/list-parts";

/**
 * Follow a list, or the part of it you look at ("Follow Ferrari"). Once you do, the button opens a small menu: keep the list off
 * Home, show a total or only your number, or stop following it. Somebody who follows the whole list has every part of it, so there the button is about the list.
 * `asks`: following may ask which part first, so the button waits for the answer.
 * `leaves`: you cannot find this list again once you stop following it, so that takes a second tap.
 */
export function FollowButton({ listId, name, part, onScreen, asks, followed, whole, onHome, total, usual, leaves = false }: {
  listId: string; name: string; /** The place on screen, the first choice when it asks. */ part: string | null; /** The one part on screen. */ onScreen: OnScreen | null;
  asks: boolean; followed: boolean; /** You follow all of it. */ whole: boolean; onHome: boolean; /** Your count shows a total now. */ total: boolean; /** What it would do without your own choice. */ usual: boolean; leaves?: boolean;
}) {
  const path = usePathname();
  const router = useRouter();
  const one = !whole && onScreen && (onScreen.can || onScreen.on) ? onScreen : null;
  const [on, setOn] = useOptimistic(one ? one.on : followed);
  const [home, setHome] = useOptimistic(onHome);
  const [goal, setGoal] = useOptimistic(total);
  const [open, setOpen] = useState(false);
  const [sure, setSure] = useState(false);
  const [ask, setAsk] = useState<FollowChoices | null>(null);
  const [pending, start] = useTransition();
  const id = useId();
  const box = useRef<HTMLDivElement>(null), button = useRef<HTMLButtonElement>(null);
  const choices = () => [...(box.current?.querySelectorAll<HTMLButtonElement>("[role^=menuitem]") ?? [])];
  const close = () => { setOpen(false); setSure(false); };

  useEffect(() => {
    if (!open) return;
    box.current?.querySelector<HTMLButtonElement>("[role^=menuitem]")?.focus();
    const outside = (e: PointerEvent) => { if (!box.current?.contains(e.target as Node)) { setOpen(false); setSure(false); } };
    document.addEventListener("pointerdown", outside);
    return () => document.removeEventListener("pointerdown", outside);
  }, [open]);

  const keys = (e: KeyboardEvent) => {
    if (!open) return;
    if (e.key === "Escape") { e.stopPropagation(); close(); button.current?.focus(); return; }
    if (e.key === "Tab") return close();
    const all = choices(), at = all.indexOf(document.activeElement as HTMLButtonElement), n = all.length;
    const to = e.key === "ArrowDown" ? (at + 1) % n : e.key === "ArrowUp" ? (at - 1 + n) % n : null;
    if (to !== null) { e.preventDefault(); all[to]?.focus(); }
  };
  const followPart = (p: OnScreen, yes: boolean, position: number | null = null) => start(async () => {
    setOn(yes);
    const r = await setPartFollow(listId, p.id, yes, path, position).catch(() => ({ ok: false, position: null }));
    if (!r.ok) return showToast({ title: "That didn\u2019t work", line: "Try again in a moment" });
    if (position !== null) return;
    const said = followedName(name, [p]);
    showToast(yes ? { title: `You follow ${said}`, ...(onHome || !followed ? { line: "It is on Home" } : {}) }
      : { title: `You don\u2019t follow ${said} any more`, line: "What you ticked stays", action: { label: "Undo", run: () => followPart(p, true, r.position ?? -1) } });
  });
  const follow = (yes: boolean) => one ? followPart(one, yes) : start(async () => {
    if (!yes || !asks) setOn(yes);
    if (leaves && !yes) router.replace("/");
    const r: { ok: boolean; ask?: FollowChoices } = await (yes ? followOrAsk(listId, part, path) : setFollow(listId, false, [], path));
    if (!r.ok) showToast({ title: "That didn\u2019t work", line: "Try again in a moment" });
    else if (r.ask) setAsk(r.ask);
  });
  const show = (yes: boolean) => start(async () => {
    setHome(yes);
    const r = await setListOnHome(listId, yes);
    if (!r.ok) showToast({ title: "That didn\u2019t work", line: "Try again in a moment" });
  });
  const showTotal = (yes: boolean) => start(async () => {
    setGoal(yes);
    const r = await setShowTotal(listId, yes === usual ? null : yes, path).catch(() => ({ ok: false }));
    if (!r.ok) showToast({ title: "That didn\u2019t work", line: "Try again in a moment" });
  });
  const stop = () => {
    if (leaves && !sure) return setSure(true);
    close();
    button.current?.focus();
    follow(false);
  };
  const item = "flex min-h-12 w-full items-center justify-between gap-6 px-4 text-left text-[15px] font-medium text-ink hover:bg-bg focus-visible:bg-bg focus-visible:-outline-offset-2";
  return (
    <div ref={box} className="relative shrink-0" onKeyDown={keys}>
      <button ref={button} type="button" disabled={pending && !on} aria-haspopup={on ? "menu" : undefined} aria-expanded={on ? open : undefined} aria-controls={open ? id : undefined}
        onClick={() => (on ? (open ? close() : setOpen(true)) : follow(true))}
        className={`relative inline-flex min-h-9 max-w-[230px] items-center gap-1 rounded-full px-3.5 text-[13px] font-semibold after:absolute after:-inset-1 ${on ? "bg-segb text-mut" : "bg-tint text-tk"}`}>
        {on ? <>Following<CaretDown size={12} weight="bold" aria-hidden /></> : one ? <span className="truncate">Follow {one.name}</span> : "Follow"}
      </button>
      {open && on && (
        <ul id={id} role="menu" aria-label="Following" className="absolute right-0 top-full z-40 mt-1 w-max min-w-60 max-w-[calc(100vw-32px)] overflow-hidden rounded-tabs border border-cl bg-card py-1 shadow-xl">
          <li role="none"><button type="button" role="menuitemcheckbox" aria-checked={home} tabIndex={-1} onClick={() => show(!home)} className={item}>Show on Home<Switch on={home} /></button></li>
          <li role="none"><button type="button" role="menuitemcheckbox" aria-checked={goal} tabIndex={-1} onClick={() => showTotal(!goal)} className={item}>Show the total<Switch on={goal} /></button></li>
          <li role="none"><button type="button" role="menuitem" tabIndex={-1} onClick={stop} className={item}>{sure ? "Leave for good?" : one ? `Stop following ${one.name}` : "Stop following"}</button></li>
        </ul>
      )}
      {ask && <FollowSheet listId={listId} name={name} choices={ask} onClose={() => setAsk(null)} />}
    </div>
  );
}
