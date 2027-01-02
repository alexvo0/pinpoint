import { ArrowUpRight } from "@phosphor-icons/react/dist/ssr";
import type { ReactNode } from "react";
import type { AboutRow } from "@/lib/about";

/** A few facts about a thing, below its lists. Only what we know (src/lib/about.ts). */
export function AboutThing({ rows, end }: { rows: AboutRow[]; /** On a computer beside the heading: suggest an edit. */ end?: ReactNode }) {
  if (!rows.length) return end ? <div className="mt-6 hidden desk:block">{end}</div> : null;
  return (
    <section className="mt-6" aria-labelledby="about-thing">
      <div className="mb-2 flex items-center justify-between gap-3"><h2 id="about-thing" className="heading">About</h2>{end && <span className="hidden desk:block">{end}</span>}</div>
      <dl className="loose overflow-hidden rounded-card border border-edge bg-card">
        {rows.map((r) => (
          <div key={r.label} className="flex min-h-12 items-baseline justify-between gap-6 border-b border-line px-4 py-3 last:border-b-0 desk:px-0">
            <dt className="shrink-0 text-mut">{r.label}</dt>
            <dd className="min-w-0 text-right font-medium [overflow-wrap:anywhere]">
              {r.href
                ? <a href={r.href} target="_blank" rel="noopener noreferrer nofollow" className="-my-3 inline-flex min-h-11 items-center gap-1 text-acc">{r.value}<ArrowUpRight size={15} weight="bold" className="shrink-0" aria-hidden /></a>
                : r.value}
            </dd>
          </div>
        ))}
      </dl>
    </section>
  );
}
