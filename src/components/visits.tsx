"use client";

import { useEffect } from "react";
import { usePathname } from "next/navigation";
import { pageview } from "@vercel/analytics";
import { Analytics, type BeforeSend } from "@vercel/analytics/next";
import { countedAs, countedUrl } from "@/lib/visits";

const send: BeforeSend = (e) => { const url = countedUrl(e.url); return url ? { ...e, url } : null; };
/** With a route and no path the package loads its script but counts nothing by itself: by itself it would give it the real address. */
const QUIET = { route: "/", path: null };

/** Vercel's visitor numbers: how many people, from where and on what device. Only on Vercel, because the script is served there. */
export function Visits() {
  const path = usePathname();
  useEffect(() => {
    const as = countedAs(path);
    // Our effect can come before the package's: then the count waits in the line that its script reads.
    window.va ??= (...said) => { (window.vaq ??= []).push(said); };
    if (as) pageview({ route: as, path: as });
  }, [path]);
  return <Analytics {...QUIET} beforeSend={send} />;
}
