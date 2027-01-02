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
type Chain = { /** The name in the address of its list, which stays. */ list: string; name: string; /** What the button there adds. */ one: string; words: RegExp; /** Also half typed: "mcd", "mc donal". Every row has it, so it finds nothing and only costs time. */ half: RegExp; /** People call a branch by the whole name: "Hard Rock Cafe Amsterdam". */ whole?: true };
const CHAINS: Chain[] = [
  { list: "mcdonalds", name: "McDonald's", one: "a McDonald\u2019s", words: /\bmc ?donald.?s?\b|\bmacdonald.?s?\b|\bmacca.?s\b/giu, half: /\bmc(?: ?d(?:o(?:n(?:a(?:l(?:d.?s?)?)?)?)?)?)?(?![\p{L}\p{N}])/giu },
  { list: "starbucks", name: "Starbucks", one: "a Starbucks", words: /\bstar ?bucks?\b/giu, half: /\bstarb(?:u(?:ck?)?)?(?![\p{L}\p{N}])/giu },
  { list: "hard-rock-cafe", name: "Hard Rock Cafe", one: "a Hard Rock Cafe", words: /\bhard ?rock(?: ?caf[e\u00e9])?(?![\p{L}\p{N}])/giu, half: /^hard(?: r(?:oc?)?)?$/giu, whole: true },
  { list: "in-n-out-burger", name: "In-N-Out Burger", one: "an In-N-Out", words: /\bin.?n.?out(?: burgers?)?\b/giu, half: /^in.?n(?:.ou?)?$/giu },
  { list: "buc-ees", name: "Buc-ee's", one: "a Buc-ee\u2019s", words: /\bbuc.?ee.?s?\b/giu, half: /^buc(?:.?e)?$/giu, whole: true },
];
const BRANCH = "mcdonalds";
/** A branch of a chain, whichever: they are all of one kind. */
export const isBranch = (type: string | null | undefined) => type === BRANCH;
/** The chain that a list is about. */
export const chainOf = (type: string | null, /** The name in its address. */ list: string | null | undefined): Chain | null => (isBranch(type) && CHAINS.find((c) => c.list === list)) || null;
/** The chain that a branch is of, by its name. */
export const chainIn = (type: string, name: string): Chain | null => (isBranch(type) && CHAINS.find((c) => name.startsWith(c.name))) || null;
/** Things that lie in the open or are held somewhere: no street is asked. */
export const noStreet = (type: string | null, /** "volcano", as the button says. */ one = "") => ["ski_resort", "climb", "walk", "mountain", "rail_journey", "festival", "event"].includes(type ?? "") || ["volcano", "waterfall", "lighthouse"].includes(one);
/** What to look for on a list out of what somebody typed: "mcdonalds amsterdam" is "amsterdam" there. */
export function wordsFor(chain: Chain | null, q: string): string {
  return (chain ? q.replace(chain.words, " ").trim().replace(chain.half, " ") : q).replace(/\s+/g, " ").trim();
}

/** What to ask the map: "muntplein" on McDonald's is "McDonald's muntplein". */
export function askMap(chain: Chain | null, q: string): string {
  const words = (chain ? q.replace(chain.words, " ") : q).replace(/\s+/g, " ").trim();
  return chain ? `${chain.name} ${words}`.trim() : words;
}
/** What a branch is called: "McDonald's Amsterdam, Muntplein 9", as the import does. */
export const branchTitle = (chain: string, city: string | null | undefined, street: string) => `${chain} ${[city, street].filter(Boolean).join(", ")}`;

/** On its own list a branch (McDonald's) is known by its street; plus codes and missing streets keep the full name. */
export const branchName = (type: string, name: string, street?: string | null) => (isBranch(type) && !chainIn(type, name)?.whole && street && !street.includes("+") && /[a-z]/i.test(street) ? street : name);
/** Among other things the chain goes before it: "Starbucks, Damrak 8". */
export function branchOut(type: string, name: string, street?: string | null): string {
  const short = branchName(type, name, street), chain = short === name ? null : chainIn(type, name);
  return chain ? `${chain.name}, ${short}` : short;
}
/** In Explore, where a branch stands among everything else: "McDonald's Liverpool Street", with its town and street below it. Only for one whose own name we know. */
export function branchCalled(type: string, name: string, a: { known?: unknown; city?: unknown; address?: unknown } | null | undefined): { title: string; line: string | null } | null {
  const text = (v: unknown) => (typeof v === "string" ? v.trim() : ""), chain = chainIn(type, name);
  // Costa Rica writes the chain in front of it as well, with an accent of its own.
  const known = text(a?.known).replace(/^mc ?donald\P{L}{0,3}s?\s+/iu, "");
  return chain && !chain.whole && known ? { title: `${chain.name} ${known}`, line: [text(a?.city), text(a?.address)].filter((x) => x && x !== known).join(" \u00b7 ") || null } : null;
}
