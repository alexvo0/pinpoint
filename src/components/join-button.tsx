"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { joinShared } from "@/app/own-list-actions";

/** On a shared list: follow it, or join to put things on it. The maker sees who did. */
export function JoinButton({ code, canAdd, signedIn }: { code: string; canAdd: boolean; signedIn: boolean }) {
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const go = () => {
    if (!signedIn) return router.push(`/login?next=${encodeURIComponent(`/s/${code}`)}`);
    start(async () => {
      const r = await joinShared(code).catch(() => ({ ok: false as const, error: "No connection. Try again." }));
      if (r.ok) router.replace(`/l/${r.data}`); else setError(r.error);
    });
  };
  return (
    <div className="mt-4">
      <button type="button" onClick={go} disabled={pending} className="btn min-h-12 w-full px-5 disabled:opacity-50">{canAdd ? "Join and add things" : "Follow and tick what you have"}</button>
      <p className="mt-2 text-center text-sm text-mut">{signedIn ? "Whoever made this list sees your name" : "You need an account for this. Looking is free"}</p>
      {error && <p role="alert" className="mt-2 text-sm font-medium text-[var(--motor-deep)]">{error}</p>}
    </div>
  );
}
