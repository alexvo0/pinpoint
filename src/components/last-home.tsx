"use client";

import { useEffect, useLayoutEffect, useRef, type ReactNode } from "react";
import { useSearchParams } from "next/navigation";
import { keepHome, type Piece } from "@/lib/last-home";

const LEFT = "home-left", LISTS = "home-lists";

/**
 * What stands on Home while it loads: your last one, or `children` when there is none. A script fills it on opening the app,
 * before anything is painted; coming from another page it is filled here.
 */
export function LastHome({ piece, children }: { piece: Piece; children: ReactNode }) {
  const box = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const el = box.current;
    if (!el || el.hasAttribute("data-last")) return;
    // A box of its own: what React put here stays, hidden, for React to take away.
    const own = document.createElement("div");
    window.fillHome?.(own, piece);
    if (!own.hasAttribute("data-last")) return;
    el.style.display = "none";
    el.after(own);
    return () => { own.remove(); el.style.display = ""; };
  }, [piece]);
  return (
    <>
      <div ref={box} suppressHydrationWarning>{children}</div>
      {typeof window === "undefined" && <script dangerouslySetInnerHTML={{ __html: `fillHome(document.currentScript.previousElementSibling,"${piece}")` }} />}
    </>
  );
}

/** The left half of Home, with what is kept of it. */
export const HomeLeft = ({ children }: { children: ReactNode }) => <div id={LEFT}>{children}</div>;

/** The lists with their numbers. Once they are there, this Home is kept for the next time. Without a `user` nothing is kept: signed out, or no lists came. */
export function KeptLists({ user, children }: { user: string | null; children: ReactNode }) {
  const plain = !useSearchParams().size;
  useEffect(() => {
    if (!user || !plain) return;
    // After the page has settled: this is for the next time, and must not hold up this one.
    const t = setTimeout(() => {
      const all = document.getElementById(LEFT), lists = document.getElementById(LISTS);
      if (all && lists) keepHome(user, all, lists);
    }, 800);
    return () => clearTimeout(t);
  }, [user, plain, children]);
  return <div id={LISTS}>{children}</div>;
}
