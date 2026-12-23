/** A list something counts for, as thing_list_reach() gives it. reach: 0 it is on it itself, 1 something it is part of, 2 its city, 3 its country, 4 its continent. */
export type Reach = { list_id: number; reach: number; total: number; offered: boolean };

const nearFirst = (a: Reach, b: Reach) => a.reach - b.reach || a.total - b.total || a.list_id - b.list_id;

/**
 * What stands under "Counts for" on the page of a thing, near to far: a short list it is on before a long one, those before
 * its city and country. A continent only stands on the page of a country; on a bar it says nothing, though it counts.
 * `mine`: the lists you follow. `others`: the few largest you don't. `ask`: the one to offer right after logging, when no
 * list you follow has this thing on it.
 */
export function countsFor(all: Reach[], followed: Set<string>, category: string | null, signedIn: boolean): { mine: Reach[]; others: Reach[]; ask: Reach | null } {
  const near = all.filter((r) => r.reach < 4 || category === "country" || category === "territory").sort(nearFirst);
  const mine = near.filter((r) => signedIn && followed.has(String(r.list_id)));
  const open = near.filter((r) => r.offered && !mine.includes(r)).sort((a, b) => b.total - a.total);
  const close = open.filter((r) => r.reach < 2);
  // Signed out, a city or a country is better than an empty page.
  const others = (close.length || signedIn ? close : open).slice(0, signedIn ? 3 : 5).sort(nearFirst);
  const on = open.filter((r) => r.reach === 0);
  // A very long list first asks which part, so a shorter one goes before it.
  const ask = !signedIn || mine.some((r) => r.reach === 0) ? null : on.find((r) => r.total <= 4000) ?? on[0] ?? null;
  return { mine, others, ask };
}
