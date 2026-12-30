import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { cityFinder, kilometres, NOT_LINKED, perItem, readFacts, territoryOf, unknownCities, type Found } from "../catalogues/museums.mts";
import { WIKIDATA, WIKIDATA_CREDIT } from "../types.mts";
import * as wd from "../wikidata.mts";
import type { WaitingFile, WaitingThing } from "./types.mts";

/**
 * Catalogues for the theme Nature (Alex, 30 Dec 2026): mountains, volcanoes, waterfalls and lighthouses, to look at in the
 * back-end. What enough Wikipedias write about, and in the UK, Belgium, South Africa and the Netherlands also what only a
 * local one does (rule 8 for content: deeper in our launch countries). Birds and the short lists are in nature-lists.mts.
 *   node scripts/import/waiting/nature.mts <ours.tsv> <name> [ids.json]
 * ids.json: [Wikidata id, pages, in a launch country] per thing, to go on after the service stopped halfway.
 * ours.tsv: what we have from another source than Wikidata (Wikidata id, source, key, kind), so that it keeps its own key.
 */
type Catalogue = {
  name: string; description: string; category: WaitingFile["category"]; under?: string; /** What sort of landmark, shown on its page. */ what?: string; icon?: string; hue?: string; words: string;
  /** Class at Wikidata, everything below it included. */ top: string;
  /** Wikipedias that write about it, and what the back-end can choose. */ pages: number[];
  /** Classes to look for in the launch countries, with the least number of pages there. */ local: [string, number][];
  /** The property with its height in metres. */ height: string;
  /** Not what somebody would tick here. */ not?: string[]; cities?: boolean; such: string;
};
const details = (["date", "photos", "companions", "note", "visibility"] as const).map((key, i) => ({ key, place: i ? "button" as const : "first" as const }));
const RANGES = ["Q46831", "Q2624046", "Q1437459", "Q740445"], UNDER_WATER = ["Q674775", "Q503269", "Q193457"];
const LANDMARK: WaitingFile["category"] = { key: "wonder" };
const CATALOGUES: Record<string, Catalogue> = {
  mountains: { name: "Mountains", description: "Mountains and hills all over the world.", under: "walk", words: "mountains, summits, peaks, hills, hiking, climbing", such: "",
    category: { key: "mountain", primitive: "place", name: "Mountain", plural: "mountains", shown_under: "walk", icon: "Mountains", hue: "nature", logged: "Climbed", wishlisted: "Want to climb", counted: "climbed", repeatable: true, themes: ["travel", "sports"], details },
    top: "Q8502", pages: [15, 20, 30], local: [["Q8502", 2], ["Q54050", 3]], height: "P2044", not: RANGES },
  volcanoes: { name: "Volcanoes", description: "Volcanoes all over the world, on land.", category: LANDMARK, what: "Volcano", icon: "Mountains", hue: "motor", words: "volcanoes, craters, lava, eruptions", such: "",
    top: "Q8072", pages: [5, 10, 20], local: [["Q8072", 1]], height: "P2044", not: UNDER_WATER },
  waterfalls: { name: "Waterfalls", description: "Waterfalls all over the world.", category: LANDMARK, what: "Waterfall", icon: "Waves", hue: "travel", words: "waterfalls, falls, cascades", such: "Guaíra Falls",
    top: "Q34038", pages: [3, 5, 10], local: [["Q34038", 1]], height: "P2048" },
  lighthouses: { name: "Lighthouses", description: "Lighthouses all over the world.", category: LANDMARK, what: "Lighthouse", icon: "Lighthouse", hue: "motor", words: "lighthouses, beacons, vuurtorens, coast", such: "Lighthouse of Alexandria",
    top: "Q39715", pages: [3, 5, 10], local: [["Q39715", 1]], height: "P2048", cities: true },
};
/** Low countries have low hills: there one with two pages counts. */
const FROM: Record<string, number> = { Q55: 2 };
/** Places that belong to a country without counting for it: country, territory, its middle and how many kilometres around that. */
const TERRITORIES: [string, string, number, number, number][] = [
  ["GB", "AI", 18.2, -63.05, 30], ["GB", "BM", 32.3, -64.8, 40], ["GB", "FK", -51.7, -59.2, 250], ["GB", "GG", 49.55, -2.45, 40], ["GB", "GI", 36.13, -5.35, 6],
  ["GB", "IM", 54.23, -4.55, 32], ["GB", "JE", 49.21, -2.13, 20], ["GB", "KY", 19.5, -80.6, 130], ["GB", "MS", 16.74, -62.19, 15], ["GB", "SH", -15.95, -5.7, 60], ["GB", "SH", -7.95, -14.36, 40], ["GB", "SH", -37.1, -12.4, 120], ["GB", "SH", -40.35, -9.9, 60],
  ["GB", "TC", 21.8, -71.8, 110], ["GB", "VG", 18.5, -64.5, 45], ["FR", "BL", 17.9, -62.83, 9], ["FR", "GF", 4, -53, 330], ["FR", "GP", 16.2, -61.5, 75],
  ["FR", "MF", 18.08, -63.06, 9], ["FR", "MQ", 14.65, -61, 45], ["FR", "NC", -21.3, 165.5, 450], ["FR", "PF", -15, -145, 2400], ["FR", "PM", 46.95, -56.3, 40],
  ["FR", "RE", -21.12, 55.53, 50], ["FR", "WF", -13.8, -177.2, 200], ["FR", "YT", -12.83, 45.15, 40], ["US", "AS", -14.3, -170.7, 300], ["US", "GU", 13.45, 144.78, 40],
  ["US", "MP", 17.5, 145.5, 420], ["US", "PR", 18.2, -66.4, 125], ["US", "VI", 18.05, -64.8, 48], ["NL", "AW", 12.52, -69.97, 25], ["NL", "BQ", 12.18, -68.28, 30],
  ["NL", "BQ", 17.55, -63.1, 32], ["NL", "CW", 12.17, -69, 45], ["NL", "SX", 18.04, -63.07, 9], ["DK", "FO", 62, -6.9, 90], ["DK", "GL", 72, -40, 1500],
  ["AU", "CC", -12.17, 96.83, 40], ["AU", "CX", -10.48, 105.63, 30], ["AU", "NF", -29.03, 167.95, 20], ["NZ", "CK", -16, -160, 900], ["NZ", "NU", -19.05, -169.87, 40],
  ["CN", "HK", 22.35, 114.15, 38], ["CN", "MO", 22.16, 113.56, 8], ["FI", "AX", 60.2, 20, 60],
];
/** Far islands that are no place of ours: what stands there ticks no country. What it says as the place: country, name, latitude, longitude, kilometres. */
const REMOTE: [string, string, number, number, number][] = [
  ["GB", "South Georgia", -54.4, -36.7, 250],
  ["GB", "South Sandwich Islands", -57.8, -26.7, 350],
  ["GB", "Pitcairn Islands", -25, -129.5, 350],
  ["FR", "French Southern Territories", -49.4, 69.5, 300],
  ["FR", "French Southern Territories", -46.4, 52, 150],
  ["FR", "French Southern Territories", -38.3, 77.5, 150],
  ["NO", "Svalbard", 78.5, 17, 500],
  ["NO", "Jan Mayen", 71, -8.4, 80],
  ["NO", "Bouvet Island", -54.4, 3.4, 50],
  ["AU", "Heard Island", -53.1, 73.5, 80],
];
/** Streets, moors, ranges and hills under water that Wikidata calls a hill, among the smaller ones of the launch countries. */
const NO_HILL = new Set(["Marlboroughstraat", "Coudenberg - Koudenberg", "Eyserbosweg", "Bosgat", "Den Ast", "Stationsberg", "Gracht Burggraaf", "Hanenburg", "Motte Montferland", "Hoog Moersbergen", "Buunerbult", "Saddleworth Moor", "Tower Hill", "Ludgate Hill", "Campden Hill", "Duppas Hill", "Richmond Hill", "Goonhilly Downs", "Braunton Burrows", "Desert of Wales", "Standedge", "Slochd Summit", "Northala Fields", "Adams Seamount", "Waboomberge", "Slanghoekberge", "Gifberge", "Pella se Berge", "Nuweveld Mountains", "Biggarsberg", "Swartkrans", "Rietfontein", "Platfontein", "Mulciber", "Foudland Hills", "Hoge Berg", "Owen Bank"]);
/** The language of a country, for a name that nobody translated. */
const SPEAKS: Record<string, string> = { NO: "nb", IS: "is", SE: "sv", DK: "da", FI: "fi", ES: "es", IT: "it", FR: "fr", DE: "de", AT: "de", PT: "pt", BR: "pt", MX: "es", CL: "es", AR: "es", PE: "es", CO: "es", EC: "es", BE: "nl", NL: "nl", ZA: "af", SK: "sk", CZ: "cs", PL: "pl", SI: "sl", HR: "hr", RO: "ro", HU: "hu", EE: "et", LV: "lv", LT: "lt", TR: "tr", ID: "id", VN: "vi", US: "en", GB: "en" };
const LOCAL: Record<string, string[]> = { Q145: ["en"], Q31: ["nl", "fr", "en"], Q55: ["nl", "en"], Q258: ["en", "af"] };

