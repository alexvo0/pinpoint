import { readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { cityFinder, NOT_LINKED, perItem, readFacts, territoryOf, unknownCities } from "../catalogues/museums.mts";
import { WIKIDATA, WIKIDATA_CREDIT } from "../types.mts";
import * as wd from "../wikidata.mts";
import type { WaitingFile, WaitingThing } from "./types.mts";

/**
 * Eight top lists (Alex picked them on 27 Dec 2026), to look at in the back-end: the 100 of a kind that Wikidata has a
 * page about in the most languages. Writes one file per list for hand-in.mts. A thing that we have already (a prize
 * winner, a landmark) keeps its source and key, taken from tops-ours.tsv (Wikidata id, source, key).
 *   node scripts/import/waiting/tops.mts
 */
const here = import.meta.dirname;
const ours = new Map((await readFile(path.join(here, "tops-ours.tsv"), "utf8").catch(() => "")).split("\n")
  .filter(Boolean).map((l) => { const [qid, source, key] = l.split("\t"); return [qid, { source, key }]; }));

const details = (["date", "photos", "companions", "note", "visibility"] as const).map((key, i) => ({ key, place: i ? "button" as const : "first" as const }));
const rated = [...details.slice(0, 1), { key: "rating", place: "first" as const }, ...details.slice(1)];
const fresh = (key: string, name: string, plural: string, icon: string, hue: string, logged: string, wishlisted: string, counted: string, primitive: "place" | "work", themes: string[], heading?: string): WaitingFile["category"] =>
  ({ key, primitive, name, plural, ...(heading && { heading }), icon, hue, logged, wishlisted, counted, repeatable: true, themes, details: primitive === "work" ? rated : details });

type List = {
  file: string; name: string; description: string; category: WaitingFile["category"];
  /** Wikidata classes, the fewest pages worth asking for, and whether subclasses count. */
  classes: string[]; least: number; deep?: boolean;
  /** More that an item must have. */ needs?: string;
  /** Added by hand: well known, but of another class. */ also?: string[];
  /** Left out by name: pages in many languages, but not what the list is about. */ skip?: RegExp;
};
const LISTS: List[] = [
  { file: "top-films", name: "Top 100 films", description: "The films that Wikipedia writes about in the most languages.",
    category: { key: "film" }, classes: ["Q11424", "Q202866", "Q29168811", "Q20650540"], least: 70, skip: /^Bad Cat$/ },
  { file: "top-books", name: "Top 100 books", description: "The books that Wikipedia writes about in the most languages.",
    category: { key: "book" }, classes: ["Q7725634", "Q47461344", "Q8261", "Q571"], least: 55, needs: "?i wdt:P50 [] .",
    // Scripture, charters and reference works are not books somebody ticks off as read.
    skip: /Gospel|Epistle|Testament|^Book of|Book of (Revelation|Mormon|Samuel)|^(Torah|Talmud|Exodus|Leviticus|Genesis|Numbers|Deuteronomy|Proverbs|Psalms|Sirach|Rigveda|Bhagavad Gita|Acts of the Apostles|Ecclesiastes|Isaiah|Song of Songs)$|Declaration|Constitution|Charter|Encyclop|Hippocratic Oath|Code of/ },
  { file: "top-series", name: "Top 100 series", description: "The TV series that Wikipedia writes about in the most languages.",
    category: fresh("series", "Series", "series", "Television", "film", "Seen", "Want to see", "seen", "work", ["films"]),
    classes: ["Q5398426", "Q63952888", "Q581714", "Q1259759", "Q117467246"], least: 45, skip: /^(Go, Dog\. Go!|As Aventuras de Gui & Estopa|Liv and Maddie|Father of the Pride)$/ },
  { file: "top-video-games", name: "Top 100 video games", description: "The video games that Wikipedia writes about in the most languages.",
    category: fresh("video_game", "Video game", "video games", "GameController", "lego", "Played", "Want to play", "played", "work", ["games"]),
    classes: ["Q7889"], least: 45 },
  { file: "top-castles", name: "Top 100 castles and palaces", description: "The castles and palaces that Wikipedia writes about in the most languages.",
    category: fresh("castle", "Castle", "castles and palaces", "CastleTurret", "travel", "Been here", "Want to go", "visited", "place", ["travel", "culture"], "Castles"),
    classes: ["Q23413", "Q16560", "Q751876"], least: 40, deep: true },
  { file: "top-zoos", name: "Top 100 zoos and aquariums", description: "The zoos and aquariums that Wikipedia writes about in the most languages.",
    category: fresh("zoo", "Zoo", "zoos and aquariums", "PawPrint", "nature", "Been here", "Want to go", "visited", "place", ["travel"], "Zoos"),
    classes: ["Q43501", "Q2281788"], least: 12, deep: true, skip: /^(Castle Clinton|Harewood House|Neeltje Jans)$/ },
  { file: "top-theme-parks", name: "Top 100 theme parks", description: "The theme parks that Wikipedia writes about in the most languages.",
    category: fresh("theme_park", "Theme park", "theme parks", "Star", "lego", "Been here", "Want to go", "visited", "place", ["travel"]),
    classes: ["Q194195", "Q2416723"], least: 10, deep: true, skip: /^(Ayub National Park|Shin-Yokohama Raumen Museum|Pombia Safari Park|Neeltje Jans)$/ },
  { file: "great-cathedrals", name: "Top 100 cathedrals", description: "The cathedrals that Wikipedia writes about in the most languages, with St. Peter's and the Sagrada Família.",
    category: fresh("cathedral", "Cathedral", "cathedrals", "Church", "art", "Been here", "Want to go", "visited", "place", ["culture", "travel"], "Architecture"),
    classes: ["Q2977"], least: 30, deep: true, also: ["Q12512", "Q48435"] },
];

const picked = new Map<string, { qid: string; pages: number }[]>();
for (const l of LISTS) {
  // The subclasses first, then their items: one question for both times out.
  let classes = l.classes;
  if (l.deep) classes = [...new Set((await wd.sparql(`SELECT ?c WHERE { VALUES ?top { ${l.classes.map((c) => `wd:${c}`).join(" ")} } ?c wdt:P279* ?top }`)).map((r) => r.c))];
  const rows = [];
  for (let at = 0; at < classes.length; at += 200) {
    rows.push(...await wd.sparql(`SELECT DISTINCT ?i ?n WHERE { VALUES ?c { ${classes.slice(at, at + 200).map((c) => `wd:${c}`).join(" ")} } ?i wdt:P31 ?c ; wikibase:sitelinks ?n . FILTER(?n >= ${l.least}) ${l.needs ?? ""} }`));
  }
  const pages = new Map(rows.map((r) => [r.i, Number(r.n)]));
  for (const r of await perItem(l.also ?? [], "?i wikibase:sitelinks ?n")) pages.set(r.i, Number(r.n));
  const best = [...pages].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).map(([qid, n]) => ({ qid, pages: n }));
  // A few more than asked for: places without a spot or a country drop out.
  // More than asked for: what is skipped by name, or has no spot or country, drops out.
  picked.set(l.file, best.slice(0, 160));
  console.log(`${l.name}: ${best.length} candidates`);
}

