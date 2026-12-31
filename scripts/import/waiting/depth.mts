import { readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { aboutOf, cityFinder, kilometres, NOT_LINKED, perItem, readFacts, territoryOf, unknownCities, type Found } from "../catalogues/museums.mts";
import { oneAnswer } from "../one-answer.mts";
import { REMOTE, TERRITORIES } from "./far-places.mts";
import { CURATED, WIKIDATA, WIKIDATA_CREDIT } from "../types.mts";
import * as wd from "../wikidata.mts";
import type { WaitingFile, WaitingThing } from "./types.mts";

/**
 * More depth in lists that are live, for launch countries that came later: France, Germany, Spain and Italy (Alex, 31 Dec 2026).
 * Castles and museums have it for all eight launch countries: what three Wikipedias write about, those that robots fill left out.
 * Writes one update per list for hand-in.mts: what is in depth-candidates.tsv, below everything that is on the list already, because
 * what an update leaves out counts as gone. Runs and the races go through runs.mts and races.mts first; this only adds what is new in them.
 *   node scripts/import/waiting/depth.mts <live.json> <ours.tsv> <cities.txt> [runs.json triathlons.json ...]
 * cities.txt: Wikidata ids of the cities that are live, so that nothing goes to an ancient town that stood in for one.
 * live.json: { slug: [{ source, key, name, closed, reopens, qid, lat, lng }] } of the lists, read from the database right before.
 */
type Live = { source: string; key: string; name: string; closed: string; reopens: string; qid: string; lat: number | null; lng: number | null };
const here = import.meta.dirname, [, , liveFile, oursFile, citiesFile, ...raceFiles] = process.argv;
const live = JSON.parse(await readFile(liveFile, "utf8")) as Record<string, Live[]>;
const ours = new Map((await readFile(oursFile, "utf8")).split("\n").filter(Boolean).map((l) => l.split("\t")).map(([qid, source, key]) => [qid, { source, key }]));
type Extra = Partial<WaitingFile> & { key: string; name: string; /** Start of the key, for lists put together by hand. */ prefix?: string; what?: string; cityOf?: boolean };
const place = (key: string) => ({ category: { key }, order: "near" });
const LISTS: Record<string, Extra> = {
  "ski-resorts": { key: "ski_resorts", name: "Ski resorts", ...place("ski_resort"), prefix: "ski/", takesMissing: true },
  "horse-racecourses": { key: "horse_racecourses", name: "Horse racecourses", ...place("racecourse"), takesMissing: true, cityOf: true },
  "long-distance-walks": { key: "long_distance_walks", name: "Long-distance walks", category: { key: "walk" }, prefix: "walks/", takesMissing: true },
  "zoos-and-aquariums": { key: "zoos", name: "Zoos and aquariums", ...place("zoo"), yoursFirst: true, takesMissing: true, cityOf: true },
  "theme-parks": { key: "theme_parks", name: "Theme parks", ...place("theme_park"), yoursFirst: true, takesMissing: true, cityOf: true },
  cathedrals: { key: "cathedrals", name: "Cathedrals", ...place("cathedral"), yoursFirst: true, takesMissing: true, cityOf: true },
  waterfalls: { key: "waterfalls", name: "Waterfalls", ...place("wonder"), what: "Waterfall", yoursFirst: true, takesMissing: true },
  lighthouses: { key: "lighthouses", name: "Lighthouses", ...place("wonder"), what: "Lighthouse", cityOf: true },
  volcanoes: { key: "volcanoes", name: "Volcanoes", ...place("wonder"), what: "Volcano" },
  mountains: { key: "mountains", name: "Mountains", ...place("mountain"), under: "walk", yoursFirst: true, takesMissing: true },
  "castles-and-palaces": { key: "castles", name: "Castles and palaces", ...place("castle"), yoursFirst: true, takesMissing: true, cityOf: true },
  museums: { key: "museums", list: "museums", name: "Museums", ...place("museum"), yoursFirst: true, takesMissing: true, cityOf: true },
  "basketball-venues": { key: "basketball_venues", name: "Basketball venues", ...place("stadium"), under: "basketball", takesHosts: true, cityOf: true },
};
/** Open, whatever Wikidata says: a commune that merged into another, and two that closed for a while. */
const NOT_CLOSED = new Set(["Q652398", "Q2839398", "Q3801699"]);
const picks = (await readFile(path.join(here, "depth-candidates.tsv"), "utf8")).split("\n").filter((l) => l && !l.startsWith("#")).map((l) => l.split("\t")).filter((p) => live[p[0]] || raceFiles.some((f) => f.includes(p[0])));
const pages = new Map((await perItem(picks.map((p) => p[1]), "?i wikibase:sitelinks ?n")).map((r) => [r.i, Number(r.n)]));
const all = await readFacts(pages), cityIds = new Set((await readFile(citiesFile, "utf8")).split(/\s+/)), facts = { ...all, cities: all.cities.filter((c) => cityIds.has(c.qid)) };
const SPEAKS: Record<string, string[]> = { FR: ["fr", "en"], DE: ["de", "en"], ES: ["es", "ca", "gl", "eu", "en"], IT: ["it", "de", "en"], BE: ["nl", "fr", "de"], NL: ["nl", "fy"] }, labels = new Map<string, Map<string, string>>();
for (const { i, l, g } of await perItem([...pages.keys()], "?i rdfs:label ?l BIND(LANG(?l) AS ?g) FILTER(?g IN (\"en\", \"fr\", \"de\", \"es\", \"ca\", \"gl\", \"eu\", \"it\", \"nl\", \"fy\", \"mul\"))")) labels.set(i, (labels.get(i) ?? new Map()).set(g, l));
const number = async (property: string) => new Map((await perItem([...pages.keys()], `?i p:${property}/psn:${property}/wikibase:quantityAmount ?h`)).map((r) => [r.i, Number(r.h)]));
const long = await number("P2043"), high = await number("P2048"), above = await number("P2044");
const towns = new Map<string, string>();
for (const { i, t } of await perItem(picks.filter((p) => p[0] === "cathedrals").map((p) => p[1]), "?i wdt:P131 ?x . ?x rdfs:label ?t FILTER(LANG(?t) = \"en\")")) towns.set(i, t);

const about = (item: wd.Item) => oneAnswer({ museum_type: aboutOf(wd.values(item, "P31").map((id) => facts.names.get(id) ?? "")) }).museum_type;
const countryName = new Intl.DisplayNames("en", { type: "region" }), found: Found[] = [], lost: string[] = [];
const things = picks.flatMap(([list, qid, chosen]): { list: string; thing: WaitingThing; spot?: Found }[] => {
  const item = facts.items.get(qid), l = LISTS[list], at = item ? wd.coordinates(item) : null, says = labels.get(qid);
  if (!item || (!at && !l.prefix) || (at && REMOTE.some(([, , lat, lng, km]) => kilometres(at, { lat, lng }) <= km))) { lost.push(`${list} ${qid}`); return []; }
  const says17 = [...new Set(wd.values(item, "P17").flatMap((id) => facts.isoByCountry.get(id) ?? []))];
  // Wikidata says France for Réunion; there a thing belongs to the territory.
  const territory = territoryOf(item, facts.above) ?? (at && TERRITORIES.find(([of, , lat, lng, km]) => says17.includes(of) && kilometres(at, { lat, lng }) <= km)?.[1]), countries = territory ? [territory] : says17;
  let name = chosen || item.name || (SPEAKS[says17[0]] ?? ["en"]).concat("mul").map((g) => says?.get(g)).find(Boolean);
  if (!name || !countries.length) { lost.push(`${list} ${qid} ${name ?? "no name"}`); return []; }
  // Italy's cathedrals are "Cathedral" or a saint there; people know them by their town.
  name = name.replace(/ ?\([^)]+\)$/, "");
  if (!chosen && list === "cathedrals" && countries[0] === "IT" && towns.has(qid) && !name.includes(towns.get(qid)!)) name = `${towns.get(qid)} Cathedral`;
  name = name.replace(/ horse ?racing venue$/, " Racecourse").replace(/^(?:Cattedrale|Cathedral) of (?=Squillace|Carini)(\S+)$/, "$1 Cathedral").replace(/ (racecourse|waterfall|cathedral|zoo|aquarium)$/, (w) => ` ${w[1].toUpperCase()}${w.slice(2)}`).replace(/^\p{Ll}/u, (c) => c.toUpperCase());
  const ends = wd.hasEnded(item) ? Math.max(0, ...wd.END_PROPERTIES.flatMap((p) => wd.values(item, p)).map((v) => Number(/^\d{4}/.exec(v)?.[0] ?? 0))) : 0, km = long.get(qid), m = high.get(qid);
  const closed = ends && list !== "cathedrals" && list !== "castles-and-palaces" && list !== "mountains" && !NOT_CLOSED.has(qid) ? String(ends) : null, spot = at && countries.length === 1 ? { item, at, country: countries[0] } : undefined;
  if (spot && l.cityOf) found.push(spot);
  return [{ list, spot, thing: {
    ...(l.prefix ? { source: CURATED, key: l.prefix + qid } : ours.get(qid) ?? { source: WIKIDATA, key: qid }), qid, name, place: countries.map((c) => countryName.of(c)).join(" and "), lat: at?.lat ?? null, lng: at?.lng ?? null, countries, city: null,
    aliases: [...new Set([item.name ?? "", ...(says?.values() ?? []), ...item.aliases])].filter((a) => a.length >= 3 && a.length <= 60 && a !== name).slice(0, 5),
    attributes: { wikidata: qid, ...(l.what && { landmark_type: l.what }), ...(list === "waterfalls" && m && m > 1 && { height_m: Math.round(m) }), ...(list === "mountains" && above.get(qid)! > 0 && { height_m: Math.round(above.get(qid)!) }), ...(list === "long-distance-walks" && km && km > 3000 && { length_km: Math.round(km / 1000) }), ...(list === "museums" && about(item) && { museum_type: about(item) }), ...(closed && { closed }) },
    score: pages.get(qid) ?? 0,
  } }];
});
const cities = unknownCities(facts, found), cityOf = cityFinder({ ...facts, cities: [...facts.cities, ...cities.map((c) => ({ ...c, countries: [c.country], names: new Set([c.name]) }))] });
for (const { list, thing, spot } of things) {
  const city = spot && LISTS[list].cityOf ? cityOf(spot.item, spot.at, spot.country) : null;
  if (city && !NOT_LINKED.has(city.qid)) thing.city = city.qid;
  if (city) thing.place = `${city.name}, ${thing.place}`;
}
console.log(`Without a spot, name or country: ${lost.join("; ")}`);

