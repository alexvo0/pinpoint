"use client";

import { useEffect, useId, useOptimistic, useRef, useState, useTransition, type KeyboardEvent, type ReactNode } from "react";
import { usePathname, useRouter } from "next/navigation";
import { CaretDown } from "@phosphor-icons/react";
import { setFollow, setListOnHome, setPartFollow, setShowTotal, setWay } from "@/app/actions";
import { setListHidden } from "@/app/profile-actions";
import { FollowSheet } from "@/components/follow-sheet";
import { Sheet } from "@/components/profile/sheet";
import { Switch } from "@/components/switch";
import { showToast } from "@/components/toast";
import { followList, followPart } from "@/components/way-sheet";
import type { FollowChoices, OnScreen } from "@/lib/list-parts";
import { wayOptions, type Way } from "@/lib/ways";

/** What somebody can track on this list, and what they do. Null: nothing to choose. */
export type Tracks = { ways: string[]; way: Way | null } | null;

export const failed = () => showToast({ title: "That didn\u2019t work", line: "Try again in a moment" });

/**
 * Follow a list. Once you do, the button opens a small menu: keep the list under Other lists, show a total or only your number, or stop following it.
 * `asks`: following may ask something first (which part, or what they track), so the button waits for the answer.
 * `leaves`: you cannot find this list again once you stop following it, so that takes a second tap.
 */
export function FollowButton({ listId, name, part, asks, followed, onHome, total, tracks = null, hidden = null, leaves = false, wide = false }: {
  listId: string; name: string; /** The part on screen, the first choice when it asks. */ part: string | null;
  asks: boolean; /** All of it, not only parts. */ followed: boolean; onHome: boolean; total: Total; tracks?: Tracks; hidden?: Hidden; leaves?: boolean; /** The one large button of the page. */ wide?: boolean;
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
    const r: { ok: boolean; ask?: FollowChoices } = await (yes ? followList(listId, part, path) : setFollow(listId, false, [], path));
    if (!r.ok) failed();
    else if (r.ask) setAsk(r.ask);
  });
  return (
    <>
      <FollowMenu wide={wide} on={on} pending={pending} label={name} onFollow={() => follow(true)} onClose={() => setSure(false)}>
        <TracksWhat listId={listId} tracks={tracks} />
        <OnHome listId={listId} now={onHome} />
        <ShowTotal listId={listId} {...total} />
        <OthersSee listId={listId} hidden={hidden} />
        {leaves && !sure ? <Choice ends stays onSelect={() => setSure(true)}>Stop following</Choice> : <Choice ends onSelect={() => follow(false)}>{sure ? "Leave for good?" : "Stop following"}</Choice>}
      </FollowMenu>
      {ask && <FollowSheet listId={listId} name={name} choices={ask} onClose={() => setAsk(null)} />}
    </>
  );
}

/** Follow one part, on the card of that part. Of a list you follow whole, the part gets a line of its own below it on Home. */
export function FollowPartButton({ listId, name, part, called, followed, whole, onHome, total, tracks = null, hidden = null }: {
  listId: string; /** Of the big list. */ name: string; part: NonNullable<OnScreen["part"]>; /** The part as a list: "Ferrari cars". */ called: string; followed: boolean; whole: boolean; onHome: boolean; total: Total; tracks?: Tracks; /** Of the whole list, like the rest here. */ hidden?: Hidden;
}) {
  const path = usePathname();
  const router = useRouter();
  const [on, setOn] = useOptimistic(part.on);
  const [pending, start] = useTransition();
  const follow = (yes: boolean, position: number | null = null, way?: Way | null) => start(async () => {
    if (!yes || followed || !tracks) setOn(yes);
    const r = await (yes && position === null ? followPart(listId, part.id, path) : setPartFollow(listId, part.id, yes, path, position, way)).catch(() => ({ ok: false, position: null, way: null, stopped: false }));
    if (!r.ok) return failed();
    if (position !== null || ("stopped" in r && r.stopped)) return;
    const undo = { label: "Undo", run: () => follow(true, r.position ?? -1, r.way) };
    if (yes) showToast(onHome || !followed ? { title: `${called} is on Home`, ...(whole ? { line: `Below ${name}` } : {}), ...(path === "/" ? {} : { action: { label: "See it", run: () => router.push("/") } }) } : { title: `You follow ${called}` });
    else showToast({ title: whole ? `${called} is hidden on Home` : `You don\u2019t follow ${called} any more`, line: whole ? `You still follow ${name}` : "What you ticked stays", action: undo });
  });
  return (
    <FollowMenu on={on} pending={pending} label={called} onFollow={() => follow(true)}>
      <TracksWhat listId={listId} tracks={tracks} />
      {!whole && <><OnHome listId={listId} now={onHome} /><ShowTotal listId={listId} {...total} /><OthersSee listId={listId} hidden={hidden} /></>}
      <Choice ends onSelect={() => follow(false)}>{whole ? "Hide it on Home" : "Stop following"}</Choice>
    </FollowMenu>
  );
}

