import { readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import type { CityInput } from "../mcdonalds-cities.mts";
import type { WaitingFile, WaitingThing } from "./types.mts";

/**
 * All branches of one chain, like McDonald's (Alex, 31 Dec 2026): Hard Rock Cafe, Buc-ee's, In-N-Out Burger and Starbucks. They are of the
 * kind that McDonald's has ("Chain restaurant") and `brand` says which chain. The name in the address of a list has to be the one in
 * CHAINS (src/lib/missing-words.ts), which knows the words of its buttons.
 *   node scripts/import/waiting/branches.mts
 * Of Starbucks only the launch countries wait here. Once that is live, `npm run shelves -- add starbucks` puts the other 38,000 straight
 * into files (scripts/shelves/README.md). The rows come from All the Places (alltheplaces.xyz), a new run every week.
 */
const here = import.meta.dirname, dir = path.join(here, "branches"), names = new Intl.DisplayNames("en", { type: "region" });
const table = async (name: string) => (await readFile(path.join(dir, `${name}.tsv`), "utf8")).split("\n").filter((l) => l && !l.startsWith("#")).map((l) => l.split("\t"));
const cities: CityInput[] = (await table("cities")).map(([qid, name, country, lat, lng, also]) => ({ qid, name, country, lat: Number(lat), lng: Number(lng), aliases: also ? also.split("|") : [] }));

type Chain = Pick<WaitingFile, "key" | "name" | "description" | "yoursFirst" | "words" | "icon" | "hue"> & { file: string; site: string; changes: string };
const CHAINS: Chain[] = [
  { file: "hard-rock-cafe", key: "hard_rock_cafe", name: "Hard Rock Cafe", description: "Every Hard Rock Cafe in the world, also those that closed since 2020. Hotels and casinos are not on it.", site: "https://cafe.hardrock.com/", words: "hard rock, hard rock café, hardrock, guitars, burgers", icon: "Guitar", hue: "music", changes: "A few open and close each year. Looked at again every January." },
  { file: "buc-ees", key: "buc_ees", name: "Buc-ee's", description: "Every Buc-ee's, the giant petrol stations with the beaver.", site: "https://buc-ees.com/locations/", words: "bucees, buccees, bucee, beaver, gas station, petrol station, travel center, road trip", icon: "Car", hue: "motor", changes: "A few new ones each year. Looked at again every January." },
  { file: "in-n-out-burger", key: "in_n_out", name: "In-N-Out Burger", description: "Every In-N-Out Burger in the United States.", site: "https://locations.in-n-out.com/", words: "in n out, innout, in-n-out, burger, burgers, fast food", icon: "Hamburger", yoursFirst: true, changes: "About twenty new ones each year. Looked at again every January." },
  { file: "starbucks", key: "starbucks", name: "Starbucks", description: "Starbucks all over the world.", site: "https://www.starbucks.com/store-locator", words: "starbucks, coffee, café, cafes, coffee shop, sbux", icon: "Coffee", hue: "food", yoursFirst: true, changes: "Hundreds open and close each year. Looked at again every January." },
];

for (const chain of CHAINS) {
  const things = (await table(chain.file)).map(([key, name, town, city, country, lat, lng, address, known, closed]): WaitingThing => ({
    source: "alltheplaces", key: chain.file === "starbucks" ? key : `${chain.file}:${key}`, qid: null, name, place: `${town ? `${town}, ` : ""}${names.of(country)}`, lat: Number(lat), lng: Number(lng), countries: [country], city: city || null, aliases: [], score: 0,
    attributes: { brand: chain.name, ...(town && { city: town }), ...(address && { address }), ...(known && { known }), ...(closed && { closed }) }, tags: closed ? ["closed"] : [],
  }));
  const used = new Set(things.map((t) => t.city)), { file, site, changes, ...rest } = chain;
  if (!things.every((t) => t.name.startsWith(chain.name))) throw new Error(`${chain.name}: a branch without its chain`);
  const waiting: WaitingFile = {
    ...rest, source: "All the Places", credit: { attribution: "All the Places", licence: "CC0 1.0", sourceUrl: "https://www.alltheplaces.xyz/" }, builtAt: new Date().toISOString(), order: "az", category: { key: "mcdonalds" }, under: "restaurant", takesMissing: true,
    check: { part_of: null, bigger: "none", famous: false, picked_by: null, picked_url: null, changes: `${changes} ${site}`, missing: true },
    questions: things.some((t) => t.tags?.length) ? [{ key: "closed", kind: "tag", label: "Places that closed", on: "Keep, marked closed", off: "Leave off", start: "on", things: "ones that closed", such: "Hard Rock Cafe Paris" }] : [],
    groups: [], cities: cities.filter((c) => used.has(c.qid)), things,
  };
  await writeFile(path.join(here, `${file}.json`), JSON.stringify(waiting));
  console.log(`${chain.name}: ${things.length}, ${things.filter((t) => t.city).length} in a city of ours, ${things.filter((t) => t.attributes.closed).length} closed`);
}
