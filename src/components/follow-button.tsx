"use client";

import { useOptimistic, useState, useTransition } from "react";
import { usePathname, useRouter } from "next/navigation";
import { setFollow } from "@/app/actions";

/** `leaves`: you cannot find this list again once you stop following it, so that takes a second tap. */
export function FollowButton({ listId, followed, leaves = false }: { listId: string; followed: boolean; leaves?: boolean }) {
  const path = usePathname();
  const router = useRouter();
  const [on, setOn] = useOptimistic(followed);
  const [sure, setSure] = useState(false);
  const [, start] = useTransition();
  const tap = () => {
    if (leaves && on && !sure) return setSure(true);
    start(async () => {
      setOn(!on);
      if (leaves && on) router.replace("/");
      await setFollow(listId, !on, path);
    });
  };
  return (
    <button type="button" aria-pressed={on} onClick={tap} onBlur={() => setSure(false)}
      className={`min-h-11 shrink-0 rounded-full px-4 text-sm font-semibold ${on ? "bg-segb text-mut" : "bg-tint text-tk"}`}>
      {sure ? "Leave for good?" : on ? "Following" : "Follow"}
    </button>
  );
}
