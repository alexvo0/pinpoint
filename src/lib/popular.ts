/** From so many followers on a list or a part goes by how many follow it. */
export const REAL_FOLLOWERS = 10;
/**
 * The order of Popular (Alex, 29 Dec 2026): what at least ten people follow, the most followed first; then the well-known
 * lists in the order set in the back-end; then one more per theme in turn, so no theme fills the first cards. `rows` come in
 * the order that decides between equals.
 */
export function popularOrder<T extends { followers: number; featured: number | null; theme: string | number | null }>(rows: T[]): T[] {
  const real = rows.filter((r) => r.followers >= REAL_FOLLOWERS).sort((a, b) => b.followers - a.followers);
  const less = rows.filter((r) => r.followers < REAL_FOLLOWERS);
  const picked = less.filter((r) => r.featured !== null).sort((a, b) => a.featured! - b.featured!);
  const seen = new Map<string | number | null, number>();
  const turn = less.filter((r) => r.featured === null).map((r) => { const n = seen.get(r.theme) ?? 0; seen.set(r.theme, n + 1); return { r, n }; });
  return [...real, ...picked, ...turn.sort((a, b) => a.n - b.n).map((x) => x.r)];
}