/** Driven or spotted: one of the two, for the whole list. */
function TracksWhat({ listId, tracks }: { listId: string; tracks: Tracks }) {
  const path = usePathname();
  const [now, setNow] = useOptimistic(tracks?.way ?? null);
  const [, start] = useTransition();
  const options = wayOptions(tracks?.ways);
  const choose = (way: Way | null) => way !== now && start(async () => {
    setNow(way);
    const r = await setWay(listId, way, path).catch(() => ({ ok: false }));
    if (!r.ok) failed();
  });
  if (!options) return null;
  return (
    <li role="none" className="flex min-h-12 items-center justify-between gap-6 px-4 text-[15px] font-medium text-ink">You track
      <span role="group" aria-label="You track" className="flex rounded-full bg-segb p-0.5">
        {options.map((o) => (
          <button key={o.label} type="button" role="menuitemradio" aria-checked={o.way === now} tabIndex={-1} onClick={() => choose(o.way)}
            className={`relative min-h-8 rounded-full px-3 text-sm font-medium after:absolute after:-inset-y-1.5 after:inset-x-0 ${o.way === now ? "bg-sel text-ink shadow-sm" : "text-mut"}`}>{o.label}</button>
        ))}
      </span>
    </li>
  );
}
export type Settings = { /** You made it. */ yours: boolean; followed: boolean; onHome: boolean; total: Total; tracks: Tracks; hidden: Hidden };
/** On a list of your own Add and Edit stand where others have Follow, so this is behind the three dots. */
export function OwnSettings({ listId, yours, onHome, total, tracks, hidden, onClose }: { listId: string; onClose: () => void } & Settings) {
  const path = usePathname();
  const [pending, start] = useTransition();
  const stop = () => start(async () => { const r = await setFollow(listId, false, [], path).catch(() => ({ ok: false })); if (r.ok) { showToast({ title: "You don\u2019t follow it any more", line: yours ? "It is still yours, on your profile" : "What you ticked stays" }); onClose(); } else failed(); });
  return (
    <Sheet title={yours ? "On your Home" : "Following"} onClose={onClose}>
      <ul className="overflow-hidden rounded-card border border-edge bg-card">
        <TracksWhat listId={listId} tracks={tracks} /><OnHome plain listId={listId} now={onHome} /><ShowTotal plain listId={listId} {...total} /><OthersSee plain listId={listId} hidden={hidden} />
      </ul>
      <button type="button" disabled={pending} onClick={stop} className="mt-2 min-h-11 w-full font-medium text-bad disabled:opacity-50">Stop following</button>
    </Sheet>
  );
}
/** now: the count shows a total. usual: what it would do without your own choice. */
type Total = { now: boolean; usual: boolean };
function ShowTotal({ listId, now, usual, plain }: { listId: string; plain?: boolean } & Total) {
  const path = usePathname();
  const [goal, setGoal] = useOptimistic(now);
  const [, start] = useTransition();
  const show = (yes: boolean) => start(async () => {
    setGoal(yes);
    const r = await setShowTotal(listId, yes === usual ? null : yes, path).catch(() => ({ ok: false }));
    if (!r.ok) failed();
  });
  return <li role="none"><button type="button" role={plain ? "switch" : "menuitemcheckbox"} tabIndex={plain ? 0 : -1} aria-checked={goal} onClick={() => show(!goal)} className={ITEM}>Show the total<Switch on={goal} /></button></li>;
}

