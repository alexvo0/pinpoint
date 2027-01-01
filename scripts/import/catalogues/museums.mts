import { readFile } from "node:fs/promises";
import path from "node:path";
import type { CityLink } from "../city-links.mts";
import type { CityInput, RestaurantCities } from "../mcdonalds-cities.mts";
import { WIKIDATA, type Bundle, type EntityInput } from "../types.mts";
import * as wd from "../wikidata.mts";

/**
 * Museums all over the world, best known first: the ones that at least five Wikipedias write about. Nobody checked
 * this list by hand, and the app says so. Opened on a city it is the museum list of that city.
 */
const MIN_WIKIPEDIAS = 5;
const IDS_QUERY = `
SELECT DISTINCT ?i ?n WHERE {
  ?type wdt:P279* wd:Q33506 . ?i wdt:P31 ?type ; wikibase:sitelinks ?n . FILTER(?n >= ${MIN_WIKIPEDIAS})
}`;
const VALUES_PER_QUERY = 1000;
/** Farther from its centre than this, a museum is not in a city, even if its area belongs to it. */
const MAX_KM = 22;
/** Parts of a city that have a row of their own among our cities. A museum there is in the city itself. */
const PART_OF_CITY = new Set([
  "Q732923", "Q459495", "Q607107", "Q857107", "Q390637", // Fatih, Beşiktaş, Sarıyer, Şişli: Istanbul
  "Q20135344", "Q27767593", // boroughs of Mexico City
  "Q1136771", "Q2750534", "Q1025838", "Q125378", "Q837211", "Q1029159", // in Melbourne, Prague, Bangkok, Shanghai, The Hague, Ankara
]);
/** City states, which are on the list as a country, and Jerusalem, which two countries on the list claim. */
export const NOT_LINKED = new Set(["Q237", "Q235", "Q1218"]);
/** Territories that are a place of their own in the app. Wikidata puts what is there in the country they belong to. */
const TERRITORIES = new Map([["Q8646", "HK"], ["Q14773", "MO"], ["Q1183", "PR"]]);
/** An unknown city with at least this many museums is added to the cities. */
const MIN_MUSEUMS_FOR_CITY = 2;
/** Wikidata also files these under cities. */
const NOT_A_CITY = /province|canton|municipality|county|district|new town|süleymanpaşa/i;

/** Lists picked by hand that may hold a museum already. Such a museum stays described as it is there. */
const HAND_PICKED = [
  "museums-amsterdam", "museums-london", "museums-cape-town", "museums-brussels", "london-museums", "wonders",
  "attractions-amsterdam", "attractions-london", "attractions-cape-town", "attractions-brussels",
];

/** Wikidata also calls castles, churches, ships and digs with an exhibition a museum. The name or the rest of its classes tell. */
const SAYS_MUSEUM = /mus[eé]|muz[eé]|múze|galler|galer|pinac|pinak|kunsth|glyptoth|exhibition/i;
const OTHER_PLACE = new RegExp(
  "castle|palace|palazzo|château|chateau|fort|citadel|kremlin|church|cathedral|basilica|chapel|temple|mosque|masǧid|synagogue|abbey|monaster|convent|shrine|" +
  "archaeological (site|park)|ruin|tomb|mausoleum|necropolis|cemetery|ancient|castra|henge|ship|watercraft|submarine|cruiser|destroyer|battleship|vessel|boat|" +
  "railway|railroad|locomotive|tram|station|library|archive|theatre|theater|cinema|cinematheque|opera|concert|garden|park|zoo|aquarium|arboretum|monument|memorial|statue|" +
  "camp|prison|tower|bridge|villa|house|home|mansion|estate|manor|farm|academy|university|school|faculty|laborator|observatory|city|town|village|neighbou?rhood|square|hill|mountain|island|cave|" +
  "mine|mill|lighthouse|stadium|arena|award|hall of fame|festival|airport|air base|brewery|distillery|factory|hotel|residence|website|virtual|geopark|reserve|gate|well\\b|canal|dam\\b|street|event|\\barch\\b|plant|ironworks|dockyard|parliament|planetarium|bunker|battlefield|pyramid|spacecraft|aircraft|department store|collection of|television", "i");

