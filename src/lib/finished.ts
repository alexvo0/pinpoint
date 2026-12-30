import type { Counted } from "@/lib/total";

/** A list somebody just finished, from `my_finish()`. `again`: it was finished before, and something new on it is done now. */
export type Finished = {
  id: string; name: string; slug: string; icon: string | null; hue: string | null; category: string | null; word: string | null;
  total: number; again: boolean; /** Up to which year, on a list with new ones every year. */ year: number | null;
  part: { name: string; fact: string | null; own: string | null } | null; partId: string | null;
  /** It can go on their profile, and isn't there yet. */ pin: boolean;
  /** The years of their logs. */ from: number | null; to: number | null;
};
/** The badge of a list that was finished before, from `my_list_badge()`. `again`: closed then, open now, and not done. */
export type KeptBadge = { holds: boolean; /** With how many things. */ had: number; year: number | null; from: number | null; to: number | null; again: string[] };
type Years = { year?: number | null; from?: number | null; to?: number | null };

/** "2016 to 2026", or "2026" when it was one year. */
export const yearsText = ({ from, to }: Years) => (from && to ? (from === to ? String(to) : `${from} to ${to}`) : null);

/** The line below the count on a finished list. */
export function finishedLine({ done, total }: Counted, badge: (Years & { again?: string[] }) | null): string {
  const b = badge ?? {}, left = total - done;
  if (left <= 0) return b.year ? `Finished up to ${b.year}` : !b.from || !b.to ? "Finished" : b.from === b.to ? `Finished in ${b.to}` : `Finished, ${b.from} to ${b.to}`;
  if (b.year) return `${left} new since ${b.year}`;
  const open = Math.min(b.again?.length ?? 0, left), fresh = left - open;
  return `Finished${b.to ? ` in ${b.to}` : ""}. ${open ? `${open} open again${fresh ? `, ${fresh} new` : ""}` : `${fresh} new since then`}`;
}

/** Above the few that are left. */
export function fewTitle({ done, total, holds }: Counted, badge: { year?: number | null; again?: string[] } | null): string {
  const left = total - done, open = Math.min(badge?.again?.length ?? 0, left);
  return holds && !badge?.year && open === left ? "Open again" : holds && !badge?.year && !open ? "New" : `${left} to go`;
}
