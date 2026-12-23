import type { Hue, IconName, ListLook } from "@/lib/categories";

// What making a list needs on both sides: types, reading pasted names, and guessing the category.

export type Found = { id: string; name: string; type: string; country: string | null };
/** The list, or the part of it, somebody picks from for a list of their own. */
export type Source = { list: string; slug: string; name: string; part: { id: string; name: string } | null; /** A part by a fact, such as "setting:indoor". */ fact: string | null; /** A subset of it, so not a ranking. */ some: boolean };
export const FACT = /^[a-z_]{1,30}:[a-z0-9 _-]{1,30}$/;
/** "Karting tracks, Netherlands, Indoor" */
export const sourceName = (s: { name: string; part: string | null; fact: string | null }) => {
  const value = s.fact?.split(":")[1];
  return [s.name, s.part, value && value[0].toUpperCase() + value.slice(1)].filter(Boolean).join(", ");
};
/** A thing on it. done: they ticked it, and those come first. */
export type SourceThing = Found & { done: boolean; place: string | null };
export type NameMatch = { name: string; exact: Found[] | null; like: Found[] | null };
/** Where something is. country: ISO code. osm: its id on OpenStreetMap, such as N240109189. */
export type Place = { lat: number; lng: number; country?: string; city?: string; address?: string; osm?: string };
/** One thing to put on a list: one that exists, or a new name. `note` is the line below it. */
export type Pick = (Found | { id?: undefined; name: string; type?: string; place?: Place }) & { note?: string };
/** Tells picks apart: two new things with one name are two when they stand somewhere else. */
export const pickKey = (p: Pick) => p.id ?? `new ${p.name.toLowerCase()}${p.place ? ` ${p.place.lat} ${p.place.lng}` : ""}`;
export type OwnRow = { id: string; name: string; type: string; rank: number | null; note: string | null; /** You may take it off. */ off: boolean; /** Who put it there, when that was somebody else. */ by: string | null; mine: boolean; countries: string[] | null };
export type OwnList = {
  id: string; /** adder: somebody else's list that you may put things on. */ role: "maker" | "adder"; name: string; slug: string; description: string | null; default_order: string | null; category: string; themes: string[] | null; details: string[] | null;
  /** How many others must follow it before Pinpoint checks it by itself. */ check_at: number;
  icon: string | null; hue: string | null; /** Out of sight after a report: it cannot be public. */ taken_down: boolean;
  public: boolean; review: "none" | "waiting" | "approved" | "declined"; followers: number;
  ranked: boolean; things: number; found: number; rows: OwnRow[];
};
/** One list you made, for "Add to a list" on a thing. */
export type ListFor = { id: string; name: string; category: string | null; icon: string | null; hue: string | null; on: boolean };
/** A list of ours, or a part of one, that is nearly the same as what somebody is making. */
export type SameList = { slug: string; name: string; part: string | null; part_name: string | null; total: number };
export type ListStats = { name: string; slug: string; followers: number; counted: number; enough: boolean; rows: { id: string; name: string; n: number }[] };
export type ListSuggestion = { id: string; kind: "missing" | "not_here" | "text" | "category" | "other"; value: string; note: string | null };
/** Links to a list, and who came in through one. */
export type ListLinks = { look: string | null; add: string | null; people: { id: string; name: string; can_add: boolean }[] };
/** `asks`: the log details this category has already, by key, with their label. */
export type CategoryOption = { key: string; name: string; under: string | null; asks: { key: string; label: string }[]; /** Where its lists stand in Explore. */ themes: string[] };
export type OwnResult<T = undefined> = { ok: true; data: T } | { ok: false; error: string };

/** Log details a maker can add to a list. The database checks the same three. */
export const EXTRA_DETAILS = [{ key: "rating", label: "Rating" }, { key: "companions", label: "Who you were with" }, { key: "note", label: "Note" }] as const;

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

const LOOKS: [RegExp, IconName, Hue][] = [
  [/\b(beers?|bier|brewer(y|ies)|pubs?|kroeg(en)?|biergartens?)\b/, "BeerStein", "food"], [/\b(cocktails?|bars?)\b/, "Martini", "music"], [/\b(ice ?creams?|gelat(o|eria)s?|ijsjes|ijssalons?)\b/, "IceCream", "football"],
  [/\bpizz/, "Pizza", "burger"], [/\bburgers?\b/, "Hamburger", "burger"], [/\b(coffee|koffie|caf[eé]s?)\b/, "Coffee", "burger"], [/\b(wines?|wijn|winer)/, "Wine", "football"],
  [/\b(camp(ing|sites?)s?|tents?)\b/, "Tent", "nature"], [/\b(lighthouses?|vuurtoren)/, "Lighthouse", "motor"], [/\b(bridges?|brug(gen)?)\b/, "Bridge", "travel"], [/\b(castles?|kasteel|kastelen|forts?)\b/, "CastleTurret", "art"],
  [/\b(church(es)?|cathedrals?|kerk(en)?)\b/, "Church", "art"], [/\b(walks?|wandel|trails?)/, "Footprints", "nature"], [/\b(photo|foto)/, "Camera", "film"], [/\b(board ?games?|bordspel)/, "DiceFive", "lego"],
  [/\b(dogs?|hond(en)?)\b/, "Dog", "cycling"], [/\b(fish(es|ing)?|diving|vissen|duiken)\b/, "Fish", "travel"], [/\b(beach(es)?|strand(en)?|surf(ing)?|lakes?|meren)\b/, "Waves", "travel"], [/\b(hotels?|hostels?)\b/, "Bed", "book"],
  [/\b(books?|boeken)\b/, "BookOpen", "book"], [/\b(games?|spelletjes)\b/, "GameController", "film"], [/\b(dates?|romantic|love)\b/, "Heart", "football"], [/\b(favou?rites?|best|top)\b/, "Star", "cycling"],
];
/** A first icon and colour. Only a list without a category of its own needs one from its name. */
export function guessLook(name: string, category: string): ListLook {
  const hit = category === "other" ? LOOKS.find(([word]) => word.test(name.toLowerCase())) : undefined;
  return { icon: hit?.[1] ?? null, hue: hit?.[2] ?? null };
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
