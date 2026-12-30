// What a thing says of the short lists it is on: Paris–Roubaix is a "Monument" and in the "WorldTour". The words stand with
// those lists (`lists.said_as`, set in the back-end); one without them says nothing.

/** said_on_things(): each list with its word and how many are on it, the shortest first, and per thing the lists it is on. */
export type SaidRows = { lists: [id: number, said: string, members: number][]; things: Record<string, number[]> };
export const NOTHING_SAID: SaidRows = { lists: [], things: {} };

/** Lists that everything on this list is on as well: there it would say the same on every row. */
function onAll({ lists, things }: SaidRows, listId: number): Set<number> {
  const size = lists.find(([id]) => id === listId)?.[2];
  if (!size) return new Set();
  const n = new Map<number, number>();
  for (const on of Object.values(things)) if (on.includes(listId)) for (const id of on) n.set(id, (n.get(id) ?? 0) + 1);
  return new Set([...n].flatMap(([id, k]) => (k >= size ? [id] : [])));
}

/**
 * The words for things on one list (or on their own page, without one): "Monument", "WorldTour". Never that list itself, never
 * what the name says already (Ironman Copenhagen), and "WorldTour" once when it is in the "Women’s WorldTour" too, also where "WorldTour" itself is left out.
 */
export function sayer(all: SaidRows, listId: string | null = null): (id: string, name: string) => string[] {
  const not = listId ? onAll(all, Number(listId)).add(Number(listId)) : new Set<number>();
  return (id, name) => {
    const on = all.things[id];
    if (!on) return [];
    const every = all.lists.filter(([list]) => on.includes(list)), words = [...new Set(every.flatMap(([list, said]) => (not.has(list) ? [] : [said])))];
    const low = name.toLowerCase();
    return words.filter((w) => !low.includes(w.toLowerCase()) && !every.some(([, x]) => x !== w && w.includes(x)));
  };
}
