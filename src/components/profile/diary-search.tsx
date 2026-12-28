"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { MagnifyingGlass } from "@phosphor-icons/react";

/** Searches your diary on the server while you type, so it finds logs that aren't on screen yet. */
export function DiarySearch({ q, category }: { q: string; category: string | null }) {
  const router = useRouter();
  const [v, setV] = useState(q);
  const [pending, start] = useTransition();
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => () => { if (timer.current) clearTimeout(timer.current); }, []);
  const change = (val: string) => {
    setV(val);
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => {
      const sp = new URLSearchParams();
      if (category) sp.set("c", category);
      if (val.trim()) sp.set("q", val.trim());
      start(() => router.replace(sp.size ? `/diary?${sp}` : "/diary", { scroll: false }));
    }, 250);
  };
  return (
    <label className="mt-4 flex min-h-12 items-center gap-2.5 rounded-full border border-edge bg-pill px-3.5 focus-within:outline focus-within:outline-2 focus-within:outline-acc">
      <MagnifyingGlass size={20} className="shrink-0 text-mut" aria-hidden />
      <input type="search" value={v} onChange={(e) => change(e.target.value)} aria-label="Search in your diary" aria-busy={pending}
        placeholder="Search in what you did" autoComplete="off" enterKeyHint="search" maxLength={80}
        className="min-w-0 flex-1 bg-transparent py-3 text-base placeholder:text-mut focus:outline-none" />
    </label>
  );
}
