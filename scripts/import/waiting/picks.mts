import { readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { CURATED, WIKIDATA, WIKIDATA_CREDIT, type Credit } from "../types.mts";
import type { ContentCheck, WaitingFile, WaitingThing } from "./types.mts";

/**
 * Four short lists for the themes with the fewest (Alex, 30 Dec 2026): Palme d'Or winners, James Bond films, Spiel des
 * Jahres winners and Trappist breweries. All by hand in picks-candidates.tsv. A film we have keeps its own key.
 *   node scripts/import/waiting/picks.mts
 * New rows each year: the Palme in May, the Spiel des Jahres in July.
 */
const here = import.meta.dirname;
const rows = (await readFile(path.join(here, "picks-candidates.tsv"), "utf8")).split("\n").filter((l) => l && !l.startsWith("#")).map((l) => l.split("\t"));
const countryName = new Intl.DisplayNames("en", { type: "region" });

const DATE = { key: "date", place: "first" as const };
const MORE = ["photos", "companions", "note", "visibility"].map((key) => ({ key, place: "button" as const }));
const GAME: WaitingFile["category"] = {
  key: "board_game", primitive: "work", name: "Board game", plural: "board games", heading: "Board games", icon: "DiceFive", hue: "lego", logged: "Played", wishlisted: "Want to play",
  counted: "played", repeatable: true, themes: ["games"], details: [{ key: "rating", place: "first" }, DATE, ...MORE], words: "board games, boardgames, tabletop, family games",
};
const BREWERY: WaitingFile["category"] = {
  key: "brewery", primitive: "place", name: "Brewery", plural: "breweries", heading: "Beer", icon: "BeerStein", hue: "food", logged: "Been here", wishlisted: "Want to go",
  counted: "visited", repeatable: true, themes: ["food"], details: [DATE, ...MORE], words: "beer, beers, breweries, abbey beer, trappist",
};

const things = (list: string): WaitingThing[] => rows.filter((r) => r[0] === list).map(([, ref, name, qid, year, by, lat, lng, country, town, extra = ""]) => {
  const [source, key] = ref.split(" ");
  const thing: WaitingThing = { source: source === "wikidata" ? WIKIDATA : CURATED, key, qid: qid || null, name, place: by, lat: null, lng: null, countries: [], city: null, aliases: [], attributes: { ...(qid && { wikidata: qid }) }, score: Number(year) };
  if (list === "trappists") {
    // "by" is the Wikidata id of the city for the two that stand in one; the others only say their town.
    Object.assign(thing, { place: `${town}, ${countryName.of(country)}`, lat: Number(lat), lng: Number(lng), countries: [country], city: by || null, aliases: extra.split(";"), score: year ? 0 : 1 });
    Object.assign(thing.attributes, { city: town, ...(year && { closed: year }) });
  } else if (list === "sdj") {
    thing.aliases = extra ? extra.split(";") : [];
    Object.assign(thing.attributes, { year: Number(year), ...(by && { designer: by }), awards: [{ name: "Spiel des Jahres", year: Number(year) }] });
  } else {
    // "extra" is the year the film came out.
    Object.assign(thing.attributes, { year: Number(extra), released: extra, director: by, ...(list === "palme" && { awards: [{ name: "Palme d'Or", year: Number(year) }] }) });
    if (list === "bond") thing.score = Number(extra);
  }
  return thing;
});

const facts = (attribution: string, sourceUrl: string): Credit => ({ attribution, licence: null, sourceUrl });
const rules = (c: Partial<ContentCheck> & Pick<ContentCheck, "changes">): ContentCheck => ({ part_of: null, bigger: null, famous: false, picked_by: null, picked_url: null, missing: false, ...c });
type List = Omit<WaitingFile, "builtAt" | "questions" | "groups" | "cities" | "things"> & { file: string; rows: string; size: number };
const LISTS: List[] = [
  { file: "palme-dor", rows: "palme", size: 102, key: "palme_dor", name: "Palme d'Or winners", description: "The top prize at Cannes, also in the years it was called Grand Prix.", category: { key: "film" }, under: "film", order: "newest",
    source: "Wikipedia's table of winners, with Wikidata", credit: WIKIDATA_CREDIT,
    check: rules({ part_of: "films", famous: true, picked_by: "Festival de Cannes", picked_url: "https://www.festival-cannes.com/en/", changes: "Every May" }) },
  { file: "james-bond", rows: "bond", size: 25, key: "james_bond_films", name: "James Bond films", description: "The 25 films made by Eon Productions.", category: { key: "film" }, under: "film", order: "oldest",
    source: "Wikipedia's list of films, with Wikidata", credit: WIKIDATA_CREDIT, words: "007, bond",
    check: rules({ part_of: "films", famous: true, picked_by: "Eon Productions", picked_url: "https://www.007.com/", changes: "When a new film comes out" }) },
  { file: "spiel-des-jahres", rows: "sdj", size: 48, key: "spiel_des_jahres", name: "Spiel des Jahres winners", description: "Germany's game of the year, since 1979.", category: GAME, under: "board_game", order: "newest",
    source: "Wikipedia's table of winners, with Wikidata", credit: facts("Spiel des Jahres. Games from Wikidata", "https://www.spiel-des-jahres.de/"),
    check: rules({ bigger: "Board games", famous: true, picked_by: "Spiel des Jahres e.V.", picked_url: "https://www.spiel-des-jahres.de/", changes: "Every July" }) },
  { file: "trappists", rows: "trappists", size: 12, key: "trappist_breweries", name: "Trappist breweries", description: "Abbeys whose beer may carry the Trappist label, and those that stopped.", category: BREWERY, under: "brewery", order: "az", tickWord: "tried",
    source: "The International Trappist Association, with Wikidata", credit: facts("International Trappist Association. Places from Wikidata and OpenStreetMap", "https://www.trappist.be/"),
    check: rules({ bigger: "Breweries", picked_by: "International Trappist Association", picked_url: "https://www.trappist.be/", changes: "When an abbey starts or stops brewing; we look every January" }) },
];

const builtAt = new Date().toISOString();
for (const { file, rows: list, size, ...l } of LISTS) {
  const made = things(list);
  if (made.length !== size) throw new Error(`${l.name}: ${made.length} instead of ${size}`);
  const out: WaitingFile = { ...l, builtAt, questions: [], groups: [], cities: [], things: made };
  await writeFile(path.join(here, `${file}.json`), JSON.stringify(out));
  console.log(`${l.name}: ${made.length}`);
}
