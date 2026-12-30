/** So many lists of a theme stand there before "Show all". */
export const FIRST_LISTS = 6;
/**
 * What somebody sees of a theme in the first minutes (Alex, 30 Dec 2026): the best of each category, so never three about
 * cycling; when there are fewer categories than rows, the next best. `rows` come in their order, those with a place in the
 * back-end first; a list without one never takes a row from those.
 */
export function firstLists<T extends { category: string | null; placed: boolean }>(rows: T[], n = FIRST_LISTS): T[] {
  const seen = new Set<string | null>(), one = (l: T) => !seen.has(l.category) && !!seen.add(l.category);
  const placed = rows.filter((l) => l.placed), best = placed.filter(one), next = rows.filter((l) => !l.placed && one(l));
  return [...new Set([...best, ...placed, ...next, ...rows])].slice(0, n);
}
/** The order to keep after one list moved: up to the last one with a place, so what was never looked at stays without one. */
export function placedAfter<T extends { id: string; placed: boolean }>(rows: T[], from: number, to: number): string[] {
  const next = [...rows];
  next.splice(to, 0, ...next.splice(from, 1).map((l) => ({ ...l, placed: true })));
  return next.slice(0, next.findLastIndex((l) => l.placed) + 1).map((l) => l.id);
}
