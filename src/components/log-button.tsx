"use client";

import { useEffect, useState } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { Check } from "@phosphor-icons/react";
import { LogPanel } from "@/components/log-panel";
import type { EntityLog, FieldDef } from "@/lib/data";

type Props = {
  entityId: string; name: string; fields: FieldDef[]; statusLabels: Record<string, string>;
  venues: { name: string; city?: string; wikidata?: string }[]; generations: { from: number; name?: string }[]; versions: string[];
  logged: boolean; signedIn: boolean; repeatable: boolean; logs: EntityLog[];
};

export function LogButton(p: Props) {
  const sp = useSearchParams();
  const router = useRouter();
  const path = usePathname();
  // ?log=1 (the (i) on a list, or holding a tick) adds details to your latest log; ?log=<id> opens that log;
  // ?log=new (the log button on Home) does what the button here does.
  // The button edits your one log, or starts a new visit on things you can do again.
  const latest = [...p.logs].sort((a, b) => b.createdAt.localeCompare(a.createdAt))[0] ?? null;
  const fromUrl = (q: string | null): null | "new" | EntityLog =>
    !q ? null : q === "1" ? (latest ?? "new") : q === "new" ? (p.repeatable || !latest ? "new" : latest) : (p.logs.find((l) => l.id === q) ?? null);
  const q = sp.get("log");
  const [open, setOpen] = useState<null | "new" | EntityLog>(fromUrl(q));
  const [seen, setSeen] = useState(q);
  if (q !== seen) { setSeen(q); setOpen(fromUrl(q)); }
  const go = () => (p.signedIn ? setOpen(p.repeatable || !latest ? "new" : latest) : router.push(`/login?next=${encodeURIComponent(path + "?log=1")}`));
  useEffect(() => {
    const k = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement;
      if (e.key.toLowerCase() === "l" && !e.metaKey && !e.ctrlKey && !e.altKey && !open && !/input|select|textarea/i.test(t.tagName)) go();
    };
    window.addEventListener("keydown", k);
    return () => window.removeEventListener("keydown", k);
  });
  return (
    <>
      <button type="button" onClick={go}
        className={`inline-flex min-h-12 items-center justify-center gap-2 rounded-button px-6 text-[17px] font-semibold ${p.logged ? "bg-tint text-tk" : "btn"}`}>
        {p.logged && <Check size={18} weight="bold" />}
        {p.logged ? "Logged" : "Log it"}
      </button>
      {open && <LogPanel {...p} edit={open === "new" ? null : open} onClose={() => { setOpen(null); if (sp.get("log")) router.replace(path, { scroll: false }); }} />}
    </>
  );
}