const here = import.meta.dirname, [, , oursFile, which, idsFile] = process.argv, c = CATALOGUES[which];
if (!c) throw new Error(`Usage: node nature.mts <ours.tsv> <${Object.keys(CATALOGUES).join("|")}>`);
const ours = new Map<string, { source: string; key: string }>();
const lines = (await readFile(oursFile, "utf8")).split("\n").filter(Boolean).map((l) => l.split("\t"));
// A World Heritage Site before a part of one with the same page.
for (const [qid, source, key] of lines.sort((a, b) => Number(a[3] === "whs_component") - Number(b[3] === "whs_component"))) if (!ours.has(qid)) ours.set(qid, { source, key });

// The order is told to the service, which picks one that runs out of time by itself.
const ORDER = 'hint:Query hint:optimizer "None" .', least = Math.min(...c.pages);
const pages = new Map<string, number>(), near = new Set<string>();
if (idsFile) for (const [i, n, close] of JSON.parse(await readFile(idsFile, "utf8")) as [string, number, boolean][]) { pages.set(i, n); if (close) near.add(i); }
else for (const r of await wd.sparql(`SELECT DISTINCT ?i ?n WHERE { ${ORDER} ?c wdt:P279* wd:${c.top} . ?i wdt:P31 ?c . ?i wikibase:sitelinks ?n . FILTER(?n >= ${least}) }`)) pages.set(r.i, Number(r.n));
if (!idsFile) for (const [country, wikis] of Object.entries(LOCAL)) for (const wiki of wikis) for (const [kind, from] of c.local) {
  for (const r of await wd.sparql(`SELECT ?i ?n WHERE { ${ORDER} ?i wdt:P31 wd:${kind} . ?i wdt:P17 wd:${country} . ?i wikibase:sitelinks ?n . FILTER(?n >= ${Math.min(from, FROM[country] ?? from)}) ?a schema:about ?i ; schema:isPartOf <https://${wiki}.wikipedia.org/> }`)) { pages.set(r.i, Number(r.n)); near.add(r.i); }
}
console.log(`${c.name}: ${pages.size} at Wikidata, ${[...pages].filter(([i, n]) => near.has(i) && n < least).length} only for a launch country`);

