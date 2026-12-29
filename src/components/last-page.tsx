"use client";

import { useEffect, useLayoutEffect, useRef, type ReactNode } from "react";
import { keepPage, nameOf } from "@/lib/last-page";

/** What stands there while a page loads: that page as you saw it last, or `children`. The same way as LastHome does it. `piece`: a part that comes in later than the rest. */
export function LastPage({ piece = "", children }: { piece?: string; children: ReactNode }) {
  const box = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const el = box.current;
    if (!el || el.hasAttribute("data-last")) return;
    // A box of its own: what React put here stays, hidden, for React to take away.
    const own = document.createElement("div");
    window.fillPage?.(own, piece);
    if (!own.hasAttribute("data-last")) return;
    el.style.display = "none";
    el.after(own);
    return () => { own.remove(); el.style.display = ""; };
  }, [piece]);
  return (
    <>
      <div ref={box} suppressHydrationWarning>{children}</div>
      {typeof window === "undefined" && <script dangerouslySetInnerHTML={{ __html: `fillPage(document.currentScript.previousElementSibling,"${piece}")` }} />}
    </>
  );
}

/** The page itself. Once all of it is there it is kept for the next time, and again after each change. */
export function KeptPage({ children }: { children: ReactNode }) {
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    // Tapped while it was still a picture: now for real. Not when it says something else by now, or stands there twice.
    const want = window.wantTap;
    window.wantTap = undefined;
    const tap = setTimeout(() => {
      if (!want || want.path !== location.pathname || Date.now() - want.at > 5000) return;
      const same = [...el.querySelectorAll("button")].filter((b) => nameOf(b) === want.name);
      if (same.length === 1) same[0].click();
    });
    // After the page has settled: this is for the next time, and must not hold up this one.
    let wait: ReturnType<typeof setTimeout> | undefined;
    // A pop-up that is closed has its own loading, which says nothing about the page.
    const busy = () => [...el.querySelectorAll("[data-last],[aria-label=Loading]")].some((x) => !x.closest("dialog"));
    const keep = () => { if (!location.search && !busy()) keepPage(location.pathname, el); };
    const later = () => { clearTimeout(wait); wait = setTimeout(keep, 800); };
    const watch = new MutationObserver(later);
    watch.observe(el, { childList: true, subtree: true, characterData: true, attributeFilter: ["aria-pressed", "aria-label"] });
    later();
    return () => { watch.disconnect(); clearTimeout(wait); clearTimeout(tap); };
  }, []);
  return <div ref={box}>{children}</div>;
}

/** A part of the page that comes in by itself, so it stands in the picture as well. */
export const Piece = ({ name, children }: { name: string; children: ReactNode }) => <div data-piece={name}>{children}</div>;
