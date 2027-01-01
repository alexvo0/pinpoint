"use client";

import { lazy, Suspense, useEffect, useRef, useState } from "react";
import { usePathname, useRouter } from "next/navigation";
import { Plus } from "@phosphor-icons/react";
import { FollowBar, sayNo } from "@/components/follow-ask";
import type { AskList } from "@/lib/data";
import { forgetLogged, loggedSince } from "@/lib/waiting";

const load = () => import("@/components/log-sheet");
const Sheet = lazy(() => load().then((m) => ({ default: m.LogSheet })));
/** Heard by the pop-up below. A tap before it is there is remembered in `window.wantLog` (src/lib/last-home.ts). */
const EVENT = "log";

/** Opens the pop-up from anywhere, with what to look for when somebody typed that already. */
export const openLog = (find?: string) => { window.wantLog = find || true; window.dispatchEvent(new Event(EVENT)); };

/** The plus: in the bar at the bottom of a phone, and at the top right of a computer (Alex, 26 Dec 2026). */
export function LogButton({ className, size }: { className: string; size: number }) {
  return (
    <button type="button" data-log aria-label="Log something" title="Log something" aria-haspopup="dialog" onClick={() => openLog()}
      className={`btn inline-flex shrink-0 items-center justify-center rounded-full! ${className}`}><Plus size={size} weight="bold" aria-hidden /></button>
  );
}

/** The one pop-up behind every plus, on every page. It opens over the page somebody is on, which counts along. */
export function LogHost({ signedIn }: { signedIn: boolean }) {
  const router = useRouter(), path = usePathname();
  /** A list to follow for what was logged here, asked once after closing it. Gone on the next page. */
  const [ask, setAsk] = useState<{ list: AskList; path: string } | null>(null), here = useRef(path);
  useEffect(() => { here.current = path; }, [path]);
  const [open, setOpen] = useState<{ find: string } | null>(null);
  useEffect(() => {
    const go = () => {
      if (!window.wantLog) return;
      const find = typeof window.wantLog === "string" ? window.wantLog : "";
      window.wantLog = false;
      if (signedIn) { forgetLogged(); setAsk(null); setOpen({ find }); } else router.push(`/login?next=${encodeURIComponent("/?log=1")}`);
    };
    // ?log=1 on Home is where somebody comes back to after signing in.
    if (signedIn && window.location.pathname === "/" && new URLSearchParams(window.location.search).get("log") === "1") {
      window.wantLog = true;
      window.history.replaceState(null, "", "/");
    }
    const first = setTimeout(go);
    window.addEventListener(EVENT, go);
    // Fetched before it is needed, so that logging also opens without a connection.
    const soon = signedIn ? setTimeout(() => void load().catch(() => {}), 2500) : undefined;
    return () => { clearTimeout(first); clearTimeout(soon); window.removeEventListener(EVENT, go); };
  }, [signedIn, router]);
  const close = async () => {
    setOpen(null);
    // Not on Home (Alex, 30 Dec 2026), and not where something asks already.
    const quiet = () => here.current !== path || !!document.querySelector("[data-follow-ask]");
    if (path === "/") return;
    const things = await loggedSince();
    if (!things.length || quiet()) return;
    const list = await fetch(`/details/follow?e=${things.slice(-3).join(",")}`, { cache: "no-store" }).then((r) => (r.ok ? r.json() as Promise<AskList | null> : null), () => null);
    if (list && !quiet()) setAsk({ list, path });
  };
  return (
    <>
      {open && <Suspense><Sheet find={open.find} onClose={() => void close()} /></Suspense>}
      {ask && !open && ask.path === path && <FollowBar key={ask.list.id} list={ask.list} onDone={() => setAsk(null)} onNo={() => { sayNo([ask.list.id]); setAsk(null); }} />}
    </>
  );
}
