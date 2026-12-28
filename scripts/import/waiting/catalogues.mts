import { readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { cityFinder, NOT_LINKED, perItem, readFacts, territoryOf, unknownCities, type Found } from "../catalogues/museums.mts";
import { WIKIDATA, WIKIDATA_CREDIT } from "../types.mts";
import * as wd from "../wikidata.mts";
import type { WaitingFile, WaitingThing } from "./types.mts";

/**
 * Castles, zoos, theme parks and cathedrals that at least five Wikipedias write about (Alex, 27 Dec 2026): a catalogue
 * of each, to look at in the back-end. They open on what somebody logged; the lists with the best known hundred are apart.
 * Writes a file per catalogue for hand-in.mts; those are not kept in the repository.
 *   node scripts/import/waiting/catalogues.mts <ours.tsv>
 * ours.tsv: what we have from another source than Wikidata (Wikidata id, source, key, kind), so that it keeps its own key.
 */
const here = import.meta.dirname, MIN_PAGES = 5;
const ours = new Map<string, { source: string; key: string }>();
// A World Heritage Site before a part of one with the same page.
const lines = (await readFile(process.argv[2], "utf8")).split("\n").filter(Boolean).map((l) => l.split("\t"));
for (const [qid, source, key] of lines.sort((a, b) => Number(a[3] === "whs_component") - Number(b[3] === "whs_component"))) if (!ours.has(qid)) ours.set(qid, { source, key });

const details = (["date", "photos", "companions", "note", "visibility"] as const).map((key, i) => ({ key, place: i ? "button" as const : "first" as const }));
/** The same category as the list with the best known hundred makes, whichever goes live first. */
const place = (key: string, name: string, plural: string, icon: string, hue: string, themes: string[], heading?: string): WaitingFile["category"] =>
  ({ key, primitive: "place", name, plural, ...(heading && { heading }), icon, hue, logged: "Been here", wishlisted: "Want to go", counted: "visited", repeatable: true, themes, details });
const FILES: { file: string; name: string; description: string; category: WaitingFile["category"]; classes: string[]; /** Known by another class only. */ also?: string[]; skip?: RegExp; such: string }[] = [
  { file: "castles", name: "Castles and palaces", description: "Castles and palaces all over the world.", such: "Bastille", classes: ["Q23413", "Q16560", "Q751876"],
    category: place("castle", "Castle", "castles and palaces", "CastleTurret", "travel", ["travel", "culture"], "Castles") },
  { file: "zoos", name: "Zoos and aquariums", description: "Zoos and aquariums all over the world.", such: "Jurong Bird Park", classes: ["Q43501", "Q2281788"], skip: /^(Castle Clinton|Harewood House|Neeltje Jans)$/,
    category: place("zoo", "Zoo", "zoos and aquariums", "PawPrint", "nature", ["travel"], "Zoos") },
  { file: "theme-parks", name: "Theme parks", description: "Theme parks all over the world.", such: "Marineland", classes: ["Q194195", "Q2416723"],
    skip: /^(Ayub National Park|Shin-Yokohama Raumen Museum|Pombia Safari Park|Neeltje Jans)$/, category: place("theme_park", "Theme park", "theme parks", "Star", "lego", ["travel"]) },
  { file: "cathedrals", name: "Cathedrals", description: "Cathedrals all over the world.", such: "Old St Paul's Cathedral", classes: ["Q2977"], also: ["Q12512", "Q48435"],
    category: place("cathedral", "Cathedral", "cathedrals", "Church", "art", ["culture", "travel"], "Architecture") },
];
/** Below castle or theme park at Wikidata, but nobody goes there for that. */
const NOT_ONE = new Set(["Q259037" /* travelling carnival */, "Q3661218" /* casa del fascio */]);

const pages = new Map<string, number>(), on = new Map<string, Set<string>>();
for (const f of FILES) {
  const classes = (await wd.sparql(`SELECT DISTINCT ?c WHERE { VALUES ?top { ${f.classes.map((c) => `wd:${c}`).join(" ")} } ?c wdt:P279* ?top }`)).map((r) => r.c).filter((c) => !NOT_ONE.has(c));
  const mine = new Set<string>();
  for (let i = 0; i < classes.length; i += 200) {
    for (const r of await wd.sparql(`SELECT DISTINCT ?i ?n WHERE { VALUES ?c { ${classes.slice(i, i + 200).map((c) => `wd:${c}`).join(" ")} } ?i wdt:P31 ?c ; wikibase:sitelinks ?n . FILTER(?n >= ${MIN_PAGES}) }`)) { mine.add(r.i); pages.set(r.i, Number(r.n)); }
  }
  for (const r of await perItem(f.also ?? [], "?i wikibase:sitelinks ?n")) { mine.add(r.i); pages.set(r.i, Number(r.n)); }
  on.set(f.file, mine);
  console.log(`${f.name}: ${mine.size} at Wikidata`);
}

const facts = await readFacts(pages);
const LANGUAGES = ["mul", "nl", "de", "fr", "es", "it"], local = new Map<string, { name: string; order: number }>();
for (const { i, l, g } of await perItem([...facts.items.values()].filter((x) => !x.name).map((x) => x.id), "?i rdfs:label ?l BIND(LANG(?l) AS ?g)")) {
  const at = LANGUAGES.indexOf(g), order = at < 0 ? LANGUAGES.length : at;
  if (/\p{Script=Latin}/u.test(l) && order < (local.get(i)?.order ?? 99)) local.set(i, { name: l, order });
}
// Wikidata puts an end on a castle that lost its lord and a cathedral that burned down once, though they stand today. Of those
// only what is gone counts: a destroyed building, or demolished and nothing else since. A zoo or theme park with an end is shut.
const DEMOLISHED = "Q56556915", state = new Map<string, Set<string>>();
for (const { i, x } of await perItem([...facts.items.values()].filter((x) => wd.hasEnded(x)).map((x) => x.id), "{ ?i wdt:P5816 ?x } UNION { ?i wdt:P31 wd:Q19860854 BIND(\"gone\" AS ?x) }")) state.set(i, (state.get(i) ?? new Set()).add(x));
const shuts = new Set([...on.get("zoos")!, ...on.get("theme-parks")!]);
function closedSince(item: wd.Item): string | null {
  const s = state.get(item.id);
  if (!wd.hasEnded(item) || !(shuts.has(item.id) || s?.has("gone") || (s?.size === 1 && s.has(DEMOLISHED)))) return null;
  const year = Math.max(...wd.END_PROPERTIES.flatMap((p) => wd.values(item, p)).map((v) => Number(/^\d{4}/.exec(v)?.[0] ?? 0)));
  return year >= 1800 ? String(year) : "yes";
}
const rows: { thing: WaitingThing; found: Found }[] = [], lost = { name: 0, spot: 0, country: 0 };
for (const item of facts.items.values()) {
  const name = item.name ?? local.get(item.id)?.name, at = wd.coordinates(item), territory = territoryOf(item, facts.above);
  const countries = territory ? [territory] : [...new Set(wd.values(item, "P17").flatMap((id) => facts.isoByCountry.get(id) ?? []))];
  // Without a spot or one country nobody can find it.
  if (!name) { lost.name++; continue; }
  if (!at) { lost.spot++; continue; }
  if (countries.length !== 1) { lost.country++; continue; }
  const closed = closedSince(item);
  rows.push({
    found: { item, at, country: countries[0] },
    thing: {
      ...(ours.get(item.id) ?? { source: WIKIDATA, key: item.id }), qid: item.id, name, place: "", lat: at.lat, lng: at.lng, countries, city: null,
      aliases: item.aliases.filter((a) => a.length >= 3 && a.length <= 60).slice(0, 6), attributes: { wikidata: item.id, ...(closed && { closed }) },
      score: pages.get(item.id)!, tags: closed ? ["closed"] : [], group: item.name ? undefined : "local",
    },
  });
}
console.log(`Left out: ${lost.name} without a name, ${lost.spot} without a spot, ${lost.country} not in one country`);
const found = rows.map((r) => r.found), cities = unknownCities(facts, found);
const cityOf = cityFinder({ ...facts, cities: [...facts.cities, ...cities.map((c) => ({ ...c, countries: [c.country], names: new Set([c.name]) }))] });
const countryName = new Intl.DisplayNames("en", { type: "region" });
for (const { thing, found: spot } of rows) {
  const city = cityOf(spot.item, spot.at, spot.country);
  if (city && !NOT_LINKED.has(city.qid)) thing.city = city.qid;
  thing.place = [city?.name, countryName.of(thing.countries[0])].filter(Boolean).join(", ");
}
rows.sort((a, b) => b.thing.score - a.thing.score || a.thing.key.localeCompare(b.thing.key));

const builtAt = new Date().toISOString(), all = new Set<string>();
for (const f of FILES) {
  const seen = new Set<string>();
  const things = rows.map((r) => r.thing).filter((t) => {
    if (!on.get(f.file)!.has(t.qid!) || f.skip?.test(t.name) || seen.has(`${t.source} ${t.key}`)) return false;
    seen.add(`${t.source} ${t.key}`); all.add(t.qid!);
    return true;
  });
  const needed = new Set(things.map((t) => t.city));
  const file: WaitingFile = {
    key: f.file.replace(/-/g, "_"), name: f.name, description: f.description, source: "Wikidata", credit: WIKIDATA_CREDIT, builtAt, score: "Wikipedia pages", order: "near", category: f.category, yoursFirst: true,
    questions: [
      { key: "pages", kind: "score", label: "Wikipedia pages, at least", options: [5, 8, 12], start: 5 },
      { key: "closed", kind: "tag", label: "Closed or gone", on: "Keep, marked closed", off: "Leave off", start: "on", things: "closed places", such: f.such },
    ],
    groups: [{ key: "local", label: "No name in English", on: "Use local name", start: "on" }],
    cities: cities.filter((c) => needed.has(c.qid)), things,
  };
  await writeFile(path.join(here, `${f.file}.json`), JSON.stringify(file));
  const n = (what: (t: WaitingThing) => unknown) => things.filter(what).length;
  console.log(`${f.name}: ${things.length}, ${n((t) => t.tags?.length)} closed, ${n((t) => t.group)} without an English name, ${n((t) => t.city)} in a city, ${n((t) => t.source !== WIKIDATA)} we have under another key; from 8 pages ${n((t) => t.score >= 8)}, from 12 ${n((t) => t.score >= 12)}`);
}
console.log(`${all.size} places together`);
