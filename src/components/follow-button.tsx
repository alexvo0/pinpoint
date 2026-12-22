"use client";

import { useOptimistic, useTransition } from "react";
import { usePathname } from "next/navigation";
import { setFollow } from "@/app/actions";

/** Follows the list, or the part you are looking at. `label` says which, for people who can't see the page. */
export function FollowButton({ listId, partId = null, followed, label }: { listId: string; partId?: string | null; followed: boolean; label: string }) {
  const path = usePathname();
  const [on, setOn] = useOptimistic(followed);
  const [, start] = useTransition();
  return (
    <button
      type="button"
      aria-pressed={on}
      aria-label={`${on ? "Following" : "Follow"} ${label}`}
      onClick={() => start(async () => { setOn(!on); await setFollow(listId, !on, path, partId); })}
      className={`min-h-11 shrink-0 rounded-full px-4 text-sm font-semibold ${on ? "bg-segb text-mut" : "bg-tint text-tk"}`}
    >
      {on ? "Following" : "Follow"}
    </button>
  );
}
