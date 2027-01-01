import { readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { CURATED, WIKIDATA, WIKIDATA_CREDIT } from "../types.mts";
import type { WaitingFile, WaitingThing } from "./types.mts";

/**
 * The catalogue Food chains (Alex, 31 Dec 2026: "maybe list of all different US fast food brands? Same for some other countries"),
 * and the list of the 50 biggest in the US, a part of it. What people tick is the chain, once, not a branch: a list of branches
 * is McDonald's. So a chain has no country of its own that would count: where it comes from is a fact, in words.
 *   node scripts/import/waiting/food-chains.mts
 * Once a year: a new QSR 50 in the last column of food-chains.tsv, and what is gone in the column closed.
 */
const here = import.meta.dirname;
const names = new Intl.DisplayNames("en", { type: "region" });
export const countryOf = (iso: string) => ({ HK: "Hong Kong", MO: "Macau", CZ: "Czechia", TR: "Turkey" })[iso] ?? names.of(iso)!;
const LAUNCH = ["GB", "BE", "ZA", "NL", "FR", "DE", "ES", "IT"];
const SERVES = new Set(["Burgers", "Chicken", "Pizza", "Sandwiches", "Tacos and burritos", "Kebab", "Hot dogs and fries", "Asian", "Pasta", "Fish", "Steak and grill", "Salads and juice", "Diners", "Pubs", "Coffee", "Bubble tea", "Bakery", "Ice cream"]);

const rows = (await readFile(path.join(here, "food-chains.tsv"), "utf8")).split("\n").filter((l) => l && !l.startsWith("#")).map((l) => l.split("\t"));
const things = rows.map(([source, key, name, others, from, serves, closed, pages, size]) => {
  const what = serves.split(", ").filter(Boolean), wrong = what.find((w) => !SERVES.has(w));
  if (source !== CURATED && source !== WIKIDATA) throw new Error(`${name}: unknown source ${source}`);
  if (wrong) throw new Error(`${name}: unknown answer ${wrong}`);
  const thing: WaitingThing = {
    source, key, qid: source === WIKIDATA ? key : null, name, place: countryOf(from), lat: null, lng: null, countries: [], city: null, aliases: others.split("|").filter(Boolean), score: Number(pages),
    attributes: { from: countryOf(from), ...(what.length && { serves: what }), ...(closed && { closed }) }, tags: closed ? ["closed"] : [],
    ...(source === CURATED && { group: "local" }),
  };
  return { thing, from, size: Number(size) };
});

const kind: WaitingFile["category"] = {
  key: "food_chain", name: "Food chain", plural: "food chains", shown_under: "restaurant", words: "fast food, food chains, restaurant chains, chain restaurants, junk food, takeaway", primitive: "product", icon: "Hamburger", hue: "burger",
  logged: "Tried", wishlisted: "Want to try", counted: "tried", repeatable: true, themes: ["food"],
  details: [{ key: "rating", place: "first" }, { key: "date", place: "first" }, ...["photos", "companions", "note", "visibility"].map((key) => ({ key, place: "button" as const }))],
};
const builtAt = new Date().toISOString();
const catalogue: WaitingFile = {
  key: "food_chains", name: "Food chains", description: "Chains from all over the world, from burgers to bubble tea. Tick a chain once, wherever you tried it.", source: "Wikidata and the name suggestion index of OpenStreetMap",
  credit: { attribution: "Wikidata, name-suggestion-index and Overture Maps Foundation", licence: null, sourceUrl: "https://www.wikidata.org/" }, builtAt, score: "Wikipedia pages", order: "az", category: kind, yoursFirst: true, takesMissing: true,
  words: "fast food, food chains, restaurant chains, burgers, pizza, coffee, bubble tea",
  questions: [{ key: "closed", kind: "tag", label: "Chains that are gone", on: "Keep, marked closed", off: "Leave off", start: "on", things: "ones that are gone", such: "Little Chef" }],
  groups: [{ key: "local", label: "Smaller ones in the launch countries, not on Wikidata", on: "Keep all", start: "on" }], cities: [], things: things.map((t) => t.thing),
};
const biggest = things.filter((t) => t.size).sort((a, b) => a.size - b.size);
if (biggest.length !== 50 || biggest.some((t, i) => t.size !== i + 1 || t.from !== "US")) throw new Error("The QSR 50 isn't fifty American chains in order");
const top: WaitingFile = {
  key: "us_fast_food_50", name: "50 biggest US fast food chains", description: "The 50 fast food chains that sell the most in the United States.", source: "QSR 50, 2026", credit: WIKIDATA_CREDIT, builtAt, order: "rank", category: kind,
  partOf: "food-chains", words: "fast food, american fast food, us fast food, qsr 50",
  check: { part_of: "food-chains", bigger: null, famous: false, picked_by: "QSR magazine", picked_url: "https://www.qsrmagazine.com/story/qsr-50-2026-top-50-fast-food-chains-ranked-by-sales/", changes: "Every August, with the new QSR 50", missing: false, short_name: "Biggest in the US" },
  questions: [], groups: [], cities: [], things: biggest.map(({ thing, size }) => ({ ...thing, rank: size, score: 51 - size, tags: [] })),
};
for (const [file, to] of [[catalogue, "food-chains"], [top, "us-fast-food-50"]] as const) await writeFile(path.join(here, `${to}.json`), JSON.stringify(file));
console.log(`${things.length} chains, ${LAUNCH.map((c) => `${c} ${things.filter((t) => t.from === c).length}`).join(", ")}, US ${things.filter((t) => t.from === "US").length}`);