const facts = await readFacts(pages);
const high = new Map((await perItem([...pages.keys()], `?i p:${c.height}/psn:${c.height}/wikibase:quantityAmount ?h`)).map((r) => [r.i, Math.round(Number(r.h))]));
const LANGUAGES = ["mul", "nl", "af", "de", "es", "fr", "it"], labels = new Map<string, { name: string; lang: string }[]>();
for (const { i, l, g } of await perItem([...facts.items.values()].filter((x) => !x.name).map((x) => x.id), "?i rdfs:label ?l BIND(LANG(?l) AS ?g)")) if (/\p{Script=Latin}/u.test(l)) labels.set(i, [...(labels.get(i) ?? []), { name: l, lang: g }]);
const localName = (id: string, country?: string) => { const order = (g: string) => (g === SPEAKS[country ?? ""] ? -1 : LANGUAGES.includes(g) ? LANGUAGES.indexOf(g) : 9); return labels.get(id)?.toSorted((x, y) => order(x.lang) - order(y.lang))[0]?.name; };
const gone = new Set((await perItem([...facts.items.values()].filter((x) => wd.hasEnded(x)).map((x) => x.id), "{ ?i wdt:P5816 wd:Q56556915 } UNION { ?i wdt:P31 wd:Q19860854 }")).map((r) => r.i));
const rows: { thing: WaitingThing; found: Found; remote?: string }[] = [], lost: Record<string, string[]> = { name: [], spot: [], country: [], other: [] };
for (const item of facts.items.values()) {
  // The crater of Vulcano, which is the island as well.
  if (item.id === "Q1648022") continue;
  const at = wd.coordinates(item), first = [...new Set(wd.values(item, "P17").flatMap((id) => facts.isoByCountry.get(id) ?? []))];
  const remote = (at ? REMOTE : []).find(([of, , lat, lng, km]) => first.includes(of) && kilometres(at!, { lat, lng }) <= km)?.[1], small = pages.get(item.id)! < least;
  const territory = territoryOf(item, facts.above) ?? (at && TERRITORIES.find(([of, , lat, lng, km]) => first.includes(of) && kilometres(at, { lat, lng }) <= km)?.[1]);
  const countries = remote ? [] : territory ? [territory] : first, name = item.name ?? localName(item.id, countries[0]);
  if (!name) { lost.name.push(item.id); continue; }
  if (wd.values(item, "P31").some((k) => c.not?.includes(k))) { lost.other.push(name); continue; }
  // The extra depth is for the country itself, not for the peaks of South Georgia.
  if (small && (remote || NO_HILL.has(name))) { lost.other.push(name); continue; }
  if (!at) { lost.spot.push(name); continue; }
  // A summit or a waterfall can stand on a border.
  // Antarctica belongs to nobody.
  if (countries.length > 3 || (!countries.length && !remote && at.lat > -60)) { lost.country.push(name); continue; }
  const year = gone.has(item.id) ? Math.max(0, ...wd.END_PROPERTIES.flatMap((p) => wd.values(item, p)).map((v) => Number(/^\d{4}/.exec(v)?.[0] ?? 0))) : null;
  const closed = year === null ? null : year >= 1800 ? String(year) : "yes", h = high.get(item.id), score = pages.get(item.id)!;
  rows.push({
    found: { item, at, country: countries[0] ?? "AQ" }, remote,
    thing: {
      ...(ours.get(item.id) ?? { source: WIKIDATA, key: item.id }), qid: item.id, name: name.replace(/, (?!upper|lower).*$/, "").replace(/ ?\([^)]+\)$/, "").replace(/^\p{Ll}/u, (l) => l.toUpperCase()), place: "", lat: at.lat, lng: at.lng, countries, city: null,
      aliases: item.aliases.filter((a) => a.length >= 3 && a.length <= 60).slice(0, 4), attributes: { wikidata: item.id, ...(c.what && { landmark_type: c.what }), ...(h && h > 0 && h < (which === "lighthouses" ? 150 : 8900) && { height_m: h }), ...(closed && { closed }) },
      score, tags: closed ? ["closed"] : [], group: score < least ? "launch" : item.name ? undefined : "local",
    },
  });
}
// The lists that are part of Mountains say the name and height as their makers do.
for (const [list, qid, pick, , , , height] of (await readFile(path.join(here, "nature-candidates.tsv"), "utf8")).split("\n").map((l) => l.split("\t"))) {
  const thing = (list === "wainwrights" || list === "seven-summits") && rows.find((r) => r.thing.qid === qid)?.thing;
  if (!thing) continue;
  if (thing.name !== pick) Object.assign(thing, { name: pick, aliases: [thing.name, ...thing.aliases.filter((a) => a !== pick)].slice(0, 5) });
  if (Number(height)) thing.attributes.height_m = Number(height);
}
console.log(`Left out: ${Object.entries(lost).map(([k, v]) => `${v.length} ${k} (${v.slice(0, 12).join(", ")})`).join("; ")}`);
const found = rows.map((r) => r.found), cities = c.cities ? unknownCities(facts, found) : [];
const cityOf = cityFinder({ ...facts, cities: [...facts.cities, ...cities.map((x) => ({ ...x, countries: [x.country], names: new Set([x.name]) }))] });
const countryName = new Intl.DisplayNames("en", { type: "region" });
for (const { thing, found: spot, remote } of rows) {
  const city = c.cities ? cityOf(spot.item, spot.at, spot.country) : null;
  if (city && !NOT_LINKED.has(city.qid)) thing.city = city.qid;
  thing.place = [city?.name, thing.countries.map((k) => countryName.of(k)).join(" and ") || (remote ?? "Antarctica")].filter(Boolean).join(", ");
}
rows.sort((a, b) => b.thing.score - a.thing.score || a.thing.key.localeCompare(b.thing.key));
const seen = new Set<string>(), things = rows.map((r) => r.thing).filter((t) => !seen.has(`${t.source} ${t.key}`) && seen.add(`${t.source} ${t.key}`));
const needed = new Set(things.map((t) => t.city)), closed = things.some((t) => t.tags?.length);
const file: WaitingFile = {
  key: which, name: c.name, description: c.description, source: "Wikidata", credit: WIKIDATA_CREDIT, builtAt: new Date().toISOString(), score: "Wikipedia pages", order: "near", category: c.category, under: c.under,
  icon: c.icon, hue: c.hue, themes: which === "mountains" ? ["nature", "travel", "sports"] : ["nature", "travel"], words: c.words, yoursFirst: true, takesMissing: true,
  questions: [{ key: "pages", kind: "score", label: "Wikipedia pages, at least", options: c.pages, start: least },
    ...(closed ? [{ key: "closed", kind: "tag" as const, label: "Gone", on: "Keep, marked closed", off: "Leave off", start: "on" as const, things: "things that are gone", such: c.such }] : [])],
  groups: [{ key: "launch", label: "Smaller ones in the UK, Belgium, South Africa and the Netherlands", on: "Keep all", start: "on" as const }, { key: "local", label: "No name in English", on: "Use local name", start: "on" as const }].filter((g) => things.some((t) => t.group === g.key)),
  cities: cities.filter((x) => needed.has(x.qid)), things,
};
await mkdir(here, { recursive: true });
await writeFile(path.join(here, `${which}.json`), JSON.stringify(file));
const n = (what: (t: WaitingThing) => unknown) => things.filter(what).length;
console.log(`${c.name}: ${things.length}; ${c.pages.map((p) => `from ${p} pages ${n((t) => t.score >= p)}`).join(", ")}; launch ${n((t) => t.group === "launch")}, GB ${n((t) => t.countries.includes("GB"))} BE ${n((t) => t.countries.includes("BE"))} NL ${n((t) => t.countries.includes("NL"))} ZA ${n((t) => t.countries.includes("ZA"))}; ${n((t) => t.group === "local")} local name, ${n((t) => t.attributes.height_m)} with height, ${n((t) => t.city)} in a city, ${n((t) => t.source !== WIKIDATA)} ours, ${n((t) => t.countries.length > 1)} on a border, ${n((t) => t.attributes.closed)} gone`);
