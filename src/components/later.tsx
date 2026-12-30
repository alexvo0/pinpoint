"use client";

import { createContext, useContext, useEffect, useOptimistic, useRef, useTransition, type PointerEvent, type ReactNode } from "react";
import { unstable_rethrow } from "next/navigation";
import { Heart, Trash } from "@phosphor-icons/react";
import { putBack, saveLog, unlog, type TakenOff, type Unlogged } from "@/app/actions";
import { useFresh } from "@/components/row-text";
import { showToast } from "@/components/toast";
import { keepAndSend, takeBack, tickNow, useWaiting } from "@/lib/waiting";
import type { LogInput } from "@/lib/log-input";
import type { Way } from "@/lib/ways";

/** Tells the maps on this page that a thing got a heart or lost it. */
const tellMaps = (id: string, on: boolean) => window.dispatchEvent(new CustomEvent("pp-later", { detail: { id, on } }));

/** The heart of one thing: saved for later or not, and the tap that changes it. Off again always offers Undo. */
function useLater(id: string, name: string, wished: boolean) {
  const [now, setNow] = useOptimistic(wished), kept = useWaiting(id, "wishlisted"), [, start] = useTransition();
  const saved = now || kept.length > 0;
  const failed = (title: string) => showToast({ title, line: "Check your connection and try again" });
  const undo = (b: TakenOff) => start(async () => {
    setNow(true);
    const r = await putBack(b).catch((e: unknown) => { unstable_rethrow(e); return { ok: false }; });
    if (r.ok) tellMaps(id, true); else showToast({ title: "Couldn't put it back", line: "Check your connection", action: { label: "Try again", run: () => undo(b) } });
  });
  const flip = () => {
    if (kept.length) { kept.forEach(takeBack); tellMaps(id, false); return; }
    if (saved) return start(async () => {
      setNow(false);
      const r = await unlog(id, "wishlisted", true).catch((e: unknown): Unlogged => { unstable_rethrow(e); return { ok: false }; });
      if (!r.ok) return failed("Couldn't remove it");
      tellMaps(id, false);
      const { back } = r;
      showToast({ title: "No longer saved for later", line: name, action: back && { label: "Undo", run: () => undo(back) } });
    });
    const log: LogInput = { entityId: id, status: "wishlisted" };
    const said = () => { tellMaps(id, true); showToast({ title: "Saved for later", line: name }); };
    // At once, like a tick; the page follows by itself.
    const sent = tickNow({ entity: id, name, log, way: null });
    if (sent) { said(); void sent.then((r) => { if (r === "refused") { tellMaps(id, false); failed("Couldn't save it"); } }); return; }
    start(async () => {
      setNow(true);
      const r = await keepAndSend({ entity: id, name, log }, (key) => saveLog(log, key));
      if (r === "waiting" || r.ok) said(); else failed("Couldn't save it");
    });
  };
  return { saved, flip };
}

const Pull = createContext<{ saved: boolean; flip: () => void; name: string; quiet: boolean } | null>(null);
/** How far a row has to be pulled before letting go saves it, and how far it goes at most. */
const ENOUGH = 64, MOST = 92;
/** To take a log off somebody pulls further, as on Home, and the word fits a little before that. */
const FAR = 104, WORD = 96;
/** A finger that starts at the edge of the screen goes back or on a page. */
const EDGE = 24;

/**
 * A row that can be pulled aside (Alex, 29 and 30 Dec 2026). What isn't ticked goes to the right, to save it for later or to take that
 * off again, because a heart on every row is too busy. What is ticked goes to the left, to take the log off, as a list on Home.
 */
