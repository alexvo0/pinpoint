import { readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { WIKIDATA, WIKIDATA_CREDIT, type Credit } from "../types.mts";
import type { ContentCheck, WaitingFile, WaitingThing } from "./types.mts";

/**
 * Six lists Alex said yes to on 30 Dec 2026: US states, EU countries, Disney parks, Broadway theatres, English league
 * grounds and Munros. All but the Munros and a few places are things we have, so they come in by their own key and nothing
 * about them changes. Every August: the English league grounds again, from the four tables of the new season.
 *   node scripts/import/waiting/six.mts
 */
const here = import.meta.dirname;
const rows = (await readFile(path.join(here, "six-candidates.tsv"), "utf8")).split("\n").filter((l) => l && !l.startsWith("#")).map((l) => l.split("\t"));

const STATES: Record<string, string> = {
  AL: "Alabama", AK: "Alaska", AZ: "Arizona", AR: "Arkansas", CA: "California", CO: "Colorado", CT: "Connecticut", DE: "Delaware", FL: "Florida", GA: "Georgia",
  HI: "Hawaii", ID: "Idaho", IL: "Illinois", IN: "Indiana", IA: "Iowa", KS: "Kansas", KY: "Kentucky", LA: "Louisiana", ME: "Maine", MD: "Maryland",
  MA: "Massachusetts", MI: "Michigan", MN: "Minnesota", MS: "Mississippi", MO: "Missouri", MT: "Montana", NE: "Nebraska", NV: "Nevada", NH: "New Hampshire", NJ: "New Jersey",
  NM: "New Mexico", NY: "New York", NC: "North Carolina", ND: "North Dakota", OH: "Ohio", OK: "Oklahoma", OR: "Oregon", PA: "Pennsylvania", RI: "Rhode Island", SC: "South Carolina",
  SD: "South Dakota", TN: "Tennessee", TX: "Texas", UT: "Utah", VT: "Vermont", VA: "Virginia", WA: "Washington", WV: "West Virginia", WI: "Wisconsin", WY: "Wyoming",
};
const EU = ["AT", "BE", "BG", "HR", "CY", "CZ", "DK", "EE", "FI", "FR", "DE", "GR", "HU", "IE", "IT", "LV", "LT", "LU", "MT", "NL", "PL", "PT", "RO", "SK", "SI", "ES", "SE"];

const thing = (source: string, key: string, name: string, more: Partial<WaitingThing> = {}): WaitingThing =>
  ({ source, key, qid: source === WIKIDATA ? key : null, name, place: "", lat: null, lng: null, countries: [], city: null, aliases: [], attributes: {}, score: 0, ...more });
const countryName = new Intl.DisplayNames("en", { type: "region" });

/** Two grounds we don't have yet, with their city and country. */
const NEW: Record<string, { city: string | null; country: string; place: string }> = {
  Q31670: { city: "Q84", country: "GB", place: "London, United Kingdom" }, Q20876317: { city: "Q42462", country: "GB", place: "York, United Kingdom" },
};
const PLACE: Record<string, string> = { broadway: "New York City, United States" };
const from = (list: string) => rows.filter((r) => r[0] === list).map(([, qid, name, club, lat, lng]) => {
  const fresh = NEW[qid];
  return thing(WIKIDATA, qid, name, {
    place: fresh?.place ?? (club ? club : PLACE[list] ?? ""), lat: lat ? Number(lat) : null, lng: lng ? Number(lng) : null,
    countries: fresh ? [fresh.country] : [], city: fresh?.city ?? null,
    attributes: { wikidata: qid, ...(fresh && club && { clubs: [club] }) },
  });
});
const slug = (s: string) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
const munros = rows.filter((r) => r[0] === "munros").map(([, qid, name, about, lat, lng, height, rank]) => {
  const [area, other] = about.split("|");
  return thing(qid ? WIKIDATA : "curated", qid || `mountain/${slug(name)}`, name, {
    qid: qid || null, place: "United Kingdom", lat: Number(lat), lng: Number(lng), countries: ["GB"], aliases: other ? [other] : [],
    attributes: { ...(qid && { wikidata: qid }), height_m: Number(height), area }, rank: Number(rank), score: 1000 - Number(rank),
  });
});

const DETAILS = [{ key: "date", place: "first" as const }, ...["photos", "companions", "note", "visibility"].map((key) => ({ key, place: "button" as const }))];
/** A summit is not a walk: people climb it, and the mountains of the world come to stand here too. */
const MOUNTAIN: WaitingFile["category"] = {
  key: "mountain", primitive: "place", name: "Mountain", plural: "mountains", shown_under: "walk", icon: "Mountains", hue: "nature",
  logged: "Climbed", wishlisted: "Want to climb", counted: "climbed", repeatable: true, themes: ["travel", "sports"], details: DETAILS,
  words: "mountains, summits, peaks, hills, hiking, munro bagging, scotland",
};
const facts = (attribution: string, sourceUrl: string, licence: string | null = null): Credit => ({ attribution, licence, sourceUrl });

type List = Pick<WaitingFile, "key" | "name" | "description" | "category" | "under" | "source" | "credit" | "order" | "things" | "check"> & { file: string; size: number };
const rules = (c: Partial<ContentCheck> & Pick<ContentCheck, "changes">): ContentCheck => ({ part_of: null, bigger: null, famous: false, picked_by: null, picked_url: null, missing: false, ...c });
const LISTS: List[] = [
  { file: "us-states", key: "us_states", check: rules({ bigger: "none", changes: "Not since 1959" }), name: "US states", description: "The 50 states of the United States.", category: { key: "state" }, under: "country", order: "az", size: 50,
    source: "ISO 3166-2", credit: WIKIDATA_CREDIT, things: Object.entries(STATES).map(([k, name]) => thing("iso3166", `US-${k}`, name, { place: "United States" })) },
  { file: "eu-countries", key: "eu_countries", check: rules({ part_of: "countries-of-the-world", changes: "When a country joins or leaves" }), name: "EU countries", description: "The 27 members of the European Union.", category: { key: "country" }, under: "country", order: "az", size: 27,
    source: "The European Union's list of members", credit: facts("European Union", "https://european-union.europa.eu/principles-countries-history/eu-countries_en"),
    things: EU.map((k) => thing("iso3166", k, countryName.of(k)!, { place: "Europe" })) },
  { file: "disney-parks", key: "disney_parks", check: rules({ part_of: "theme-parks", famous: true, changes: "When a park opens, next in Abu Dhabi" }), name: "Disney parks", description: "The twelve Disney theme parks. Water parks are not on it.", category: { key: "theme_park" }, under: "theme_park", size: 12,
    source: "Wikipedia, with Wikidata", credit: WIKIDATA_CREDIT, things: from("disney") },
  { file: "broadway-theatres", key: "broadway_theatres", check: rules({ part_of: "theatres", famous: true, changes: "Once a year, for new names" }), name: "Broadway theatres", description: "The 41 theatres that count as Broadway.", category: { key: "stadium" }, under: "musical", order: "az", size: 41,
    source: "Wikipedia's table of Broadway theatres, with Wikidata", credit: WIKIDATA_CREDIT, things: from("broadway") },
  { file: "english-league-grounds", key: "english_league_grounds", check: rules({ part_of: "football-venues", famous: true, changes: "Every August, after the promotions" }), name: "English league grounds", description: "The grounds of the 92 clubs in the Premier League and the EFL, 2026/27.", category: { key: "stadium" }, under: "football",
    order: "az", size: 92, source: "Wikipedia's tables of the season 2026/27, with Wikidata", credit: WIKIDATA_CREDIT, things: from("grounds") },
  { file: "munros", key: "munros", check: rules({ bigger: "Mountains", picked_by: "Scottish Mountaineering Club", picked_url: "https://www.smc.org.uk/", changes: "When the club changes its list, last in 2012" }), name: "Munros", description: "The 282 Scottish mountains over 3,000 feet, on the list of the Scottish Mountaineering Club.", category: MOUNTAIN, under: "walk", order: "rank", size: 282,
    source: "Database of British and Irish Hills, October 2026", credit: facts("Database of British and Irish Hills. Names also from Wikidata", "https://www.hills-database.co.uk/", "CC BY 3.0"), things: munros },
];

const builtAt = new Date().toISOString();
for (const { file, size, ...l } of LISTS) {
  if (l.things.length !== size) throw new Error(`${l.name}: ${l.things.length} instead of ${size}`);
  const out: WaitingFile = { ...l, builtAt, questions: [], groups: [], cities: [], things: l.things };
  await writeFile(path.join(here, `${file}.json`), JSON.stringify(out));
  console.log(`${l.name}: ${l.things.length}`);
}
