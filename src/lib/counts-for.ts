/** A list something counts for, as thing_list_reach() gives it. reach: 0 it is on it itself, 1 something it is part of, 2 its city, 3 its country, 4 its continent. */
export type Reach = { list_id: number; reach: number; total: number; offered: boolean };

const nearFirst = (a: Reach, b: Reach) => a.reach - b.reach || a.total - b.total || a.list_id - b.list_id;

/**
 * The order on the page: first the lists the thing itself is on, then what it is part of, its city and its country. In the
 * same step the lists you follow stand above those you could follow, and a short one above a long one. `total` is the number
 * on screen, so a part you follow stands by its own size.
 */
export function inOrder<T extends { id: string; reach: number; follows: boolean; total: number }>(rows: T[]): T[] {
  return [...rows].sort((a, b) => a.reach - b.reach || Number(b.follows) - Number(a.follows) || a.total - b.total || Number(a.id) - Number(b.id));
}

/**
 * Which lists stand under "Counts for" on the page of a thing, in the order of inOrder(). A continent only stands on the page of a country; on a bar it says nothing, though it counts.
 * `mine`: the lists you follow. `others`: every list it is on itself, and of what it is part of the few largest. `asks`: those to offer right after logging, the shortest
 * first, when no list you follow has this thing on it.
 */
export function countsFor(all: Reach[], followed: Set<string>, category: string | null, signedIn: boolean): { mine: Reach[]; others: Reach[]; asks: Reach[] } {
  const near = all.filter((r) => r.reach < 4 || category === "country" || category === "territory").sort(nearFirst);
  const mine = near.filter((r) => signedIn && followed.has(String(r.list_id)));
  const open = near.filter((r) => r.offered && !mine.includes(r)).sort((a, b) => b.total - a.total);
  const close = open.filter((r) => r.reach < 2);
  // Signed out, a city or a country is better than an empty page.
  // Every list the thing itself is on shows: the shortest is often the one it is known for (Cycling monuments, for Paris–Roubaix).
  const itself = close.filter((r) => r.reach === 0), rest = (close.length || signedIn ? close : open).filter((r) => r.reach > 0);
  const others = [...itself, ...rest.slice(0, Math.max(0, (signedIn ? 3 : 5) - itself.length))].sort(nearFirst);
  // A few more than show: who shows them leaves out what is only a badge or was turned down.
  const asks = !signedIn || mine.some((r) => r.reach === 0) ? [] : open.filter((r) => r.reach === 0).sort(nearFirst).slice(0, 6);
  return { mine, others, asks };
}
