"use client";

import { useEffect, useState } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { Check } from "@phosphor-icons/react";
import { LogPanel } from "@/components/log-panel";
import type { EntityLog, FieldDef } from "@/lib/data";

type Props = {
  entityId: string; name: string; fields: FieldDef[]; statusLabels: Record<string, string>;
  venues: { name: string; city?: string; wikidata?: string }[]; generations: { from: number; name?: string }[];
  logged: boolean; signedIn: boolean; repeatable: boolean; logs: EntityLog[];
};

export function LogButton(p: Props) {
  const sp = useSearchParams();
  const router = useRouter();
  const path = usePathname();
  // ?log=1 (the (i) on a list, or holding a tick) adds details to your latest log.
  // The button edits your one log, or starts a new visit on things you can do again.
  const latest = [...p.logs].sort((a, b) => b.createdAt.localeCompare(a.createdAt))[0] ?? null;
  const [open, setOpen] = useState<null | "edit" | "new">(sp.get("log") === "1" ? (latest ? "edit" : "new") : null);
  useEffect(() => {
    const k = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement;
      if (e.key.toLowerCase() === "l" && !open && !/input|select|textarea/i.test(t.tagName)) setOpen(p.repeatable || !latest ? "new" : "edit");
    };
    window.addEventListener("keydown", k);
    return () => window.removeEventListener("keydown", k);
  }, [open, p.repeatable, latest]);

  const go = () => (p.signedIn ? setOpen(p.repeatable || !latest ? "new" : "edit") : router.push(`/login?next=${encodeURIComponent(path + "?log=1")}`));
  return (
    <>
      <button type="button" onClick={go}
        className={`inline-flex min-h-12 items-center justify-center gap-2 rounded-button px-6 text-[17px] font-semibold ${p.logged ? "bg-tint text-tk" : "btn"}`}>
        {p.logged && <Check size={18} weight="bold" />}
        {p.logged ? "Logged" : "Log it"}
      </button>
      {open && <LogPanel {...p} edit={open === "edit" ? latest : null} onClose={() => { setOpen(null); if (sp.get("log")) router.replace(path, { scroll: false }); }} />}
    </>
  );
}
