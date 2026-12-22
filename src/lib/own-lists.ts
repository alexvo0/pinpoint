// What making a list needs on both sides: types, reading pasted names, and guessing the category.

export type Found = { id: string; name: string; type: string; country: string | null };
export type NameMatch = { name: string; exact: Found[] | null; like: Found[] | null };
/** One thing to put on a list: one that exists, or a new name. */
export type Pick = Found | { id?: undefined; name: string };
export type OwnRow = { id: string; name: string; type: string; rank: number | null; mine: boolean; countries: string[] | null };
export type OwnList = {
  id: string; name: string; slug: string; description: string | null; default_order: string | null; category: string; themes: string[] | null; details: string[] | null;
  /** How many others must follow it before Pinpoint checks it by itself. */ check_at: number;
  public: boolean; review: "none" | "waiting" | "approved" | "declined"; followers: number;
  ranked: boolean; things: number; found: number; rows: OwnRow[];
};
/** `asks`: the log details this category has already, by key, with their label. */
export type CategoryOption = { key: string; name: string; under: string | null; asks: { key: string; label: string }[] };
export type OwnResult<T = undefined> = { ok: true; data: T } | { ok: false; error: string };

/** Log details a maker can add to a list. The database checks the same three. */
export const EXTRA_DETAILS = [{ key: "rating", label: "Stars" }, { key: "companions", label: "Who you were with" }, { key: "note", label: "Note" }] as const;

/** The most names one paste can hold. The database checks the same number. */
export const MAX_NAMES = 500;

/** Splits pasted text into names: one per line, without bullets or numbers in front. */
export const splitNames = (text: string, max = 2000) =>
  [...new Set(text.split(/\r?\n/).map((l) => l.replace(/^\s*(?:[-*•]|\d{1,4}[.)])\s+/, "").trim()).filter(Boolean))].slice(0, max);

/** The category most of these things share, when that is at least half of them. Otherwise "Something else". */
export function guessCategory(types: string[], options: CategoryOption[]): string {
  const under = new Map(options.map((o) => [o.key, o.under]));
  const top = (t: string) => under.get(t) ?? t;
  const count = (keys: string[]) => [...keys.reduce((m, k) => m.set(k, (m.get(k) ?? 0) + 1), new Map<string, number>())].sort((a, b) => b[1] - a[1])[0];
  const best = count(types.map(top));
  if (!best || best[1] * 2 < types.length) return "other";
  // McDonald's alone stays McDonald's; together with other restaurants it is Restaurants.
  const own = new Set(types.filter((t) => top(t) === best[0]));
  const only = own.size === 1 ? [...own][0] : best[0];
  return options.some((o) => o.key === only) ? only : options.some((o) => o.key === best[0]) ? best[0] : "other";
}

/** What a pasted name most likely is: the only thing with that name, or the one in the category the others are in. Null: ask. */
export function autoPick(m: NameMatch, leading: string | null): string | null {
  if (m.exact) {
    if (m.exact.length === 1) return m.exact[0].id;
    const same = m.exact.filter((x) => x.type === leading);
    return same.length === 1 ? same[0].id : null;
  }
  return m.like ? null : "new";
}
/** The category that leads among names with one clear match. */
export function leadingType(rows: NameMatch[]): string | null {
  const n = new Map<string, number>();
  for (const r of rows) if (r.exact?.length === 1) n.set(r.exact[0].type, (n.get(r.exact[0].type) ?? 0) + 1);
  return [...n].sort((a, b) => b[1] - a[1])[0]?.[0] ?? null;
}
