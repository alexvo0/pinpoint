// What goes where when somebody merges a list they made into another one (Alex, 29 Dec 2026). Only works things out; the
// screens are components/make/merge-sheet.tsx, the database does it in my_merge_list().
import { goesTo, groupOf, recognise, sortOut, type Option, type OurList } from "./import-goes.ts";
import { plain } from "./list-words.ts";
import type { NameMatch } from "./own-lists.ts";
import type { NameRow } from "./name-files.ts";

/** One thing on the old list, as my_merge_look() gives it. mine: they typed it themselves. on: when they did it. */
export type MergeThing = { id: string; name: string; type: string; mine?: boolean; done?: boolean; on?: string; precision?: string; rating?: number };
export type MergeLook = { id: string; name: string; slug: string; icon: string | null; hue: string | null; type: string | null; numbered: boolean; open: boolean; friends: boolean; others: number; notes: number; photos: number; things: MergeThing[] };
/** n of the `of` things fit it. */
export type MergeOffer = { id: string; name: string; type: string; n: number; of: number };
export type Sorted = ReturnType<typeof sortOut>;
/** One of ours, with others of ours for what doesn't belong there, or one they made. */
export type MergeTo = { kind: "ours"; list: OurList; also: OurList[] } | { kind: "own"; list: { id: string; name: string; slug: string; icon: string | null; hue: string | null; things: number; open: boolean } };
export type MergeItem = { mine: string; id?: string; row?: NameRow };
export type MergeInto = { list: OurList; items: MergeItem[]; /** Not on it, and nobody there knows them yet. */ fresh: number };

/** What they typed, and what we have, as names that are looked up. */
export const rowsOf = (things: MergeThing[], found: NameMatch[]): NameMatch[] => {
  const of = new Map(found.map((m) => [m.name, m]));
  return things.map((t) => (t.mine ? of.get(t.name) ?? { name: t.name, exact: null, like: null } : { name: t.name, exact: [{ id: t.id, name: t.name, type: t.type, country: null }], like: null }));
};
/** The kinds this list is mostly of. Somebody who asks for it gets an answer for "Best musicals" too. */
export function kindsOf(name: string, rows: NameMatch[], ours: [string, string[]][] = []): string[] | null {
  const said = recognise({ names: [name], heads: [], ranked: false }, rows, ours);
  if (said) return said;
  const n = new Map<string[], number>();
  for (const r of rows) for (const g of new Set((r.exact ?? []).filter((x) => !x.mine && x.type !== "other").map((x) => groupOf(x.type)))) n.set(g, (n.get(g) ?? 0) + 1);
  return [...n].sort((a, b) => b[1] - a[1])[0]?.[0] ?? null;
}
/** Which of our lists fits best, out of those with things of it. n of each list is how many are on it. */
export function mergesTo(lists: OurList[], types: string[], of: number): { list: OurList; also: OurList[] } | null {
  const best = goesTo(lists, types, of);
  if (best) return best;
  const [most] = lists.filter((l) => !l.city && types.includes(l.type) && l.n > 0).sort((a, b) => b.n - a.n || Number(b.all ?? false) - Number(a.all ?? false));
  return most ? { list: most, also: [] } : null;
}

/** Every thing to a list of its own kind, and what fits nowhere stays. on: the things of theirs that are on each list. */
export function share(look: Pick<MergeLook, "name" | "things">, sorted: Sorted, on: Record<string, string[]>, { list, also }: { list: OurList; also: OurList[] }, all: OurList[], said: Record<string, Option | null>, ours: [string, string[]][] = []): { into: MergeInto[]; stay: MergeThing[] } {
  const has = new Map(Object.entries(on).map(([k, ids]) => [k, new Set(ids)])), title = ` ${plain(look.name)} `;
  // "Musicals I've seen" says what is on it, "Theatre nights" doesn't: that can be anything.
  const says = [list.name, ...(ours.find(([k]) => k === list.type)?.[1] ?? [])].some((w) => w && title.includes(` ${plain(w)} `));
  // Theirs first, then those beside it, then a catalogue of another kind.
  const order = [list, ...also, ...all.filter((l) => l.all && !l.city)].filter((l, i, a) => a.findIndex((x) => x.id === l.id) === i);
  const into = new Map(order.map((l) => [l.id, { list: l, items: [] as MergeItem[], fresh: 0 }])), stay: MergeThing[] = [];
  const takes = (type: string) => order.find((l) => l.takes && l.type === type) ?? order.find((l) => l.takes && groupOf(l.type).includes(type));
  for (const t of look.things) {
    const o = t.mine ? sorted.sure.get(t.name) ?? said[t.name] ?? null : null, id = t.mine ? o && !o.row ? o.id : null : t.id;
    if (id) {
      const to = order.find((l) => has.get(l.id)?.has(id));
      if (to) into.get(to.id)!.items.push({ mine: t.id, ...(t.mine && { id }) }); else stay.push(t);
      continue;
    }
    // A film or artist of our name files goes to the list of its kind. What nobody knows only goes where it says it belongs:
    // "Dinner at Mum's" on a list of anything isn't a musical, on "Musicals I've seen" it is taken for one.
    const to = o?.row ? takes(o.type) : t.type !== "other" ? takes(t.type) : says && list.takes ? list : undefined;
    if (!to) { stay.push(t); continue; }
    const x = into.get(to.id)!;
    x.items.push({ mine: t.id, ...(o?.row && { row: o.row }) });
    if (!o?.row) x.fresh++;
  }
  return { into: [...into.values()].filter((x) => x.items.length), stay };
}
