"use client";

import { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from "react";
import { usePathname, useRouter } from "next/navigation";
import { LoadingList, LoadingRows } from "@/components/loading";
import { going, goingTo, onGoing } from "@/lib/going";
import { opened, tapped } from "@/lib/pace";
import { isComputer } from "@/lib/row-open";

/** What is there this soon after the tap needs no help. */
const SOON = 90;

export const useGoing = () => useSyncExternalStore(onGoing, goingTo, () => null);

/** Is this a tap on a link that opens another page of ours, in this tab? */
function pageOf(e: MouseEvent): { a: HTMLAnchorElement; url: URL } | null {
  if (e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return null;
  const a = (e.target as Element | null)?.closest?.("a");
  // One that opens a pop-up is no other page, and back is there at once.
  // A name on a list opens its row there, on a computer.
  if (a?.hasAttribute("data-opens") && e.defaultPrevented && isComputer()) return null;
  if (!a?.href || (a.target && a.target !== "_self") || a.hasAttribute("download") || a.hasAttribute("aria-haspopup") || a.hasAttribute("aria-expanded") || a.getAttribute("aria-label") === "Back") return null;
  const url = new URL(a.href);
  return url.origin === location.origin && url.pathname !== location.pathname ? { a, url } : null;
}

/**
 * A tap on a link always shows something at once. Usually the next page is ready in the browser; right after a tick, or on a
 * slow connection, it first has to be asked for, and until then the page before it would stand there as if nothing was
 * tapped. Then this puts the next page over it as it was seen last on this device, or its first shape.
 */
export function Going() {
  const router = useRouter(), path = usePathname(), to = useGoing();
  const [late, setLate] = useState<string | null>(null);
  useEffect(() => { going(null); }, [path]);
  useEffect(() => opened(), []);
  useEffect(() => {
    // On the window: the links of the app have done their part by then.
    const on = (e: MouseEvent) => {
      const page = pageOf(e);
      if (!page) return;
      const kept = !!page.a.closest("[data-last]");
      if (e.defaultPrevented) { if (!kept) { going(page.url.pathname); tapped(page.url.pathname); } return; }
      // In the page as it was seen last a link is only a picture of one, which would load the whole app again.
      if (!kept || /^\/(auth|login)(\/|$)/.test(page.url.pathname)) return;
      e.preventDefault();
      going(page.url.pathname); tapped(page.url.pathname);
      router.push(page.url.pathname + page.url.search + page.url.hash);
    };
    window.addEventListener("click", on);
    return () => window.removeEventListener("click", on);
  }, [router]);
  useEffect(() => {
    if (!to) return;
    const t = setTimeout(() => setLate(to), SOON);
    return () => { clearTimeout(t); setLate(null); };
  }, [to]);
  return late && late === to && late !== path ? <Ahead key={late} path={late} /> : null;
}

/** The back-end only times its taps (src/lib/pace.ts); it puts nothing over the page. */
export function TimeTaps() {
  useEffect(() => {
    opened(false);
    const on = (e: MouseEvent) => { const page = pageOf(e); if (page && e.defaultPrevented) tapped(page.url.pathname); };
    window.addEventListener("click", on);
    return () => window.removeEventListener("click", on);
  }, []);
  return null;
}

function Ahead({ path }: { path: string }) {
  const box = useRef<HTMLElement>(null);
  const [kept, setKept] = useState(false);
  useLayoutEffect(() => {
    const el = box.current;
    if (!el) return;
    const own = document.createElement("div");
    if (path === "/") window.fillHome?.(own, "all", true); else window.fillPage?.(own, "", path);
    if (!own.hasAttribute("data-last")) return;
    el.append(own);
    if (own.dataset.main) el.className = own.dataset.main;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- what is kept can only be read here, before the first paint
    setKept(true);
    return () => own.remove();
  }, [path]);
  return (
    <div data-ahead className="fixed inset-0 z-20 overflow-hidden bg-bg desk:inset-y-2.5 desk:left-[76px] desk:right-2.5 desk:rounded-[24px] wide:left-[248px] wider:left-[276px]"><div data-sheet className="hue-top h-full">
      <main ref={box} aria-hidden className="mx-auto max-w-[1400px] px-4 pt-6 desk:px-6">
        {!kept && (/\/l\//.test(path) ? <LoadingList /> : <LoadingRows />)}
      </main>
    </div></div>
  );
}
