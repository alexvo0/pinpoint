"use client";

import { useState, useTransition } from "react";
import { usePathname } from "next/navigation";
import { Check, Plus } from "@phosphor-icons/react";
import { followOrAsk } from "@/app/actions";
import { FollowSheet } from "@/components/follow-sheet";
import { showToast } from "@/components/toast";
import type { FollowChoices } from "@/lib/list-parts";

/** Plus follows the list; it turns into a tick, and a second later the row leaves. A very long list asks which part first. `long`: it probably will, so no tick yet. */
export function FollowRow({ listId, name, long = false, children }: { listId: string; name: string; long?: boolean; children: React.ReactNode }) {
  const path = usePathname();
  const [state, setState] = useState<"idle" | "done" | "gone">("idle");
  const [ask, setAsk] = useState<FollowChoices | null>(null);
  const [pending, start] = useTransition();
  const done = () => { setState("done"); setTimeout(() => setState("gone"), 1000); };
  if (state === "gone") return null;
  return (
    <li className={`flex min-h-[62px] items-center gap-3.5 border-b border-line px-4 transition-opacity duration-300 last:border-b-0 ${state === "done" ? "opacity-60" : ""}`}>
      {children}
      <button type="button" aria-label={state === "done" ? `Following ${name}` : `Follow ${name}`} disabled={state !== "idle" || pending}
        onClick={() => { if (!long) setState("done"); start(async () => {
          const r = await followOrAsk(listId, null, path).catch(() => ({ ok: false, ask: undefined }));
          if (!r.ok || r.ask) setState("idle");
          if (!r.ok) showToast({ title: "That didn\u2019t work", line: "Try again in a moment" });
          else if (r.ask) setAsk(r.ask);
          else done();
        }); }}
        className={`inline-flex size-11 shrink-0 items-center justify-center rounded-full ${state === "done" ? "bg-done text-white" : "bg-tint text-tk"} ${pending ? "opacity-60" : ""}`}>
        {state === "done" ? <Check size={20} weight="bold" /> : <Plus size={20} weight="bold" />}
      </button>
      {ask && <FollowSheet listId={listId} name={name} choices={ask} onClose={() => setAsk(null)} onSaved={done} />}
    </li>
  );
}
