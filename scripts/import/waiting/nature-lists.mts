import { readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { perItem } from "../catalogues/museums.mts";
import { CURATED, WIKIDATA, WIKIDATA_CREDIT, type Credit } from "../types.mts";
import * as wd from "../wikidata.mts";
import type { ContentCheck, WaitingFile, WaitingThing } from "./types.mts";

/**
 * The lists of the theme Nature that are no places by class (Alex, 30 Dec 2026): the catalogue Birds with a part per launch
 * country, the constellations, Seven Summits and Wainwrights as parts of Mountains (nature.mts), and two sets of five animals. What is on Animals beside the birds: animals.mts.
 * Which things: nature-candidates.tsv, and for Birds every living species that at least 30 Wikipedias write about.
 * A bird has no countries on purpose: seeing one in Belgium is not being on every place it lives.
 *   node scripts/import/waiting/nature-lists.mts <ours.tsv> [birds.json]
 * birds.json: rows of the first question (i, n), when the service has no time for it.
 */
const here = import.meta.dirname, MIN_PAGES = 30;
const ours = new Map((await readFile(process.argv[2], "utf8")).split("\n").filter(Boolean).map((l) => l.split("\t")).reverse().map(([qid, source, key]) => [qid, { source, key }]));
const rows = (await readFile(path.join(here, "nature-candidates.tsv"), "utf8")).split("\n").filter((l) => l && !l.startsWith("#")).map((l) => l.split("\t"))
  .map(([list, qid, name, other, lat, lng, height, rank, how]) => ({ list, qid, name, other: other.split("|").filter(Boolean), lat: lat ? Number(lat) : null, lng: lng ? Number(lng) : null, height: Number(height) || null, rank: Number(rank), how }));
const slug = (s: string) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");

// ── Birds
const kept = process.argv[3];
const world = new Map((kept ? (JSON.parse(await readFile(kept, "utf8")) as Record<string, string>[]).filter((r) => Number(r.n) >= MIN_PAGES) : await wd.sparql(`SELECT DISTINCT ?i ?n WHERE { ?i wdt:P171* wd:Q5113 ; wdt:P105 wd:Q7432 ; wikibase:sitelinks ?n . FILTER(?n >= ${MIN_PAGES}) }`)).map((r) => [r.i, Number(r.n)]));
const inCountry = rows.filter((r) => r.list.startsWith("birds-")), ids = [...new Set([...world.keys(), ...inCountry.map((r) => r.qid)])];
const pages = new Map((await perItem(ids, "?i wikibase:sitelinks ?n")).map((r) => [r.i, Number(r.n)]));
// Nobody sees a dodo: extinct, or known from fossils only.
const extinct = new Set((await perItem(ids, "{ ?i wdt:P141 wd:Q237350 } UNION { ?i wdt:P31 wd:Q23038290 }")).map((r) => r.i));
const latin = new Map((await perItem(ids, "?i wdt:P225 ?s")).map((r) => [r.i, r.s]));
const title = new Map((await perItem(ids, "?a schema:about ?i ; schema:isPartOf <https://en.wikipedia.org/> ; schema:name ?t")).map((r) => [r.i, r.t.replace(/ \([^)]+\)$/, "")]));
const labels = new Map<string, Record<string, string>>();
for (const { i, l, g } of await perItem(ids, '?i rdfs:label ?l FILTER(LANG(?l) IN ("en", "nl", "af")) BIND(LANG(?l) AS ?g)')) labels.set(i, { ...labels.get(i), [g]: l });
const said = new Map<string, string[]>();
for (const r of inCountry) said.set(r.qid, [...(said.get(r.qid) ?? []), r.name]);
const AMERICAN = /\b(loon|jaeger|brant|longspur|phalarope|gray)\b/i;
const capital = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
const nameless: string[] = [], birds = new Map<string, WaitingThing>();
for (const id of ids) {
  if (extinct.has(id)) continue;
  const science = latin.get(id) ?? "", isName = (s?: string): s is string => !!s && s.toLowerCase() !== science.toLowerCase();
  // A diver, not a loon: where Wikipedia uses the American name, the British list has ours.
  const british = AMERICAN.test(title.get(id) ?? "") ? said.get(id)?.[0] : undefined;
  const name = [british, title.get(id), said.get(id)?.[0], labels.get(id)?.en].find(isName);
  if (!name) { nameless.push(science || id); continue; }
  const aliases = [...new Map([science, title.get(id), ...(said.get(id) ?? []), labels.get(id)?.nl, labels.get(id)?.af].filter((s): s is string => !!s && s.toLowerCase() !== name.toLowerCase()).map((s) => [s.toLowerCase(), capital(s)])).values()];
  birds.set(id, { ...(ours.get(id) ?? { source: WIKIDATA, key: id }), qid: id, name: capital(name), place: "", lat: null, lng: null, countries: [], city: null, aliases: aliases.slice(0, 5),
    attributes: { wikidata: id, ...(science && { latin_name: science }), animal_groups: ["Birds"] }, score: pages.get(id) ?? 0, ...((pages.get(id) ?? 0) < MIN_PAGES && { group: "launch" }) });
}
console.log(`Birds: ${birds.size}, ${extinct.size} extinct left out, ${nameless.length} without an English name (${nameless.slice(0, 8).join(", ")})`);
const birdsOf = (list: string) => inCountry.filter((r) => r.list === list && birds.has(r.qid)).sort((a, b) => Number(a.how === "rare") - Number(b.how === "rare") || a.rank - b.rank)
  .map((r, i): WaitingThing => { return { ...birds.get(r.qid)!, group: undefined, rank: i + 1 }; });

