"use client";

import { useState, useTransition } from "react";
import { usePathname } from "next/navigation";
import { Check, Plus } from "@phosphor-icons/react";
import { setFollow } from "@/app/actions";

/** Plus follows the list; it turns into a tick, and a second later the row leaves. */
export function FollowRow({ listId, name, children }: { listId: string; name: string; children: React.ReactNode }) {
  const path = usePathname();
  const [state, setState] = useState<"idle" | "done" | "gone">("idle");
  const [, start] = useTransition();
  if (state === "gone") return null;
  return (
    <li className={`flex min-h-[62px] items-center gap-3.5 border-b border-line px-4 transition-opacity duration-300 last:border-b-0 ${state === "done" ? "opacity-60" : ""}`}>
      {children}
      <button type="button" aria-label={state === "done" ? `Following ${name}` : `Follow ${name}`} disabled={state !== "idle"}
        onClick={() => start(async () => {
          setState("done");
          await setFollow(listId, true, path);
          setTimeout(() => setState("gone"), 1000);
        })}
        className={`inline-flex size-11 shrink-0 items-center justify-center rounded-full ${state === "done" ? "bg-acc text-white" : "bg-tint text-tk"}`}>
        {state === "done" ? <Check size={20} weight="bold" /> : <Plus size={20} weight="bold" />}
      </button>
    </li>
  );
}