function OnHome({ listId, now, plain }: { listId: string; now: boolean; plain?: boolean }) {
  const [home, setHome] = useOptimistic(now);
  const [, start] = useTransition();
  const show = (yes: boolean) => start(async () => {
    setHome(yes);
    const r = await setListOnHome(listId, yes);
    if (!r.ok) failed();
  });
  return <li role="none"><button type="button" role={plain ? "switch" : "menuitemcheckbox"} tabIndex={plain ? 0 : -1} aria-checked={!home} onClick={() => show(!home)} className={ITEM}>In Other lists<Switch on={!home} /></button></li>;
}
/** You hid the list from everybody else. Null: others never see it anyway, so there is nothing to choose. */
export type Hidden = boolean | null;
function OthersSee({ listId, hidden, plain }: { listId: string; hidden: Hidden; plain?: boolean }) {
  const [off, setOff] = useOptimistic(hidden);
  const [, start] = useTransition();
  if (off === null) return null;
  const hide = (yes: boolean) => start(async () => {
    setOff(yes);
    const r = await setListHidden(listId, yes).catch(() => ({ ok: false }));
    if (!r.ok) failed();
  });
  return <li role="none"><button type="button" role={plain ? "switch" : "menuitemcheckbox"} tabIndex={plain ? 0 : -1} aria-checked={!off} onClick={() => hide(!off)} className={ITEM}>Others see it<Switch on={!off} /></button></li>;
}
const ITEM = "flex min-h-12 w-full items-center justify-between gap-6 px-4 text-left text-[15px] font-medium text-ink hover:bg-bg focus-visible:bg-bg focus-visible:-outline-offset-2";
/** `ends`: it takes something away, so it stands apart from the settings, in red (Alex, 25 Dec 2026). */
const Choice = ({ stays, ends, onSelect, children }: { /** The menu stays open. */ stays?: boolean; ends?: boolean; onSelect: () => void; children: ReactNode }) => (
  <li role="none" className={ends ? "not-first:mt-1 not-first:border-t not-first:border-line not-first:pt-1" : ""}><button type="button" role="menuitem" data-closes={stays ? undefined : ""} tabIndex={-1} onClick={onSelect} className={ends ? ITEM.replace("text-ink", "text-bad") : ITEM}>{children}</button></li>
);

/** "Follow", or "Following" with a small menu below it. */
function FollowMenu({ on, pending, label, onFollow, onClose, wide, children }: {
  wide?: boolean; on: boolean; pending: boolean; /** What it is about, for who can't see it. */ label: string; onFollow: () => void; onClose?: () => void; children: ReactNode;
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
    const to = ["ArrowDown", "ArrowRight"].includes(e.key) ? (at + 1) % n : ["ArrowUp", "ArrowLeft"].includes(e.key) ? (at - 1 + n) % n : null;
    if (to !== null) { e.preventDefault(); all[to]?.focus(); }
  };
  return (
    <div ref={box} className="relative shrink-0" onKeyDown={keys}>
      <button ref={button} type="button" disabled={pending && !on} aria-haspopup={on ? "menu" : undefined} aria-expanded={on ? open : undefined} aria-controls={open ? id : undefined}
        aria-label={`${on ? "Following" : "Follow"} ${label}`} onClick={() => (on ? (open ? close() : setOpen(true)) : onFollow())}
        className={wide && !on ? "btn w-full rounded-full! px-6 shadow-xl desk:shadow-none" : `relative inline-flex min-h-9 items-center gap-1 rounded-full px-3.5 text-sm font-semibold after:absolute after:-inset-1 ${on ? "bg-segb text-mut" : "bg-done text-white"}`}>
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
