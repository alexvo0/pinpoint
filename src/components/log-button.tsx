"use client";

import { useEffect, useOptimistic, useRef, useState, useTransition } from "react";
import { unstable_rethrow, usePathname, useRouter } from "next/navigation";
import { Check, Heart, X } from "@phosphor-icons/react";
import { putBack, saveLog, setTick, unlog, type TakenOff, type Unlogged } from "@/app/actions";
import { Panel } from "@/components/panel";
import { LinkedBox } from "@/components/through";
import { showToast } from "@/components/toast";
import type { Progress } from "@/lib/moved";
import { countWord } from "@/lib/categories";
import { showsTotal } from "@/lib/total";
import type { Way } from "@/lib/ways";
import { keepAndSend, takeBack, useWaiting } from "@/lib/waiting";

type Kind = "logged" | "wishlisted";
const BUTTON = "inline-flex min-h-12 min-w-0 items-center justify-center gap-2.5 rounded-tabs border px-3 text-base font-semibold leading-tight";
type Props = {
  entityId: string; name: string; logged: boolean; wished: boolean; /** The wish is private, and stays so as a log. */ hidden: boolean;
  /** Ticked through another log, not logged itself. */ through: boolean;
  /** In the words of the category: "Been here" and "Want to go". */ doneLabel: string; wishLabel: string; signedIn: boolean;
};

/** One list: its name and new count. Several: "Logged, 3 lists moved" with their names below. */
export function sayMoved(word: string, moved: Progress[]) {
  const m = moved[0], goal = !!m && showsTotal(m, m.rule ?? { list: null, mine: null, made: false });
  const n = (v: number) => v.toLocaleString("en");
  showToast(moved.length > 1
    ? { title: `${word}, ${moved.length} lists moved`, line: moved.map((x) => x.name).join(", ") }
    : { title: word, line: m ? `${m.name} · ${goal ? `${n(m.done)} of ${n(m.total)}` : `${n(m.done)} ${countWord(m.categoryKey)}`}` : undefined, ...(goal && { done: m.done, total: m.total }) });
}

/**
 * On the page of a thing: a box to tick, as on a list. One tap logs it, the next takes the log off again, with Undo. The details are never asked here;
 * they stand further down the page (my-logs.tsx). What Undo can't bring back (photos, several visits) is asked first.
 */
export function LogButton({ entityId, name, logged, wished, hidden, through, doneLabel, wishLabel, signedIn }: Props) {
  const router = useRouter(), path = usePathname();
  const [now, setState] = useOptimistic({ logged, wished });
  // Kept on this device, not sent yet.
  const been = useWaiting(entityId, "logged"), wish = useWaiting(entityId, "wishlisted");
  const state = { logged: now.logged || been.length > 0, wished: now.wished || wish.length > 0 };
  const [busy, start] = useTransition();
  const [ask, setAsk] = useState<{ visits: number; photos: number } | null>(null);
  const failed = (title: string) => showToast({ title, line: "Check your connection and try again" });

  const undo = (b: TakenOff) => start(async () => {
    const r = await putBack(b).catch((e: unknown) => { unstable_rethrow(e); return { ok: false }; });
    if (!r.ok) showToast({ title: "Couldn't put it back", line: "Check your connection", action: { label: "Try again", run: () => undo(b) } });
  });
  const add = (kind: Kind) => start(async () => {
    setState({ logged: kind === "logged", wished: kind === "wishlisted" });
    const input = { entityId, status: kind, private: hidden };
    const r = await keepAndSend({ entity: entityId, name, log: input }, (key) => saveLog(input, key));
    if (r === "waiting") return sayMoved(kind === "logged" ? "Logged" : "Saved for later", []);
    if (!r.ok) return failed(kind === "logged" ? "Couldn't log it" : "Couldn't save it");
    // Finishing a list you follow opens it, with its badge and this row lit; no message.
    if (r.finished) return router.push(`/l/${r.finished}?finished=1&lit=${entityId}`);
    sayMoved(kind === "logged" ? "Logged" : "Saved for later", r.moved ?? []);
  });
  const takeOff = (kind: Kind, sure = false) => start(async () => {
    setState({ ...state, [kind === "logged" ? "logged" : "wished"]: false });
    const r = await unlog(entityId, kind, sure).catch((e: unknown): Unlogged => { unstable_rethrow(e); return { ok: false }; });
    if (!r.ok) return failed("Couldn't remove it");
    if (r.ask) return setAsk(r.ask);
    setAsk(null);
    const back = r.back;
    showToast({ title: kind === "logged" ? "Log removed" : "No longer saved for later", line: name, action: back && { label: "Undo", run: () => undo(back) } });
  });

  const tap = (kind: Kind) => {
    if (busy) return;
    if (!signedIn) return router.push(`/login?next=${encodeURIComponent(`${path}?log=1`)}`);
    const kept = kind === "logged" ? been : wish;
    if (kept.length) return kept.forEach(takeBack);
    if (kind === "logged" ? state.logged : state.wished) takeOff(kind); else add(kind);
  };
  useEffect(() => {
    const k = (e: KeyboardEvent) => {
      if (e.key.toLowerCase() !== "l" || e.metaKey || e.ctrlKey || e.altKey || /input|select|textarea/i.test((e.target as HTMLElement).tagName) || document.querySelector("dialog[open]")) return;
      // A key pressed by accident never takes a log away: on something logged it goes to the details.
      if (state.logged) router.replace(`${path}?log=1`, { scroll: false }); else tap("logged");
    };
    window.addEventListener("keydown", k);
    return () => window.removeEventListener("keydown", k);
  });
  return (
    <>
      <button type="button" onClick={() => tap("logged")} aria-pressed={state.logged} title={state.logged ? "Tap to remove your log" : undefined}
        className={`${BUTTON} ${state.logged ? "border-transparent bg-tint text-tk" : "border-cl bg-card"}`}>
        {through && !state.logged ? <LinkedBox /> : (
          <span aria-hidden className={`inline-flex size-6 shrink-0 items-center justify-center rounded-[8px] border-2 ${state.logged ? "border-done bg-done text-white" : "border-ring text-transparent"}`}>
            <Check size={15} weight="bold" />
          </span>
        )}
        {doneLabel}
      </button>
      {!state.logged && (
        <button type="button" onClick={() => tap("wishlisted")} aria-pressed={state.wished} className={`${BUTTON} ${state.wished ? "border-transparent bg-tint text-tk" : "border-cl bg-card"}`}>
          <Heart size={22} weight={state.wished ? "fill" : "regular"} aria-hidden className="shrink-0" />
          {wishLabel}
        </button>
      )}
      {ask && <AskFirst name={name} {...ask} busy={busy} onClose={() => setAsk(null)} onRemove={() => takeOff(state.logged ? "logged" : "wishlisted", true)} />}
    </>
  );
}

