import { readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { cityFinder, NOT_LINKED, perItem, readFacts, territoryOf, unknownCities, type Found } from "../catalogues/museums.mts";
import { CURATED, WIKIDATA, WIKIDATA_CREDIT, type Credit } from "../types.mts";
import * as wd from "../wikidata.mts";
import type { Question, WaitingFile, WaitingThing } from "./types.mts";

/**
 * Eight sports lists (Alex picked them on 25 Dec 2026), to look at in the back-end. Writes one file per list for
 * hand-in.mts. Which things are on them is in sports-candidates.tsv, taken from the tennis tour calendars of 2027,
 * Wikipedia's tables of Test grounds and major golf venues, and hand-picked names; the big-league grounds of the United
 * States and Canada come straight from Wikidata. Places and coordinates are Wikidata's where it has the thing.
 *   node scripts/import/waiting/sports.mts
 */
const here = import.meta.dirname;
type Row = { list: string; name: string; qid: string; iso: string; spot: string; extra: string };
const candidates: Row[] = (await readFile(path.join(here, "sports-candidates.tsv"), "utf8")).split("\n")
  .filter((l) => l && !l.startsWith("#"))
  .map((l) => { const [list, name, qid, iso, spot, extra] = l.split("\t"); return { list, name, qid, iso, spot, extra }; });

// Big leagues: the grounds that the current clubs play in.
const LEAGUES: Record<string, string> = { Q1215884: "NFL", Q155223: "NBA", Q1163715: "MLB", Q1215892: "NHL" };
// Where Wikidata still has the old ground of a club (club to current ground), or an old name of a ground.
const GROUND: Record<string, string> = { Q221626: "Q16251517", Q329816: "Q24284037", Q976396: "Q54958436" };
const RENAMED: Record<string, string> = { Q1058864: "NRG Stadium", Q635117: "EverBank Stadium" };
const teams = await wd.sparql(`SELECT DISTINCT ?l ?team WHERE { VALUES ?l { ${Object.keys(LEAGUES).map((q) => `wd:${q}`).join(" ")} } ?team wdt:P118 ?l ; wdt:P115 [] . }`);
const clubs = await wd.fetchItems(teams.map((t) => t.team), ["P115", "P31", ...wd.END_PROPERTIES]);
const grounds = new Map<string, { clubs: Set<string>; leagues: Set<string> }>();
for (const { l, team } of teams) {
  const club = clubs.get(team);
  if (!club?.name || wd.hasEnded(club) || / season$/.test(club.name)) continue;
  for (const ground of GROUND[team] ? [GROUND[team]] : wd.values(club, "P115")) {
    const at = grounds.get(ground) ?? { clubs: new Set<string>(), leagues: new Set<string>() };
    at.clubs.add(club.name);
    at.leagues.add(LEAGUES[l]);
    grounds.set(ground, at);
  }
}
for (const qid of grounds.keys()) candidates.push({ list: "us", name: RENAMED[qid] ?? "", qid, iso: "", spot: "", extra: "" });

const ids = [...new Set(candidates.map((c) => c.qid).filter(Boolean))];
const pages = new Map((await perItem(ids, "?i wikibase:sitelinks ?n")).map((r) => [r.i, Number(r.n)]));
const facts = await readFacts(new Map(ids.map((id) => [id, pages.get(id) ?? 0])));
const seats = new Map<string, number>(), length = new Map<string, number>();
for (const { i, v } of await perItem(ids, "?i wdt:P1083 ?v")) seats.set(i, Math.max(seats.get(i) ?? 0, Number(v)));
// Lengths in whatever unit, as metres.
for (const { i, v } of await perItem(ids, "?i p:P2043/psn:P2043/wikibase:quantityAmount ?v")) length.set(i, Math.round(Number(v) / 1000));

const countryName = new Intl.DisplayNames("en", { type: "region" });
type Made = { thing: WaitingThing; found?: Found };

function thing(list: string, row: Row): Made | null {
  const tennis = list === "tennis";
  // A tournament has no spot of its own here: it takes that of the city it is held in.
  const item = row.qid ? facts.items.get(row.qid) : undefined;
  const name = row.name || item?.name;
  if (!name) return null;
  const byHand = !tennis && row.spot ? row.spot.split(",").map(Number) : null;
  const at = byHand ? { lat: byHand[0], lng: byHand[1] } : item ? wd.coordinates(item) : null;
  const territory = item && territoryOf(item, facts.above);
  const countries = !tennis && row.iso ? [row.iso]
    : territory ? [territory] : [...new Set(item ? wd.values(item, "P17").flatMap((id) => facts.isoByCountry.get(id) ?? []) : [])];
  // Ski resorts are often villages that we may have as a city, and tournaments are no item at all: keys of our own.
  const own = tennis || list === "ski" || list === "walks" || !row.qid;
  const slug = (s: string) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
  const made: WaitingThing = {
    source: own ? CURATED : WIKIDATA,
    key: own ? `${list}/${tennis || !row.qid ? slug(name) : row.qid}` : row.qid,
    qid: tennis ? null : row.qid || null,
    name, place: "", lat: at?.lat ?? null, lng: at?.lng ?? null, countries, city: null,
    aliases: tennis ? [] : (item?.aliases ?? []).filter((a) => a.length >= 3 && a.length <= 60).slice(0, 6),
    attributes: byHand ? { approximate_position: true } : {},
    score: tennis ? 0 : (pages.get(row.qid) ?? 0),
  };
  const found = item && at && countries.length === 1 && !byHand ? { item, at, country: countries[0] } : undefined;
  return { thing: made, found };
}

type List = {
  list: string; file: string; key: string; name: string; description: string; source: string; credit: Credit;
  category: WaitingFile["category"]; score?: string; order?: string;
  extra?: (row: Row, t: WaitingThing) => void;
  /** Whether Wikidata's end date means the thing is closed. */
  closes?: boolean;
};

const details = [{ key: "date", place: "first" as const }, { key: "photos", place: "button" as const }, { key: "companions", place: "button" as const }, { key: "note", place: "button" as const }, { key: "visibility", place: "button" as const }];
const fresh = (key: string, name: string, plural: string, icon: string, hue: string, logged: string, wishlisted: string, counted: string, primitive: "place" | "event" = "place"): WaitingFile["category"] =>
  ({ key, primitive, name, plural, icon, hue, logged, wishlisted, counted, repeatable: true, themes: key === "walk" ? ["sports", "travel"] : ["sports"], details });
const HAND = { attribution: "Hand-picked. Places and coordinates from Wikidata", licence: null, sourceUrl: "https://www.wikidata.org/" };
const LEVELS = ["Grand Slam", "Finals", "1000", "500", "250"];

const LISTS: List[] = [
  {
    list: "tennis", file: "tennis-tournaments", key: "tennis_tournaments", name: "Tennis tournaments",
    description: "The tournaments of the 2027 men's and women's tours, from the Grand Slams to the 250s.",
    source: "The ATP and WTA calendars for 2027", credit: { ...HAND, attribution: "From the 2027 ATP and WTA calendars. Cities from Wikidata" },
    category: fresh("tennis_tournament", "Tennis tournament", "tennis tournaments", "Trophy", "nature", "Been there", "Want to go", "visited", "event"),
    extra: (row, t) => {
      const [atp, wta] = [row.iso, row.spot];
      const level = LEVELS.find((l) => l === atp || l === wta)!;
      t.attributes = { level, ...(atp && { atp }), ...(wta && { wta }) };
      // Highest level first.
      t.score = (LEVELS.length - LEVELS.indexOf(level)) * 10 + (atp && wta ? 1 : 0);
    },
  },
  {
    list: "rugby", file: "rugby-stadiums", key: "rugby_stadiums", name: "Rugby stadiums", closes: true, score: "Wikipedia pages",
    description: "Well-known grounds of rugby union and rugby league.", source: "Hand-picked, with Wikidata", credit: HAND, category: { key: "stadium" },
  },
  {
    list: "cricket", file: "test-cricket-grounds", key: "test_cricket_grounds", name: "Test cricket grounds", closes: true, score: "Wikipedia pages",
    description: "Every ground that has had a men's Test match.", source: "Wikipedia's table of Test grounds, with Wikidata", credit: WIKIDATA_CREDIT, category: { key: "stadium" },
  },
  {
    list: "us", file: "us-canada-stadiums", key: "us_canada_stadiums", name: "US and Canada big-league stadiums", score: "Wikipedia pages",
    description: "Where the clubs of the NFL, NBA, MLB and NHL play.", source: "Wikidata", credit: WIKIDATA_CREDIT, category: { key: "stadium" },
    extra: (row, t) => { const g = grounds.get(row.qid)!; t.attributes.clubs = [...g.clubs].sort(); t.attributes.league = [...g.leagues].sort().join(", "); },
  },
  {
    list: "ski", file: "ski-resorts", key: "ski_resorts", name: "Ski resorts", score: "Wikipedia pages",
    description: "Well-known places to ski.", source: "Hand-picked, with Wikidata", credit: HAND,
    category: fresh("ski_resort", "Ski resort", "ski resorts", "Mountains", "travel", "Skied here", "Want to ski", "skied"),
  },
  {
    list: "golf", file: "major-golf-courses", key: "major_golf_courses", name: "Major golf courses", score: "Wikipedia pages",
    description: "Courses that have had the Masters, the U.S. Open, The Open, the PGA Championship or the Ryder Cup.",
    source: "Wikipedia's tables of host courses, with Wikidata", credit: WIKIDATA_CREDIT,
    category: fresh("golf_course", "Golf course", "golf courses", "Flower", "nature", "Played here", "Want to play", "played"),
    extra: (row, t) => { if (row.extra) t.attributes.hosted = row.extra; },
  },
  {
    list: "race", file: "horse-racecourses", key: "horse_racecourses", name: "Horse racecourses", closes: true, score: "Wikipedia pages",
    description: "The best-known horse racing tracks.", source: "Hand-picked, with Wikidata", credit: HAND,
    category: fresh("racecourse", "Racecourse", "racecourses", "Medal", "football", "Been here", "Want to go", "visited"),
  },
  {
    list: "walks", file: "long-distance-walks", key: "long_distance_walks", name: "Long-distance walks", score: "Wikipedia pages",
    description: "Trails and treks of more than a day or two.", source: "Hand-picked, with Wikidata", credit: HAND,
    category: fresh("walk", "Walk", "walks", "PersonSimpleHike", "nature", "Walked it", "Want to walk", "walked"),
    extra: (row, t) => { const km = length.get(row.qid); if (km && km > 5) t.attributes.length_km = km; },
  },
];

for (const l of LISTS) {
  const made: Made[] = [], seen = new Set<string>();
  for (const row of candidates.filter((c) => c.list === l.list)) {
    const m = thing(l.list, row);
    if (!m || seen.has(`${m.thing.source} ${m.thing.key}`)) continue;
    seen.add(`${m.thing.source} ${m.thing.key}`);
    l.extra?.(row, m.thing);
    const item = row.qid ? facts.items.get(row.qid) : undefined;
    if (l.closes && item && wd.hasEnded(item)) { m.thing.attributes.closed = "yes"; m.thing.tags = ["closed"]; }
    if (m.thing.attributes.clubs === undefined && l.category.key === "stadium" && item && (seats.get(item.id) ?? 0) >= 1000) m.thing.attributes.capacity = seats.get(item.id);
    // A walk crosses the land, so it has no one spot or country to miss.
    if (l.list !== "walks" && (m.thing.lat === null || m.thing.countries.length !== 1) && l.list !== "tennis") m.thing.group = "nowhere";
    made.push(m);
  }
  const found = made.flatMap((m) => (m.found && l.list !== "walks" ? [m.found] : []));
  const cities = unknownCities(facts, found);
  const cityOf = cityFinder({ ...facts, cities: [...facts.cities, ...cities.map((c) => ({ ...c, countries: [c.country], names: new Set([c.name]) }))] });
  for (const { thing: t, found: f } of made) {
    const city = f && l.list !== "walks" && l.list !== "tennis" ? cityOf(f.item, f.at, f.country) : null;
    if (city && !NOT_LINKED.has(city.qid)) t.city = city.qid;
    let cityName = city?.name;
    if (l.list === "tennis" && f) {
      // The city named in the calendar.
      cityName = f.item.name ?? undefined;
      if (!NOT_LINKED.has(f.item.id)) {
        t.city = f.item.id;
        if (!facts.cities.some((c) => c.qid === f.item.id) && !cities.some((c) => c.qid === f.item.id)) cities.push({ qid: f.item.id, name: f.item.name!, ...f.at, country: f.country, aliases: [] });
      }
    }
    t.place = [cityName, t.countries.length === 1 ? countryName.of(t.countries[0]) : t.countries.length > 1 ? `${t.countries.length} countries` : null].filter(Boolean).join(", ") || "Place unknown";
    if (t.group) t.what = t.place;
  }
  const things = made.map((m) => m.thing).sort((a, b) => b.score - a.score || a.name.localeCompare(b.name));
  const closed = things.filter((t) => t.tags?.includes("closed"));
  const questions: Question[] = closed.length
    ? [{ key: "closed", kind: "tag", label: "Closed grounds", on: "Keep, marked closed", off: "Leave off", start: "on", things: "closed grounds", such: closed[0].name }]
    : [];
  const file: WaitingFile = {
    key: l.key, name: l.name, description: l.description, source: l.source, credit: l.credit, builtAt: new Date().toISOString(),
    score: l.score, order: l.order, category: l.category, questions,
    groups: things.some((t) => t.group) ? [{ key: "nowhere", label: "No place or country found", start: "off" }] : [],
    cities: cities.filter((c) => things.some((t) => t.city === c.qid)), things,
  };
  await writeFile(path.join(here, `${l.file}.json`), JSON.stringify(file));
  console.log(`${l.name}: ${things.length}, ${things.filter((t) => t.group).length} to look at, ${things.filter((t) => t.city).length} in a city, ${file.cities.length} new cities`);
  if (closed.length) console.log(`  closed: ${closed.map((t) => t.name).join("; ")}`);
  console.log(`  to look at: ${things.filter((t) => t.group).map((t) => t.name).join("; ")}`);
}
