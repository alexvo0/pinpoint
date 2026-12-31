import { readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import type { Credit } from "../types.mts";
import { raceThings, type Race } from "./race-things.mts";
import type { ContentCheck, WaitingFile, WaitingThing } from "./types.mts";

/**
 * Professional cycling races to go and watch: cyclocross and road, with the smaller lists in them (Alex, 30 Dec 2026). They ask no finish time,
 * so a tick means somebody was there, apart from the sportives that people ride (races.mts). Never one list per year: next season change the
 * lists in cycling.tsv and hand in again under the same keys. A race that is no longer in a series stays in the catalogue.
 *   node scripts/import/waiting/cycling.mts <file with the Wikidata ids of the cities that are live>
 */
const here = import.meta.dirname;
const live = new Set((await readFile(process.argv[2], "utf8")).split(/\s+/).filter(Boolean));
const rows = (await readFile(path.join(here, "cycling.tsv"), "utf8")).split("\n").filter((l) => l && !l.startsWith("#")).map((l) => {
  const [list, name, city, iso, ended, qid, parts, aliases, spot] = l.split("\t"), [lat, lng, town] = spot ? spot.split(",") : [];
  // No sport: that says that people take part in it.
  const race: Race = { name, distance: null, km: null, city, qid, iso, ended, sport: "none", ...(town && { at: { lat: Number(lat), lng: Number(lng), town } }) };
  return { list, race, parts: parts ? parts.split(",") : [], aliases: aliases ? aliases.split(", ") : [] };
});
const made = await raceThings(rows.map((r) => r.race), live);
const things = made.things.map((t, i): WaitingThing => {
  const attributes: Record<string, unknown> = { ...t.attributes, event_type: rows[i].list === "cross" ? "Cyclocross" : "Road cycling" };
  delete attributes.sport;
  const aliases = [...new Set([...rows[i].aliases, ...t.aliases])].filter((a) => a !== t.name).slice(0, 8);
  return { ...t, key: t.key.replace(/^race\//, "cycling/"), aliases, attributes };
});
if (made.cities.length) throw new Error(`New cities: ${made.cities.map((c) => c.name).join(", ")}`);

const credit = (who: string, url: string): Credit => ({ attribution: `${who}. Cities from Wikidata`, licence: null, sourceUrl: url });
type List = { key: string; name: string; description: string; source: string; credit: Credit; things: WaitingThing[]; words: string; more: Partial<WaitingFile> };
const of = (list: string, part?: string) => things.filter((_, i) => rows[i].list === list && (!part || rows[i].parts.includes(part)));
const catalogue = (list: string, key: string, name: string, description: string, url: string, words: string): List => ({
  key, name, description, source: "The calendars of the UCI and the organisers, with Wikidata", credit: credit("The calendars of the UCI and the organisers", url), things: of(list), words, more: { yoursFirst: true, takesMissing: true } });
const CROSS = "pro-cyclocross-races", ROAD = "pro-road-races";
const part = (list: string, partOf: string, key: string, name: string, description: string, [who, url]: [string, string], changes: string, words: string, famous = false, says?: [said: string, short?: string]): List => ({
  key: `cycling_${key.replaceAll("-", "_")}`, name, description, source: who, credit: credit(who, url), things: of(list, key), words,
  more: { partOf, famous, check: { part_of: partOf, bigger: null, famous, picked_by: who, picked_url: url, changes, missing: false, ...(says && { said_as: says[0], ...(says[1] && { short_name: says[1] }) }) } satisfies ContentCheck } });
const SPRING = "Once a year, in spring, when the calendar of the next winter is out", SUMMER = "Once a year, in summer, when the UCI announces the next calendar";
const LISTS: List[] = [
  catalogue("cross", "pro_cyclocross", "Pro cyclocross races", "Professional cyclocross races to go and watch.", "https://en.wikipedia.org/wiki/2026%E2%80%9327_UCI_Cyclo-cross_season", "cyclocross, cyclo-cross, cross, veldrijden, veldrit, cx, cycling race"),
  part("cross", CROSS, "world-cup", "Cyclocross World Cup", "The races of the UCI Cyclo-cross World Cup.", ["UCI", "https://www.uci.org/article/2026-2027-uci-cyclo-cross-world-cup-intense-action-from-ostrava-to-hoogerheide/mPn5eZuKtjg73Pi0Iap0Y"], SPRING, "cyclo-cross, wereldbeker veldrijden, uci", false, ["World Cup", "World Cup"]),
  part("cross", CROSS, "superprestige", "Superprestige", "The races of the Superprestige.", ["Superprestige", "https://www.flandersclassics.be/en/news/discover-the-calendar-for-the-2026-2027-telenet-superprestige"], SPRING, "cyclocross, cyclo-cross, veldrijden, telenet", false, ["Superprestige"]),
  part("cross", CROSS, "x2o-trofee", "X2O Trofee", "The races of the X²O Badkamers Trofee.", ["X²O Badkamers Trofee", "https://en.wikipedia.org/wiki/Cyclo-cross_Trophy"], SPRING, "x²o, x2o trophy, cyclocross, cyclo-cross, veldrijden, dvv trofee, bpost bank trofee, gva trofee", false, ["X2O Trofee"]),
  part("cross", CROSS, "hg-cross", "HG Cross", "The races of HG Cross, Exact Cross until 2026.", ["Golazo", "https://procyclinguk.com/hg-cross-explained-venues-format-and-origins/"], SPRING, "exact cross, ethias cross, brico cross, cyclocross, cyclo-cross, veldrijden", false, ["HG Cross"]),
  catalogue("road", "pro_road_races", "Pro road races", "Professional cycling races to go and watch, from the Tour de France to the criterium in town.", "https://en.wikipedia.org/wiki/UCI_World_Tour", "road race, road cycling, cycling race, wielrennen, koers, wielerwedstrijd, criterium, cycling classic, tour"),
  part("road", ROAD, "monuments", "Cycling monuments", "The five biggest one-day races in cycling.", ["Tradition in cycling", "https://en.wikipedia.org/wiki/Cycling_monument"], "Hardly ever", "monuments, classics, road race, wielrennen", true, ["Monument", "Monuments"]),
  part("road", ROAD, "grand-tours", "Grand Tours", "The Tour, the Giro and the Vuelta.", ["Tradition in cycling", "https://en.wikipedia.org/wiki/Grand_Tour_(cycling)"], "Hardly ever", "cycling, tour, giro, vuelta, wielrennen, grote rondes", true, ["Grand Tour"]),
  part("road", ROAD, "spring-classics", "Spring classics", "The one-day races from Omloop Nieuwsblad to Liège.", ["Cyclingnews", "https://www.cyclingnews.com/features/the-spring-classics-the-definitive-guide"], "Once a year, in winter, when Cyclingnews updates its guide", "voorjaarsklassiekers, klassiekers, cobbled classics, ardennes classics, cycling classics, wielrennen"),
  part("road", ROAD, "worldtour", "UCI WorldTour", "The highest level for men.", ["UCI", "https://www.domestiquecycling.com/en/2027-uci-worldtour-calendar/"], SUMMER, "world tour, men, cycling, wielrennen", false, ["WorldTour", "WorldTour"]),
  part("road", ROAD, "womens-worldtour", "UCI Women’s WorldTour", "The highest level for women.", ["UCI", "https://www.domestiquecycling.com/en/2027-uci-women-worldtour-calendar/"], SUMMER, "womens world tour, women, cycling, wielrennen", false, ["Women\u2019s WorldTour", "Women\u2019s WorldTour"]),
];
const builtAt = new Date().toISOString();
for (const { key, more, ...l } of LISTS) {
  const sorted = [...l.things].sort((a, b) => b.score - a.score || a.name.localeCompare(b.name));
  const out: WaitingFile = { key, ...l, builtAt, category: { key: "event" }, under: "climb", icon: "Bicycle", tickWord: "seen", ...more, questions: [], groups: [], cities: [], things: sorted };
  await writeFile(path.join(here, `${key}.json`), JSON.stringify(out));
  console.log(`${l.name}: ${sorted.length}, ${sorted.filter((t) => t.city).length} in a city, ${sorted.filter((t) => t.lat === null).length} without a spot; ${sorted.slice(0, 5).map((t) => t.name).join(", ")}`);
}