// ── The rest
const others = rows.filter((r) => !r.list.startsWith("birds-"));
const known = new Map((await perItem([...new Set(others.map((r) => r.qid).filter(Boolean))], "?i wikibase:sitelinks ?n")).map((r) => [r.i, Number(r.n)]));
const COUNTRIES: Record<string, string[]> = { Q513: ["NP", "CN"], Q39739: ["AR"], Q130018: ["US"], Q7296: ["TZ"], Q43105: ["RU"], Q163758: [], Q1045888: ["ID"] };
const countryName = new Intl.DisplayNames("en", { type: "region" });
const SORTS: Record<string, string[]> = { Q9324400: ["Mammals"], Q610212: ["Birds"], Q640955: ["Reptiles"], Q231439: ["Insects"], Q641142: ["Insects"] };
const things = (list: string, kind: string) => others.filter((r) => r.list === list).map((r): WaitingThing => {
  const countries = list === "wainwrights" ? ["GB"] : COUNTRIES[r.qid] ?? [];
  return {
    ...(ours.get(r.qid) ?? (r.qid ? { source: WIKIDATA, key: r.qid } : { source: CURATED, key: `${kind}/${slug([r.name, ...r.other].join(" "))}` })), qid: r.qid || null, name: r.name,
    place: list === "wainwrights" ? "Lake District, United Kingdom" : r.qid === "Q163758" ? "Antarctica" : countries.map((c) => countryName.of(c)).join(" and "),
    lat: r.lat, lng: r.lng, countries, city: null, aliases: r.other, rank: r.rank, score: known.get(r.qid) ?? 0,
    attributes: { ...(r.qid && { wikidata: r.qid }), ...(r.height && { height_m: r.height }), ...(list === "wainwrights" && { area: "Lake District" }), ...(list === "constellations" && { means: r.other[0] }), ...((SORTS[r.qid] || kind === "animal") && { animal_groups: SORTS[r.qid] ?? ["Mammals"] }) },
  };
});

const details = (["date", "photos", "companions", "note", "visibility"] as const).map((key, i) => ({ key, place: i ? "button" as const : "first" as const }));
const ANIMAL: WaitingFile["category"] = { key: "animal" }, MOUNTAIN: WaitingFile["category"] = { key: "mountain" };
const CONSTELLATION: WaitingFile["category"] = { key: "constellation", primitive: "work", name: "Constellation", plural: "constellations", heading: "Stargazing", icon: "Star", hue: "book", logged: "Seen", wishlisted: "Want to see",
  counted: "seen", repeatable: true, themes: ["nature"], details, words: "stars, constellations, night sky, astronomy, stargazing, zodiac" };
const rules = (c: Partial<ContentCheck> & Pick<ContentCheck, "changes">): ContentCheck => ({ part_of: null, bigger: null, famous: false, picked_by: null, picked_url: null, missing: false, ...c });
const from = (attribution: string, sourceUrl: string, licence: string | null = null): Credit => ({ attribution: `${attribution}. Names from Wikidata`, licence, sourceUrl });
type List = Pick<WaitingFile, "key" | "name" | "description" | "category" | "things"> & Partial<WaitingFile> & { size?: number };
const partOf = (slugOf: string, famous: boolean) => ({ partOf: slugOf, famous });
const birdList = (iso: string, name: string, where: string, by: string, url: string): List => ({
  key: `birds_${iso}`, name, description: `Every bird on the official list of ${where}. Rare visitors come last.`, category: ANIMAL, under: "animal", ...partOf("animals", false), order: "rank", source: `${by}, from Wikipedia's list`, credit: from(by, url),
  words: `birds, birding, birdwatching, ${where}`, check: rules({ part_of: "animals", picked_by: by, picked_url: url, changes: "Once a year, after the committee's report" }), things: birdsOf(`birds-${iso}`) });

