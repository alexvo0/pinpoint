import type { ReactNode } from "react";
import { CaretDown } from "@phosphor-icons/react/dist/ssr";
import { BackButton } from "@/components/back-button";
import { CONTACT } from "@/lib/site";

/** The privacy and terms pages: the short lines first, the rest folded (Alex, 28 Dec 2026). */
export function PlainPage({ title, children }: { title: string; children: ReactNode }) {
  return (
    <main className="on-sheet mx-auto max-w-2xl px-4 pt-5 desk:px-6">
      <div className="flex min-h-11 items-center gap-3"><BackButton /><h1 className="page-title min-w-0 flex-1">{title}</h1></div>
      {children}
    </main>
  );
}

/** Rows that open in their place, without a script, and can be found by the search of the browser. */
export function Folds({ rows }: { rows: [title: string, text: ReactNode][] }) {
  return (
    <div className="mt-6 overflow-hidden rounded-card border border-edge bg-card">
      {rows.map(([title, text]) => (
        <details key={title} className="group/fold border-b border-line last:border-b-0">
          <summary className="flex min-h-[58px] cursor-pointer list-none items-center gap-3 px-4 focus-visible:-outline-offset-2 [&::-webkit-details-marker]:hidden">
            <h2 className="flex-1 font-medium">{title}</h2>
            <CaretDown size={16} className="shrink-0 text-mut group-open/fold:rotate-180" aria-hidden />
          </summary>
          <div className="grid gap-3 px-4 pb-5 leading-relaxed text-mut [&_a]:font-medium [&_a]:text-acc [&_b]:font-medium [&_b]:text-ink">{text}</div>
        </details>
      ))}
    </div>
  );
}

export const Mail = () => <a href={`mailto:${CONTACT}`}>{CONTACT}</a>;
/** When the text last changed in a way that matters. Change it along, and tell people in the app. */
export const Changed = ({ on }: { on: string }) => <p className="mt-5 px-1 text-sm text-mut">Last changed on {on}</p>;
