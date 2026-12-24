import Link from "next/link";
import { Lock } from "@phosphor-icons/react/dist/ssr";
import { CategoryIcon } from "@/components/icon";
import { RatingStars } from "@/components/rating";
import { YearChip } from "@/components/add-year";
import { category, hueVars } from "@/lib/categories";
import type { DiaryRow } from "@/lib/profile";

/** Your diary: small entries along a line, so that they don't look like the lists. Under a year heading (`inYear`) the year is left out and the place takes its
 *  spot; without a date there is a chip to pick the year. */
export function DiaryRows({ rows, inYear = false }: { rows: DiaryRow[]; inYear?: boolean }) {
  return (
    <ul className="px-1">
      {rows.map((r) => {
        const look = hueVars(category(r.type).hue);
        const undated = inYear && r.year === null;
        const when = inYear ? r.shortDate : r.date;
        // The place of an artist is the venue of that evening, so it says more than the date alone.
        const sub = r.type === "artist" ? [r.place, when].filter(Boolean).join(", ") : when ?? r.place;
        return (
          <li key={r.id} className="group/entry relative flex items-center">
            <span aria-hidden className="absolute bottom-0 left-[21px] top-0 w-px bg-cl group-first/entry:top-1/2 group-last/entry:bottom-1/2 group-only/entry:hidden" />
            <Link href={`/e/${r.entityId}/${r.slug}`} className="relative flex min-h-[50px] min-w-0 flex-1 items-center gap-3 rounded-tile px-2 py-1.5 hover:bg-card focus-visible:-outline-offset-2">
              <span aria-hidden className="inline-flex size-[27px] shrink-0 items-center justify-center rounded-full ring-3 ring-bg" style={{ background: look.tint, color: look.deep }}>
                <CategoryIcon name={category(r.type).icon} size={15} />
              </span>
              <span className="min-w-0 flex-1">
                <span className="line-clamp-2 text-[15px] leading-snug">{r.name}</span>
                {sub && <span className="block truncate text-xs text-mut">{sub}</span>}
                {undated && r.rating ? <span className="mt-1 block"><RatingStars value={r.rating} /></span> : null}
              </span>
              {r.private && <Lock size={14} role="img" aria-label="Only you see this" className="shrink-0 text-mut" />}
              {r.rating && !undated ? <RatingStars value={r.rating} /> : null}
            </Link>
            {undated && <YearChip logId={r.id} name={r.name} />}
          </li>
        );
      })}
    </ul>
  );
}
