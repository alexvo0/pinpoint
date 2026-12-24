import { writeFile } from "node:fs/promises";
import path from "node:path";
import { cityFinder, NOT_LINKED, perItem, readFacts, territoryOf, unknownCities, type Found } from "../catalogues/museums.mts";
import { WIKIDATA, WIKIDATA_CREDIT } from "../types.mts";
import * as wd from "../wikidata.mts";
import type { WaitingFile, WaitingThing } from "./types.mts";

/**
 * Theatres and opera houses that at least two Wikipedias write about, to look at in the back-end. Writes the file that
 * hand-in.mts takes; it is not kept in the repository.
 *   node scripts/import/waiting/theatres.mts
 */
const OUT = path.join(import.meta.dirname, "theatres.json");
const MIN_PAGES = 2;
/** Theatres and opera houses. Not: drive-ins, cinemas and the like, which Wikidata files under theatres. */
const CLASSES = ["Q24354", "Q153562"], NOT_CLASSES = ["Q19757", "Q41253", "Q7362268", "Q54831"];
const THEATRE_NAME = /theat|teatr|th[eé][âa]tr|opera|op[eé]ra|schouwburg|playhouse|oper\b|divadlo|színház|tiyatro|θέατρο/i;
const THEATRE_CLASS = /theat|opera house|playhouse|performing arts/i;
const MUSIC_CLASS = /concert|music venue|nightclub|arena|philharmon|music hall/i;
const RUIN = /ancient|roman theat|amphitheat|archaeolog|ruin/i;
const COMPANY = /company|troupe|festival/i;
/** Better known as something else, whatever its name says. */
const ELSE = /palace|castle|museum|parliament|convention|church|chapel|convent|office|casino|hotel|library|town hall|city hall|skyscraper|stadium|school|university|memorial/i;
/** Certainly for plays, whatever else happens there. */
const PLAYS = /performing arts|puppet|opera house|playhouse/i;
/** For a name when there is no English one, in this order. */
const LANGUAGES = ["mul", "nl", "de", "fr", "es", "it"];

const classQuery = (ids: string[]) => `SELECT DISTINCT ?t WHERE { VALUES ?c { ${ids.map((id) => `wd:${id}`).join(" ")} } ?t wdt:P279* ?c }`;
const not = new Set((await wd.sparql(classQuery(NOT_CLASSES))).map((r) => r.t));
const types = (await wd.sparql(classQuery(CLASSES))).map((r) => r.t).filter((t) => !not.has(t));
const known = new Map<string, number>();
for (let i = 0; i < types.length; i += 150) {
  for (const row of await wd.sparql(`SELECT DISTINCT ?i ?n WHERE { VALUES ?t { ${types.slice(i, i + 150).map((t) => `wd:${t}`).join(" ")} } ?i wdt:P31 ?t ; wikibase:sitelinks ?n . FILTER(?n >= ${MIN_PAGES}) }`)) known.set(row.i, Number(row.n));
}
console.log(`${known.size} things that Wikidata calls a theatre`);
const facts = await readFacts(known);
const local = new Map<string, { name: string; order: number }>();
const nameless = [...facts.items.values()].filter((item) => !item.name).map((item) => item.id);
for (const { i, l, g } of await perItem(nameless, "?i rdfs:label ?l BIND(LANG(?l) AS ?g)")) {
  const at = LANGUAGES.indexOf(g), order = at < 0 ? LANGUAGES.length : at;
  if (order < (local.get(i)?.order ?? 99)) local.set(i, { name: l, order });
}

