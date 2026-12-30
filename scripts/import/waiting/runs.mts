import { readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { perItem } from "../catalogues/museums.mts";
import type { CityInput } from "../mcdonalds-cities.mts";
import { CURATED, WIKIDATA_CREDIT, type Credit } from "../types.mts";
import * as wd from "../wikidata.mts";
import type { WaitingFile, WaitingThing } from "./types.mts";

/**
 * The catalogue Runs, and the two short lists inside it: World Marathon Majors and SuperHalfs (Alex, 29 Dec 2026). Each distance
 * is a run of its own, so nobody is asked which one they did and a half never counts for the Majors. Which runs there are is in
 * runs.tsv; the city says where it is on the map. Writes one file per list for hand-in.mts.
 *   node scripts/import/waiting/runs.mts <file with the Wikidata ids of the cities that are live, one a line>
 */
const here = import.meta.dirname;
const MAJORS = ["Boston", "London", "New York City", "Berlin", "Chicago", "Tokyo", "Sydney", "Cape Town"].map((c) => `${c} Marathon`);
const HALFS = ["Lisbon", "Prague", "Berlin", "Copenhagen", "Cardiff", "Valencia"].map((c) => `${c} Half Marathon`);
/** On another list of ours already, under this key. */
const OURS: Record<string, string> = { "London Marathon": "event/london-marathon" };
const KM: Record<string, number> = { Marathon: 42.2, "Half marathon": 21.1, "10 km": 10, "10 miles": 16.1 };
/** A smaller place is named, and no city of ours. */
const CITY_FROM = 100_000;

const slug = (s: string) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
const countryName = new Intl.DisplayNames("en", { type: "region" });
const live = new Set((await readFile(process.argv[2], "utf8")).split(/\s+/).filter(Boolean));
const rows = (await readFile(path.join(here, "runs.tsv"), "utf8")).split("\n").filter((l) => l && !l.startsWith("#")).map((l) => {
  const [name, distance, km, city, iso, qid, ended] = l.split("\t");
  return { name, distance, km: km ? Number(km) : KM[distance], city, iso, qid, ended };
});

const items = await wd.fetchItems(rows.flatMap((r) => [r.city, r.qid]).filter(Boolean), ["P625"]);
const pages = new Map((await perItem([...new Set(rows.map((r) => r.qid).filter(Boolean))], "?i wikibase:sitelinks ?n")).map((r) => [r.i, Number(r.n)]));
const unknown = [...new Set(rows.map((r) => r.city).filter((c) => c && !live.has(c)))];
const people = new Map<string, number>();
for (const { i, n } of await perItem(unknown, "?i wdt:P1082 ?n")) people.set(i, Math.max(people.get(i) ?? 0, Number(n)));

const cities = new Map<string, CityInput>(), problems: string[] = [];
const things = rows.map((r): WaitingThing => {
  if (!r.km) problems.push(`${r.name}: no kilometres`);
  const run = r.qid ? items.get(r.qid) : undefined, city = r.city ? items.get(r.city) : undefined;
  const at = (city && wd.coordinates(city)) ?? (run && wd.coordinates(run)) ?? null;
  if (r.city && (!city?.name || !wd.coordinates(city))) problems.push(`${r.name}: nothing known of its city`);
  const linked = city && (live.has(city.id) || (people.get(city.id) ?? 0) >= CITY_FROM) ? city : undefined;
  if (linked && !live.has(linked.id)) cities.set(linked.id, { qid: linked.id, name: linked.name!, ...at!, country: r.iso, aliases: [] });
  return {
    source: CURATED, key: OURS[r.name] ?? `race/${slug(r.name)}`, qid: r.qid || null, name: r.name,
    place: [city?.name, r.iso && countryName.of(r.iso)].filter(Boolean).join(", "),
    lat: at?.lat ?? null, lng: at?.lng ?? null, countries: r.iso ? [r.iso] : [], city: linked?.id ?? null,
    aliases: (run ? [run.name ?? "", ...run.aliases] : []).filter((a) => a.length >= 3 && a.length <= 60 && a !== r.name).slice(0, 6),
    attributes: {
      distance: r.distance, km: r.km, ...(r.qid && { wikidata: r.qid }), ...(city && !linked && { city: city.name }), ...(at && { approximate_position: true }), ...(r.ended && { closed: r.ended }),
    },
    score: pages.get(r.qid) ?? 0,
  };
});
if (problems.length) throw new Error(problems.join("\n"));

const pick = (names: string[]) => names.map((n) => {
  const t = things.find((x) => x.name === n);
  if (!t) throw new Error(`${n} is not in runs.tsv`);
  return t;
});
type List = Pick<WaitingFile, "key" | "name" | "description" | "source" | "credit"> & { file: string; things: WaitingThing[]; more?: Partial<WaitingFile> };
const superhalfs: Credit = { attribution: "SuperHalfs. Cities from Wikidata", licence: null, sourceUrl: "https://superhalfs.com/" };
const LISTS: List[] = [
  { file: "runs", key: "runs", name: "Runs", description: "Marathons, half marathons and other well-known runs.", source: "Wikidata, with well-known runs added by hand", credit: WIKIDATA_CREDIT, things,
    more: { yoursFirst: true, takesMissing: true } },
  { file: "marathon-majors", key: "marathon_majors", name: "World Marathon Majors", description: "The eight marathons of the World Marathon Majors.", source: "Wikipedia, with Wikidata", credit: WIKIDATA_CREDIT,
    things: pick(MAJORS), more: { partOf: "runs", famous: true,
      check: { part_of: "runs", bigger: null, famous: true, picked_by: "Abbott World Marathon Majors", picked_url: "https://www.worldmarathonmajors.com/", changes: "When a marathon joins", missing: false } } },
  { file: "superhalfs", key: "superhalfs", name: "SuperHalfs", description: "The six half marathons of the SuperHalfs.", source: "superhalfs.com", credit: superhalfs, things: pick(HALFS),
    more: { partOf: "runs", check: { part_of: "runs", bigger: null, famous: false, picked_by: "SuperHalfs", picked_url: "https://superhalfs.com/", changes: "When a half marathon joins", missing: false } } },
];
const builtAt = new Date().toISOString();
for (const { file, more, ...l } of LISTS) {
  const sorted = [...l.things].sort((a, b) => b.score - a.score || a.name.localeCompare(b.name));
  const out: WaitingFile = { ...l, builtAt, category: { key: "event" }, under: "running", asks: ["finish_time"], tickWord: "finished", ...more, questions: [], groups: [], cities: [...cities.values()].filter((c) => sorted.some((t) => t.city === c.qid)), things: sorted };
  await writeFile(path.join(here, `${file}.json`), JSON.stringify(out));
  console.log(`${l.name}: ${sorted.length}, ${sorted.filter((t) => t.city).length} in a city, ${out.cities.length} new cities (${out.cities.map((c) => c.name).join(", ")})`);
}
console.log(`Only named: ${things.flatMap((t) => (t.attributes.city ? [`${t.name} (${t.attributes.city as string})`] : [])).join("; ")}`);
