"use client";

import { useEffect, useState } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { Check } from "@phosphor-icons/react";
import { LogPanel } from "@/components/log-panel";
import type { FieldDef } from "@/lib/data";

type Props = {
  entityId: string; name: string; fields: FieldDef[]; statusLabels: Record<string, string>;
  venues: { name: string; city?: string; wikidata?: string }[]; generations: { from: number; name?: string }[];
  logged: boolean; signedIn: boolean;
};

export function LogButton(p: Props) {
  const sp = useSearchParams();
  const router = useRouter();
  const path = usePathname();
  const [open, setOpen] = useState(sp.get("log") === "1");
  useEffect(() => {
    const k = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement;
      if (e.key.toLowerCase() === "l" && !open && !/input|select|textarea/i.test(t.tagName)) setOpen(true);
    };
    window.addEventListener("keydown", k);
    return () => window.removeEventListener("keydown", k);
  }, [open]);

  const go = () => (p.signedIn ? setOpen(true) : router.push(`/login?next=${encodeURIComponent(path + "?log=1")}`));
  return (
    <>
      <button type="button" onClick={go}
        className={`inline-flex min-h-12 items-center justify-center gap-2 rounded-button px-6 text-[17px] font-semibold ${p.logged ? "bg-tint text-tk" : "btn"}`}>
        {p.logged && <Check size={18} weight="bold" />}
        {p.logged ? "Logged" : "Log it"}
      </button>
      {open && <LogPanel {...p} onClose={() => { setOpen(false); if (sp.get("log")) router.replace(path, { scroll: false }); }} />}
    </>
  );
}