export function PullRow({ on = true, save = true, id, name, wished, done, through = false, way = null, quiet = false, className, children }: {
  /** Off: a plain row. */ on?: boolean; /** Off: nothing to save for later, as on what is only yours. */ save?: boolean; id: string; name: string; wished: boolean; /** Ticked: nothing to save any more. */ done: boolean;
  /** Ticked by another log: there is none to take off, so it says why. */ through?: boolean; way?: Way | null;
  /** On For later everything has a heart, so it isn't shown on each row. */ quiet?: boolean; className: string; children: ReactNode;
}) {
  const { saved, flip } = useLater(id, name, wished), row = useRef<HTMLDivElement>(null), behind = useRef<HTMLDivElement>(null), fresh = useFresh();
  // Ticked a moment ago, and the page still has to follow.
  const ticked = useWaiting(id, way ?? "logged").length > 0 || done;
  const from = useRef<{ x: number; y: number; on: boolean; dx: number } | null>(null), pulled = useRef(false);
  /** To which side it goes: 1 is right. */
  const side = ticked ? -1 : 1;
  const move = (dx: number, smooth = false) => {
    for (const [el, css] of [[row.current, "transform"], [behind.current, "width"]] as const) {
      if (!el) continue;
      el.style.transition = smooth ? `${css} .2s ease-out` : "";
      el.style[css] = css === "width" ? `${Math.abs(dx)}px` : dx ? `translateX(${dx}px)` : "";
    }
    const far = Math.abs(dx);
    if (behind.current) Object.assign(behind.current.dataset, { enough: String(far >= (side < 0 ? FAR : ENOUGH)), word: String(far >= WORD) });
  };
  const down = (e: PointerEvent<HTMLElement>) => {
    pulled.current = false;
    // A thumb that goes to the left starts on the box.
    const no = e.pointerType === "mouse" || !e.isPrimary || (side > 0 && !save) || (side < 0 ? !fresh || e.clientX > window.innerWidth - EDGE : e.clientX < EDGE || (e.target as Element).closest("button"));
    from.current = no ? null : { x: e.clientX, y: e.clientY, on: false, dx: 0 };
  };
  const drag = (e: PointerEvent<HTMLElement>) => {
    const f = from.current;
    if (!f) return;
    const dx = (e.clientX - f.x) * side, dy = Math.abs(e.clientY - f.y);
    if (!f.on) {
      if (dx < -8 || dy > 10) { from.current = null; return; }
      if (dx < 10 || dx < dy * 1.5) return;
      f.on = pulled.current = true;
      e.currentTarget.setPointerCapture(e.pointerId);
      // Holding still halfway doesn't open the details.
      e.currentTarget.dataset.pulling = "";
    }
    f.dx = Math.max(0, side > 0 && dx > MOST ? MOST + (dx - MOST) * 0.15 : dx);
    move(f.dx * side);
  };
  const up = (e: PointerEvent<HTMLElement>, go: boolean) => {
    const f = from.current;
    from.current = null;
    delete e.currentTarget.dataset.pulling;
    if (!f?.on) return;
    move(0, true);
    if (!go) return;
    if (side < 0) { if (f.dx >= FAR) fresh?.off(); } else if (f.dx >= ENOUGH) flip();
  };
  if (!on) return <div className={className}>{children}</div>;
  return (
    <Pull.Provider value={{ saved: saved && !done, flip, name, quiet }}>
      <div data-pull={ticked || saved || !save ? undefined : ""} className="group/row relative touch-pan-y [-webkit-touch-callout:none]" onPointerDown={down} onPointerMove={drag} onPointerUp={(e) => up(e, true)} onPointerCancel={(e) => up(e, false)}
        // Letting go after a pull is not a tap on the name.
        onClickCapture={(e) => { if (pulled.current) { pulled.current = false; e.preventDefault(); e.stopPropagation(); } }}>
        {ticked ? (
          <div ref={behind} aria-hidden data-behind className="group/behind absolute inset-y-0 right-0 flex w-0 items-center justify-end overflow-hidden bg-[color-mix(in_srgb,var(--bad)_16%,var(--card))] text-[15px] font-semibold text-bad data-[enough=true]:bg-bad data-[enough=true]:text-card">
            <span className="flex shrink-0 items-center gap-2 px-5"><span className="hidden group-data-[word=true]/behind:block">{through ? "Untick" : "Remove"}</span><Trash size={20} weight="bold" /></span>
          </div>
        ) : (
          <div ref={behind} aria-hidden data-behind className="group/behind absolute inset-y-0 left-0 flex w-0 items-center justify-center overflow-hidden bg-acc text-card">
            <Heart size={26} weight={saved ? "regular" : "fill"} className="shrink-0 scale-75 transition-transform group-data-[enough=true]/behind:scale-100" />
          </div>
        )}
        <div ref={row} data-front className={className}>{children}</div>
      </div>
    </Pull.Provider>
  );
}

/**
 * Before the box: the heart of something saved. Otherwise there is nothing on a phone, where the row is pulled, and with a mouse
 * a heart as soon as somebody points at the row. Who listens to the page or uses a keyboard always finds it.
 */
export function RowHeart({ id, done }: { id: string; done: boolean }) {
  const pull = useContext(Pull), ticked = useWaiting(id, "logged").length > 0;
  if (!pull || done || ticked) return null;
  const { saved, flip, name, quiet } = pull, hide = !saved || quiet;
  return (
    <button type="button" onClick={flip} aria-pressed={saved} aria-label={saved ? `${name}, saved for later` : `Save ${name} for later`} title={saved ? "Saved for later" : "Save for later"}
      className={`-my-2 -ml-2 -mr-1.5 inline-flex h-11 min-w-7 shrink-0 items-center justify-end ${saved ? "text-acc" : "text-mut hover:text-acc"} ${hide ? "opacity-0 transition-opacity focus-visible:opacity-100 group-hover/row:opacity-100 pointer-coarse:sr-only" : ""}`}>
      <Heart size={19} weight={saved ? "fill" : "regular"} aria-hidden />
    </button>
  );
}

const SHOWN = "pull";
/** The very first time on this device one row moves aside by itself, so somebody sees that it can. Never again after that. */
export function PullOnce() {
  const at = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    try { if (localStorage.getItem(SHOWN)) return; } catch { return; }
    if (!matchMedia("(pointer: coarse)").matches || matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const seen = new IntersectionObserver((all) => {
      clearTimeout(timer);
      const el = all.find((x) => x.isIntersecting)?.target;
      if (!el) return;
      timer = setTimeout(() => {
        if (document.querySelector("dialog:modal")) return;
        seen.disconnect();
        try { localStorage.setItem(SHOWN, "1"); } catch { return; }
        const how = { duration: 1500, easing: "ease-in-out" };
        el.querySelector("[data-front]")?.animate([{ transform: "none" }, { transform: "translateX(72px)", offset: 0.3 }, { transform: "translateX(72px)", offset: 0.65 }, { transform: "none" }], how);
        el.querySelector("[data-behind]")?.animate([{ width: "0" }, { width: "72px", offset: 0.3 }, { width: "72px", offset: 0.65 }, { width: "0" }], how);
      }, 900);
    // Well above the bar at the bottom.
    }, { rootMargin: "0px 0px -110px 0px", threshold: 1 });
    const first = at.current?.parentElement?.querySelector("[data-pull]");
    if (first) seen.observe(first);
    return () => { clearTimeout(timer); seen.disconnect(); };
  }, []);
  return <span ref={at} hidden />;
}
