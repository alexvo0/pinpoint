"use client";

import { createContext, useContext, useState, type ReactNode } from "react";
import Link from "next/link";

const Fresh = createContext<{ fresh: boolean; setFresh: (on: boolean) => void } | null>(null);
/** Was this row ticked a moment ago? Null outside a row of a list. */
export const useFresh = () => useContext(Fresh);
export function FreshRow({ children }: { children: ReactNode }) {
  const [fresh, setFresh] = useState(false);
  return <Fresh.Provider value={{ fresh, setFresh }}>{children}</Fresh.Provider>;
}

/** The name in a row with a line below it. Right after a tick that line asks for the details instead. */
export function RowText({ href, entityId, name, title, line, note, below }: { /** Something to tap below the name, which can't stand inside the link. */ below?: ReactNode; href: string; entityId: string; name: string; title: ReactNode; line: ReactNode; note: ReactNode }) {
  const ask = !!useFresh()?.fresh;
  return (
    <div className="min-w-0 flex-1 [container-type:inline-size]">
      <Link href={href} title={name} className={`block pt-3 ${ask ? "" : "pb-3"}`}>{title}{!ask && <>{line}{note}</>}</Link>
      {!ask && below}
      {ask && <Link href={`/e/${entityId}?log=1`} aria-label={`Add date or photo of ${name}`} className="block w-fit pb-3 pr-3 pt-0.5 text-sm font-medium text-acc">Add date or photo</Link>}
    </div>
  );
}
