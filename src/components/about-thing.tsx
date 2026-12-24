import { ArrowUpRight } from "@phosphor-icons/react/dist/ssr";
import type { AboutRow } from "@/lib/about";

/** A few facts about a thing, below its lists. Only what we know (src/lib/about.ts). */
export function AboutThing({ rows }: { rows: AboutRow[] }) {
  if (!rows.length) return null;
  return (
    <section className="mt-6" aria-labelledby="about-thing">
      <h2 id="about-thing" className="mb-2 text-sm font-medium text-mut">About</h2>
      <dl className="overflow-hidden rounded-card border border-cl bg-card">
        {rows.map((r) => (
          <div key={r.label} className="flex min-h-12 items-baseline justify-between gap-6 border-b border-line px-4 py-3 last:border-b-0">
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
