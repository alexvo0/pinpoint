"use client";

import { useEffect, useId, useOptimistic, useRef, useState, useTransition, type KeyboardEvent } from "react";
import { usePathname, useRouter } from "next/navigation";
import { CaretDown } from "@phosphor-icons/react";
import { setFollow, setListOnHome } from "@/app/actions";
import { Switch } from "@/components/switch";
import { showToast } from "@/components/toast";

/**
 * Follow a list. Once you do, the button opens a small menu: keep the list off Home, or stop following it.
 * `leaves`: you cannot find this list again once you stop following it, so that takes a second tap.
 */
export function FollowButton({ listId, followed, onHome, leaves = false }: { listId: string; followed: boolean; onHome: boolean; leaves?: boolean }) {
  const path = usePathname();
  const router = useRouter();
  const [on, setOn] = useOptimistic(followed);
  const [home, setHome] = useOptimistic(onHome);
  const [open, setOpen] = useState(false);
  const [sure, setSure] = useState(false);
  const [, start] = useTransition();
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
  const follow = (yes: boolean) => start(async () => {
    setOn(yes);
    if (leaves && !yes) router.replace("/");
    await setFollow(listId, yes, path);
  });
  const show = (yes: boolean) => start(async () => {
    setHome(yes);
    const r = await setListOnHome(listId, yes);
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
      <button ref={button} type="button" aria-haspopup={on ? "menu" : undefined} aria-expanded={on ? open : undefined} aria-controls={open ? id : undefined}
        onClick={() => (on ? (open ? close() : setOpen(true)) : follow(true))}
        className={`inline-flex min-h-11 items-center gap-1.5 rounded-full px-4 text-sm font-semibold ${on ? "bg-segb text-mut" : "bg-tint text-tk"}`}>
        {on ? <>Following<CaretDown size={13} weight="bold" aria-hidden /></> : "Follow"}
      </button>
      {open && on && (
        <ul id={id} role="menu" aria-label="Following" className="absolute right-0 top-full z-40 mt-1 w-max min-w-60 max-w-[calc(100vw-32px)] overflow-hidden rounded-tabs border border-cl bg-card py-1 shadow-xl">
          <li role="none"><button type="button" role="menuitemcheckbox" aria-checked={home} tabIndex={-1} onClick={() => show(!home)} className={item}>Show on Home<Switch on={home} /></button></li>
          <li role="none"><button type="button" role="menuitem" tabIndex={-1} onClick={stop} className={item}>{sure ? "Leave for good?" : "Stop following"}</button></li>
        </ul>
      )}
    </div>
  );
}
