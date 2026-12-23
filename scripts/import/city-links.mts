import { CITIES } from "./catalogues/curated.mts";
import { CURATED, WIKIDATA, type Bundle, type EntityInput } from "./types.mts";
import { sparql } from "./wikidata.mts";

/**
 * Which places are inside which capital, so that a log of the place also counts for the city.
 * No link is better than a wrong one, so each needs evidence that names the city: our own town
 * column, or Wikidata's chain of administrative areas. Being near a city is never enough.
 */
export type CityLink = {
  /** `entities.source` and `entities.natural_key` of the place. */
  source: string;
  key: string;
  /** Finds the place if it was loaded as a country or World Heritage site instead. */
  qid: string | null;
  name: string;
  /** Wikidata ids of the cities. A rail journey can have two. */
  cities: string[];
};

export type CityLinks = { builtAt: string; links: CityLink[]; review: string[] };

type Point = { lat: number; lng: number };
type City = Point & { qid: string; name: string; countries: string[] };
type Place = Omit<CityLink, "cities"> & {
  list: string;
  at: Point | null;
  countries: string[];
  attributes: Record<string, unknown>;
};

/** Farther from the centre than this, a place is not linked even if its area belongs to the city. */
const MAX_KM = 22;
/** Large parks reach far out of the city that officially holds them. */
const MAX_KM_PARK = 10;
const ITEMS_PER_QUERY = 120;

/** Lists whose items are in one place. Musicals, films and books are not, and climbs are never in a city. */
const LISTS_WITH_PLACES = [
  "stadiums", "race-tracks", "national-parks", "festivals", "wonders", "restaurants",
  "michelin-three-star", "modern-season", "london-museums", "rail-journeys",
  ...Object.keys(CITIES).flatMap((city) => [`museums-${city}`, `attractions-${city}`]),
];
/** The city that a whole list is about. Checked by hand, so distance doesn't matter: Cape Point is 50 km out. */
const CITY_OF_LIST = new Map([
  ["london-museums", "London"],
  ...Object.entries(CITIES).flatMap(([key, { name }]) => [`museums-${key}`, `attractions-${key}`].map((list) => [list, name] as const)),
]);

/** City states, whose capital is the country itself, and Jerusalem, which two countries on the list claim. */
const NOT_LINKED = new Set(["Q237", "Q235", "Q334", "Q1218", "Q212938"]);

/**
 * Areas that Wikidata keeps apart from the city, but that people mean when they name it. Places
 * there do not lead to the city's own item. Checked by hand; never add a wider region.
 */
const SAME_AS_CITY: Record<string, string> = {
  Q23306: "Q84", // Greater London
  Q240: "Q239", // Brussels-Capital Region
  Q504125: "Q1748", // Copenhagen Municipality
  Q506250: "Q1754", // Stockholm Municipality
  Q1224979: "Q1524", // Athens Municipality
  Q3940419: "Q220", // Roma Capitale
  Q2074197: "Q3711", // City of Belgrade
  Q30805: "Q85", // Cairo Governorate
  Q1094207: "Q3926", // City of Tshwane, for Pretoria
  Q16594: "Q1335", // Montevideo Department
  Q45632: "Q2887", // Santiago Province
  Q3357901: "Q3777", // Ouagadougou Department
};

/** In the city, but Wikidata's areas do not lead there. By key: a Wikidata id or a World Heritage number. */
const ADDED_BY_HAND: Record<string, string> = {
  Q174062: "Q597", // Circuito de Monsanto, Lisbon
  Q173835: "Q2844", // Autódromo Internacional Nelson Piquet, Brasília
  Q657768: "Q1757", // Helsinki Thunder
  Q7981321: "Q23661", // Wellington 500
  Q18946072: "Q649", // Moscow Street Circuit
  Q24089734: "Q3114", // Canberra Street Circuit
  Q16890401: "Q1486", // Circuito Retiro, Buenos Aires
  Q16890407: "Q1486", // Circuito Costanera, Buenos Aires
  Q98932054: "Q1533", // Paseo Los Próceres, Caracas
  Q111948588: "Q3630", // Jaya Ancol Circuit, Jakarta
  Q130262864: "Q147738", // Saint Helier Circuit
  Q2096774: "Q1770", // Pirita-Kose-Kloostrimetsa Circuit, Tallinn
  Q116791828: "Q3777", // Bangr Weoogo Park, Ouagadougou
  "1349": "Q727", // Canal ring, Amsterdam
  "1227": "Q3929", // Aapravasi Ghat, Port Louis
  "565": "Q3561", // Casbah of Algiers
  "541": "Q216", // Vilnius Old Town
  "822": "Q1770", // Tallinn Old Town
  "986": "Q1533", // University City of Caracas
  "445": "Q2844", // Pilot plan of Brasília
  "1376": "Q36168", // Historic Bridgetown and its garrison
  "204-001": "Q1563", // Old Havana
  "204-007": "Q1563", // Torreón de la Chorrera, Havana
  "204-011": "Q1563", // Castillo del Príncipe, Havana
  "400-002": "Q1781", // Andrássy út, Budapest
  "1401-002": "Q3551", // Hassan Mosque, Rabat
  "1401-003": "Q3551", // Diour Jamaâ, Rabat
  "89-002": "Q85", // Mosque of Ibn Tulun and the Citadel, Cairo
  "1643-004": "Q437", // Roman walls in Mirje, Ljubljana
  "1643-006": "Q437", // St. Francis of Assisi Church, Ljubljana
  "1643-007": "Q437", // Žale Cemetery, Ljubljana
  "1582-005": "Q3306", // Panamá Viejo, Panama City
};

