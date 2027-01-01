import { readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { WIKIDATA, WIKIDATA_CREDIT, type Credit } from "../types.mts";
import type { ContentCheck, WaitingFile, WaitingThing } from "./types.mts";

/**
 * The Travel ideas of 31 Dec 2026 that were marked as recommended: France's most beautiful villages, the places of English
 * Heritage and the National Trust, Friesland's eleven cities, the D-Day beaches and England's registered battlefields.
 * Which things: travel-candidates.tsv. UNESCO Global Geoparks is not here: no source we may read has all 241 yet.
 *   node scripts/import/waiting/travel.mts
 */
const here = import.meta.dirname;
const rows = (await readFile(path.join(here, "travel-candidates.tsv"), "utf8")).split("\n").filter((l) => l && !l.startsWith("#")).map((l) => l.split("\t"));
/** Things we have under another key than their Wikidata id. */
const OURS: Record<string, [string, string]> = {
  Q259173: ["unesco", "372-001"], Q3108515: ["unesco", "430-037"], Q334303: ["unesco", "496-002"], Q3819299: ["unesco", "430-026"], Q5046041: ["unesco", "430-161"],
  Q5933: ["curated", "landmark/london/westminster-abbey"], Q622206: ["curated", "museum/london/apsley-house"], Q62397: ["curated", "museum/london/eltham-palace"], Q764804: ["curated", "museum/london/kenwood-house"],
};
const PLACE: Record<string, string> = { FR: "France", RE: "Réunion", GB: "United Kingdom", NL: "Friesland, Netherlands" };
const things = (list: string): WaitingThing[] => rows.filter((r) => r[0] === list).map(([, qid, name, country, lat, lng, pages, group]) => {
  const [source, key] = OURS[qid] ?? [WIKIDATA, qid];
  return { source, key, qid, name, place: list === "dday" ? "Normandy, France" : PLACE[country], lat: lat ? Number(lat) : null, lng: lng ? Number(lng) : null,
    countries: [country], city: null, aliases: [], attributes: { wikidata: qid }, score: Number(pages), ...(group && { group }) };
});

const VILLAGE: WaitingFile["category"] = {
  key: "village", primitive: "place", name: "Village", plural: "villages", shown_under: "city", icon: "Church", hue: "travel", logged: "Been here", wishlisted: "Want to go",
  counted: "visited", repeatable: false, themes: ["travel"], words: "villages, village, dorp, plus beaux villages",
  details: [{ key: "date", place: "first" }, { key: "rating", place: "first" }, { key: "note", place: "button" }, { key: "visibility", place: "button" }],
};
const rules = (c: Partial<ContentCheck> & Pick<ContentCheck, "changes">): ContentCheck => ({ part_of: null, bigger: null, famous: false, picked_by: null, picked_url: null, missing: false, ...c });
const facts = (attribution: string, sourceUrl: string): Credit => ({ attribution, licence: null, sourceUrl });
const partOf = (slug: string, famous: boolean) => ({ partOf: slug, famous });
type List = Pick<WaitingFile, "key" | "name" | "description" | "category" | "source" | "credit" | "check" | "things"> & Partial<WaitingFile> & { size: number };
const picked = (by: string, url: string) => ({ picked_by: by, picked_url: url });
const PBVF = "https://www.les-plus-beaux-villages-de-france.org/", EH = "https://www.english-heritage.org.uk/", NT = "https://www.nationaltrust.org.uk/";
const REGISTER = "https://historicengland.org.uk/listing/what-is-designation/registered-battlefields";
const smaller = [{ key: "small", label: "No Wikipedia page", on: "Keep all", start: "on" as const }];

const LISTS: List[] = [
  { key: "beautiful_villages_france", name: "Most beautiful villages of France", description: "The members of the association Les Plus Beaux Villages de France.", category: VILLAGE, size: 185,
    source: "Les Plus Beaux Villages de France, 2026", credit: facts("Les Plus Beaux Villages de France. Places from Wikidata", PBVF), words: "plus beaux villages de france, villages, france",
    check: rules({ bigger: "none", ...picked("Les Plus Beaux Villages de France", PBVF), changes: "Villages join and leave: check every summer" }), things: things("villages") },
  { key: "english_heritage", name: "English Heritage sites", description: "Places in the care of English Heritage.", category: { key: "wonder" }, size: 400, ...partOf("landmarks", true), groups: smaller,
    source: "Wikidata", credit: WIKIDATA_CREDIT, words: "english heritage, members, castles, abbeys, england",
    check: rules({ part_of: "landmarks", famous: true, ...picked("English Heritage", EH), changes: "Once a year" }), things: things("eh") },
  { key: "national_trust", name: "National Trust places", description: "Places in the care of the National Trust in England, Wales and Northern Ireland.", category: { key: "wonder" }, size: 372, ...partOf("landmarks", true), groups: smaller,
    source: "Wikidata", credit: WIKIDATA_CREDIT, words: "national trust, members, houses, gardens, england, wales",
    check: rules({ part_of: "landmarks", famous: true, ...picked("National Trust", NT), changes: "Once a year" }), things: things("nt") },
  { key: "friesland_eleven_cities", name: "Friesland's eleven cities", description: "The eleven towns with city rights of Friesland, known from the Elfstedentocht.", category: { key: "city" }, size: 11, ...partOf("cities", false),
    source: "Wikidata", credit: WIKIDATA_CREDIT, words: "elf steden, elfsteden, elfstedentocht, friesland, fryslân",
    check: rules({ part_of: "cities", changes: "Never" }), things: things("elf") },
  { key: "d_day_beaches", name: "D-Day beaches", description: "Utah, Omaha, Gold, Juno and Sword, where the Allies landed on 6 June 1944.", category: { key: "wonder" }, size: 5, ...partOf("landmarks", true),
    source: "Wikidata", credit: WIKIDATA_CREDIT, words: "d-day, normandy, landing beaches, second world war, ww2",
    check: rules({ part_of: "landmarks", famous: true, changes: "Never" }), things: things("dday") },
  { key: "english_battlefields", name: "England's battlefields", description: "Battles on Historic England's register of battlefields.", category: { key: "wonder" }, size: 45, ...partOf("landmarks", false),
    source: "Historic England's register, with Wikipedia and Wikidata", credit: facts("© Historic England 2027, Open Government Licence. Places from Wikidata", REGISTER), words: "battlefields, battles, history, england",
    check: rules({ part_of: "landmarks", ...picked("Historic England", REGISTER), changes: "When a battlefield is added: check every January" }), things: things("battle") },
];

const builtAt = new Date().toISOString();
for (const { size, ...l } of LISTS) {
  if (l.things.length !== size) throw new Error(`${l.name}: ${l.things.length} instead of ${size}`);
  const file: WaitingFile = { order: "az", questions: [], groups: [], cities: [], ...l, builtAt };
  await writeFile(path.join(here, `${l.key.replaceAll("_", "-")}.json`), JSON.stringify(file));
  console.log(`${l.name}: ${l.things.length}`);
}
