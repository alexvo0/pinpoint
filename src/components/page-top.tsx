import type { ReactNode } from "react";
import { Back } from "@/components/profile/back";

/** The top of a page below another one: the way back and the title on one line. `children` stands at the end of it. */
export function PageTop({ title, back, label, inMenu = false, children }: { /** The left column of a computer has this page, so it needs no way back there. */ inMenu?: boolean; title: ReactNode; back: string; /** Where it goes, for who can't see it. */ label: string; children?: ReactNode }) {
  return (
    <div className="flex min-h-11 items-center gap-3">
      <span className={inMenu ? "desk:hidden" : ""}><Back href={back} label={label} /></span>
      <h1 className="page-title min-w-0 flex-1">{title}</h1>
      {children}
    </div>
  );
}