const LISTS: List[] = [
  // Never hand this one in by itself: it is the catalogue Animals now, and animals.mts makes its file out of this one and the other animals.
  // No takesMissing, which is for places: a species is added by its name (`byItsName()` in src/lib/missing-words.ts).
  { key: "birds", name: "Birds", description: "Birds from all over the world.", category: ANIMAL, under: "animal", icon: "Bird", yoursFirst: true, score: "Wikipedia pages", source: "Wikidata", words: "birds, birding, birdwatching, ornithology, vogels",
    questions: [{ key: "pages", kind: "score", label: "Wikipedia pages, at least", options: [30, 40, 60], start: 30 }], groups: [{ key: "launch", label: "Less known, but seen in the UK, Belgium, South Africa or the Netherlands", on: "Keep all", start: "on" }],
    things: [...birds.values()].sort((a, b) => b.score - a.score || a.key.localeCompare(b.key)) },
  birdList("gb", "Birds of Great Britain", "Great Britain", "British Ornithologists' Union", "https://bou.org.uk/british-list/"),
  birdList("be", "Birds of Belgium", "Belgium", "Belgian Rare Birds Committee", "https://en.wikipedia.org/wiki/List_of_birds_of_Belgium"),
  birdList("nl", "Birds of the Netherlands", "the Netherlands", "Dutch rarities committee (CDNA)", "https://www.dutchavifauna.nl/"),
  birdList("za", "Birds of South Africa", "South Africa", "BirdLife South Africa", "https://www.birdlife.org.za/"),
  { key: "constellations", name: "Constellations", description: "The 88 constellations of the International Astronomical Union. Some only show from the northern or the southern half of the world.", category: CONSTELLATION, under: "constellation", order: "az", size: 88,
    source: "International Astronomical Union, from Wikipedia's list", credit: from("International Astronomical Union", "https://www.iau.org/public/themes/constellations/"),
    check: rules({ bigger: "none", famous: true, changes: "Not since 1928" }), things: things("constellations", "constellation") },
  { key: "seven_summits", name: "Seven Summits", description: "The highest mountain of each continent, in Reinhold Messner's version, with Puncak Jaya for Oceania.", category: MOUNTAIN, under: "walk", ...partOf("mountains", true), order: "rank", size: 7,
    source: "Wikipedia, with Wikidata", credit: WIKIDATA_CREDIT, check: rules({ part_of: "mountains", famous: true, picked_by: "Reinhold Messner", picked_url: "https://en.wikipedia.org/wiki/Seven_Summits", changes: "Never" }), things: things("seven-summits", "mountain") },
  { key: "wainwrights", name: "Wainwrights", description: "The 214 fells of the Lake District in Alfred Wainwright's Pictorial Guides.", category: MOUNTAIN, under: "walk", ...partOf("mountains", true), order: "rank", size: 214, words: "wainwrights, lake district, fells, hiking, peak bagging",
    source: "Wikipedia's list, with Wikidata", credit: WIKIDATA_CREDIT, check: rules({ part_of: "mountains", famous: true, picked_by: "Alfred Wainwright", picked_url: "https://en.wikipedia.org/wiki/List_of_Wainwrights", changes: "Never" }), things: things("wainwrights", "mountain") },
  { key: "little_five", name: "The Little Five", description: "The small ones of a safari in South Africa, each named after one of the Big Five.", category: ANIMAL, under: "animal", order: "rank", size: 5, words: "little five, small five, safari, south africa",
    source: "South African Tourism, with Wikidata", credit: from("South African Tourism", "https://southafrica.net/gl/en/travel/article/little-5-safari"),
    ...partOf("animals", false), check: rules({ part_of: "animals", picked_by: "South African Tourism", picked_url: "https://southafrica.net/gl/en/travel/article/little-5-safari", changes: "Never" }), things: things("little-five", "animal") },
  { key: "dutch_big_five", name: "Dutch Big Five", description: "Red deer, roe deer, wild boar, beaver and seal.", category: ANIMAL, under: "animal", order: "rank", size: 5, words: "nederlandse big five, grote vijf, netherlands, wildlife",
    source: "NTR Schooltv, with Wikidata", credit: from("NTR Schooltv", "https://schooltv.nl/video-item/the-big-five-van-nederland-edelhert-bever-zeehond-ree-en-wild-zwijn"),
    ...partOf("animals", false), check: rules({ part_of: "animals", picked_by: "NTR Schooltv", picked_url: "https://schooltv.nl/video-item/the-big-five-van-nederland-edelhert-bever-zeehond-ree-en-wild-zwijn", changes: "Never" }), things: things("dutch-big-five", "animal") },
];
const builtAt = new Date().toISOString();
for (const { size, ...l } of LISTS) {
  if (size && l.things.length !== size) throw new Error(`${l.name}: ${l.things.length} instead of ${size}`);
  const file: WaitingFile = { source: "Wikidata", credit: WIKIDATA_CREDIT, questions: [], groups: [], cities: [], ...l, builtAt };
  await writeFile(path.join(here, `${l.key.replaceAll("_", "-")}.json`), JSON.stringify(file));
  console.log(`${l.name}: ${l.things.length}${l.groups ? `, ${l.things.filter((t) => t.group).length} only for a launch country` : ""}, ${l.things.filter((t) => t.source !== WIKIDATA).length} not from Wikidata`);
}
