import { readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { CURATED, WIKIDATA, WIKIDATA_CREDIT } from "../types.mts";
import type { WaitingFile, WaitingThing } from "./types.mts";

/**
 * Alex said yes to these on 31 Dec 2026: the catalogue Operas (operas.tsv, from Wikidata) and the list Wetherspoon pubs (wetherspoon.tsv, from
 * the pub finder on their own site). Each tsv says at its top what is in it.
 *   node scripts/import/waiting/operas-pubs.mts
 * Pubs open and close all year: take a new run of AllThePlaces twice a year and hand it in again with the same keys.
 */
const here = import.meta.dirname;
const rows = async (name: string) => (await readFile(path.join(here, `${name}.tsv`), "utf8")).split("\n").filter((l) => l && !l.startsWith("#")).map((l) => l.split("\t"));
const countryName = new Intl.DisplayNames("en", { type: "region" });
const field = (place: "first" | "button") => (key: string) => ({ key, place });
const first = field("first"), button = field("button"), base = { builtAt: new Date().toISOString(), questions: [], groups: [], cities: [] };

const operas = (await rows("operas")).map(([qid, name, composer, year, others, pages]): WaitingThing => ({
  source: WIKIDATA, key: qid, qid, name, place: [composer, year].filter(Boolean).join(", "), lat: null, lng: null, countries: [], city: null, aliases: others.split("|").filter(Boolean),
  attributes: { wikidata: qid, composer, ...(year && { first_year: Number(year) }) }, score: Number(pages),
}));
const pubs = (await rows("wetherspoon")).map(([key, name, city, town, address, country, lat, lng]): WaitingThing => ({
  source: CURATED, key: `pub/wetherspoon/${key}`, qid: null, name, place: [town, countryName.of(country)].join(", "), lat: Number(lat), lng: Number(lng), countries: [country], city: city || null, aliases: [],
  attributes: { brand: "Wetherspoon", ...(!city && { city: town }), ...(address && { address }) }, score: 0,
}));

const files: [WaitingFile, string][] = [
  [{
    ...base, key: "operas", name: "Operas", description: "Operas and operettas, from the first ones around 1600 to new work.", source: "Wikidata", credit: WIKIDATA_CREDIT, order: "az", yoursFirst: true, takesMissing: true, score: "Wikipedia pages",
    words: "opera, operetta, zarzuela, singspiel, opera house", under: "musical",
    category: { key: "opera", primitive: "work", name: "Opera", plural: "operas", icon: "MicrophoneStage", hue: "music", logged: "Seen", wishlisted: "Want to see", counted: "seen", repeatable: true, shown_under: "musical", themes: ["culture"],
      words: "opera, operas, operetta, zarzuela, theatre, theater",
      details: [first("rating"), { ...first("venue"), label: "Theatre" }, { ...first("stand"), label: "Seat area" }, first("date"), button("photos"), button("companions"), button("note"), button("visibility")] },
    things: operas,
  }, "operas"],
  [{
    ...base, key: "wetherspoon_pubs", name: "Wetherspoon pubs", description: "All pubs of J D Wetherspoon.", source: "The pub finder of J D Wetherspoon, through AllThePlaces",
    credit: { attribution: "AllThePlaces. Not affiliated with J D Wetherspoon", licence: "CC0 1.0", sourceUrl: "https://www.alltheplaces.xyz/" }, order: "near", takesMissing: true,
    // All of one chain is a part of all pubs, a catalogue still to make (Alex, 31 Dec 2026).
    check: { part_of: null, bigger: "Pubs", famous: true, picked_by: null, picked_url: null, changes: "All year. We look again twice a year", missing: true, short_name: "Wetherspoon" },
    words: "wetherspoon, wetherspoons, spoons, jd wetherspoon, pubs", under: "restaurant",
    category: { key: "pub", primitive: "place", name: "Pub", plural: "pubs", icon: "BeerStein", hue: "food", logged: "Been here", wishlisted: "Want to go", counted: "visited", repeatable: true, shown_under: "restaurant", themes: ["food"], words: "pub, pubs, bar, beer, ale",
      details: [first("rating"), first("date"), button("photos"), button("companions"), button("note"), button("visibility")] },
    things: pubs,
  }, "wetherspoon-pubs"],
];
for (const [file, to] of files) {
  await writeFile(path.join(here, `${to}.json`), JSON.stringify(file));
  console.log(`${file.name}: ${file.things.length}, ${file.things.filter((t) => t.city).length} in a city of ours, ${file.things.filter((t) => t.attributes.first_year).length} with a year`);
}