/** Cities that are live under another of their Wikidata ids. */
const CITY: Record<string, string> = { Q8745: "Q12401887" /* Vigo */, Q3376: "Q33721822" /* Trento */ };
/** What is on the list stays as it is: nothing here says anything new about it. */
const stub = (l: Live): WaitingThing => ({ source: l.source, key: l.key, qid: l.qid || null, name: l.name, place: "", lat: null, lng: null, countries: [], city: null, aliases: [], attributes: { ...(l.closed && { closed: l.closed }), ...(l.reopens && { reopens: l.reopens }) }, score: 0 });
async function write(slug: string, file: Omit<WaitingFile, "builtAt" | "questions" | "groups" | "things">, fresh: WaitingThing[]) {
  const on = live[slug], known = new Set(on.flatMap((l) => [`${l.source} ${l.key}`, l.qid && `qid ${l.qid}`])), names = new Map(on.map((l) => [l.name.toLowerCase(), l]));
  const add = fresh.filter((t) => !known.has(`${t.source} ${t.key}`) && !(t.qid && known.has(`qid ${t.qid}`))).map((t) => ({ ...t, city: CITY[t.city ?? ""] ?? t.city }));
  for (const t of add) { const same = names.get(t.name.toLowerCase()); if (same) console.log(`  ${slug}: ${t.name} (${t.key}, ${t.place}) has the name of ${same.key}`); }
  const needed = new Set(add.map((t) => t.city)), out: WaitingFile = { ...file, builtAt: new Date().toISOString(), questions: [], groups: [], cities: file.cities.filter((c) => needed.has(c.qid)), things: [...on.map(stub), ...add] };
  await writeFile(path.join(here, `${slug}.json`), JSON.stringify(out));
  const per: Record<string, number> = {};
  for (const t of add) for (const c of t.countries) per[c] = (per[c] ?? 0) + 1;
  console.log(`${file.name}: ${on.length} stay, ${add.length} new (${Object.entries(per).map((e) => e.join(" ")).join(", ")}), ${add.filter((t) => t.city).length} in a city, ${out.cities.length} new cities, ${add.filter((t) => t.attributes.closed).length} closed`);
}
for (const [slug, l] of Object.entries(LISTS)) {
  const { prefix: _, what: __, cityOf: ___, ...file } = l;
  if (live[slug]) await write(slug, { source: "Wikidata", credit: WIKIDATA_CREDIT, score: "Wikipedia pages", ...file, category: file.category!, cities }, things.filter((t) => t.list === slug).map((t) => t.thing));
}
for (const f of raceFiles) {
  const whole = JSON.parse(await readFile(f, "utf8")) as WaitingFile;
  // Not live yet: the file that waits, with the new ones below it.
  if (whole.key === "lighthouses" || whole.key === "volcanoes") {
    const known = new Set(whole.things.map((t) => t.key)), add = things.filter((t) => t.list === whole.key && !known.has(t.thing.key)).map((t) => t.thing);
    const needed = new Set(add.map((t) => t.city));
    whole.cities.push(...cities.filter((c) => needed.has(c.qid) && !whole.cities.some((x) => x.qid === c.qid)));
    // A closed thing goes under the question about what is gone, as in the rest of the file.
    if (whole.questions.some((q) => q.key === "closed")) for (const t of add) if (t.attributes.closed) t.tags = ["closed"];
    await writeFile(path.join(here, `${whole.key}.json`), JSON.stringify({ ...whole, builtAt: new Date().toISOString(), things: [...whole.things, ...add] }));
    console.log(`${whole.name}: ${whole.things.length} wait, ${add.length} new: ${add.map((t) => `${t.name}${t.attributes.closed ? "†" : ""}`).join("; ")}`);
    continue;
  }
  const { things: races, builtAt: _, questions: __, groups: ___, ...file } = whole;
  await write(file.key === "swims" ? "open-water-swims" : file.key.replaceAll("_", "-"), file, races.filter((t) => ["FR", "DE", "ES", "IT"].includes(t.countries[0])));
}
