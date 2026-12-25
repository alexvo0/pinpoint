"use client";

import { useEffect, useId, useOptimistic, useRef, useState, useTransition, type KeyboardEvent, type ReactNode } from "react";
import { usePathname, useRouter } from "next/navigation";
import { CaretDown } from "@phosphor-icons/react";
import { followOrAsk, setFollow, setListOnHome, setPartFollow, setShowTotal } from "@/app/actions";
import { FollowSheet } from "@/components/follow-sheet";
import { Switch } from "@/components/switch";
import { showToast } from "@/components/toast";
import type { FollowChoices, OnScreen } from "@/lib/list-parts";

const failed = () => showToast({ title: "That didn\u2019t work", line: "Try again in a moment" });

/**
 * Follow a list. Once you do, the button opens a small menu: keep the list off Home, show a total or only your number, or stop following it.
 * `asks`: following may ask which part first, so the button waits for the answer.
 * `leaves`: you cannot find this list again once you stop following it, so that takes a second tap.
 */
export function FollowButton({ listId, name, part, asks, followed, onHome, total, leaves = false }: {
  listId: string; name: string; /** The part on screen, the first choice when it asks. */ part: string | null;
  asks: boolean; /** All of it, not only parts. */ followed: boolean; onHome: boolean; total: Total; leaves?: boolean;
}) {
  const path = usePathname();
  const router = useRouter();
  const [on, setOn] = useOptimistic(followed);
  const [sure, setSure] = useState(false);
  const [ask, setAsk] = useState<FollowChoices | null>(null);
  const [pending, start] = useTransition();
  const follow = (yes: boolean) => start(async () => {
    if (!yes || !asks) setOn(yes);
    if (leaves && !yes) router.replace("/");
    const r: { ok: boolean; ask?: FollowChoices } = await (yes ? followOrAsk(listId, part, path) : setFollow(listId, false, [], path));
    if (!r.ok) failed();
    else if (r.ask) setAsk(r.ask);
  });
  return (
    <>
      <FollowMenu on={on} pending={pending} label={name} onFollow={() => follow(true)} onClose={() => setSure(false)}>
        <OnHome listId={listId} now={onHome} />
        <ShowTotal listId={listId} {...total} />
        {leaves && !sure ? <Choice ends stays onSelect={() => setSure(true)}>Stop following</Choice> : <Choice ends onSelect={() => follow(false)}>{sure ? "Leave for good?" : "Stop following"}</Choice>}
      </FollowMenu>
      {ask && <FollowSheet listId={listId} name={name} choices={ask} onClose={() => setAsk(null)} />}
    </>
  );
}

/** Follow one part, on the card of that part. Of a list you follow whole, the part gets a line of its own below it on Home. */
export function FollowPartButton({ listId, name, part, called, followed, whole, onHome, total }: {
  listId: string; /** Of the big list. */ name: string; part: NonNullable<OnScreen["part"]>; /** The part as a list: "Ferrari cars". */ called: string; followed: boolean; whole: boolean; onHome: boolean; total: Total;
}) {
  const path = usePathname();
  const router = useRouter();
  const [on, setOn] = useOptimistic(part.on);
  const [pending, start] = useTransition();
  const follow = (yes: boolean, position: number | null = null) => start(async () => {
    setOn(yes);
    const r = await setPartFollow(listId, part.id, yes, path, position).catch(() => ({ ok: false, position: null }));
    if (!r.ok) return failed();
    if (position !== null) return;
    const undo = { label: "Undo", run: () => follow(true, r.position ?? -1) };
    if (yes) showToast(onHome || !followed ? { title: `${called} is on Home`, ...(whole ? { line: `Below ${name}` } : {}), ...(path === "/" ? {} : { action: { label: "See it", run: () => router.push("/") } }) } : { title: `You follow ${called}` });
    else showToast({ title: whole ? `${called} is off Home` : `You don\u2019t follow ${called} any more`, line: whole ? `You still follow ${name}` : "What you ticked stays", action: undo });
  });
  return (
    <FollowMenu on={on} pending={pending} label={called} onFollow={() => follow(true)}>
      {!whole && <><OnHome listId={listId} now={onHome} /><ShowTotal listId={listId} {...total} /></>}
      <Choice ends onSelect={() => follow(false)}>{whole ? "Take it off Home" : "Stop following"}</Choice>
    </FollowMenu>
  );
}

