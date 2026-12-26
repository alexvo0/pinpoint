"use client";

import { useEffect } from "react";
import { noteMissed } from "@/app/near-actions";

/** A search that found nothing counts once somebody has stopped typing, so half a word never does. */
export function Missed({ q }: { q: string }) {
  useEffect(() => {
    const t = setTimeout(() => { noteMissed(q).catch(() => {}); }, 3000);
    return () => clearTimeout(t);
  }, [q]);
  return null;
}
