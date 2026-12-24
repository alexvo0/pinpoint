import Link from "next/link";
import { CategoryIcon } from "@/components/icon";
import { RatingStars } from "@/components/rating";
import { yearsAgo } from "@/lib/about";
import { category, hueVars } from "@/lib/categories";
import type { ThisDay } from "@/lib/profile";

function Entry({ d, sub }: { d: ThisDay; sub: string }) {
  const c = category(d.type), v = hueVars(c.hue);
  return (
    <>
      <span aria-hidden className="inline-flex size-9 shrink-0 items-center justify-center rounded-tile" style={{ background: v.tint, color: v.deep }}><CategoryIcon name={c.icon} size={20} /></span>
      <span className="min-w-0 flex-1">
        <span className="block text-xs text-mut">{sub}</span>
        <span className="line-clamp-1 text-[15px] font-medium leading-snug">{d.name}</span>
      </span>
      {d.rating ? <RatingStars value={d.rating} /> : null}
    </>
  );
}

/** On Home, only on a day when there is something: one line. More than one leads to the diary, which shows them all. */
export function ThisDayLine({ rows }: { rows: ThisDay[] }) {
  const d = rows[0];
  if (!d) return null;
  return (
    <Link href={rows.length > 1 ? "/diary" : `/e/${d.entityId}/${d.slug}`} className="mt-3 flex min-h-14 items-center gap-3 rounded-card border border-cl bg-card px-3.5 py-2">
      <Entry d={d} sub={`${yearsAgo(d.years)} today${rows.length > 1 ? `, and ${rows.length - 1} more` : ""}`} />
    </Link>
  );
}

/** On top of the diary. */
export function ThisDayCard({ rows }: { rows: ThisDay[] }) {
  if (!rows.length) return null;
  return (
    <section className="mt-5" aria-labelledby="this-day">
      <h2 id="this-day" className="mb-2.5 px-1 text-sm font-medium text-mut">On this day</h2>
      <ul className="overflow-hidden rounded-card border border-cl bg-card">
        {rows.slice(0, 5).map((d) => (
          <li key={d.id} className="border-b border-line last:border-b-0">
            <Link href={`/e/${d.entityId}/${d.slug}`} className="flex min-h-14 items-center gap-3 px-3.5 py-2 hover:bg-bg focus-visible:-outline-offset-2"><Entry d={d} sub={yearsAgo(d.years)} /></Link>
          </li>
        ))}
      </ul>
    </section>
  );
}
