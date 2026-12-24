"use client";

import Link from "next/link";
import { useSyncExternalStore } from "react";
import { CaretLeft } from "@phosphor-icons/react";
import { CategoryTile } from "@/components/icon";

export const BackToReview = () => <Link href="/admin" className="-ml-1 inline-flex min-h-11 items-center gap-1 text-mut hover:text-ink"><CaretLeft size={17} aria-hidden />To review</Link>;

const never = () => () => {};
/** Name of a waiting list, where it comes from and since when. */
export function DraftHead({ icon, hue, type, name, line, source, at, children }: { icon: string | null; hue: string | null; type: string | null; name: string; line: string; source: string; at: string; children?: React.ReactNode }) {
  const day = useSyncExternalStore(never, () => new Date(at).toLocaleDateString("en-GB", { day: "numeric", month: "long" }), () => "");
  return (
    <div className="flex flex-wrap items-center justify-between gap-3">
      <div className="flex min-w-0 items-center gap-3">
        <CategoryTile categoryKey={type} look={{ icon, hue }} size={48} />
        <div className="min-w-0">
          <h1 className="font-display text-[28px] font-semibold leading-tight tracking-[-0.03em]">{name}</h1>
          <p className="text-sm text-mut">{line}{source}{day && ` on ${day}`}</p>
        </div>
      </div>
      {children}
    </div>
  );
}
