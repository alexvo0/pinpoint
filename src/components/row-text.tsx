"use client";

import { createContext, useContext, useState, type ReactNode } from "react";
import Link from "next/link";
import { DetailsLink } from "@/components/details-link";
import { useOpen } from "@/lib/open-ticks";

const Fresh = createContext<{ fresh: boolean; setFresh: (on: boolean) => void } | null>(null);
/** Was this row ticked a moment ago? Null outside a row of a list. */
export const useFresh = () => useContext(Fresh);
export function FreshRow({ children }: { children: ReactNode }) {
  const [fresh, setFresh] = useState(false);
  return <Fresh.Provider value={{ fresh, setFresh }}>{children}</Fresh.Provider>;
}

/** The name in a row with a line below it. Right after a tick that line asks for the details instead. */
export function RowText({ href, entityId, name, title, line, note, below, large = false }: { /** Below a large photo, which holds the tick. */ large?: boolean; /** Something to tap below the name, which can't stand inside the link. */ below?: ReactNode; href: string; entityId: string; name: string; title: ReactNode; line: ReactNode; note: ReactNode }) {
  const ask = !!useFresh()?.fresh, open = useOpen();
  // Somebody without an account came here to tick: the whole name does that, and nothing leads them away.
  if (open) return <div className="min-w-0 flex-1 [container-type:inline-size]"><button type="button" tabIndex={-1} title={name} onClick={() => open.flip(entityId)} className={`block w-full text-left ${large ? "px-1 pt-3" : "py-3"}`}>{title}{line}{note}</button>{below}</div>;
  return (
    <div className="min-w-0 flex-1 [container-type:inline-size]">
      <Link href={href} title={name} className={`block pt-3 ${large ? "px-1" : ""} ${ask || large ? "" : "pb-3"}`}>{title}{!ask && <>{line}{note}</>}</Link>
      {!ask && below}
      {ask && <DetailsLink entityId={entityId} aria-label={`Add date or photo of ${name}`} className={`${large ? "ml-1" : ""} block w-fit pb-3 pr-3 pt-0.5 text-sm font-medium text-acc`}>Add date or photo</DetailsLink>}
    </div>
  );
}
