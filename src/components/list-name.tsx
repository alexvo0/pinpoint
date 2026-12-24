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

/** The name of a list in a row; a part has its place below. */
export function ListName({ name, part, scope }: { name: string; part: PartRef | null; scope?: { name: string; code: string | null } }) {
  return (
    <>
      <span className="block truncate text-base font-medium">{name}</span>
      {part && <PartLine part={part} className="mt-0.5" />}
      {!part && scope && <span className="mt-0.5 flex items-center gap-1.5 text-sm text-mut">{scope.code && <Flag code={scope.code} size={16} />}{scope.name}</span>}
    </>
  );
}