/** now: the count shows a total. usual: what it would do without your own choice. */
type Total = { now: boolean; usual: boolean };
function ShowTotal({ listId, now, usual }: { listId: string } & Total) {
  const path = usePathname();
  const [goal, setGoal] = useOptimistic(now);
  const [, start] = useTransition();
  const show = (yes: boolean) => start(async () => {
    setGoal(yes);
    const r = await setShowTotal(listId, yes === usual ? null : yes, path).catch(() => ({ ok: false }));
    if (!r.ok) failed();
  });
  return <li role="none"><button type="button" role="menuitemcheckbox" aria-checked={goal} tabIndex={-1} onClick={() => show(!goal)} className={ITEM}>Show the total<Switch on={goal} /></button></li>;
}

function OnHome({ listId, now }: { listId: string; now: boolean }) {
  const [home, setHome] = useOptimistic(now);
  const [, start] = useTransition();
  const show = (yes: boolean) => start(async () => {
    setHome(yes);
    const r = await setListOnHome(listId, yes);
    if (!r.ok) failed();
  });
  return <li role="none"><button type="button" role="menuitemcheckbox" aria-checked={home} tabIndex={-1} onClick={() => show(!home)} className={ITEM}>Show on Home<Switch on={home} /></button></li>;
}
const ITEM = "flex min-h-12 w-full items-center justify-between gap-6 px-4 text-left text-[15px] font-medium text-ink hover:bg-bg focus-visible:bg-bg focus-visible:-outline-offset-2";
/** `ends`: it takes something away, so it stands apart from the settings, in red (Alex, 25 Dec 2026). */
const Choice = ({ stays, ends, onSelect, children }: { /** The menu stays open. */ stays?: boolean; ends?: boolean; onSelect: () => void; children: ReactNode }) => (
  <li role="none" className={ends ? "not-first:mt-1 not-first:border-t not-first:border-line not-first:pt-1" : ""}><button type="button" role="menuitem" data-closes={stays ? undefined : ""} tabIndex={-1} onClick={onSelect} className={ends ? ITEM.replace("text-ink", "text-bad") : ITEM}>{children}</button></li>
);

/** "Follow", or "Following" with a small menu below it. */
function FollowMenu({ on, pending, label, onFollow, onClose, children }: {
  on: boolean; pending: boolean; /** What it is about, for who can't see it. */ label: string; onFollow: () => void; onClose?: () => void; children: ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const id = useId();
  const box = useRef<HTMLDivElement>(null), button = useRef<HTMLButtonElement>(null);
  const shut = useRef(onClose);
  useEffect(() => { shut.current = onClose; });
  const close = () => { setOpen(false); shut.current?.(); };

  useEffect(() => {
    if (!open) return;
    box.current?.querySelector<HTMLButtonElement>("[role^=menuitem]")?.focus();
    const outside = (e: PointerEvent) => { if (!box.current?.contains(e.target as Node)) { setOpen(false); shut.current?.(); } };
    document.addEventListener("pointerdown", outside);
    return () => document.removeEventListener("pointerdown", outside);
  }, [open]);

  const keys = (e: KeyboardEvent) => {
    if (!open) return;
    if (e.key === "Escape") { e.stopPropagation(); close(); button.current?.focus(); return; }
    if (e.key === "Tab") return close();
    const all = [...(box.current?.querySelectorAll<HTMLButtonElement>("[role^=menuitem]") ?? [])], at = all.indexOf(document.activeElement as HTMLButtonElement), n = all.length;
    const to = e.key === "ArrowDown" ? (at + 1) % n : e.key === "ArrowUp" ? (at - 1 + n) % n : null;
    if (to !== null) { e.preventDefault(); all[to]?.focus(); }
  };
  return (
    <div ref={box} className="relative shrink-0" onKeyDown={keys}>
      <button ref={button} type="button" disabled={pending && !on} aria-haspopup={on ? "menu" : undefined} aria-expanded={on ? open : undefined} aria-controls={open ? id : undefined}
        aria-label={`${on ? "Following" : "Follow"} ${label}`} onClick={() => (on ? (open ? close() : setOpen(true)) : onFollow())}
        className={`relative inline-flex min-h-9 items-center gap-1 rounded-full px-3.5 text-[13px] font-semibold after:absolute after:-inset-1 ${on ? "bg-segb text-mut" : "bg-tint text-tk"}`}>
        {on ? <>Following<CaretDown size={12} weight="bold" aria-hidden /></> : "Follow"}
      </button>
      {open && on && (
        <ul id={id} role="menu" onClick={(e) => { if ((e.target as Element).closest("[data-closes]")) { close(); button.current?.focus(); } }} aria-label={`Following ${label}`} className="absolute right-0 top-full z-40 mt-1 w-max min-w-60 max-w-[calc(100vw-32px)] overflow-hidden rounded-tabs border border-cl bg-card py-1 shadow-xl">
          {children}
        </ul>
      )}
    </div>
  );
}
