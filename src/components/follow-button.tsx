"use client";

import { useOptimistic, useTransition } from "react";
import { usePathname } from "next/navigation";
import { setFollow } from "@/app/actions";

export function FollowButton({ listId, followed }: { listId: string; followed: boolean }) {
  const path = usePathname();
  const [on, setOn] = useOptimistic(followed);
  const [, start] = useTransition();
  return (
    <button
      type="button"
      aria-pressed={on}
      onClick={() => start(async () => { setOn(!on); await setFollow(listId, !on, path); })}
      className={`min-h-11 shrink-0 rounded-full px-4 text-sm font-semibold ${on ? "bg-segb text-mut" : "bg-tint text-tk"}`}
    >
      {on ? "Following" : "Follow"}
    </button>
  );
}