const found: Found[] = [], rows: { thing: WaitingThing; found?: Found }[] = [];
for (const item of facts.items.values()) {
  const name = item.name ?? local.get(item.id)?.name;
  if (!name) continue;
  const classes = wd.values(item, "P31").map((id) => facts.names.get(id) ?? "").filter(Boolean);
  const said = classes.join("; "), isNamed = THEATRE_NAME.test(name);
  const territory = territoryOf(item, facts.above);
  const countries = territory ? [territory] : [...new Set(wd.values(item, "P17").flatMap((id) => facts.isoByCountry.get(id) ?? []))];
  const at = wd.coordinates(item);
  // Without a spot of its own on Wikidata it is mostly a company, or a building nobody can find.
  if (!wd.coordinates(item)) continue;
  const isPlace = classes.some((c) => (THEATRE_CLASS.test(c) || /puppetry building/i.test(c)) && !COMPANY.test(c));
  const music = !isNamed && classes.some((c) => MUSIC_CLASS.test(c));
  const group = !item.name ? "local" : !at || countries.length !== 1 ? "nowhere" : RUIN.test(said) ? "ruin"
    : music ? undefined
    : !isNamed && !PLAYS.test(said) && classes.some((c) => ELSE.test(c)) ? "other"
    : (!isPlace && !isNamed) || (COMPANY.test(said) && !isPlace) || (!isNamed && !classes.some((c) => THEATRE_CLASS.test(c) || PLAYS.test(c))) ? "unsure" : undefined;
  const closed = wd.hasEnded(item);
  const others = classes.filter((c) => !/theat(re|er) building/i.test(c));
  const what = (others.length ? others : classes).slice(0, 3).join(", ");
  const thing: WaitingThing = {
    source: WIKIDATA, key: item.id, qid: item.id, name, place: "", what: group && what ? what[0].toUpperCase() + what.slice(1) : undefined,
    lat: at?.lat ?? null, lng: at?.lng ?? null, countries, city: null, aliases: item.aliases, attributes: closed ? { closed: "yes" } : {},
    score: known.get(item.id) ?? 0, tags: [...(music ? ["music"] : []), ...(closed ? ["closed"] : [])], group,
  };
  const spot = at && countries.length === 1 ? { item, at, country: countries[0] } : undefined;
  if (spot) found.push(spot);
  rows.push({ thing, found: spot });
}
const cities = unknownCities(facts, found);
const cityOf = cityFinder({ ...facts, cities: [...facts.cities, ...cities.map((c) => ({ ...c, countries: [c.country], names: new Set([c.name]) }))] });
const countryName = new Intl.DisplayNames("en", { type: "region" });
for (const { thing, found: spot } of rows) {
  const city = spot && cityOf(spot.item, spot.at, spot.country);
  if (city && !NOT_LINKED.has(city.qid)) thing.city = city.qid;
  thing.place = [city?.name, thing.countries.length === 1 ? countryName.of(thing.countries[0]) : null].filter(Boolean).join(", ") || "Place unknown";
}
rows.sort((a, b) => b.thing.score - a.thing.score || a.thing.key.localeCompare(b.thing.key));

const file: WaitingFile = {
  key: "theatres", name: "Theatres", source: "Wikidata", credit: WIKIDATA_CREDIT, builtAt: new Date().toISOString(), score: "Wikipedia pages",
  description: "Theatres and opera houses all over the world.",
  category: {
    key: "theatre", primitive: "place", name: "Theatre", plural: "theatres", icon: "MaskHappy", hue: "film", logged: "Been here", wishlisted: "Want to go", counted: "visited", repeatable: true, themes: ["culture"],
    details: [{ key: "date", place: "first" }, { key: "photos", place: "button" }, { key: "companions", place: "button" }, { key: "note", place: "button" }, { key: "visibility", place: "button" }],
  },
  questions: [
    { key: "music", kind: "tag", label: "Which places", off: "Theatres and opera houses", offShort: "Theatres", on: "Music venues too", start: "off", things: "music venues", such: "the Concertgebouw" },
    { key: "pages", kind: "score", label: "Wikipedia pages, at least", options: [2, 3, 5], start: 2 },
    { key: "closed", kind: "tag", label: "Closed theatres", on: "Keep, marked closed", off: "Leave off", start: "on", things: "closed theatres", such: "the first Globe Theatre" },
  ],
  groups: [
    { key: "other", label: "Mainly something else" }, { key: "unsure", label: "May not be a theatre" }, { key: "ruin", label: "Ancient ruins", start: "off" },
    { key: "local", label: "No name in English", on: "Use local name", start: "on" }, { key: "nowhere", label: "No place or country", start: "off" },
  ],
  cities, things: rows.map((r) => r.thing),
};
await writeFile(OUT, JSON.stringify(file));
const per = (key?: string) => rows.filter((r) => r.thing.group === key).length;
console.log(`${rows.length} written: ${file.groups.map((g) => `${g.label} ${per(g.key)}`).join(", ")}, no remarks ${per()}; ${cities.length} new cities; ${rows.filter((r) => r.thing.city).length} in a city`);