/** The most telling class becomes the detail "What it is about". */
const ABOUT: [RegExp, string][] = [
  [/modern art|contemporary art/i, "Modern art"], [/archaeolog|egyptolog/i, "Archaeology"], [/natural history|paleontolog|geolog|mineral/i, "Natural history"],
  [/aviation|aerospace/i, "Aviation"], [/maritime|naval/i, "Ships"], [/railway|transport|automobile|tram/i, "Transport"], [/military|war museum/i, "War"],
  [/science|technology|industr/i, "Science"], [/open-air/i, "Open-air"], [/ethnograph|folk/i, "World cultures"], [/religious|jewish/i, "Religion"], [/house museum|biographical|birth house|literary/i, "Historic house"],
  [/music/i, "Music"], [/sport/i, "Sport"], [/design|applied arts|decorative/i, "Design"], [/art museum|art gallery|national gallery/i, "Art"], [/history museum|historical|city museum|local museum/i, "History"],
];

export type City = { qid: string; name: string; lat: number; lng: number; countries: string[]; names: Set<string> };
export type MuseumFacts = {
  items: Map<string, wd.Item>;
  /** Number of Wikipedia editions and sister projects with a page on it. */
  known: Map<string, number>;
  isoByCountry: Map<string, string>;
  /** English names of classes and areas. */
  names: Map<string, string>;
  /** The areas directly above each area. */
  above: Map<string, string[]>;
  cities: City[];
  /** Areas that are a city on Wikidata, whether or not the app knows them. */
  areaCities: Map<string, { lat: number; lng: number }>;
  /** Where a museum has its office, for those without a place of their own on Wikidata, such as most in Tallinn and Riga. */
  offices: Map<string, { lat: number; lng: number }>;
  /** By Wikidata id, from the lists picked by hand. */
  handPicked: Map<string, EntityInput>;
};
export type Museums = Bundle & {
  /** Wikidata id of a museum to the one of its city. */
  cityOf: Record<string, string>;
  newCities: CityInput[];
};

export async function buildMuseums(): Promise<Museums> {
  const rows = await wd.sparql(IDS_QUERY);
  const handPicked = new Map<string, EntityInput>();
  for (const list of HAND_PICKED) {
    for (const entity of (await built<Bundle>(list)).entities) if (entity.qid && !handPicked.has(entity.qid)) handPicked.set(entity.qid, entity);
  }
  return museumsBundle({ ...(await readFacts(new Map(rows.map((row) => [row.i, Number(row.n)])))), handPicked });
}

/** All that Wikidata says about these buildings and the areas they are in, with the cities that the app knows. */
export async function readFacts(known: Map<string, number>): Promise<Omit<MuseumFacts, "handPicked">> {
  const items = await wd.fetchItems(known.keys(), ["P31", "P17", "P131", "P276", "P159", "P625", ...wd.END_PROPERTIES]);
  const isoByCountry = await wd.isoCodes([...items.values()].flatMap((item) => wd.values(item, "P17")));

  const above = new Map<string, string[]>();
  let next = new Set([...items.values()].flatMap(areasOf));
  while (next.size > 0) {
    for (const id of next) above.set(id, []);
    for (const { i, area } of await perItem([...next], "?i wdt:P131 ?area")) above.get(i)?.push(area);
    next = new Set([...next].flatMap((id) => above.get(id) ?? []).filter((id) => !above.has(id)));
  }
  const classes = [...items.values()].flatMap((item) => wd.values(item, "P31"));
  const names = new Map(
    // The English name comes last, so it wins from the one for all languages.
    (await perItem([...new Set([...above.keys(), ...classes])], '?i rdfs:label ?name FILTER(LANG(?name) IN ("en", "mul")) BIND(LANG(?name) AS ?lang)'))
      .sort((a, b) => Number(a.lang === "en") - Number(b.lang === "en")).map((row) => [row.i, row.name]),
  );
  const areaCities = new Map(
    (await perItem([...above.keys()], "?i wdt:P31/wdt:P279* wd:Q515 ; wdt:P625 ?point")).flatMap(({ i, point }) => spotOf(i, point)),
  );
  const withoutPlace = [...items.values()].filter((item) => !wd.coordinates(item)).map((item) => item.id);
  const offices = new Map((await perItem(withoutPlace, "?i p:P159/pq:P625 ?point")).flatMap(({ i, point }) => spotOf(i, point)));
  return { items, known, isoByCountry, names, above, areaCities, offices, cities: await allCities() };
}

function spotOf(id: string, point: string): [string, { lat: number; lng: number }][] {
  const match = /^Point\((\S+) (\S+)\)$/.exec(point);
  return match ? [[id, { lat: Number(match[2]), lng: Number(match[1]) }]] : [];
}

