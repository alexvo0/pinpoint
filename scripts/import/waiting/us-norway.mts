import { readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { WIKIDATA_CREDIT, type Credit } from "../types.mts";
import type { ContentCheck, WaitingFile, WaitingThing } from "./types.mts";

/**
 * Asked by Alex on 2 Jan 2027: Norway's Scenic Routes, and the national parks and national monuments of the United States.
 * Which things: us-norway-candidates.tsv, from Wikipedia's two tables and the road authority's own eighteen routes. A route's
 * spot is a well-known place on it. Things we have already keep their own source and key.
 *   node scripts/import/waiting/us-norway.mts
 */
const here = import.meta.dirname;
const rows = (await readFile(path.join(here, "us-norway-candidates.tsv"), "utf8")).split("\n").filter((l) => l && !l.startsWith("#")).map((l) => l.split("\t"));
const things = (list: string): WaitingThing[] => rows.filter((r) => r[0] === list).map(([, source, key, qid, name, where, country, lat, lng]) => ({
  source, key, qid: qid || null, name, place: `${where}, ${list === "norway" ? "Norway" : "United States"}`, lat: Number(lat), lng: Number(lng),
  countries: [country], city: null, aliases: list === "norway" ? [`Nasjonal turistveg ${name}`, `${name} Scenic Route`] : [], attributes: qid ? { wikidata: qid } : {}, score: 0,
}));

const ROAD: WaitingFile["category"] = {
  key: "scenic_road", primitive: "place", name: "Scenic road", plural: "scenic roads", heading: "Road trips", icon: "SteeringWheel", hue: "travel", logged: "Driven it", wishlisted: "Want to drive",
  counted: "driven", repeatable: true, themes: ["travel"], words: "road trips, scenic routes, scenic drives, driving",
  details: [{ key: "date", place: "first" }, { key: "rating", place: "first" }, { key: "note", place: "button" }, { key: "visibility", place: "button" }],
};
const rules = (c: Partial<ContentCheck> & Pick<ContentCheck, "changes">): ContentCheck => ({ part_of: null, bigger: null, famous: false, picked_by: null, picked_url: null, missing: false, ...c });
const NSR = "https://www.nasjonaleturistveger.no/en/";
const NORWAY_CREDIT: Credit = { attribution: "Norwegian Scenic Routes. Places from Wikidata", licence: null, sourceUrl: NSR };
type List = Pick<WaitingFile, "key" | "name" | "description" | "category" | "source" | "credit" | "check" | "things"> & Partial<WaitingFile> & { size: number };

const LISTS: List[] = [
  { key: "us_national_parks", name: "US national parks", description: "The national parks of the United States.", category: { key: "national_park" }, size: 64, partOf: "national-parks", famous: true,
    source: "Wikipedia and the National Park Service", credit: WIKIDATA_CREDIT, words: "national parks, usa, america, nps",
    check: rules({ part_of: "national-parks", famous: true, changes: "When one is added: check every January" }), things: things("park") },
  { key: "us_national_monuments", name: "US national monuments", description: "The national monuments of the United States.", category: { key: "wonder" }, size: 138, partOf: "landmarks", famous: true,
    source: "Wikipedia", credit: WIKIDATA_CREDIT, words: "national monuments, usa, america",
    check: rules({ part_of: "landmarks", famous: true, changes: "When one is named or changes: check every January" }), things: things("monument") },
  { key: "norway_scenic_routes", name: "Norway's Scenic Routes", description: "Eighteen drives picked by Norway's road authority.", category: ROAD, size: 18,
    source: "Norwegian Scenic Routes", credit: NORWAY_CREDIT, words: "scenic routes, road trip, driving, norway, turistveger, nasjonale turistveger",
    check: rules({ bigger: "Scenic roads", picked_by: "Norwegian Public Roads Administration", picked_url: NSR, changes: "Rarely: check every spring" }), things: things("norway") },
];

const builtAt = new Date().toISOString();
for (const { size, ...l } of LISTS) {
  if (l.things.length !== size) throw new Error(`${l.name}: ${l.things.length} instead of ${size}`);
  const file: WaitingFile = { order: "az", questions: [], groups: [], cities: [], ...l, builtAt };
  await writeFile(path.join(here, `${l.key.replaceAll("_", "-")}.json`), JSON.stringify(file));
  console.log(`${l.name}: ${l.things.length}`);
}
