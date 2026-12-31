import { writeFile } from "node:fs/promises";
import path from "node:path";
import { WIKIDATA_CREDIT } from "../types.mts";
import type { WaitingFile, WaitingThing } from "./types.mts";

/**
 * Every Madame Tussauds (Alex, 31 Dec 2026): the 20 on madametussauds.com that day and the seven that closed. Delhi and Noida are
 * two, because it moved. Seven stood in Museums already and keep their key. One that Wikidata doesn't have gets a key of ours.
 *   node scripts/import/waiting/tussauds.mts
 */
type Row = [city: string, qid: string | null, inCity: string, cityName: string, country: string, lat: number, lng: number, closed?: string, called?: string];
const ROWS: Row[] = [
  ["Amsterdam", "Q3275333", "Q727", "Amsterdam", "NL", 52.37259, 4.8926],
  ["Bangkok", null, "Q1861", "Bangkok", "TH", 13.7467, 100.5315],
  ["Berlin", null, "Q64", "Berlin", "DE", 52.5168, 13.3817],
  ["Blackpool", "Q28449245", "Q170377", "Blackpool", "GB", 53.81189, -3.05481],
  ["Budapest", null, "Q1781", "Budapest", "HU", 47.4972, 19.0491],
  ["Dubai", "Q121359897", "Q612", "Dubai", "AE", 25.07904, 55.12309],
  ["Hollywood", "Q6726337", "Q65", "Los Angeles", "US", 34.10183, -118.34157],
  ["Hong Kong", "Q2262481", "Q8646", "Hong Kong", "HK", 22.2715, 114.15],
  ["Las Vegas", "Q27308329", "Q23768", "Las Vegas", "US", 36.1213, -115.1712],
  ["London", "Q186309", "Q84", "London", "GB", 51.52279, -0.15517],
  ["Nashville", null, "Q23197", "Nashville", "US", 36.2048, -86.694],
  ["New York", "Q21903395", "Q60", "New York City", "US", 40.7565, -73.988833],
  ["Orlando", "Q116854005", "Q49233", "Orlando", "US", 28.443772, -81.468597],
  ["Prague", null, "Q1085", "Prague", "CZ", 50.0872, 14.4227],
  ["Shanghai", "Q16948372", "Q8686", "Shanghai", "CN", 31.240759, 121.480735],
  ["Singapore", "Q19840386", "Q334", "Singapore", "SG", 1.254, 103.8176],
  ["Sydney", "Q22271907", "Q3130", "Sydney", "AU", -33.869756, 151.201539],
  ["Tokyo", null, "Q1490", "Tokyo", "JP", 35.6291, 139.7761],
  ["Vienna", "Q28549691", "Q1741", "Vienna", "AT", 48.217222, 16.396389],
  ["Wuhan", null, "Q11746", "Wuhan", "CN", 30.5576, 114.3387],
  ["Beijing", "Q55697123", "Q956", "Beijing", "CN", 39.895876, 116.391968, "2025-10"],
  ["Chongqing", null, "Q11725", "Chongqing", "CN", 29.5816, 106.5825, "2025"],
  ["Delhi", "Q48782907", "Q987", "New Delhi", "IN", 28.630556, 77.216944, "2020"],
  ["Istanbul", "Q110538685", "Q406", "Istanbul", "TR", 41.034531, 28.979717, "2024-12-31"],
  ["Noida", null, "Q278204", "Noida", "IN", 28.5674, 77.3211, "2023", "Madame Tussauds India"],
  ["San Francisco", "Q20712582", "Q62", "San Francisco", "US", 37.808186, -122.41481, "2024"],
  ["Washington D.C.", "Q20011434", "Q61", "Washington, D.C.", "US", 38.8975, -77.0261, "2020-03"],
];
const countryName = new Intl.DisplayNames("en", { type: "region" });
const builtAt = new Date().toISOString();
const things = ROWS.map(([city, qid, inCity, cityName, country, lat, lng, closed, called]): WaitingThing => {
  const london = city === "London";
  return {
    source: london || !qid ? "curated" : "wikidata", key: london ? "landmark/london/madame-tussauds" : qid ?? `museum/${city.toLowerCase()}/madame-tussauds`, qid,
    name: `Madame Tussauds ${city}`, place: `${cityName}, ${countryName.of(country)}`, lat, lng, countries: [country], city: inCity, aliases: called ? [called] : [],
    attributes: { ...(qid && { wikidata: qid }), ...(closed && { closed }) }, score: 0,
  };
});
const base = { credit: WIKIDATA_CREDIT, builtAt, category: { key: "museum" }, questions: [], groups: [], cities: [] };
const all: WaitingFile = {
  ...base, key: "madame_tussauds", name: "Madame Tussauds", description: "Every Madame Tussauds in the world, also those that closed.", under: "museum", order: "az",
  source: "madametussauds.com, 31 December 2026. Spots from Wikidata and by hand", words: "wax museum, waxworks, wax figures, tussaud",
  check: { part_of: "museums", bigger: null, famous: true, picked_by: null, picked_url: null, changes: "Once a year, for what opened or closed", missing: false }, things,
};
// What we had already: only these three change, and the rest of Museums stays as it is.
const had = (key: string, attributes: Record<string, unknown> = {}): WaitingThing => ({ ...things.find((t) => t.key === key)!, place: "", lat: null, lng: null, countries: [], city: null, aliases: [], attributes });
const fixes: WaitingFile = { ...base, key: "museums_tussauds_fixes", list: "museums", name: "Museums", fixes: true, source: "Pinpoint, for the list Madame Tussauds",
  things: [had("landmark/london/madame-tussauds"), had("Q55697123", { closed: "2025-10" }), had("Q20712582", { closed: "2024" })] };
for (const [file, out] of [["madame-tussauds", all], ["museums-tussauds-fixes", fixes]] as const) await writeFile(path.join(import.meta.dirname, `${file}.json`), JSON.stringify(out));
console.log(`${things.filter((t) => !t.attributes.closed).length} open, ${things.filter((t) => t.attributes.closed).length} closed`);
