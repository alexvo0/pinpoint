import { readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { cityFinder, NOT_LINKED, perItem, readFacts, territoryOf, unknownCities, type Found } from "../catalogues/museums.mts";
import { CURATED, WIKIDATA, WIKIDATA_CREDIT, type Credit } from "../types.mts";
import * as wd from "../wikidata.mts";
import type { CityInput } from "../mcdonalds-cities.mts";
import type { WaitingFile, WaitingThing } from "./types.mts";

/**
 * Ten culture lists, running under Sports and a new theme Nature (Alex, 28 Dec 2026), to look at in the back-end. Which things
 * are on them is in culture-candidates.tsv, taken from Wikipedia's tables of winners, the European Commission's list of
 * Heritage Label sites, the SuperHalfs and RSPB pages and a few hand-picked names. culture-ours.tsv holds the keys of
 * things we already have under another source. Writes one file per list for hand-in.mts.
 *   node scripts/import/waiting/culture.mts
 */
const here = import.meta.dirname;
const read = async (name: string) => (await readFile(path.join(here, name), "utf8")).split("\n").filter((l) => l && !l.startsWith("#")).map((l) => l.split("\t"));
type Row = { list: string; name: string; qid: string; year: string; iso: string; spot: string; extra: string; city: string };
const candidates: Row[] = (await read("culture-candidates.tsv")).map(([list, name, qid, year, iso, spot, extra, city]) => ({ list, name, qid, year, iso, spot, extra, city }));
const ours = new Map((await read("culture-ours.tsv")).map(([qid, source, key]) => [qid, { source, key }]));
// A bank that had the building, not the building.
for (const r of candidates) if (r.name === "Banco Borges e Irmão") r.qid = "";

const ids = [...new Set(candidates.flatMap((c) => [c.qid, c.city]).filter(Boolean))];
const pages = new Map((await perItem(ids, "?i wikibase:sitelinks ?n")).map((r) => [r.i, Number(r.n)]));
const facts = await readFacts(new Map(ids.map((id) => [id, pages.get(id) ?? 0])));
const countryName = new Intl.DisplayNames("en", { type: "region" });
const slug = (s: string) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
const isoOf = (item: wd.Item) => {
  const territory = territoryOf(item, facts.above);
  return territory ? [territory] : [...new Set(wd.values(item, "P17").flatMap((id) => facts.isoByCountry.get(id) ?? []))];
};

const DATE = { key: "date", place: "first" as const };
const MORE = ["photos", "companions", "note", "visibility"].map((key) => ({ key, place: "button" as const }));
const fresh = (key: string, primitive: "place" | "work" | "event" | "person", name: string, plural: string, icon: string, hue: string, logged: string, wishlisted: string, counted: string,
  more: Partial<WaitingFile["category"]>): WaitingFile["category"] => ({ key, primitive, name, plural, icon, hue, logged, wishlisted, counted, repeatable: true, details: [DATE, ...MORE], ...more });

const PLAY = fresh("play", "work", "Play", "plays", "MaskHappy", "music", "Seen", "Want to see", "seen", {
  shown_under: "musical", themes: ["culture"], words: "plays, theatre, theater, broadway, west end",
  details: [{ key: "rating", place: "first" }, { key: "venue", place: "first", label: "Theatre" }, { key: "stand", place: "first", label: "Seat area" }, DATE, ...MORE] });
const BUILDING = fresh("building", "place", "Building", "buildings", "Buildings", "art", "Been here", "Want to go", "visited", { shown_under: "cathedral", themes: ["culture"], words: "architecture, buildings" });
const ARTIST = fresh("visual_artist", "person", "Visual artist", "visual artists", "PaintBrush", "art", "Seen", "Want to see", "seen", { heading: "Art", themes: ["culture"], words: "art, artists, turner prize" });
const RACE = fresh("running_event", "event", "Running event", "running events", "PersonSimpleRun", "cycling", "Ran it", "Want to run", "run", { heading: "Running", themes: ["sports"], words: "running, marathon, marathons, half marathon" });
const ANIMAL = fresh("animal", "work", "Animal", "animals", "PawPrint", "nature", "Seen", "Want to see", "seen", { heading: "Wildlife", themes: ["nature"], words: "animals, wildlife, safari" });
const BIRD = fresh("bird", "work", "Bird", "birds", "Bird", "nature", "Seen", "Want to see", "seen", { heading: "Birds", themes: ["nature"], words: "birds, birding, birdwatching" });
const NATURAL = fresh("natural_site", "place", "Natural wonder", "natural wonders", "Mountains", "nature", "Been here", "Want to go", "visited", { heading: "Landscapes", themes: ["nature", "travel"], words: "nature, natural wonders" });

type List = {
  list: string; file: string; key: string; name: string; description: string; category: WaitingFile["category"];
  source?: string; credit?: Credit; under?: string; order?: string;
  /** Key prefix of things that are no Wikidata item of their own here (a play, a race). Empty: the item is the thing. */ own?: string;
  /** What a win is called among a thing's prizes. */ prize?: string; writer?: string;
};
const hand = (attribution: string, sourceUrl: string, licence: string | null = null): Credit => ({ attribution, licence, sourceUrl });

const LISTS: List[] = [
  { list: "museums", file: "most-visited-art-museums", key: "most_visited_art_museums", name: "Most visited art museums", category: { key: "museum" }, under: "museum",
    description: "The 25 art museums with the most visitors in 2025.", source: "The Art Newspaper's survey for 2025",
    credit: hand("Visitor figures from The Art Newspaper's survey of 2025. Places from Wikidata", "https://www.theartnewspaper.com/2026/03/31/exclusive-the-worlds-100-most-visited-museums-in-2025-new-museums-a-big-hit-with-visitors") },
  { list: "ecoc", file: "capitals-of-culture", key: "capitals_of_culture", name: "European Capitals of Culture", category: { key: "city" }, under: "city",
    description: "Cities that were European Capital of Culture, from 1985 to 2026." },
  { list: "tony", file: "tony-best-play", key: "tony_best_play", name: "Tony Best Play winners", category: PLAY, under: "play", own: "play", prize: "Tony Best Play", writer: "writer", order: "newest",
    description: "Winners of the Tony Award for Best Play." },
  { list: "olivier", file: "olivier-best-new-play", key: "olivier_best_new_play", name: "Olivier Best New Play winners", category: PLAY, under: "play", own: "play", prize: "Olivier Best New Play", writer: "writer", order: "newest",
    description: "Winners of the Olivier Award for Best New Play." },
  { list: "stirling", file: "stirling-prize", key: "stirling_prize", name: "Stirling Prize buildings", category: BUILDING, under: "building", prize: "Stirling Prize", writer: "architect",
    description: "Winners of the Royal Institute of British Architects' Stirling Prize." },
  { list: "mies", file: "eu-architecture-prize", key: "eu_architecture_prize", name: "EU architecture prize winners", category: BUILDING, under: "building", prize: "EU Prize for Contemporary Architecture", writer: "architect",
    description: "Winners of the EU Prize for Contemporary Architecture, the EUmies Awards." },
  { list: "emya", file: "european-museum-of-the-year", key: "european_museum_of_the_year", name: "European Museum of the Year winners", category: { key: "museum" }, under: "museum", prize: "European Museum of the Year",
    description: "Winners of the European Museum of the Year Award since 1977." },
  { list: "artfund", file: "uk-museum-of-the-year", key: "uk_museum_of_the_year", name: "UK Museum of the Year winners", category: { key: "museum" }, under: "museum", prize: "UK Museum of the Year",
    description: "Winners of the Art Fund's museum prize since 2003." },
  { list: "ehl", file: "european-heritage-label", key: "european_heritage_label", name: "European Heritage Label sites", category: { key: "wonder" }, under: "wonder", prize: "European Heritage Label",
    description: "Places that carry the European Union's Heritage Label.", source: "The European Commission's list of sites",
    credit: hand("European Commission. Places from Wikidata", "https://culture.ec.europa.eu/node/237", "CC BY 4.0") },
  { list: "turner", file: "turner-prize", key: "turner_prize", name: "Turner Prize winners", category: ARTIST, under: "visual_artist", prize: "Turner Prize",
    description: "Artists who won the Turner Prize." },
  { list: "superhalfs", file: "superhalfs", key: "superhalfs", name: "SuperHalfs", category: RACE, under: "running_event", own: "race",
    description: "The six half marathons of the SuperHalfs.", source: "superhalfs.com", credit: hand("SuperHalfs. Cities from Wikidata", "https://superhalfs.com/") },
  { list: "europa", file: "superhalfs-europa", key: "superhalfs_europa", name: "SuperHalfs Europa", category: RACE, under: "running_event", own: "race",
    description: "The six half marathons of the second series, from 2027.", source: "superhalfs.com", credit: hand("SuperHalfs. Cities from Wikidata", "https://superhalfs.com/") },
  { list: "majors", file: "marathon-majors", key: "marathon_majors", name: "World Marathon Majors", category: RACE, under: "running_event", own: "race",
    description: "The eight marathons of the World Marathon Majors.", source: "Wikipedia, with Wikidata" },
  { list: "bigfive", file: "big-five", key: "big_five", name: "The Big Five", category: ANIMAL, under: "animal",
    description: "Lion, leopard, elephant, rhino and buffalo." },
  { list: "birds", file: "uk-garden-birds", key: "uk_garden_birds", name: "UK garden birds", category: BIRD, under: "bird",
    description: "The ten birds counted most in the RSPB Big Garden Birdwatch of 2026.", source: "RSPB Big Garden Birdwatch 2026",
    credit: hand("RSPB Big Garden Birdwatch 2026", "https://www.rspb.org.uk/whats-happening/big-garden-birdwatch/results") },
  { list: "n7w", file: "natural-wonders", key: "new7wonders_of_nature", name: "New 7 Wonders of Nature", category: NATURAL, under: "natural_site",
    description: "The seven natural places picked by public vote in 2011.", source: "New7Wonders, with Wikidata" },
];
const ON_THE_MAP = (l: List) => !["play", "visual_artist", "animal", "bird"].includes(l.category.key);

const builtAt = new Date().toISOString();
for (const l of LISTS) {
  const made: { thing: WaitingThing; found?: Found }[] = [], seen = new Map<string, WaitingThing>(), extra: CityInput[] = [];
  for (const [i, row] of candidates.filter((c) => c.list === l.list).entries()) {
    const item = row.qid ? facts.items.get(row.qid) : undefined, race = l.own === "race";
    const name = row.name || item?.name;
    if (!name) { console.log(`  no name: ${row.list} ${row.qid}`); continue; }
    const known = row.qid && !l.own ? ours.get(row.qid) : undefined;
    const key = known?.key ?? (l.own || !row.qid ? `${l.own ?? l.category.key}/${slug(name)}` : row.qid);
    const source = known?.source ?? (l.own || !row.qid ? CURATED : WIKIDATA);
    const prize = l.prize ? `${l.prize}${row.year ? ` ${row.year}` : ""}` : null;
    // Two wins of one thing are one thing with two prizes.
    const before = seen.get(`${source} ${key}`);
    if (before) { if (prize) (before.attributes.awards as string[]).push(prize); continue; }

    const onMap = ON_THE_MAP(l), city = race ? facts.items.get(row.city) : undefined;
    const spot = city ? wd.coordinates(city) : item && onMap ? wd.coordinates(item) : null;
    const byHand = !spot && row.spot ? row.spot.split(",").map(Number) : null;
    const at = byHand ? { lat: byHand[0], lng: byHand[1] } : spot;
    // An amazon has no one country.
    const countries = !onMap ? [] : row.iso ? [row.iso] : city ? isoOf(city) : item ? isoOf(item) : [];
    const thing: WaitingThing = {
      source, key, qid: l.own ? null : row.qid || null, name, place: "", lat: at?.lat ?? null, lng: at?.lng ?? null, countries, city: null,
      aliases: l.own || !item ? [] : item.aliases.filter((a) => a.length >= 3 && a.length <= 60).slice(0, 6),
      attributes: {
        ...(row.qid && !l.own && { wikidata: row.qid }),
        ...(byHand && { approximate_position: true }),
        ...(l.writer && row.extra && { [l.writer]: row.extra.replace("|demolished", "") }),
        ...(l.own === "play" && row.year && { year: Number(row.year) }),
        ...(prize && { awards: [prize] }),
        ...(row.extra.endsWith("|demolished") && { closed: "2025" }),
      },
      score: l.list === "museums" || l.list === "birds" ? 100 - i : l.order === "newest" || l.list === "turner" ? Number(row.year) : (pages.get(row.qid) ?? 0),
      ...((l.list === "museums" || l.list === "birds") && { rank: i + 1 }),
    };
    if (l.list !== "n7w" && onMap && (thing.lat === null || countries.length !== 1)) { thing.group = "nowhere"; }
    seen.set(`${source} ${key}`, thing);
    const found = item && spot && countries.length === 1 && !["ecoc", "n7w"].includes(l.list) ? { item, at: spot, country: countries[0] } : undefined;
    if (city && !NOT_LINKED.has(city.id)) {
      thing.city = city.id;
      if (!facts.cities.some((c) => c.qid === city.id)) extra.push({ qid: city.id, name: city.name!, ...at!, country: countries[0], aliases: [] });
    }
    made.push({ thing, found });
  }
  const found = made.flatMap((m) => (m.found ? [m.found] : []));
  const cities = [...unknownCities(facts, found), ...extra];
  const cityOf = cityFinder({ ...facts, cities: [...facts.cities, ...cities.map((c) => ({ ...c, countries: [c.country], names: new Set([c.name]) }))] });
  for (const { thing: t, found: f } of made) {
    const near = f ? cityOf(f.item, f.at, f.country) : null;
    if (near && !NOT_LINKED.has(near.qid)) t.city = near.qid;
    const cityName = near?.name ?? (l.own === "race" && t.city ? facts.items.get(t.city)?.name : undefined);
    t.place = ON_THE_MAP(l)
      ? [l.list === "ecoc" ? null : cityName, t.countries.length === 1 ? countryName.of(t.countries[0]) : null].filter(Boolean).join(", ") || (l.list === "n7w" ? "Several countries" : "Place unknown")
      : String(t.attributes.writer ?? "");
    if (t.group) t.what = t.place;
  }
  const things = made.map((m) => m.thing).sort((a, b) => b.score - a.score || a.name.localeCompare(b.name));
  const file: WaitingFile = {
    key: l.key, name: l.name, description: l.description, source: l.source ?? "Wikipedia's table of winners, with Wikidata", credit: l.credit ?? WIKIDATA_CREDIT, builtAt,
    order: l.order, category: l.category, under: l.under, questions: [],
    groups: things.some((t) => t.group) ? [{ key: "nowhere", label: "No place or country found", start: "off" }] : [],
    cities: cities.filter((c) => things.some((t) => t.city === c.qid)), things,
  };
  await writeFile(path.join(here, `${l.file}.json`), JSON.stringify(file));
  console.log(`${l.name}: ${things.length}, ${things.filter((t) => t.group).length} to look at, ${things.filter((t) => t.city).length} in a city, ${file.cities.length} new cities`);
  const off = things.filter((t) => t.group).map((t) => t.name);
  if (off.length) console.log(`  to look at: ${off.join("; ")}`);
  // To read through: where our name and Wikidata's differ.
  const odd = things.flatMap((t) => { const n = t.qid ? facts.items.get(t.qid)?.name : null; return n && n !== t.name ? [`${t.name} = ${n}`] : []; });
  if (odd.length) console.log(`  names: ${odd.join("; ")}`);
}
