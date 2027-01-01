import { readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { WIKIDATA_CREDIT, type Credit } from "../types.mts";
import { raceThings, type Race } from "./race-things.mts";
import type { ContentCheck, WaitingFile, WaitingThing } from "./types.mts";

/**
 * Triathlons, Hyrox, sportives, open-water swims and ski marathons, with the smaller lists in them (Alex, 30 Dec 2026). Runs has a file of
 * its own (runs.mts). What there is, is in races.tsv. Writes one file per list for hand-in.mts.
 *   node scripts/import/waiting/races.mts <file with the Wikidata ids of the cities that are live, one a line>
 */
const here = import.meta.dirname;
/** The category of each list, which is also the sport of its things. */
const SPORT: Record<string, string> = { triathlons: "triathlon", hyrox: "fitness_racing", sportives: "climb", swims: "swimming", "ski-marathons": "ski_resort" };
const live = new Set((await readFile(process.argv[2], "utf8")).split(/\s+/).filter(Boolean));
const rows = (await readFile(path.join(here, "races.tsv"), "utf8")).split("\n").filter((l) => l && !l.startsWith("#")).map((l) => {
  const [list, name, distance, km, city, iso, ended, part, spot] = l.split("\t"), [lat, lng, town] = spot ? spot.split(",") : [];
  const race: Race = { name, distance: distance || null, km: km ? Number(km) : null, city, qid: "", iso, ended, sport: SPORT[list], ...(town && { at: { lat: Number(lat), lng: Number(lng), town } }) };
  return { list, part, race };
});
const { things, cities } = await raceThings(rows.map((r) => r.race), live);
// The two miles of Swim Serpentine and the 100 miles of RideLondon, with the marathon that is on Runs already.
const london: WaitingThing = { source: "curated", key: "event/london-marathon", qid: "Q578794", name: "London Marathon", place: "London, United Kingdom", lat: 51.507222, lng: -0.1275, countries: ["GB"], city: "Q84", aliases: [], attributes: { distance: "Marathon", km: 42.2 }, score: 0 };
// Four races that every Swede knows, of four sports; the run is on Runs already.
const CLASSIC = ["Vasaloppet", "Vätternrundan", "Vansbrosimningen"];
const lidingo: WaitingThing = { source: "curated", key: "race/lidingoloppet", qid: null, name: "Lidingöloppet", place: "Lidingö, Sweden", lat: 59.3667, lng: 18.15, countries: ["SE"], city: null, aliases: [], attributes: { distance: "Other", km: 30 }, score: 0 };

const of = (list: string, part?: string) => things.filter((_, i) => rows[i].list === list && (!part || rows[i].part === part));
const credit = (who: string, url: string): Credit => ({ attribution: `${who}. Cities from Wikidata`, licence: null, sourceUrl: url });
type List = { file: string; name: string; description: string; source: string; credit: Credit; things: WaitingThing[]; under?: string; more: Partial<WaitingFile> };
const catalogue = (file: string, name: string, description: string): List => ({
  file, name, description, source: "The calendars of the organisers, with Wikidata", credit: WIKIDATA_CREDIT, things: of(file), under: SPORT[file], more: { yoursFirst: true, takesMissing: true } });
const part = (list: string, partOf: string, file: string, name: string, description: string, by: [who: string, url: string], changes: string, famous = false, says?: [said: string, short?: string]): List => ({
  file, name, description, source: by[0], credit: credit(...by), things: of(list, file), under: SPORT[list],
  more: { partOf, famous, check: { part_of: partOf, bigger: null, famous, picked_by: by[0], picked_url: by[1], changes, missing: false, ...(says && { said_as: says[0], ...(says[1] && { short_name: says[1] }) }) } satisfies ContentCheck } });
const named = (n: string) => things.find((t) => t.name === n)!;
const badge = (file: string, name: string, description: string, by: [who: string, url: string], icon: string, hue: string, on: WaitingThing[]): List => ({
  file, name, description, source: by[0], credit: credit(...by), things: on,
  more: { quiet: true, icon, hue, themes: ["sports"], check: { part_of: null, bigger: "none", famous: false, picked_by: by[0], picked_url: by[1], changes: "Hardly ever", missing: false } } });
/** What else people type, besides the words of its category. */
const WORDS: Record<string, string> = { sportives: "gran fondo, granfondo, cyclosportive, cyclosportif, amateur cycling, bike rides", monuments: "gran fondo, sportives", triathlons: "ironman, 70.3, challenge", hyrox: "gym race, fitness", "ski-marathons": "cross-country skiing, langlauf, loppet", "london-classics": "london marathon, ridelondon, swim serpentine" };
const LISTS: List[] = [
  catalogue("triathlons", "Triathlons", "Ironman, Challenge and other well-known triathlons."),
  part("triathlons", "triathlons", "ironman", "Ironman", "Every full-distance Ironman.", ["Ironman", "https://www.ironman.com/races"], "Every winter, with the new calendar", true, ["Ironman"]),
  part("triathlons", "triathlons", "ironman-70-3", "Ironman 70.3", "Every Ironman 70.3.", ["Ironman", "https://www.ironman.com/races"], "Every winter, with the new calendar", false, ["Ironman 70.3"]),
  part("triathlons", "triathlons", "challenge-family", "Challenge Family", "The triathlons of Challenge Family.", ["Challenge Family", "https://www.challenge-family.com/"], "Every winter, with the new calendar", false, ["Challenge"]),
  catalogue("hyrox", "Hyrox", "Every city with a Hyrox."),
  catalogue("sportives", "Sportives", "Rides for amateurs, from the Marmotte to the Cape Town Cycle Tour."),
  part("sportives", "sportives", "monuments", "Monument Sportives", "The amateur rides of cycling\u2019s five Monuments.", ["The organisers of the five races", "https://en.wikipedia.org/wiki/Cycling_monument"], "Hardly ever", false, ["Monument", "Monuments"]),
  catalogue("swims", "Open-water swims", "Channels, lakes and swims in the sea."),
  part("swims", "open-water-swims", "oceans-seven", "Oceans Seven", "The seven channel swims of the Oceans Seven.", ["World Open Water Swimming Association", "https://en.wikipedia.org/wiki/Oceans_Seven"], "Hardly ever", false, ["Oceans Seven"]),
  catalogue("ski-marathons", "Ski marathons", "Long cross-country races, with the Worldloppet."),
  part("ski-marathons", "ski-marathons", "worldloppet", "Worldloppet", "The ski marathons of the Worldloppet.", ["Worldloppet", "https://www.worldloppet.com/"], "When a race joins or stops", false, ["Worldloppet"]),
  // Small sets across sports, of an organiser that gives a medal for them: only a badge (Alex, 30 Dec 2026).
  badge("swedish-classic", "Swedish Classic", "Four Swedish races: ski, ride, swim and run.", ["En Svensk Klassiker", "https://ensvenskklassiker.se/"], "Medal", "cycling", [...CLASSIC.map(named), lidingo]),
  badge("london-classics", "London Classics", "A run, a ride and a swim in London.", ["London Marathon Events", "https://www.londonmarathonevents.co.uk/london-classics/about-london-classics"], "Medal", "motor", [london, named("RideLondon"), named("Swim Serpentine")]),
];
const builtAt = new Date().toISOString();
for (const { file, more, under, ...l } of LISTS) {
  const sorted = [...l.things].sort((a, b) => b.score - a.score || a.name.localeCompare(b.name));
  const out: WaitingFile = { key: file.replaceAll("-", "_"), ...l, builtAt, category: { key: "event" }, ...(under && { under }), ...(under === "climb" && { icon: "Bicycle" }), ...(WORDS[file] && { words: WORDS[file] }), asks: [...(file === "hyrox" ? ["division"] : []), "finish_time"], tickWord: "finished", ...more, questions: [], groups: [],
    cities: cities.filter((c) => sorted.some((t) => t.city === c.qid)), things: sorted };
  await writeFile(path.join(here, `${file}.json`), JSON.stringify(out));
  console.log(`${l.name}: ${sorted.length}, ${sorted.filter((t) => t.city).length} in a city, ${out.cities.length} new cities (${out.cities.map((c) => c.name).join(", ")})`);
}
