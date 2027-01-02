"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { NewsList } from "@/components/news-list";
import type { Asks, News } from "@/lib/news";
import type { FriendsGet } from "@/lib/who-sees";

type Got = { at: string; asks: Asks[]; news: News[]; see: FriendsGet };

/** What is new, in a small panel beside the left column of a computer (Alex, 2 Jan 2027). All of it is on its own page. */
export function NewsPanel({ onClose }: { onClose: () => void }) {
  const box = useRef<HTMLDivElement>(null), path = usePathname(), from = useRef(path);
  const [got, setGot] = useState<Got | "failed" | null>(null);
  useEffect(() => {
    const stop = new AbortController();
    fetch("/notifications/list", { cache: "no-store", signal: stop.signal }).then(async (r): Promise<Got | "failed"> => (r.ok ? await r.json() as Got : "failed")).then(setGot, () => { if (!stop.signal.aborted) setGot("failed"); });
    return () => stop.abort();
  }, []);
  // Another page, a tap beside it or Escape puts it away.
  useEffect(() => { if (path !== from.current) onClose(); }, [path, onClose]);
  useEffect(() => {
    box.current?.focus();
    const out = (e: PointerEvent) => { const t = e.target as Element; if (!box.current?.contains(t) && !t.closest("[data-bell], dialog")) onClose(); };
    const key = (e: KeyboardEvent) => { if (e.key === "Escape") { onClose(); document.querySelector<HTMLElement>("[data-bell]")?.focus(); } };
    document.addEventListener("pointerdown", out); document.addEventListener("keydown", key);
    return () => { document.removeEventListener("pointerdown", out); document.removeEventListener("keydown", key); };
  }, [onClose]);
  return (
    <div ref={box} role="dialog" aria-labelledby="news-panel" tabIndex={-1} className="absolute left-[72px] top-3 z-40 flex max-h-[calc(100dvh-24px)] w-[400px] flex-col rounded-[22px] bg-[var(--c0)] pt-4 text-ink shadow-[0_18px_60px_rgba(30,20,90,.26)] outline-none wide:left-[236px] wider:left-[264px]">
      <div className="flex items-center justify-between px-5 pb-2"><h2 id="news-panel" className="heading">News</h2><Link href="/notifications" className="tap-tall text-[15px] font-medium text-acc">See all</Link></div>
      <div className="min-h-0 overflow-y-auto overscroll-contain px-2 pb-2">
        {got === "failed" ? <p className="px-3 py-6 text-sm text-mut">This didn&rsquo;t load. Try again.</p>
          : got ? <NewsList {...got} small /> : <div role="status" aria-label="Loading" className="animate-pulse space-y-2 px-3 py-2">{[0, 1, 2].map((i) => <span key={i} className="block h-14 rounded-tile bg-off/50" />)}</div>}
      </div>
    </div>
  );
}
