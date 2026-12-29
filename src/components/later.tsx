"use client";

import { createContext, useContext, useEffect, useOptimistic, useRef, useTransition, type PointerEvent, type ReactNode } from "react";
import { unstable_rethrow } from "next/navigation";
import { Heart } from "@phosphor-icons/react";
import { putBack, saveLog, unlog, type TakenOff, type Unlogged } from "@/app/actions";
import { showToast } from "@/components/toast";
import { keepAndSend, takeBack, tickNow, useWaiting } from "@/lib/waiting";
import type { LogInput } from "@/lib/log-input";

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
/** From here a finger on the left edge goes back a page. */
const EDGE = 24;

/** A row that can be pulled aside to save it for later, or to take that off again (Alex, 29 Dec 2026: a heart on every row is too busy). */
export function PullRow({ id, name, wished, done, quiet = false, className, children }: {
  id: string; name: string; wished: boolean; /** Ticked: nothing to save any more. */ done: boolean;
  /** On For later everything has a heart, so it isn't shown on each row. */ quiet?: boolean; className: string; children: ReactNode;
}) {
  const { saved, flip } = useLater(id, name, wished), row = useRef<HTMLDivElement>(null), behind = useRef<HTMLDivElement>(null);
  const from = useRef<{ x: number; y: number; on: boolean; dx: number } | null>(null), pulled = useRef(false);
  const move = (dx: number, smooth = false) => {
    for (const [el, css] of [[row.current, "transform"], [behind.current, "width"]] as const) {
      if (!el) continue;
      el.style.transition = smooth ? `${css} .2s ease-out` : "";
      el.style[css] = css === "width" ? `${dx}px` : dx ? `translateX(${dx}px)` : "";
    }
    if (behind.current) behind.current.dataset.enough = String(dx >= ENOUGH);
  };
  const down = (e: PointerEvent<HTMLElement>) => {
    pulled.current = false;
    from.current = done || e.pointerType === "mouse" || !e.isPrimary || e.clientX < EDGE || (e.target as Element).closest("button") ? null : { x: e.clientX, y: e.clientY, on: false, dx: 0 };
  };
  const drag = (e: PointerEvent<HTMLElement>) => {
    const f = from.current;
    if (!f) return;
    const dx = e.clientX - f.x, dy = Math.abs(e.clientY - f.y);
    if (!f.on) {
      if (dx < -8 || dy > 10) { from.current = null; return; }
      if (dx < 10 || dx < dy * 1.5) return;
      f.on = pulled.current = true;
      e.currentTarget.setPointerCapture(e.pointerId);
    }
    f.dx = Math.max(0, dx > MOST ? MOST + (dx - MOST) * 0.15 : dx);
    move(f.dx);
  };
  const up = (go: boolean) => {
    const f = from.current;
    from.current = null;
    if (!f?.on) return;
    move(0, true);
    if (go && f.dx >= ENOUGH) flip();
  };
  return (
    <Pull.Provider value={{ saved: saved && !done, flip, name, quiet }}>
      <div data-pull={done || saved ? undefined : ""} className="group/row relative touch-pan-y [-webkit-touch-callout:none]" onPointerDown={down} onPointerMove={drag} onPointerUp={() => up(true)} onPointerCancel={() => up(false)}
        // Letting go after a pull is not a tap on the name.
        onClickCapture={(e) => { if (pulled.current) { pulled.current = false; e.preventDefault(); e.stopPropagation(); } }}>
        <div ref={behind} aria-hidden data-behind className="group/behind absolute inset-y-0 left-0 flex w-0 items-center justify-center overflow-hidden bg-acc text-card">
          <Heart size={26} weight={saved ? "regular" : "fill"} className="shrink-0 scale-75 transition-transform group-data-[enough=true]/behind:scale-100" />
        </div>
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
