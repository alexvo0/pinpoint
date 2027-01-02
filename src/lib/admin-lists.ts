import type { AdminListRow } from "@/lib/admin-types";

/** Filtering all lists of the back-end (Alex, 31 Dec 2026). All rows are on the page, so a choice shows at once and each answer says how many it leaves. */
type Row = AdminListRow & { /** Places on it without a spot. */ no_place?: number };

/** Where a list stands in Explore: one of four, whatever the switches behind it. */
export type Shown = "theme" | "always" | "inside" | "badge";
export const SHOWN: Record<Shown, string> = { theme: "With its theme", always: "Always shown", inside: "Only on its bigger list", badge: "Only a badge" };
export const shownIn = (l: Pick<AdminListRow, "quiet" | "famous" | "part_of_id">): Shown => (l.quiet ? "badge" : !l.part_of_id ? "theme" : l.famous ? "always" : "inside");

const KIND: Record<string, [string, (l: Row) => boolean]> = {
  catalogue: ["Catalogue", (l) => l.yours_first], part: ["Part of a bigger list", (l) => !!l.part_of_id], alone: ["Stands by itself", (l) => !l.yours_first && !l.part_of_id && !l.people],
  city: ["About one city", (l) => !!l.city], yearly: ["New ones every year", (l) => l.yearly], facts: ["Only facts, no mark", (l) => !l.picked && !l.yours_first && !l.people],
  missing: ["People can add to it", (l) => l.takes_missing], people: ["Made by people", (l) => l.people],
};
const STATE: Record<string, [string, (l: Row) => boolean]> = {
  live: ["Live", (l) => l.live], offline: ["Draft", (l) => !l.live && !l.people], waiting: ["Waiting for you", (l) => l.review === "waiting"], unchecked: ["Live, not checked", (l) => l.live && l.review === "unchecked"],
  no_place: ["Has places without a spot", (l) => !!l.no_place], open: ["No bigger list decided", (l) => !l.people && !l.yours_first && !l.part_of_id && !l.bigger],
};

export const FILTERS = ["theme", "category", "shown", "kind", "state"] as const;
export type Filter = (typeof FILTERS)[number];
export type Picked = Partial<Record<Filter, string>>;
export const LABEL: Record<Filter, string> = { theme: "Theme", category: "Category", shown: "In Explore", kind: "Kind of list", state: "State" };

const fits = (l: Row, f: Filter, v: string): boolean =>
  f === "theme" ? (v === "none" ? !l.themes.length : l.themes.includes(v)) : f === "category" ? l.under === v
    : f === "shown" ? (v === "popular" ? l.popular : shownIn(l) === v) : (f === "kind" ? KIND : STATE)[v]?.[1](l) ?? true;

const plain = (s: string) => s.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
/** Every word typed is in the text, in any order and without minding accents. */
export const hasWords = (text: string, typed: string) => { const t = plain(text); return plain(typed).split(/\s+/).every((w) => t.includes(w)); };
/** Every word typed has to be in the name, or in what it says about the list. */
const said = (l: Row, words: string[]) => { const t = plain([l.name, l.by, l.city, l.part_of].filter(Boolean).join(" ")); return words.every((w) => t.includes(w)); };

export const SORTS = { az: "A to Z", most: "Most things", followed: "Most followed", newest: "Newest first" } as const;
export type Sort = keyof typeof SORTS;

export function filterLists<R extends Row>(rows: R[], picked: Picked, q: string, sort: Sort): R[] {
  const words = plain(q).split(/\s+/).filter(Boolean);
  const left = rows.filter((l) => said(l, words) && FILTERS.every((f) => !picked[f] || fits(l, f, picked[f])));
  const by: Record<Sort, (a: R, b: R) => number> = { az: () => 0, most: (a, b) => b.things - a.things, followed: (a, b) => b.followers - a.followers, newest: (a, b) => b.made.localeCompare(a.made) };
  // What waits for an answer stays on top while they are in order of name.
  const first = (l: R) => (l.review === "waiting" ? 0 : !l.live ? 1 : 2);
  return left.toSorted((a, b) => (sort === "az" ? first(a) - first(b) : by[sort](a, b)) || a.name.localeCompare(b.name));
}

/** The answers of one filter, with how many each leaves beside the other filters. What leaves none is left out, except the one chosen. */
export function answersOf(rows: Row[], f: Filter, picked: Picked, q: string, names: { themes: { key: string; name: string }[]; category: (key: string) => string }): { key: string; name: string; n: number }[] {
  const rest = filterLists(rows, { ...picked, [f]: undefined }, q, "az");
  const all: [string, string][] = f === "theme" ? [...names.themes.map((t): [string, string] => [t.key, t.name]), ["none", "In no theme"]]
    : f === "category" ? [...new Set(rows.flatMap((l) => l.under ?? []))].map((k): [string, string] => [k, names.category(k)]).sort((a, b) => a[1].localeCompare(b[1]))
    : f === "shown" ? [...Object.entries(SHOWN), ["popular", "On Popular"]] : Object.entries(f === "kind" ? KIND : STATE).map(([k, [name]]): [string, string] => [k, name]);
  return all.map(([key, name]) => ({ key, name, n: rest.filter((l) => fits(l, f, key)).length })).filter((a) => a.n > 0 || a.key === picked[f]);
}

/** What each setting of a list is called, in the bar with what isn't saved yet and in History. */
export const SETTING: Record<string, string> = {
  name: "Name", description: "Line about it", words: "Also found by", default_order: "Order", tick_word: "What a tick means", category: "What is on it", under: "Category", yours_first: "Catalogue", picked: "Only facts",
  maker_org_id: "By", based_on_org_id: "Follows a list of", based_on_note: "Which list", based_on_url: "Link", follow_mode: "What people can follow", follow_parts: "Parts", show_total: "Total", shown: "In Explore", famous: "In Explore", quiet: "In Explore",
  yearly: "New ones every year", left_rule: "What leaves it", left_as: "What it says then", renews: "Changes in", said_as: "What is on it says", short_name: "Short name", place: "Part of", part_of_id: "Part of", bigger: "Part of", themes: "Themes",
};
/** "description, famous, quiet" as History keeps it: "Line about it, In Explore". */
export const settingNames = (detail: string) => [...new Set(detail.split(", ").map((k) => SETTING[k] ?? k))].join(", ");
