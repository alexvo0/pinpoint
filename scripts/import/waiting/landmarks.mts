import { readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { cityFinder, kilometres, NOT_LINKED, perItem, readFacts, territoryOf, unknownCities, type Found } from "../catalogues/museums.mts";
import { WIKIDATA, WIKIDATA_CREDIT } from "../types.mts";
import * as wd from "../wikidata.mts";
import { countryOn, REMOTE, SPEAKS, TERRITORIES } from "./far-places.mts";
import { landmarkKind } from "./landmark-kinds.mts";
import type { WaitingFile, WaitingThing } from "./types.mts";

/**
 * The catalogue Landmarks (Alex, 30 Dec 2026): sights that at least fifteen Wikipedias write about, and in our launch
 * countries those that fewer do (rule 8 for content). What has a catalogue of its own (castles, cathedrals, museums, zoos,
 * venues, mountains, waterfalls, lighthouses) stays there; a World Heritage Site that is a sight itself comes along.
 * landmarks.tsv holds sights picked by hand, whatever Wikidata files them under and however few pages they have.
 *   node scripts/import/waiting/landmarks.mts <ours.tsv> [ids.json]
 * ours.tsv: every place we have (Wikidata id, source, key, kind), so that nothing gets a second row. World Heritage that is
 * also on Castles or Cathedrals has "castle_or_cathedral" as its kind there, and stays off this one.
 * ids.json: [Wikidata id, pages] per thing, to go on after the service stopped halfway.
 */
const PAGES = 15, LESS_KNOWN = 20;
/** In a launch country, from this many pages: fewer in a small country, about three to four hundred extra in each. */
const LAUNCH: Record<string, number> = { ZA: 3, BE: 5, NL: 5, GB: 9, FR: 9, DE: 9, ES: 9, IT: 11 };
const COUNTRY: Record<string, string> = { ZA: "Q258", BE: "Q31", NL: "Q55", GB: "Q145", FR: "Q142", DE: "Q183", ES: "Q29", IT: "Q38" };
/** Everything below these classes at Wikidata; landmark-kinds.mts says what each thing is, and what is none. */
const TOPS = ("Q12280 Q12518 Q11303 Q4989906 Q5003624 Q179700 Q174782 Q483453 Q82117 Q143912 Q53060 Q16970 Q32815 Q34627 Q44539 Q44613 Q38720 Q839954 Q543654 Q22698 Q1107656 Q39614 Q40080 Q35509 " +
  "Q150784 Q107679 Q736917 Q2143825 Q1785071 Q57821 Q109607 Q12323 Q12516 Q54831 Q7362268 Q474 Q381885 Q863454 Q79007 Q132510 Q330284 Q7138926 Q570116 Q177380 Q83471").split(" ");
/** Gone at Wikidata, but there is something to see: ruins, a memorial, or it was built again. */
const STANDS = new Set("Q5086 Q45368 Q160139 Q1142386 Q283680 Q334303 Q540237 Q522924 Q123140218 Q1577089 Q1756189 Q253210 Q683988 Q200705 Q314088 Q557972".split(" "));
const HAS_ITS_OWN = new Set(["whs", "whs_component", "wonder"]);
const ITS_OWN_CATALOGUE = /\bcastle\b|palace|château|cathedral|national park\b|\bmuseum$|\bzoo\b/i;
/** On the list whatever Wikidata files it under. */
const ALSO = ["Q12501" /* Great Wall */, "Q12506" /* Hagia Sophia */];

const here = import.meta.dirname, [, , oursFile, idsFile] = process.argv;
if (!oursFile) throw new Error("Usage: node landmarks.mts <ours.tsv> [ids.json]");
const ours = new Map<string, { source: string; key: string; kind: string }>();
const lines = (await readFile(oursFile, "utf8")).split("\n").filter(Boolean).map((l) => l.split("\t"));
// A World Heritage Site before a part of one with the same page.
for (const [qid, source, key, kind] of lines.sort((a, b) => Number(a[3] === "whs_component") - Number(b[3] === "whs_component"))) if (!ours.has(qid)) ours.set(qid, { source, key, kind });

const byHand = new Map((await readFile(path.join(here, "landmarks.tsv"), "utf8")).split("\n").filter((l) => /^Q\d/.test(l)).map((l) => l.split("\t")).map(([qid, what, name, country]) => [qid, { what, name, country }]));

const pages = new Map<string, number>();
if (idsFile) for (const [i, n] of JSON.parse(await readFile(idsFile, "utf8")) as [string, number][]) pages.set(i, n);
else {
  const classes = new Set<string>();
  for (const top of TOPS) {
    for (const r of await wd.sparql(`SELECT DISTINCT ?i ?n WHERE { hint:Query hint:optimizer "None" . ?c wdt:P279* wd:${top} . ?i wdt:P31 ?c . ?i wikibase:sitelinks ?n . FILTER(?n >= 5) }`)) pages.set(r.i, Number(r.n));
    for (const r of await wd.sparql(`SELECT DISTINCT ?c WHERE { ?c wdt:P279* wd:${top} }`)) classes.add(r.c);
  }
  for (const [iso, from] of Object.entries(LAUNCH)) for (let n = from; n < 5; n++) {
    for (const r of await wd.sparql(`SELECT ?i ?k WHERE { hint:Query hint:optimizer "None" . ?i wdt:P17 wd:${COUNTRY[iso]} . ?i wikibase:sitelinks ${n} . ?i wdt:P625 ?at . ?i wdt:P31 ?k }`)) if (classes.has(r.k)) pages.set(r.i, n);
  }
  // Fewer than fifteen pages only counts in a launch country, so the others need no further look.
  const few = [...pages].filter(([, n]) => n < PAGES).map(([i]) => i), near = new Set<string>();
  const iso = new Map(Object.entries(COUNTRY).map(([k, q]) => [q, k]));
  for (const { i, c } of await perItem(few, `?i wdt:P17 ?c FILTER(?c IN (${[...iso.keys()].map((q) => `wd:${q}`).join(", ")}))`)) if (pages.get(i)! >= LAUNCH[iso.get(c)!]) near.add(i);
  for (const i of few) if (!near.has(i)) pages.delete(i);
}
for (const r of await perItem([...ALSO, ...byHand.keys()], "?i wikibase:sitelinks ?n")) pages.set(r.i, Number(r.n));
for (const i of pages.keys()) if (ours.has(i) && !HAS_ITS_OWN.has(ours.get(i)!.kind)) pages.delete(i);
for (const [i, { what }] of byHand) if (what === "-") pages.delete(i);
console.log(`${pages.size} to look at`);

const facts = await readFacts(pages);
const LANGUAGES = ["mul", "nl", "af", "de", "es", "fr", "it"], labels = new Map<string, { name: string; lang: string }[]>();
for (const { i, l, g } of await perItem([...facts.items.values()].filter((x) => !x.name).map((x) => x.id), "?i rdfs:label ?l BIND(LANG(?l) AS ?g)")) if (/\p{Script=Latin}/u.test(l)) labels.set(i, [...(labels.get(i) ?? []), { name: l, lang: g }]);
const localName = (id: string, country?: string) => { const order = (g: string) => (g === SPEAKS[country ?? ""] ? -1 : LANGUAGES.includes(g) ? LANGUAGES.indexOf(g) : 9); return labels.get(id)?.toSorted((x, y) => order(x.lang) - order(y.lang))[0]?.name; };
// An end at Wikidata is often that of a monastery or a city, not of what stands there: only what was taken down is gone.
const GONE = /^(destroyed building|demolished|former building|lost )/i;
const demolished = new Set((await perItem([...facts.items.values()].filter((x) => wd.hasEnded(x)).map((x) => x.id), "{ ?i wdt:P5816 wd:Q56556915 } UNION { ?i wdt:P31 wd:Q19860854 }")).map((r) => r.i));
const rows: { thing: WaitingThing; found: Found; remote?: string }[] = [], lost: Record<string, string[]> = { elsewhere: [], sort: [], name: [], spot: [], country: [] };
for (const item of facts.items.values()) {
  const score = pages.get(item.id)!, have = ours.get(item.id), hand = byHand.get(item.id), what = [...new Set((item.claims.P31 ?? []).map((c) => c.value))].map((id) => facts.names.get(id) ?? "");
  const kind = hand?.what ?? landmarkKind(item.id, what, !!have);
  if (!kind) { lost.sort.push(item.name ?? item.id); continue; }
  // Castles, cathedrals and national parks have a catalogue, those that are World Heritage too.
  if (!hand && have?.kind.startsWith("whs") && ITS_OWN_CATALOGUE.test(item.name ?? "")) { lost.elsewhere.push(item.name ?? item.id); continue; }
  const at = wd.coordinates(item), first = hand?.country ? [hand.country] : [...new Set(wd.values(item, "P17").flatMap((id) => facts.isoByCountry.get(id) ?? []))];
  const remote = (at ? REMOTE : []).find(([of, , lat, lng, km]) => first.includes(of) && kilometres(at!, { lat, lng }) <= km)?.[1];
  const territory = territoryOf(item, facts.above) ?? (at && TERRITORIES.find(([of, , lat, lng, km]) => first.includes(of) && kilometres(at, { lat, lng }) <= km)?.[1]);
  // No country at Wikidata, or only one that is gone or in dispute: then the one on our own map, but not for a city that lies under a later one.
  const none = !first.length && !territory && !remote && at && !what.some((w) => /city|town|polis/i.test(w)) ? countryOn(at) : null;
  const countries = remote ? [] : territory ? [territory] : none ? [none] : first, name = hand?.name ?? item.name ?? localName(item.id, countries[0]);
  if (!name) { lost.name.push(item.id); continue; }
  if (!at) { lost.spot.push(name); continue; }
  if (countries.length > 3 || (!countries.length && !remote && at.lat > -60)) { lost.country.push(name); continue; }
  // The extra depth is for the country itself, not for its islands far away.
  if (!hand && score < PAGES && !countries.some((c) => score >= (LAUNCH[c] ?? PAGES))) { lost.country.push(name); continue; }
  const taken = !STANDS.has(item.id) && (demolished.has(item.id) || (wd.hasEnded(item) && what.some((w) => GONE.test(w))));
  const year = taken ? Math.max(0, ...wd.END_PROPERTIES.flatMap((p) => wd.values(item, p)).map((v) => Number(/^\d{4}/.exec(v)?.[0] ?? 0))) : null;
  const closed = year === null ? null : year >= 1800 ? String(year) : "yes";
  rows.push({
    found: { item, at, country: countries[0] ?? "AQ" }, remote,
    thing: {
      source: have?.source ?? WIKIDATA, key: have?.key ?? item.id, qid: item.id, name: name.replace(/ ?\([^)]+\)$/, "").replace(/^\p{Ll}/u, (l) => l.toUpperCase()), place: "", what: kind, lat: at.lat, lng: at.lng, countries, city: null,
      aliases: item.aliases.filter((a) => a.length >= 3 && a.length <= 60).slice(0, 4), attributes: { wikidata: item.id, landmark_type: kind, ...(closed && { closed }) },
      score, tags: [...(closed ? ["closed"] : []), ...(score >= PAGES && score < LESS_KNOWN && !have && !hand && !countries.some((c) => LAUNCH[c]) ? ["less"] : [])], group: hand ? undefined : score < PAGES ? "launch" : item.name ? undefined : "local",
    },
  });
}
console.log(`Left out: ${Object.entries(lost).map(([k, v]) => `${v.length} ${k} (${v.slice(0, k === "elsewhere" ? 300 : 25).join(", ")})`).join("; ")}`);
const found = rows.map((r) => r.found), cities = unknownCities(facts, found);
const cityOf = cityFinder({ ...facts, cities: [...facts.cities, ...cities.map((c) => ({ ...c, countries: [c.country], names: new Set([c.name]) }))] });
const countryName = new Intl.DisplayNames("en", { type: "region" });
for (const { thing, found: spot, remote } of rows) {
  const city = thing.countries.length === 1 ? cityOf(spot.item, spot.at, spot.country) : null;
  if (city && !NOT_LINKED.has(city.qid)) thing.city = city.qid;
  thing.place = [city?.name, thing.countries.map((k) => countryName.of(k)).join(" and ") || (remote ?? "Antarctica")].filter(Boolean).join(", ");
}
rows.sort((a, b) => b.thing.score - a.thing.score || a.thing.key.localeCompare(b.thing.key));
const seen = new Set<string>(), things = rows.map((r) => r.thing).filter((t) => !seen.has(`${t.source} ${t.key}`) && seen.add(`${t.source} ${t.key}`));
const needed = new Set(things.map((t) => t.city));
const file: WaitingFile = {
  key: "landmarks", name: "Landmarks", description: "Sights all over the world: squares, bridges, towers, churches, ruins, parks and more.", source: "Wikidata", credit: WIKIDATA_CREDIT, builtAt: new Date().toISOString(), score: "Wikipedia pages", order: "near",
  category: { key: "wonder" }, words: "landmarks, sights, sightseeing, attractions, monuments, bridges, towers, squares, churches, temples, mosques, ruins, statues, parks, gardens, caves, beaches, things to see", yoursFirst: true, takesMissing: true,
  questions: [
    { key: "less", kind: "tag", label: "Less known, 15 to 19 Wikipedia pages", on: "Keep", off: "Leave off", start: "on", things: "less known sights outside our launch countries", such: things.find((t) => t.tags?.includes("less"))?.name ?? "" },
    { key: "closed", kind: "tag", label: "Gone", on: "Keep, marked closed", off: "Leave off", start: "on", things: "sights that are gone", such: things.find((t) => t.tags?.includes("closed"))?.name ?? "" },
  ],
  groups: [{ key: "launch", label: "Smaller ones in our launch countries", on: "Keep all", start: "on" as const }, { key: "local", label: "No name in English", on: "Use local name", start: "on" as const }].filter((g) => things.some((t) => t.group === g.key)),
  cities: cities.filter((c) => needed.has(c.qid)), things,
};
await writeFile(path.join(here, "landmarks.json"), JSON.stringify(file));
const n = (what: (t: WaitingThing) => unknown) => things.filter(what).length;
console.log(`Landmarks: ${things.length}, ${n((t) => ours.has(t.qid!))} we have; launch ${n((t) => t.group === "launch")} (${Object.keys(LAUNCH).map((c) => `${c} ${n((t) => t.countries.includes(c) && t.group === "launch")} of ${n((t) => t.countries.includes(c))}`).join(", ")}); ${n((t) => t.tags?.includes("less"))} less known, ${n((t) => t.attributes.closed)} gone, ${n((t) => t.group === "local")} local name, ${n((t) => t.city)} in a city, ${file.cities.length} new cities`);