/** Spotted, or driven on a track: for somebody who tracks that on one of their lists. A tick without details. */
export function WayButton({ entityId, name, way, on }: { entityId: string; name: string; way: Way; on: boolean }) {
  const path = usePathname();
  const [now, setNow] = useOptimistic(on);
  const kept = useWaiting(entityId, way), state = now || kept.length > 0;
  const [busy, start] = useTransition(), [ask, setAsk] = useState(false);
  const tap = (sure = false) => {
    if (kept.length) return kept.forEach(takeBack);
    start(async () => {
      setNow(!state);
      const r = state ? await setTick(entityId, false, path, undefined, way, sure).catch((e: unknown) => { unstable_rethrow(e); return { ok: false }; })
        : await keepAndSend({ entity: entityId, name, way }, (key) => setTick(entityId, true, path, key, way));
      if (r !== "waiting" && "reason" in r) return setAsk(true);
      setAsk(false);
      if (r !== "waiting" && !r.ok) showToast({ title: state ? "Couldn't untick it" : "Couldn't tick it", line: "Check your connection and try again" });
    });
  };
  return (
    <>
    <button type="button" onClick={() => tap()} disabled={busy} aria-pressed={state} className={`${BUTTON} ${state ? "border-transparent bg-tint text-tk" : "border-cl bg-card"}`}>
      <span aria-hidden className={`inline-flex size-6 shrink-0 items-center justify-center rounded-[8px] border-2 ${state ? "border-done bg-done text-white" : "border-ring text-transparent"}`}><Check size={15} weight="bold" /></span>
      {way === "spotted" ? "Spotted" : "Driven"}
    </button>
    {ask && <AskFirst name={name} visits={1} photos={0} busy={busy} onClose={() => setAsk(false)} onRemove={() => tap(true)} />}
    </>
  );
}

function AskFirst({ name, visits, photos, busy, onClose, onRemove }: { name: string; visits: number; photos: number; busy: boolean; onClose: () => void; onRemove: () => void }) {
  const box = useRef<HTMLDialogElement>(null);
  const pics = photos === 1 ? "photo" : `${photos} photos`;
  return (
    <Panel shown ref={box} aria-labelledby="unlog-ask" onClose={onClose}>
      <div className="p-5 pt-2 desk:pt-5">
        <div className="flex items-start justify-between gap-3">
          <h2 id="unlog-ask" className="pt-2 font-display text-2xl font-semibold leading-tight tracking-[-0.03em]">{visits > 1 ? `Remove ${visits === 2 ? "both" : `all ${visits}`} visits?` : "Remove your log?"}</h2>
          <button type="button" onClick={() => box.current?.close()} aria-label="Close" className="inline-flex size-11 shrink-0 items-center justify-center rounded-full text-mut hover:bg-bg"><X size={20} /></button>
        </div>
        <p className="mt-1 text-mut">
          {visits > 1
            ? `Everything you logged for ${name} goes${photos ? `, with your ${pics}` : ""}. To remove one visit, open it further down the page.`
            : !photos ? `The date, note and photos you added to ${name} go with it.` : `Your ${pics} of ${name} ${photos === 1 ? "goes" : "go"} with it.`} This can&rsquo;t be undone.
        </p>
        <div className="mt-4 flex gap-2.5">
          <button type="button" autoFocus onClick={() => box.current?.close()} className="min-h-12 flex-1 rounded-button bg-rg font-semibold">Keep</button>
          <button type="button" disabled={busy} onClick={onRemove} className="min-h-12 flex-1 rounded-button bg-[var(--motor-deep)] font-semibold text-card disabled:opacity-60">Remove</button>
        </div>
      </div>
    </Panel>
  );
}
