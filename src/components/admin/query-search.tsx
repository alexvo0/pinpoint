"use client";

import { useRef, useState } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { MagnifyingGlass } from "@phosphor-icons/react";
import { inputClass } from "@/components/admin/ui";

/** A search field that keeps its words in the address, so the server does the searching. */
export function QuerySearch({ label }: { label: string }) {
  const router = useRouter();
  const path = usePathname();
  const sp = useSearchParams();
  const [v, setV] = useState(sp.get("q") ?? "");
  const t = useRef<ReturnType<typeof setTimeout> | null>(null);
  const go = (val: string) => {
    setV(val);
    if (t.current) clearTimeout(t.current);
    t.current = setTimeout(() => {
      const next = new URLSearchParams(sp.toString());
      next.delete("p"); next.delete("before");
      if (val.trim()) next.set("q", val.trim()); else next.delete("q");
      router.replace(next.size ? `${path}?${next}` : path, { scroll: false });
    }, 250);
  };
  return (
    <label className="relative block">
      <span className="sr-only">{label}</span>
      <MagnifyingGlass size={18} aria-hidden className="absolute left-3 top-3.5 text-mut" />
      <input type="search" value={v} onChange={(e) => go(e.target.value)} placeholder={label} autoComplete="off" className={`${inputClass} pl-9`} />
    </label>
  );
}
