import Link from "next/link";
import { Lock, Star, StarHalf } from "@phosphor-icons/react/dist/ssr";
import { CategoryTile } from "@/components/icon";
import { YearChip } from "@/components/add-year";
import type { DiaryRow } from "@/lib/profile";

function Stars({ rating }: { rating: number }) {
  return (
    <span role="img" aria-label={`${rating / 2} stars`} className="flex shrink-0 gap-0.5 text-acc">
      {Array.from({ length: Math.floor(rating / 2) }, (_, i) => <Star key={i} size={14} weight="fill" />)}
      {rating % 2 === 1 && <StarHalf size={14} weight="fill" />}
    </span>
  );
}

/** Rows of your diary. Under a year heading (`inYear`) the year is left out and the place takes its
 *  spot; without a date there is a chip to pick the year. */
export function DiaryRows({ rows, inYear = false }: { rows: DiaryRow[]; inYear?: boolean }) {
  return (
    <ul className="overflow-hidden rounded-card border border-cl bg-card">
      {rows.map((r) => {
        const undated = inYear && r.year === null;
        const sub = (inYear ? r.shortDate : r.date) ?? r.place;
        return (
          <li key={r.id} className="flex items-center border-b border-line last:border-b-0">
            <Link href={`/e/${r.entityId}/${r.slug}`} className="flex min-h-[60px] min-w-0 flex-1 items-center gap-3.5 px-4 py-2 hover:bg-bg focus-visible:-outline-offset-2">
              <CategoryTile categoryKey={r.type} />
              <span className="min-w-0 flex-1">
                <span className="line-clamp-2 font-medium">{r.name}</span>
                {sub && <span className="block truncate text-sm text-mut">{sub}</span>}
                {undated && r.rating ? <span className="mt-1 block"><Stars rating={r.rating} /></span> : null}
              </span>
              {r.private && <Lock size={16} role="img" aria-label="Only you see this" className="shrink-0 text-mut" />}
              {r.rating && !undated ? <Stars rating={r.rating} /> : null}
            </Link>
            {undated && <YearChip logId={r.id} name={r.name} />}
          </li>
        );
      })}
    </ul>
  );
}
