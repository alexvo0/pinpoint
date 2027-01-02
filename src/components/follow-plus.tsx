"use client";

import { useState, useTransition } from "react";
import { Check } from "@phosphor-icons/react";
import { FollowSheet } from "@/components/follow-sheet";
import { showToast } from "@/components/toast";
import { followList, followPart } from "@/components/way-sheet";
import type { FollowChoices } from "@/lib/list-parts";

/** Follows the list from its row. The plus stands for logging only. The word turns into a tick, and a second later the row leaves. A very long list asks which part first. `long`: it probably will, so no tick yet.
 *  `part`: only that part of the list. `stay`: the row stays, as in a search, where the page then shows your count in its place. */
export function FollowRow({ listId, name, long = false, part = null, stay = false, small = false, onDone, className = "", children }: { listId: string; name: string; long?: boolean; part?: string | null; stay?: boolean; /** A part below its list in a search: lower, and its own place at the edge. */ small?: boolean; onDone?: () => void; className?: string; children: React.ReactNode }) {
  const [state, setState] = useState<"idle" | "done" | "gone">("idle");
  const [ask, setAsk] = useState<FollowChoices | null>(null);
  const [pending, start] = useTransition();
  const done = () => { setState("done"); onDone?.(); if (!stay) setTimeout(() => setState("gone"), 1000); };
  if (state === "gone") return null;
  return (
    <li className={`flex items-center gap-3 transition-opacity duration-300 ${small ? "min-h-[52px] pr-4" : "min-h-[62px] border-b border-line px-4 last:border-b-0"} ${state === "done" && !stay ? "opacity-60" : ""} ${className}`}>
      {children}
      <button type="button" aria-label={state === "done" ? `Following ${name}` : `Follow ${name}`} disabled={state !== "idle" || pending}
        onClick={() => { if (!long) setState("done"); start(async () => {
          // Somebody who has to sign in first comes back to the same search.
          const from = `${location.pathname}${location.search}`;
          const r = await (part ? followPart(listId, part, from).then((x) => ({ ...x, ask: undefined })) : followList(listId, null, from)).catch(() => ({ ok: false, ask: undefined, stopped: false }));
          if (!r.ok || r.ask || r.stopped) setState("idle");
          if (!r.ok) showToast({ title: "That didn\u2019t work", line: "Try again in a moment" });
          else if (r.ask) setAsk(r.ask);
          else if (!r.stopped) done();
        }); }}
        className={`tap-tall inline-flex min-h-9 w-[60px] shrink-0 items-center justify-center rounded-full text-[13px] font-semibold ${state === "done" ? "bg-done text-white" : "bg-tint text-tk"} ${pending ? "opacity-60" : ""}`}>
        {state === "done" ? <Check size={18} weight="bold" aria-hidden /> : "Follow"}
      </button>
      {ask && <FollowSheet listId={listId} name={name} choices={ask} onClose={() => setAsk(null)} onSaved={done} />}
    </li>
  );
}
