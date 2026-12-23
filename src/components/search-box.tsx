"use client";

import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { MagnifyingGlass, X } from "@phosphor-icons/react";

/** The search field. Results follow as you type (a short pause), and the address keeps the words. */
export function SearchBox({ q, category, log = false }: { q: string; /** Look in one category only. */ category?: { key: string; label: string } | null; /** Looking for something to log. */ log?: boolean }) {
  const router = useRouter();
  const [v, setV] = useState(q);
  const t = useRef<ReturnType<typeof setTimeout> | null>(null);
  const go = (val: string) => {
    setV(val);
    if (t.current) clearTimeout(t.current);
    t.current = setTimeout(() => {
      const s = val.trim();
      const p = new URLSearchParams();
      if (s) p.set("q", s);
      if (category) p.set("c", category.key);
      if (log) p.set("log", "1");
      router.replace(p.size ? `/search?${p}` : "/search", { scroll: false });
    }, 220);
  };
  return (
    <label className="flex min-h-12 items-center gap-2 rounded-tabs border border-cl bg-card px-3.5 text-mut focus-within:border-acc">
      <MagnifyingGlass size={20} aria-hidden />
      <input autoFocus value={v} onChange={(e) => go(e.target.value)} placeholder={category ? `Search ${category.label}` : log ? "Place, film or race track" : "Place, list or race track"}
        aria-label="Search" autoComplete="off" enterKeyHint="search" type="search"
        className="min-w-0 flex-1 bg-transparent text-base text-ink outline-none focus-visible:outline-none placeholder:text-mut [&::-webkit-search-cancel-button]:hidden" />
      {v && <button type="button" onClick={() => go("")} aria-label="Clear search" className="-mr-1 inline-flex size-9 items-center justify-center"><X size={16} /></button>}
    </label>
  );
}