/** The evidence names the city, but the place is outside it or in more places than that. */
const NOT_IN_CITY = new Set([
  "restaurant/jordnr-copenhagen", // in Gentofte
  "museum/amsterdam/cobra-museum", // in Amstelveen
  "1338", // Jantar Mantar in Jaipur; Wikidata also puts this number on the one in New Delhi
  "1708", // Appian Way, from Rome to Brindisi
]);

export async function buildCityLinks(bundles: Record<string, Bundle>): Promise<CityLinks> {
  const cities: City[] = bundles.capitals.entities.flatMap((e) =>
    e.qid && e.lat !== null && e.lng !== null && !NOT_LINKED.has(e.qid)
      ? [{ qid: e.qid, name: e.name, countries: e.countries, lat: e.lat, lng: e.lng }]
      : [],
  );
  for (const qid of [...Object.values(SAME_AS_CITY), ...Object.values(ADDED_BY_HAND)]) {
    if (!cities.some((city) => city.qid === qid)) throw new Error(`${qid} is not on the capitals list`);
  }
  const places = [
    ...LISTS_WITH_PLACES.flatMap((list) =>
      // An event on a race track follows the track.
      bundles[list].entities.filter((e) => !e.trackQid).map((e) => toPlace(list, e, bundles[list])),
    ),
    ...(await heritageSites()),
  ];
  const near = places.filter((place) => place.at && (CITY_OF_LIST.has(place.list) || cities.some((city) => isNear(place, city))));
  const sites = near.filter((place) => place.list === "world-heritage");
  const names = await fetchNames(sites.flatMap((site) => site.qid ?? []));
  for (const site of sites) site.name = names.get(site.qid ?? "") ?? site.key;
  const areas = await citiesOfAreas(near.flatMap((place) => place.qid ?? []), cities);
  return { builtAt: new Date().toISOString().slice(0, 10), ...linkPlaces(places, cities, areas) };
}

/** Exported for tests. `areas` holds, for each place on Wikidata, the cities its areas lead to. */
export function linkPlaces(places: Place[], cities: City[], areas: Map<string, Set<string>>): Omit<CityLinks, "builtAt"> {
  const links = new Map<string, CityLink>();
  const review: string[] = [];
  for (const place of places) {
    if (NOT_IN_CITY.has(place.key)) continue;
    const near = cities.filter((city) => isNear(place, city));
    const towns = townsOf(place);
    let found: City[];
    if (place.list === "rail-journeys" || CITY_OF_LIST.has(place.list)) {
      // Only the names count: the far end of a journey is not near its start, nor Cape Point near the centre.
      found = cities.filter((city) => towns.includes(city.name) && inSameCountry(place, city));
    } else {
      const byHand = ADDED_BY_HAND[place.key];
      // Our own town column was checked by hand, so it decides where there is one.
      found = near.filter((city) =>
        byHand ? city.qid === byHand : towns.length > 0 ? towns.includes(city.name) : areas.get(place.qid ?? "")?.has(city.qid),
      );
    }
    if (found.length === 0) {
      if (near.length > 0) review.push(`${place.list}: ${place.name} is near ${near.map((c) => c.name).join(", ")}, not linked`);
      continue;
    }
    const { source, key, qid, name } = place;
    links.set(`${source} ${key}`, { source, key, qid, name, cities: found.map((city) => city.qid) });
  }
  const byKey = (a: CityLink, b: CityLink) => `${a.source} ${a.key}`.localeCompare(`${b.source} ${b.key}`, "en");
  return { links: [...links.values()].sort(byKey), review };
}