export async function perItem(ids: string[], where: string): Promise<Record<string, string>[]> {
  const rows: Record<string, string>[] = [];
  for (let i = 0; i < ids.length; i += VALUES_PER_QUERY) {
    const values = ids.slice(i, i + VALUES_PER_QUERY).map((id) => `wd:${id}`).join(" ");
    rows.push(...(await wd.sparql(`SELECT * WHERE { VALUES ?i { ${values} } ${where} }`)));
  }
  return rows;
}

async function built<T>(name: string): Promise<T> {
  return JSON.parse(await readFile(path.join(import.meta.dirname, "../built", `${name}.json`), "utf8")) as T;
}

/** The capitals and the cities that the McDonald's list needed: every city that the app knows. */
async function allCities(): Promise<City[]> {
  const cities = new Map<string, City>();
  for (const { qid, name, lat, lng, countries, aliases } of (await built<Bundle>("capitals")).entities) {
    if (qid && lat !== null && lng !== null) cities.set(qid, { qid, name, lat, lng, countries, names: new Set([name, ...aliases]) });
  }
  for (const { qid, name, lat, lng, country, aliases } of (await built<RestaurantCities>("mcdonalds-cities")).cities) {
    if (!cities.has(qid)) cities.set(qid, { qid, name, lat, lng, countries: [country], names: new Set([name, ...aliases]) });
  }
  return [...cities.values()];
}

/** The place it is in and its office, too: some museums are only said to be in a building or a park. */
const areasOf = (item: wd.Item) => ["P131", "P276", "P159"].flatMap((property) => wd.values(item, property)).filter((id) => /^Q\w+$/.test(id));

export function territoryOf(item: wd.Item, above: Map<string, string[]>): string | undefined {
  const areas = new Set(areasOf(item));
  // A set also goes over what is added on the way.
  for (const id of areas) {
    if (TERRITORIES.has(id)) return TERRITORIES.get(id);
    for (const next of above.get(id) ?? []) areas.add(next);
  }
}

/** Exported for tests. */
export function museumsBundle(facts: MuseumFacts): Museums {
  const { items, known, isoByCountry, names, handPicked } = facts;
  const review: string[] = [];
  const entities: EntityInput[] = [];
  const inCity: Record<string, string> = {};
  const found: Found[] = [];

  const famousFirst = [...items.values()].sort((a, b) => (known.get(b.id) ?? 0) - (known.get(a.id) ?? 0) || a.id.localeCompare(b.id));
  for (const item of famousFirst) {
    const classes = wd.values(item, "P31").map((id) => names.get(id) ?? "");
    const byHand = handPicked.get(item.id);
    const rank = entities.length + 1;
    if (byHand) {
      // Its links to a city come with the list it is on.
      if (isMuseum(byHand.name, classes)) entities.push({ ...byHand, rank });
      continue;
    }
    const { name } = item;
    if (!name) { review.push(`${item.id}: no English name, left out`); continue; }
    if (wd.hasEnded(item)) { review.push(`${name} [${item.id}]: closed or gone, left out`); continue; }
    if (!isMuseum(name, classes)) { review.push(`${name} [${item.id}]: more a ${classes.filter((c) => OTHER_PLACE.test(c) && !/museum/i.test(c))[0]} than a museum, left out`); continue; }
    const territory = territoryOf(item, facts.above);
    const countries = territory ? [territory] : [...new Set(wd.values(item, "P17").flatMap((id) => isoByCountry.get(id) ?? []))];
    const at = wd.coordinates(item) ?? facts.offices.get(item.id);
    if (countries.length !== 1 || !at) { review.push(`${name} [${item.id}]: ${at ? "not in one country" : "no place on the map"}, left out`); continue; }
    entities.push({
      qid: item.id, name, ...at, aliases: item.aliases, countries, rank,
      attributes: { museum_type: aboutOf(classes) },
    });
    found.push({ item, at, country: countries[0] });
  }
  const newCities = unknownCities(facts, found);
  const cityOf = cityFinder({ ...facts, cities: [...facts.cities, ...newCities.map((c) => ({ ...c, countries: [c.country], names: new Set([c.name]) }))] });
  for (const { item, at, country } of found) {
    const city = cityOf(item, at, country);
    if (city && !NOT_LINKED.has(city.qid)) inCity[item.id] = city.qid;
  }
  return {
    catalogueKey: "museums", entityTypeKey: "museum", builtAt: new Date().toISOString(),
    entities, review, similarNames: true, keepWithoutCountry: true, needsMigration: "unchecked_museums", expected: { min: 4000, max: 10_000 }, cityOf: inCity, newCities,
  };
}

