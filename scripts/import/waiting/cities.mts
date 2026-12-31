import { readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { WIKIDATA_CREDIT } from "../types.mts";
import type { WaitingFile, WaitingThing } from "./types.mts";

/**
 * The best sights and museums of nine cities in France, Germany, Spain and Italy, our launch countries since 31 Dec 2026:
 * our own pick. The sights are checked against what the tourist office (or a guide) of each city names, the museums only in
 * Rome and Venice, where that office names them too. All in cities.tsv, best known first.
 * What we have already comes in by its own key and nothing about it changes. An attraction is part of nothing: the list
 * also holds museums and castles, which would all land in Landmarks. It belongs to its city instead (`check.city`).
 *   node scripts/import/waiting/cities.mts
 */
const here = import.meta.dirname;
const rows = (await readFile(path.join(here, "cities.tsv"), "utf8")).split("\n").filter((l) => l && !l.startsWith("#")).map((l) => l.split("\t"));
const countryName = new Intl.DisplayNames("en", { type: "region" });

/** City, its Wikidata id, and the tourist office. */
const CITIES: [name: string, qid: string, office: string, url: string][] = [
  ["Paris", "Q90", "Paris je t'aime", "https://parisjetaime.com/eng/article/Paris-10-must-sees-a992"],
  ["Berlin", "Q64", "visitBerlin", "https://www.visitberlin.de/en/berlins-top-10-attractions"],
  ["Barcelona", "Q1492", "Turisme de Barcelona", "https://www.thenewbarcelonapost.com/en/the-15-most-visited-places-of-interest-in-barcelona/amp/"],
  ["Rome", "Q220", "Turismo Roma", "https://turismoroma.it/en/taxonomy/term/446"],
  ["Munich", "Q1726", "muenchen.de", "https://www.muenchen.de/en/sights/sightseeing-25-top-sights-and-attractions-munich"],
  ["Madrid", "Q2807", "esMadrid", "https://www.esmadrid.com/en/madrid-top-10"],
  ["Milan", "Q490", "YesMilano", "https://www.yesmilano.it/en"],
  ["Florence", "Q2044", "Toscana.info", "https://www.toscana.info/en/florence/things-to-do-florence/"],
  ["Venice", "Q641", "Venezia Unica", "https://www.veneziaunica.it/en/things-to-do-in-venice"],
];

/** Shut for years, by city-fixes.mts: Pompidou, Pergamon, Neue Pinakothek, Ca' d'Oro. */
const CLOSED = new Set(["Q1895953", "Q157298", "Q170152", "Q820872"]);

const builtAt = new Date().toISOString();
for (const [city, qid, office, url] of CITIES) for (const [list, what] of [["a", "attractions"], ["m", "museums"]]) {
  const museum = list === "m", checked = !museum || city === "Rome" || city === "Venice";
  const things = rows.filter((r) => r[0] === city && r[1] === list).map(([, , rank, id, source, key, name, area, sort, lat, lng, country, inCity, pages, others = ""]): WaitingThing => ({
    source, key, qid: id, name, place: [country === "VA" ? null : inCity && city, countryName.of(country)].filter(Boolean).join(", "), lat: Number(lat), lng: Number(lng), countries: [country], city: inCity || null,
    aliases: others ? others.split("|") : [], attributes: { wikidata: id, ...(area && { area }), ...(sort && { [museum ? "museum_type" : "landmark_type"]: sort }) },
    rank: Number(rank), score: Number(pages),
  }));
  // The same number for every city (Alex, 31 Dec 2026). What is closed stands at the bottom and is not in the total, so it comes on top of that.
  const want = museum ? 20 : 25, open = things.filter((t) => !CLOSED.has(t.key)).length;
  if (open !== want || things.some((t, i) => t.rank !== i + 1)) throw new Error(`${city}, ${what}: ${open} open, not ${want}, or not in order`);
  // Live already: city-sizes.mts brings what changes there.
  if (city === "Barcelona" && !museum) continue;
  const out: WaitingFile = {
    key: `${what}_${city.toLowerCase()}`, name: `Top ${what} in ${city}`, category: { key: museum ? "museum" : "wonder" }, under: museum ? "museum" : "wonder", order: "rank",
    source: `Picked by hand${checked ? `, checked with ${office}` : ""}. Spots from Wikidata`, credit: WIKIDATA_CREDIT, builtAt,
    check: { part_of: null, bigger: "none", city: qid, famous: false, picked_by: checked ? `Pinpoint, checked with ${office}` : "Pinpoint", picked_url: checked ? url : "https://pinpoint-one-gray.vercel.app/l/museums", changes: "Once a year, for what opened or closed", missing: false },
    questions: [], groups: [], cities: [], things,
  };
  await writeFile(path.join(here, `${what}-${city.toLowerCase()}.json`), JSON.stringify(out));
  console.log(`${out.name}: ${things.length}`);
}
