"use client";

import type { ReactNode } from "react";
import Link from "next/link";

/** Your profile the way others see it, with a bar on top to change who looks. Nothing on it can be tapped, except what only opens more. */
export function LookBar({ path, as, children }: { path: string; as: "everyone" | "friends"; children: ReactNode }) {
  return (
    <>
      <div className="fixed inset-x-0 top-0 z-40 border-b border-line bg-card shadow-card">
        <div className="mx-auto flex max-w-2xl items-center gap-3 px-4 py-2.5">
          <nav aria-label="As seen by" className="flex flex-1 rounded-full bg-segb p-0.5 text-center text-sm font-semibold">
            {(["everyone", "friends"] as const).map((w) => (
              <Link key={w} href={`${path}?look=${w}`} replace scroll={false} aria-current={w === as ? "true" : undefined}
                className={`flex min-h-10 flex-1 items-center justify-center rounded-full ${w === as ? "bg-sel text-ink shadow-sm" : "text-mut"}`}>{w === "everyone" ? "Everyone" : "Friends"}</Link>
            ))}
          </nav>
          <Link href={path} className="btn inline-flex min-h-11! items-center px-5 text-base!">Done</Link>
        </div>
      </div>
      <div className="pt-14 desk:pt-4" onClickCapture={(e) => { if (!(e.target as Element).closest("button[aria-expanded]")) { e.preventDefault(); e.stopPropagation(); } }}>{children}</div>
    </>
  );
}
