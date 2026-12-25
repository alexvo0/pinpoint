import type { ReactNode } from "react";
import type { PartRef } from "@/lib/list-parts";
import { Flag } from "@/components/flag";

/** The part of a list a row or page is about: a small flag and the place, in grey. */
export function PartLine({ part, className = "" }: { part: PartRef; className?: string }) {
  return (
    <span className={`flex min-w-0 items-center gap-1.5 text-sm text-mut ${className}`}>
      <Flag code={part.code} size={16} /><span className="truncate">{part.name}</span>
    </span>
  );
}

/** The name of a list in a row; a part has its place below. `total` ("of 33 visited") goes on that same line, and is never cut off. */
export function ListName({ name, part, scope, total }: { name: string; part: PartRef | null; scope?: { name: string; code: string | null }; total?: ReactNode }) {
  const place = part ?? scope;
  return (
    <>
      <span className="block truncate text-base font-medium">{name}</span>
      {(place || total) && (
        <span className="mt-0.5 flex min-w-0 items-center gap-1.5 text-sm text-mut">
          {place?.code && <Flag code={place.code} size={16} />}
          {place && <span className="truncate">{place.name}</span>}
          {place && total && <span aria-hidden>·</span>}
          {total && <span className="shrink-0">{total}</span>}
        </span>
      )}
    </>
  );
}