const countryName = new Intl.DisplayNames("en", { type: "region" });
for (const l of LISTS) {
  const chosen = picked.get(l.file)!, ids = chosen.map((c) => c.qid);
  const work = ["film", "book", "series", "video_game"].includes(l.category.key);
  const things: WaitingThing[] = [];
  let cities: WaitingFile["cities"] = [];
  const make = (c: { qid: string; pages: number }, name: string, aliases: string[]): WaitingThing => ({
    source: ours.get(c.qid)?.source ?? WIKIDATA, key: ours.get(c.qid)?.key ?? c.qid, qid: c.qid, name, place: "", lat: null, lng: null,
    countries: [], city: null, aliases: aliases.filter((a) => a.length >= 3 && a.length <= 60).slice(0, 6), attributes: { wikidata: c.qid }, score: c.pages,
  });
  if (work) {
    const items = await wd.fetchItems(ids, ["P31"]);
    const years = new Map<string, number>(), kind = l.category.key;
    for (const { i, v } of await perItem(ids, "?i wdt:P577|wdt:P580|wdt:P571 ?v")) years.set(i, Math.min(years.get(i) ?? 9999, Number(v.slice(0, 4))));
    // The names behind a property, best known first: Wikidata keeps no order of its own for a cast.
    const names = async (property: string) => {
      const all = new Map<string, Map<string, number>>();
      for (const { i, a, n } of await perItem(ids, `?i wdt:${property} ?p . ?p wikibase:sitelinks ?n ; rdfs:label ?a FILTER(LANG(?a) IN ("en", "mul"))`)) all.set(i, (all.get(i) ?? new Map()).set(a, Number(n)));
      return new Map([...all].map(([i, m]) => [i, [...m].sort((a, b) => b[1] - a[1]).map(([a]) => a)]));
    };
    const amounts = async (where: string) => {
      const all = new Map<string, number[]>();
      for (const { i, v } of await perItem(ids, where)) all.set(i, [...(all.get(i) ?? []), Number(v)]);
      // Editions and cuts differ: the middle one.
      return new Map([...all].map(([i, v]) => [i, v.sort((a, b) => a - b)[Math.floor((v.length - 1) / 2)]]));
    };
    const none = new Map<string, never>();
    const authors = kind === "book" ? await names("P50") : none;
    const directors = kind === "film" ? await names("P57") : none;
    const creators = kind === "series" ? await names("P170") : none;
    const casts = kind === "film" || kind === "series" ? await names("P161|wdt:P725") : none;
    const developers = kind === "video_game" ? await names("P178") : none;
    const platforms = kind === "video_game" ? await names("P400") : none;
    const seconds = kind === "film" ? await amounts("?i p:P2047/psn:P2047/wikibase:quantityAmount ?v") : none;
    const seasons = kind === "series" ? await amounts("?i wdt:P2437 ?v") : none;
    for (const c of chosen) {
      const item = items.get(c.qid);
      if (!item?.name || l.skip?.test(item.name)) continue;
      if (things.length === 100) break;
      const t = make(c, item.name, item.aliases ?? []);
      const year = years.get(c.qid), author = authors.get(c.qid)?.slice(0, 3).join(", ");
      const director = directors.get(c.qid)?.slice(0, 3).join(", "), creator = creators.get(c.qid)?.slice(0, 3).join(", ");
      const developer = developers.get(c.qid)?.slice(0, 2).join(", "), time = seconds.get(c.qid);
      Object.assign(t.attributes, Object.fromEntries(Object.entries({
        year, author, director, creator, make: developer, cast: casts.get(c.qid)?.slice(0, 8), platforms: platforms.get(c.qid)?.slice(0, 8),
        length_min: time && Math.round(time / 60), seasons: seasons.get(c.qid), 
      }).filter(([, v]) => v)));
      t.place = [author ?? director ?? creator ?? developer, year].filter(Boolean).join(", ");
      things.push(t);
    }
  } else {
    const facts = await readFacts(new Map(chosen.map((c) => [c.qid, c.pages])));
    const made = [];
    for (const c of chosen) {
      const item = facts.items.get(c.qid);
      const at = item && wd.coordinates(item);
      if (!item?.name || !at || l.skip?.test(item.name)) continue;
      const territory = territoryOf(item, facts.above);
      const countries = territory ? [territory] : [...new Set(wd.values(item, "P17").flatMap((id) => facts.isoByCountry.get(id) ?? []))];
      if (countries.length !== 1) continue;
      if (made.length === 100) break;
      const t = make(c, item.name, item.aliases ?? []);
      Object.assign(t, { lat: at.lat, lng: at.lng, countries });
      made.push({ t, item, at, country: countries[0] });
    }
    // An end date on a castle or cathedral often means that it burned down once or lost its use, so there it has to be
    // a destroyed building, or one whose only state is demolished. For parks and zoos the end date is right.
    const building = ["castle", "cathedral"].includes(l.category.key);
    const gone = new Set<string>(), states = new Map<string, Set<string>>(), ends = new Map<string, string>();
    const madeIds = made.map((m) => m.item.id);
    if (building) {
      for (const { i } of await perItem(madeIds, "?i wdt:P31 wd:Q19860854")) gone.add(i);
      for (const { i, v } of await perItem(madeIds, "?i wdt:P5816 ?v")) states.set(i, (states.get(i) ?? new Set()).add(v));
      for (const [i, all] of states) if (all.size === 1 && all.has("Q56556915")) gone.add(i);
    }
    for (const { i, v } of await perItem(madeIds, "?i wdt:P576 ?v")) ends.set(i, v.slice(0, 4));
    for (const { t, item } of made) {
      if (building ? !gone.has(item.id) : !wd.hasEnded(item)) continue;
      t.attributes.closed = /^\d{4}$/.test(ends.get(item.id) ?? "") ? ends.get(item.id)! : "yes";
      t.tags = ["closed"];
    }
    const found = made.map((m) => ({ item: m.item, at: m.at, country: m.country }));
    const unknown = unknownCities(facts, found);
    const cityOf = cityFinder({ ...facts, cities: [...facts.cities, ...unknown.map((c) => ({ ...c, countries: [c.country], names: new Set([c.name]) }))] });
    for (const { t, item, at, country } of made) {
      const city = cityOf(item, at, country);
      if (city && !NOT_LINKED.has(city.qid)) t.city = city.qid;
      t.place = [city?.name, countryName.of(country)].filter(Boolean).join(", ");
      things.push(t);
    }
    cities = unknown.filter((c) => things.some((t) => t.city === c.qid));
  }
  const closed = things.find((t) => t.tags?.includes("closed"));
  const file: WaitingFile = {
    key: l.file.replace(/-/g, "_"), name: l.name, description: l.description, source: "Wikidata", credit: WIKIDATA_CREDIT, builtAt: new Date().toISOString(),
    score: "Wikipedia pages", category: l.category, groups: [], cities, things,
    questions: closed ? [{ key: "closed", kind: "tag", label: "Closed places", on: "Keep, marked closed", off: "Leave off", start: "on", things: "closed places", such: closed.name }] : [],
  };
  await writeFile(path.join(here, `${l.file}.json`), JSON.stringify(file));
  console.log(`\n${l.name}: ${things.length}, ${things.filter((t) => ours.has(t.qid!)).length} of ours, last has ${things.at(-1)?.score} pages`);
  console.log(things.map((t) => t.name).join("; "));
  if (work) for (const k of ["year", "author", "director", "creator", "make", "cast", "platforms", "length_min", "seasons"]) {
    const n = things.filter((t) => t.attributes[k] !== undefined).length;
    if (n) console.log(`  ${k}: ${n} of ${things.length}`);
  }
}
