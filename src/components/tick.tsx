"use client";

import { startTransition, useEffect, useOptimistic, useRef, useTransition, type PointerEvent } from "react";
import { unstable_rethrow, usePathname, useRouter } from "next/navigation";
import { useState } from "react";
import { Check, LinkSimple, PencilSimple, Plus } from "@phosphor-icons/react";
import { putBack, setSaw, setTick, unlog, type Unlogged } from "@/app/actions";
import { DetailsLink, useDetails } from "@/components/details-link";
import { Rating } from "@/components/rating";
import { useFresh } from "@/components/row-text";
import { LinkedBox, ThroughSheet, WhyButton } from "@/components/through";
import { showToast } from "@/components/toast";
import { tellTicked } from "@/lib/after-tick";
import { useOpen } from "@/lib/open-ticks";
import type { LogInput } from "@/lib/log-input";
import type { Via } from "@/lib/data";
import type { Way } from "@/lib/ways";
import { keepAndSend, takeBack, tickNow, useWaiting } from "@/lib/waiting";

/**
 * Tap ticks (a log without a date). Hold opens the log for this thing.
 * A thing ticked through another log has a light grey box with a dashed border: a tap makes it your own tick. The button before it names
 * that log; tapping that explains why, and can untick it on this list.
 * `way`: on a list where somebody tracks spotted (or driven, on a track) a tick is that. Spotted has no details, and a car they drove counts too.
 */
