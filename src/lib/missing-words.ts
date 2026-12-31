import type { Place } from "@/lib/own-lists";

// Adding a place that is missing from a list of ours with everything of a kind (`lists.takes_missing`).

/** A place we found that is not on the list. `how` it was found, as `my_add_missing()` wants it. */
export type Missing = { key: string; name: string; line: string; /** Null for what is nowhere in particular: a bird. */ place: Place | null; how: "source" | "map"; /** We have it after all: only the tick is missing. */ have?: { id: string; name: string } | null };
export type How = Missing["how"] | "name" | "here" | "pin" | "address";
/** Added by its name alone, without a map: whatever is no place and no event, by the `primitive` of its kind: a bird, a car, a musical (Alex, 30 Dec 2026). */
export const byItsName = (primitive: string | null | undefined) => ["work", "product", "person"].includes(primitive ?? "");
/** Something of ours close to a spot. */
export type Close = { id: string; name: string; line: string | null; metres: number };

/** A list with the branches of one chain: its name goes before what somebody types, and a branch is called by its street. */
const CHAINS: Record<string, { name: string; words: RegExp }> = { mcdonalds: { name: "McDonald's", words: /\bmc ?donald.?s?\b|\bmacdonald.?s?\b|\bmacca.?s\b/giu } };
export const chainOf = (type: string | null) => (type && CHAINS[type]) || null;
/** Things that lie in the open or are held somewhere: no street is asked. */
export const noStreet = (type: string | null, /** "volcano", as the button says. */ one = "") => ["ski_resort", "climb", "walk", "mountain", "rail_journey", "festival", "event"].includes(type ?? "") || ["volcano", "waterfall", "lighthouse"].includes(one);
/** The name of the chain, also half typed: "mcd", "mc donal". Every row has it, so it finds nothing and only costs time. */
const HALF: Record<string, RegExp> = { mcdonalds: /\bmc(?: ?d(?:o(?:n(?:a(?:l(?:d.?s?)?)?)?)?)?)?(?![\p{L}\p{N}])/giu };
/** What to look for on a list out of what somebody typed: "mcdonalds amsterdam" is "amsterdam" there. */
export function wordsFor(type: string | null, q: string): string {
  const chain = chainOf(type);
  return (chain ? q.replace(chain.words, " ").replace(HALF[type!], " ") : q).replace(/\s+/g, " ").trim();
}

/** What to ask the map: "muntplein" on McDonald's is "McDonald's muntplein". */
export function askMap(type: string | null, q: string): string {
  const chain = chainOf(type), rest = chain ? q.replace(chain.words, " ") : q, words = rest.replace(/\s+/g, " ").trim();
  return chain ? `${chain.name} ${words}`.trim() : words;
}
/** What a branch is called: "McDonald's Amsterdam, Muntplein 9", as the import does. */
export const branchTitle = (chain: string, city: string | null | undefined, street: string) => `${chain} ${[city, street].filter(Boolean).join(", ")}`;

/** A branch (McDonald's) is known by its street; plus codes and missing streets keep the full name. */
export const branchName = (type: string, name: string, street?: string | null) => (chainOf(type) && street && !street.includes("+") && /[a-z]/i.test(street) ? street : name);