/** The links in the form that the loader takes for all places. */
export function museumLinks({ entities, cityOf }: Museums): CityLink[] {
  const names = new Map(entities.map((e) => [e.qid, e.name]));
  return Object.entries(cityOf).map(([qid, city]) => ({ source: WIKIDATA, key: qid, qid, name: names.get(qid) ?? qid, cities: [city] }));
}

/** What a museum is about, by its classes. */
export const aboutOf = (classes: string[]) => ABOUT.find(([is]) => classes.some((c) => /museum|gallery/i.test(c) && is.test(c)))?.[1];

export function isMuseum(name: string, classes: string[]): boolean {
  return SAYS_MUSEUM.test(name) || !classes.some((c) => !/museum/i.test(c) && OTHER_PLACE.test(c));
}

export type Found = { item: wd.Item; at: { lat: number; lng: number }; country: string };

/** Cities with museums that no list needed before, such as Saint Petersburg, which has no McDonald's. */
export function unknownCities(facts: Omit<MuseumFacts, "handPicked">, museums: Found[]): CityInput[] {
  const cityOf = cityFinder(facts), have = new Set(facts.cities.map((city) => city.qid));
  const cities = new Map<string, { city: CityInput; museums: number }>();
  for (const { item, at, country } of museums) {
    if (cityOf(item, at, country)) continue;
    let level = areasOf(item);
    const seen = new Set<string>();
    for (let found = false; level.length > 0 && !found; ) {
      for (const id of level) {
        seen.add(id);
        const spot = facts.areaCities.get(id), name = facts.names.get(id);
        if (!spot || !name || found || have.has(id) || NOT_A_CITY.test(name) || !/\p{Script=Latin}/u.test(name) || kilometres(at, spot) > MAX_KM) continue;
        const known = cities.get(id) ?? { city: { qid: id, name, ...spot, country, aliases: [] }, museums: 0 };
        cities.set(id, { ...known, museums: known.museums + 1 });
        found = true;
      }
      level = [...new Set(level.flatMap((id) => facts.above.get(id) ?? []))].filter((id) => !seen.has(id));
    }
  }
  return [...cities.values()].filter((c) => c.museums >= MIN_MUSEUMS_FOR_CITY).map((c) => c.city).sort((a, b) => a.qid.localeCompare(b.qid));
}

/**
 * The city whose area the museum is in, by Wikidata's chain of areas. Wikidata often has the municipality apart from the
 * city, so an area with the city's name counts too. Being near a city is never enough.
 */
export function cityFinder({ names, above, cities }: Pick<MuseumFacts, "names" | "above" | "cities">) {
  const byId = new Map(cities.map((city) => [city.qid, city]));
  const byName = new Map<string, City[]>();
  for (const city of cities) for (const name of new Set([...city.names].map(plain))) byName.set(name, [...(byName.get(name) ?? []), city]);
  return (item: wd.Item, at: { lat: number; lng: number }, country: string): City | null => {
    const fits = (city: City | undefined): city is City => !!city && !PART_OF_CITY.has(city.qid) && city.countries.includes(country) && kilometres(at, city) <= MAX_KM;
    let level = areasOf(item);
    const seen = new Set<string>();
    while (level.length > 0) {
      for (const id of level) {
        const city = [byId.get(id), ...(byName.get(plain(names.get(id) ?? "")) ?? [])].find(fits);
        if (city) return city;
        seen.add(id);
      }
      level = [...new Set(level.flatMap((id) => above.get(id) ?? []))].filter((id) => !seen.has(id));
    }
    return null;
  };
}

/** "City of Brussels", "Copenhagen Municipality" and "Greater London" are the city that people mean. */
const plain = (name: string) =>
  name.toLowerCase().replace(/ (city municipality|urban okrug)$/, "").replace(/^(city|municipality|commune|metropolitan city|city and county|greater) (of )?/, "").replace(/[ -](municipality|city|commune|capital region|urban agglomeration|district|province|governorate|prefecture)$/, "");

export function kilometres(a: { lat: number; lng: number }, b: { lat: number; lng: number }): number {
  const rad = Math.PI / 180;
  return 111.2 * Math.hypot(b.lat - a.lat, (((b.lng - a.lng + 540) % 360) - 180) * Math.cos(((a.lat + b.lat) / 2) * rad));
}
