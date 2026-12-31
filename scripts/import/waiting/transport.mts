import { readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { WIKIDATA, WIKIDATA_CREDIT } from "../types.mts";
import type { CityInput } from "../mcdonalds-cities.mts";
import type { WaitingFile, WaitingThing } from "./types.mts";

/**
 * Lists for the theme Transport (Alex, 30 Dec 2026): metro systems, London Underground stations and the catalogue
 * Heritage railways. Miniature railways are a catalogue of their own (Alex, 31 Dec 2026): everything up to 15 inch wide. Five
 * of those are real lines through the country as well and stand on both ("both" in the file). What is on them is in transport.tsv: names, places and years from Wikidata (CC0), which ones there are
 * from Wikipedia's lists of 30 Dec 2026, with more depth for the UK, Belgium, South Africa and the Netherlands. Never
 * filled from OpenStreetMap.
 *   node scripts/import/waiting/transport.mts
 */
const here = import.meta.dirname;
type Row = { qid: string; name: string; country: string; city: string; lat: number | null; lng: number | null; score: number; extra: string; aliases: string[] };
const all = (await readFile(path.join(here, "transport.tsv"), "utf8")).split("\n").filter((l) => l && !l.startsWith("#")).map((l) => l.split("\t"));
const rows = (list: string) => all.filter((r) => r[0] === list).map(([, qid, name, country, city, lat, lng, score, extra, other]): Row =>
  ({ qid, name, country, city, lat: lat ? Number(lat) : null, lng: lng ? Number(lng) : null, score: Number(score), extra: extra ?? "", aliases: (other ?? "").split("|").filter(Boolean) }));

/** Cities we don't have yet. The names and spots are Wikidata's. */
const NEW: CityInput[] = [["Q35997", "İzmir", 38.41273, 27.13838, "TR"], ["Q6397066", "Shiraz", 29.61028, 52.53111, "IR"], ["Q80053", "Tabriz", 38.07389, 46.29611, "IR"], ["Q36529", "Karaj", 35.83278, 50.99167, "IR"],
  ["Q58210", "Jinhua", 29.10462, 119.64937, "CN"], ["Q58273", "Taizhou", 28.6583, 121.42213, "CN"], ["Q16959", "Ürümqi", 43.8225, 87.6125, "CN"]]
  .map(([qid, name, lat, lng, country]) => ({ qid, name, lat, lng, country, aliases: [] }) as CityInput);
const countryName = new Intl.DisplayNames("en", { type: "region" });
const slug = (s: string) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");

/** `prefix`: for what has no Wikidata id of its own. A railway that is ours already comes in by the key it has. */
function thing(r: Row, prefix: string, more: Partial<WaitingThing>): WaitingThing {
  const ours = r.city.startsWith("rail/") ? r.city : null;
  return { source: ours || !r.qid ? "curated" : WIKIDATA, key: ours ?? (r.qid || `${prefix}/${slug(r.name)}`), qid: r.qid || null, name: r.name, place: countryName.of(r.country)!, lat: r.lat, lng: r.lng,
    countries: [r.country], city: ours ? null : r.city || null, aliases: r.aliases, score: r.score, ...more, attributes: { ...(r.qid && { wikidata: r.qid }), ...more.attributes } };
}

const metros = rows("metro").map((r) => thing(r, "metro", { attributes: { opened: Number(r.extra) } }));
const stations = rows("tube").map((r) => {
  const [opened, zone, lines] = r.extra.split("|");
  return thing(r, "station", { place: r.city ? "London, United Kingdom" : "United Kingdom", attributes: { lines: lines.split(", "), zone, opened: Number(opened) } });
});
const LOOK_AT = new Set(["Reefsteamers", "Friends of the Rail", "Atlantic Rail", "Knysna Society of Model Engineers", "Lions River Railway", "Queens Park Zoo Train", "Winelands Light Railway", "East London Model Engineering Society"]);
const ofSize = (r: Row) => r.extra.split("|")[1] ?? "";
const railway = (r: Row) => {
  const closed = r.extra.split("|")[0];
  return thing(r, "rail", { attributes: closed ? { closed } : {}, tags: closed ? ["closed"] : [], ...(LOOK_AT.has(r.name) && { group: "running" }) });
};
const heritage = rows("heritage").filter((r) => ofSize(r) !== "mini").map(railway);
/** `closed | town` for the rows that are only here. */
const miniature = [...rows("heritage").filter((r) => ofSize(r)).map(railway),
  ...rows("miniature").map((r) => ({ ...railway(r), place: [r.extra.split("|")[1], countryName.of(r.country)].filter(Boolean).join(", ") }))];

/** A place where trains stop. Not a landmark: nobody would say that of Cockfosters. */
const STATION: WaitingFile["category"] = {
  key: "station", primitive: "place", name: "Station", plural: "stations", shown_under: "transport", icon: "Train", hue: "cycling", logged: "Been here", wishlisted: "Want to go", counted: "visited", repeatable: true,
  words: "stations, train stations, metro stations, tube", details: ["date", "photos", "companions", "note", "visibility"].map((key) => ({ key, place: "button" as const })),
};
type List = Omit<WaitingFile, "builtAt" | "groups" | "questions" | "cities"> & Partial<WaitingFile> & { file: string; size: number };
const LISTS: List[] = [
  { file: "metro-systems", size: 239, key: "metro_systems", name: "Metro systems", description: "Every metro system in the world.", category: { key: "rail_journey" }, under: "transport", icon: "Train",
    words: "metro, subway, underground, tube, u-bahn, rapid transit", source: "Wikipedia's list of metro systems, with Wikidata", credit: WIKIDATA_CREDIT, score: "Wikipedia pages", things: metros,
    check: { part_of: null, bigger: "none", famous: false, picked_by: null, picked_url: null, changes: "Every January, for the systems that opened", missing: false } },
  { file: "london-underground-stations", size: 272, key: "london_underground_stations", name: "London Tube stations", description: "All 272 stations of the London Underground.", category: STATION, under: "transport", icon: "Train", order: "az",
    words: "tube, underground, metro, tube stations", source: "Wikipedia's list of London Underground stations, with Wikidata", credit: WIKIDATA_CREDIT, score: "Wikipedia pages", things: stations,
    check: { part_of: null, bigger: "none", famous: false, picked_by: null, picked_url: null, changes: "When a station opens or closes, last in 2021", missing: false } },
  { file: "heritage-railways", size: 548, key: "heritage_railways", name: "Heritage railways", description: "Steam trains, old trams and museum lines.", category: { key: "rail_journey" }, under: "transport", icon: "Train",
    yoursFirst: true, takesMissing: true, words: "steam trains, steam railway, heritage railway, museum railway, vintage trains, trams", source: "Wikidata and Wikipedia, with more by hand", credit: WIKIDATA_CREDIT, score: "Wikipedia pages", things: heritage,
    check: { part_of: null, bigger: null, famous: false, picked_by: null, picked_url: null, changes: "Once a year, in spring when the season starts", missing: true },
    questions: [
      { key: "closed", kind: "tag", label: "Closed railways", on: "Keep, marked closed", off: "Leave off", start: "on", things: "closed railways", such: "the Banana Express" },
    ],
    groups: [{ key: "running", label: "Not sure that it still runs" }] },
  { file: "miniature-railways", size: 465, key: "miniature_railways", name: "Miniature railways", description: "Small trains you can ride, up to 15 inch wide.", category: { key: "rail_journey" }, under: "transport", icon: "Train",
    yoursFirst: true, takesMissing: true, words: "miniature trains, model engineers, live steam, park railway, garden railway, small trains", source: "Wikipedia, Wikidata and Overture Maps, with more by hand",
    credit: { attribution: "Wikidata and Overture Maps Foundation", licence: null, sourceUrl: "https://docs.overturemaps.org/attribution/" }, score: "Wikipedia pages", things: miniature,
    check: { part_of: null, bigger: null, famous: false, picked_by: null, picked_url: null, changes: "Once a year, in spring when the season starts", missing: true },
    questions: [{ key: "closed", kind: "tag", label: "Closed railways", on: "Keep, marked closed", off: "Leave off", start: "on", things: "closed railways", such: "Kerr's Miniature Railway" }],
    groups: [{ key: "running", label: "Not sure that it still runs" }] },
];

const builtAt = new Date().toISOString();
for (const { file, size, ...l } of LISTS) {
  if (l.things.length !== size) throw new Error(`${l.name}: ${l.things.length} instead of ${size}`);
  if (new Set(l.things.map((t) => t.key)).size !== size) throw new Error(`${l.name}: a key is there twice`);
  const things = [...l.things].sort((a, b) => b.score - a.score || a.name.localeCompare(b.name));
  const out: WaitingFile = { questions: [], groups: [], ...l, builtAt, cities: NEW.filter((c) => things.some((t) => t.city === c.qid)), things };
  await writeFile(path.join(here, `${file}.json`), JSON.stringify(out));
  console.log(`${l.name}: ${size}, ${things.filter((t) => t.lat === null).length} without a spot, ${things.filter((t) => t.city).length} in a city`);
}
