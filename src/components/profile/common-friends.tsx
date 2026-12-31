"use client";

import { useState } from "react";
import Link from "next/link";
import { CaretRight } from "@phosphor-icons/react";
import { commonFriends } from "@/app/profile-actions";
import { LoadingRows } from "@/components/loading";
import { inCommon } from "@/components/profile/friend-button";
import { Round } from "@/components/profile/round";
import { Sheet } from "@/components/profile/sheet";
import type { Friend } from "@/lib/profile";

/** Beside how many friends somebody has: those you share, by name. Never their others (Alex, 30 Dec 2026). */
export function CommonFriends({ username, n, className }: { username: string; n: number; className: string }) {
  const [open, setOpen] = useState(false), [got, setGot] = useState<Friend[] | null | undefined>(undefined);
  const show = () => { setOpen(true); void commonFriends(username).then(setGot, () => setGot(null)); };
  return (
    <>
      <button type="button" aria-haspopup="dialog" onClick={show} className={`${className} font-medium text-acc`}>{n} in common</button>
      {open && (
        <Sheet title={inCommon(n)!} onClose={() => setOpen(false)}>
          {got === undefined ? <LoadingRows rows={Math.min(n, 4)} /> : !got ? <p className="px-1 pb-4 text-mut">This didn&rsquo;t load. Try again.</p> : (
            <ul className="card text-left">{got.map((f) => {
              const row = "flex min-h-[64px] items-center gap-3.5 px-4 py-2", who = <><Round name={f.name} username={f.username} photo={f.photo} size={42} /><span className="min-w-0 flex-1 truncate font-medium">{f.name}</span></>;
              return <li key={f.username} className="border-b border-line last:border-b-0">{f.page ? <Link href={`/u/${f.username}`} className={row}>{who}<CaretRight size={16} className="text-mut" aria-hidden /></Link> : <span className={row}>{who}</span>}</li>;
            })}</ul>
          )}
        </Sheet>
      )}
    </>
  );
}
