"use client";

import { useEffect, useRef } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { CaretLeft } from "@phosphor-icons/react";
import { canGoBack, noteTrail } from "@/lib/trail";

/** Remembers which page came before this one. Once, around everything. */
export function Trail() {
  const path = usePathname();
  const went = useRef<string | null>(null), first = useRef(true);
  useEffect(() => {
    const on = () => { went.current = location.pathname; };
    window.addEventListener("popstate", on);
    return () => window.removeEventListener("popstate", on);
  }, []);
  useEffect(() => {
    // Opened from another site or a message, not through our own link, a reload or the back button.
    const load = first.current && (performance.getEntriesByType("navigation")[0] as PerformanceNavigationTiming | undefined)?.type === "navigate";
    first.current = false;
    noteTrail(path, went.current === path, load && !document.referrer.startsWith(location.origin));
    went.current = null;
  }, [path]);
  return null;
}

/**
 * Back to where you came from, at the spot where you left it. Somebody who opened this page from a link of a friend goes Home.
 * Only where the phone app is: a computer has its browser.
 */
export function BackButton({ className = "", tabIndex }: { className?: string; tabIndex?: number }) {
  const router = useRouter();
  const back = (e: React.MouseEvent) => {
    if (e.metaKey || e.ctrlKey || e.shiftKey || !canGoBack(location.pathname)) return;
    e.preventDefault();
    const from = location.pathname;
    router.back();
    // Nothing behind it after all, such as in a copied tab.
    setTimeout(() => { if (location.pathname === from) router.push("/"); }, 800);
  };
  return (
    <Link href="/" onClick={back} aria-label="Back" tabIndex={tabIndex}
      className={`inline-flex size-11 shrink-0 items-center justify-center rounded-full border border-edge bg-pill text-ink hover:bg-segb desk:hidden ${className}`}>
      <CaretLeft size={20} aria-hidden />
    </Link>
  );
}
