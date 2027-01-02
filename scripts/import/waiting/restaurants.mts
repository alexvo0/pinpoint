import { readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { CURATED, WIKIDATA } from "../types.mts";
import type { WaitingFile, WaitingThing } from "./types.mts";

/**
 * The catalogue Restaurants, with the stars of the Michelin Guide as its filter, its part "Michelin star restaurants" (Alex, 2 Jan 2027:
 * "standard list for Michelin restaurants (all stars, with filter)"), and the list "Eat Out stars" for South Africa,
 * where that guide doesn't come (Alex, 31 Dec 2026). From restaurants-candidates.tsv, which says where everything comes from.
 *   node scripts/import/waiting/restaurants.mts
 * Once a year per country, after its presentation: the new answers in the tsv, "x" for one that lost its star, and the same keys.
 */
const here = import.meta.dirname;
const STARS: Record<string, string> = { 3: "3 stars", 2: "2 stars", 1: "1 star", B: "Bib Gourmand", x: "Had a star" };
const countryName = new Intl.DisplayNames("en", { type: "region" });
const place = (town: string, country: string) => [town, { HK: "Hong Kong", MO: "Macau" }[country] ?? countryName.of(country)].filter((p, i, all) => p && all.indexOf(p) === i).join(", ");

const rows = (await readFile(path.join(here, "restaurants-candidates.tsv"), "utf8")).split("\n").filter((l) => l && !l.startsWith("#")).map((l) => l.split("\t"));
const things = rows.map(([ref, qid, name, town, country, lat, lng, about, stars, address, website, city]) => {
  const [source, key] = [ref.slice(0, ref.indexOf(" ")), ref.slice(ref.indexOf(" ") + 1)];
  if (source !== CURATED && source !== WIKIDATA) throw new Error(`${name}: unknown source ${source}`);
  if (stars && !STARS[stars] && !/^e[123]$/.test(stars)) throw new Error(`${name}: unknown stars ${stars}`);
  const thing: WaitingThing = {
    source, key, qid: qid || null, name, place: place(town, country), lat: Number(lat), lng: Number(lng), countries: [country], city: city || null, aliases: [],
    attributes: { ...(town && { city: town }), ...(address && { address }), ...(website && { website }), ...(qid && { wikidata: qid }), ...(STARS[stars] && { michelin: STARS[stars] }), ...(about && { approximate_position: true }) },
    score: Number(stars) || 0,
  };
  return { thing, eatOut: /^e/.test(stars) ? Number(stars[1]) : 0 };
});

const credit = { attribution: "Overture Maps Foundation and Wikidata", licence: null, sourceUrl: "https://docs.overturemaps.org/attribution/" };
const base = { credit, builtAt: new Date().toISOString(), category: { key: "restaurant" }, questions: [], groups: [], cities: [] };
const catalogue: WaitingFile = {
  ...base, key: "restaurants_catalogue", name: "Restaurants", description: "Restaurants with stars or a Bib Gourmand of the Michelin Guide, and others that stand on our lists.",
  source: "MICHELIN Guide, as printed in newspapers and trade papers", order: "near", yoursFirst: true, takesMissing: true, score: "Michelin stars",
  words: "michelin, michelin guide, star restaurants, bib gourmand, fine dining", things: things.filter((t) => !t.eatOut).map((t) => t.thing),
};
const eatOut: WaitingFile = {
  ...base, key: "eat_out_stars", name: "Eat Out stars", description: "One to three stars from Eat Out, not Michelin.",
  source: "Eat Out Woolworths Restaurant Awards 2026", order: "az", score: "Eat Out stars", partOf: "restaurants", famous: false, words: "eat out awards, south africa, fine dining",
  check: { part_of: "restaurants", bigger: null, famous: false, picked_by: "Eat Out", picked_url: "https://winemag.co.za/food/news/eat-out-woolworths-restaurant-awards-2026/", changes: "Every March, after the awards", missing: false },
  things: things.filter((t) => t.eatOut).map((t) => ({ ...t.thing, score: t.eatOut })),
};
// Only who has a star now: who loses it goes off this list and stays on Restaurants as "Had a star".
const starred: WaitingFile = {
  ...base, key: "michelin_star_restaurants", name: "Michelin star restaurants", description: "Restaurants with one, two or three stars in the Michelin Guide.",
  source: "MICHELIN Guide, as printed in newspapers and trade papers", order: "near", score: "Michelin stars", partOf: "restaurants", famous: true,
  words: "michelin, michelin guide, michelin star, michelin stars, starred restaurants, one star, two stars, three stars, fine dining",
  check: { part_of: "restaurants", bigger: null, famous: true, picked_by: "MICHELIN Guide", picked_url: "https://guide.michelin.com/", changes: "Every year, after the presentation in each country", missing: false, short_name: "Michelin stars" },
  things: things.filter((t) => /^[123] stars?$/.test(String(t.thing.attributes.michelin))).map((t) => t.thing),
};
for (const [file, to] of [[catalogue, "restaurants"], [starred, "michelin-stars"], [eatOut, "eat-out-stars"]] as const) {
  await writeFile(path.join(here, `${to}.json`), JSON.stringify(file));
  console.log(`${file.name}: ${file.things.length}, ${file.things.filter((t) => t.attributes.approximate_position).length} only at their town, ${file.things.filter((t) => t.city).length} in a city`);
}