function toPlace(list: string, e: EntityInput, bundle: Bundle): Place {
  return {
    list,
    source: e.whsRef ? "unesco" : e.importKey ? (bundle.source ?? CURATED) : WIKIDATA,
    key: e.whsRef ?? e.importKey ?? e.qid ?? "",
    qid: e.qid,
    name: e.name,
    at: e.lat !== null && e.lng !== null ? { lat: e.lat, lng: e.lng } : null,
    countries: e.countries,
    attributes: e.attributes,
  };
}

/** Names of the towns that our own columns give, such as "Chelsea, London" or "Paris 8e". */
function townsOf({ list, attributes }: Place): string[] {
  const city = CITY_OF_LIST.get(list);
  if (city) return [city];
  // The town of a track is the nearest well-known one, often not the one it is in.
  if (list === "race-tracks") return [];
  const given = list === "rail-journeys" ? [attributes.from, attributes.to] : [attributes.city ?? attributes.town];
  return given
    .filter((town): town is string => typeof town === "string")
    .map((town) => (town === "London Euston" ? "London" : town.replace(/^.*, /, "").replace(/^Paris \d+e$/, "Paris")));
}

function isNear(place: Place, city: City): boolean {
  if (!place.at || !inSameCountry(place, city)) return false;
  return kilometres(place.at, city) <= (place.list === "national-parks" ? MAX_KM_PARK : MAX_KM);
}

/** World Heritage sites carry no country here; the chain of areas already settles it for them. */
function inSameCountry(place: Place, city: City): boolean {
  return place.countries.length === 0 || place.countries.some((code) => city.countries.includes(code));
}

function kilometres(a: Point, b: Point): number {
  const rad = Math.PI / 180;
  const h =
    Math.sin(((b.lat - a.lat) * rad) / 2) ** 2 +
    Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(((b.lng - a.lng) * rad) / 2) ** 2;
  return 2 * 6371 * Math.asin(Math.sqrt(h));
}

/** World Heritage sites and their numbered parts, by the site number that is also their key. */
async function heritageSites(): Promise<Place[]> {
  const rows = await sparql("SELECT ?item ?ref ?point WHERE { ?item wdt:P757 ?ref ; wdt:P625 ?point }");
  const sites = new Map<string, Place>();
  // Plain numbers first: after an extension, UNESCO sometimes numbered the parts again ("1133quinquies-020").
  const plainFirst = rows.toSorted((a, b) => Number(/[a-z]/i.test(a.ref)) - Number(/[a-z]/i.test(b.ref)) || a.item.localeCompare(b.item));
  for (const { item, ref, point } of plainFirst) {
    const number = /^(\d+)[a-z]*(?:-(\d+))?$/i.exec(ref);
    const match = /^Point\((\S+) (\S+)\)$/.exec(point);
    if (!number || !match) continue;
    const key = number[2] ? `${number[1]}-${number[2].padStart(3, "0")}` : number[1];
    if (sites.has(key)) continue;
    const at = { lat: Number(match[2]), lng: Number(match[1]) };
    sites.set(key, { list: "world-heritage", source: "unesco", key, qid: item, name: key, at, countries: [], attributes: {} });
  }
  // A site with numbered parts is in many places; the parts themselves are linked.
  const serial = new Set([...sites.keys()].filter((key) => key.includes("-")).map((key) => key.split("-")[0]));
  return [...sites.values()].filter((site) => !serial.has(site.key));
}

async function fetchNames(ids: string[]): Promise<Map<string, string>> {
  const items = ids.map((id) => `wd:${id}`).join(" ");
  const rows = await sparql(`
    SELECT ?item ?name WHERE { VALUES ?item { ${items} } ?item rdfs:label ?name . FILTER(LANG(?name) = "en") }`);
  return new Map(rows.map(({ item, name }) => [item, name]));
}

/** Follows each place's administrative areas upwards on Wikidata to the cities they are part of. */
async function citiesOfAreas(ids: string[], cities: City[]): Promise<Map<string, Set<string>>> {
  const known = new Set(cities.map((city) => city.qid));
  const unique = [...new Set(ids)];
  const found = new Map<string, Set<string>>();
  for (let i = 0; i < unique.length; i += ITEMS_PER_QUERY) {
    const items = unique.slice(i, i + ITEMS_PER_QUERY).map((id) => `wd:${id}`).join(" ");
    const rows = await sparql(`
      SELECT DISTINCT ?item ?area WHERE {
        VALUES ?item { ${items} }
        ?item (wdt:P131|wdt:P276)/wdt:P131* ?area .
      }`);
    for (const { item, area } of rows) {
      const city = SAME_AS_CITY[area] ?? area;
      if (!known.has(city)) continue;
      if (!found.has(item)) found.set(item, new Set());
      found.get(item)?.add(city);
    }
  }
  return found;
}