export function Tick(props: TickProps) {
  const open = useOpen();
  return open ? <OpenTick {...props} on={props.done || open.on.includes(props.entityId)} flip={() => props.done || open.flip(props.entityId)} /> : <OwnTick {...props} />;
}
/** Without an account, or before they joined: it ticks on this device, until they save the list. What they logged before stays ticked. */
const OpenTick = ({ name, on, flip, look, pill }: TickProps & { on: boolean; flip: () => void }) => look === "pill" ? (
  <button type="button" aria-pressed={on} aria-label={on ? `${name}, done` : `Tick ${name}`} onClick={flip} className={`${PILL} ${on ? "bg-done text-white" : "bg-white text-[#17181C]"}`}><PillBox on={on} />{pillWord(pill)}</button>
) : (
  <button type="button" aria-pressed={on} aria-label={on ? `${name}, done` : `Tick ${name}`} onClick={flip} className="-m-2 inline-flex size-11 shrink-0 items-center justify-center"><Box on={on} /></button>
);
/** On a large photo: the box with a word, "Been here". White on any photo, violet once it is yours. */
const PILL = "inline-flex min-h-11 items-center gap-2 rounded-full px-4 text-[15px] font-semibold shadow-lg";
const PillBox = ({ on }: { on: boolean }) => (on ? <Check size={18} weight="bold" aria-hidden /> : <span aria-hidden className="size-[18px] rounded-[6px] border-2 border-[#6B6E7B]" />);
const pillWord = (counted?: string) => (counted === "visited" || !counted ? "Been here" : counted[0].toUpperCase() + counted.slice(1));
const Box = ({ on }: { on: boolean }) => <span className={`inline-flex size-[26px] items-center justify-center rounded-tick border-2 transition-colors ${on ? "ticked" : "border-ring text-transparent"}`}><Check size={16} weight="bold" /></span>;
type TickProps = { entityId: string; done: boolean; logged: boolean; name: string; rating?: number | null; listId?: string; via?: Via | null; way?: Way | null; /** On a list of venues: what a tick says they saw there. Seen something else before is a visit of its own. */ saw?: string | null; /** plus: to add it to your list. none: everything here is yours, only the details. */ look?: "box" | "plus" | "none" | "pill"; /** How its category counts, for the word on a pill: "seen". */ pill?: string; onTicked?: (on: boolean) => void };
function OwnTick({ entityId, done, logged, name, rating: before = null, listId, via: other = null, way = null, saw = null, look = "box", pill, onTicked }: TickProps) {
  const [why, setWhy] = useState(false);
  const [freshHere, setFreshHere] = useState(false), row = useFresh(), details = useDetails(entityId, name);
  // Filled in below the row while adding: the row itself is not read again there.
  const rating = row?.kept?.rating === undefined ? before : row.kept.rating;
  // In a list the line below the name wants to know too.
  const { fresh, setFresh } = row ?? { fresh: freshHere, setFresh: setFreshHere };
  const path = usePathname();
  const router = useRouter();
  const [{ on: ticked, own: ownTick }, setState] = useOptimistic({ on: done, own: logged });
  // Kept on this device: not sent yet, on its way, or arrived while the page still has to follow.
  const kept = useWaiting(entityId, way ?? "logged"), state = ticked || kept.length > 0, own = ownTick || kept.length > 0;
  const [, start] = useTransition();
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const held = useRef(false);

  // Done through something inside it, not logged itself.
  const through = state && !own;

  const bare = way === "spotted", via = bare && through ? { name: "Driven", n: 1 } : other;

  const down = (e: PointerEvent<HTMLElement>) => {
    const el = e.currentTarget;
    held.current = false;
    if (bare || row?.toggle) return;
    timer.current = setTimeout(() => { if (el.closest("[data-pulling]")) return; held.current = true; if (!(state && own && details(el))) router.push(`/e/${entityId}?log=1`); }, 450);
  };
  const up = () => { if (timer.current) clearTimeout(timer.current); };
  // The list asks to be followed, and says how many there are by now. In the pop-up to add things that comes after it.
  const told = (on: boolean) => { if (listId) tellTicked({ listId, entityId, on, counted: through, adding: !!row?.toggle }); };
  // The box falls back by itself; without a word it looks as if the tap was missed.
  const missed = (on: boolean) => {
    if (on) told(false);
    setFresh(false);
    showToast({ title: on ? "Couldn't tick it" : "Couldn't untick it", line: "Check your connection and try again" });
  };
  /** While adding, something with details goes at once as well, with Undo. What can't come back stays, and shows what it is. */
  const takeOff = async () => {
    const r: Unlogged = saw ? { ok: true, ask: { visits: 1, photos: 0 } } : await unlog(entityId, "logged").catch((e: unknown) => { unstable_rethrow(e); return { ok: false }; });
    if (!r.ok) return missed(false);
    if (r.ask) {
      if (!row?.unfolded) row?.toggle?.();
      showToast({ title: "This has details that can\u2019t come back", line: "Take it off on its own page" });
      return;
    }
    const { back } = r;
    setFresh(false);
    start(() => onTicked?.(false));
    showToast({ title: "Log removed", ...(back && { action: { label: "Undo", run: () => void putBack(back).then((u) => { if (u.ok) onTicked?.(true); else missed(true); }, () => missed(true)) } }) });
  };
  const click = () => {
    if (held.current) return;
    if (kept.length) { kept.forEach(takeBack); told(false); setFresh(false); onTicked?.(false); return; }
    const next = through || !state;
    const log: LogInput | null = saw && !way ? { entityId, status: "logged", another: logged, fields: { saw: [saw] } } : null;
    // At once, not together with the answer: the pencil and "Add date or photo" are there with the tick.
    setFresh(next && !bare);
    told(next);
    const sent = next ? tickNow({ entity: entityId, name, log, way }) : null;
    if (sent) {
      void sent.then((r) => {
        if (r === "saved") startTransition(() => onTicked?.(true));
        if (r === "refused") missed(true);
      });
      return;
    }
    start(async () => {
      setState({ on: next, own: next });
      const res = next ? await keepAndSend({ entity: entityId, name, way, log }, (key) => (log ? setSaw(log, path, key) : setTick(entityId, true, path, key, way)))
        : await setTick(entityId, false, path, undefined, way, false, saw).catch((e: unknown) => {
          unstable_rethrow(e); // Signed out: on to the sign-in page.
          return { ok: false };
        });
      // Without a connection it looks like any other tick; it goes by itself later (Alex, 24 Dec 2026).
      if (res === "waiting") return;
      // For a tick outside the page's own data, such as the pop-up on a map. Same transition, so it doesn't flicker.
      if (res?.ok && onTicked) start(() => onTicked(next));
      if (!res || res.ok) return;
      if ("reason" in res) { if (row?.toggle && !bare) await takeOff(); else router.push(`/e/${entityId}`); return; }
      missed(next);
    });
  };

  // While adding, the whole row does this.
  useEffect(() => { row?.onTap(() => { if (!(state && own)) { held.current = false; click(); } else if (!bare) row.toggle?.(); }); });

  // Once you have ticked it yourself, one button beside the tick opens the log: your rating if it has one,
  // else a small pencil, right beside the tick. Violet right after ticking, grey after that.
  const mine = state && own;
  if (look === "pill") return (
    <span className={`${PILL} pr-0! pl-0! ${state ? (own ? "bg-done text-white" : "bg-tint text-tk") : "bg-white text-[#17181C]"}`}>
      {mine && !bare && <DetailsLink entityId={entityId} name={name} aria-label={`${rating ? "Change" : "Add"} details of ${name}`} className="-mr-3 inline-flex min-h-11 items-center pl-4 pr-1">{rating ? <Rating value={rating} /> : <PencilSimple size={17} aria-hidden />}</DetailsLink>}
      <button type="button" aria-pressed={mine} aria-label={through ? `Tick ${name} yourself` : state ? `${name}, done` : `Tick ${name}`} onPointerDown={down} onPointerUp={up} onPointerLeave={up} onClick={click} onContextMenu={(e) => e.preventDefault()}
        className="inline-flex min-h-11 items-center gap-2 rounded-full px-4"><PillBox on={state} />{pillWord(pill)}</button>
      {through && <button type="button" onClick={() => setWhy(true)} aria-label={`Why ${name} is ticked`} className="-ml-3 inline-flex min-h-11 items-center pl-1 pr-4"><LinkSimple size={17} aria-hidden /></button>}
      {why && <ThroughSheet entityId={entityId} name={name} listId={listId} drove={bare} onClose={() => setWhy(false)} />}
    </span>
  );
  return (
    <>
    {mine && !bare && (
      <DetailsLink entityId={entityId} name={name} aria-label={`${rating ? "Change" : "Add"} details of ${name}`}
        className={`-my-2 -ml-2 -mr-1.5 inline-flex h-11 min-w-7 shrink-0 items-center justify-end gap-1 text-sm tabular-nums ${fresh ? "text-acc" : "text-mut hover:text-acc"}`}>
        {rating ? <Rating value={rating} /> : <PencilSimple size={16} aria-hidden />}
      </DetailsLink>
    )}
    {through && <WhyButton name={name} via={via} onClick={() => setWhy(true)} />}
    {!(look === "none" && mine && !bare) && <button
      type="button"
      aria-pressed={mine}
      aria-label={through ? `Tick ${name} yourself` : state ? `${name}, done` : `Tick ${name}`}
      onPointerDown={down} onPointerUp={up} onPointerLeave={up} onClick={click}
      onContextMenu={(e) => e.preventDefault()}
      className="-m-2 inline-flex size-11 shrink-0 items-center justify-center"
    >
      {through ? <LinkedBox /> : look === "plus" && !state ? <span className="inline-flex size-[30px] items-center justify-center rounded-full bg-tint text-tk"><Plus size={16} weight="bold" /></span> : (
        <span className={`inline-flex size-[26px] items-center justify-center rounded-tick border-2 transition-colors ${state ? "ticked" : "border-ring text-transparent"}`}>
          <Check size={16} weight="bold" />
        </span>
      )}
    </button>}
    {why && <ThroughSheet entityId={entityId} name={name} listId={listId} drove={bare} {...(row?.toggle && { onOwn: click })} onClose={() => setWhy(false)} />}
    </>
  );
}
