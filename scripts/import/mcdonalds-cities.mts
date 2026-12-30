import { createHash } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import type { CityLink } from "./city-links.mts";
import { OVERTURE, type Bundle } from "./types.mts";
import { sparql } from "./wikidata.mts";

/**
 * Which city each McDonald's is in, and the cities that this needs. The rule is
 * that of `city-links.mts`: the address has to name the city, and the distance is only a cap.
 */
export type CityInput = { qid: string; name: string; lat: number; lng: number; country: string; aliases: string[] };
export type RestaurantCities = {
  builtAt: string;
  cities: CityInput[];
  /** Overture id of a restaurant to the Wikidata id of its city. */
  restaurants: Record<string, string>;
  review: string[];
};

/** A place on Wikidata that has the name of a city in an address, one row per name and class. */
export type Candidate = {
  item: string;
  /** The name as it is in the address. */
  name: string;
  country: string;
  point: string;
  class: string;
  /** Number of Wikipedia editions and sister projects with a page on it. */
  links: number;
};
export type Classes = { settlements: Set<string>; municipalities: Set<string>; districts: Set<string> };

type Point = { lat: number; lng: number };
/** `isPart`: only a part of the city with this id, so its name and position are not the city's. */
type City = Point & { qid: string; isPart: boolean; links: number; isSettlement: boolean; names: Set<string> };

const MAX_KM = 22;
const NEW_YORK = "Q60";
/** Parts of a city that addresses give as the city. */
const PART_OF_CITY: Record<string, string> = {
  Q11299: NEW_YORK, Q18419: NEW_YORK, Q18424: NEW_YORK, Q18426: NEW_YORK, Q18432: NEW_YORK,
};
/** Tokyo as people mean it is a prefecture whose centre is split into wards, each with its own town hall. */
const TOKYO = "Q1490";
const TOKYO_WARD = "Q5327704";
/** American addresses shorten names that Wikidata has in full. */
const SHORTENED: [RegExp, string][] = [
  [/^Mt\.? /, "Mount "], [/^Ft\.? /, "Fort "], [/^Pt\.? /, "Port "], [/^St /, "St. "], [/^Ste /, "Ste. "],
  [/ Twp\.?$/, " Township"], [/ Hts\.?$/, " Heights"], [/ Spgs\.?$/, " Springs"], [/^N\.? /, "North "],
  [/^S\.? /, "South "], [/^E\.? /, "East "], [/^W\.? /, "West "],
];
/** Languages of the addresses, besides English. The rest of the world uses Spanish or English. */
const LANGUAGES: Record<string, string> = {
  AD: "ca", AT: "de", AW: "nl", AZ: "az", BE: "nl fr de", BG: "bg", BN: "ms", BR: "pt", CA: "fr", CH: "de fr it",
  CN: "zh zh-hans zh-cn", CW: "nl", CY: "el tr", CZ: "cs", DE: "de", DK: "da", EE: "et", ES: "es ca eu gl",
  FI: "fi sv", FR: "fr", GB: "cy", GE: "ka", GF: "fr", GP: "fr", GR: "el", HK: "zh zh-hant zh-hk", HR: "hr",
  HU: "hu", ID: "id", IE: "ga", IL: "he", IN: "hi", IT: "it", JP: "ja", KR: "ko", LB: "ar fr", LI: "de", LT: "lt",
  LU: "fr de lb", LV: "lv", MA: "ar fr", MC: "fr", MD: "ro", MF: "fr", MO: "zh zh-hant pt", MQ: "fr", MY: "ms",
  NC: "fr", NL: "nl", NO: "nb nn", PF: "fr", PH: "tl ceb", PK: "ur", PL: "pl", PT: "pt", RE: "fr", RO: "ro",
  RS: "sr", SE: "sv", SI: "sl", SK: "sk", SR: "nl", SX: "nl", TH: "th", TR: "tr", TW: "zh zh-hant zh-tw",
  UA: "uk ru", VN: "vi", ZA: "af",
};
/** Wikidata puts places in these territories in the country they belong to. */
const PART_OF: Record<string, string> = {
  AS: "Q30", AW: "Q29999", CW: "Q29999", GF: "Q142", GI: "Q145", GP: "Q142", GU: "Q30", HK: "Q148", IM: "Q145", JE: "Q145",
  MF: "Q142", MO: "Q148", MP: "Q30", MQ: "Q142", NC: "Q142", PF: "Q142", PR: "Q30", RE: "Q142", SX: "Q29999", VI: "Q30",
};
const ARABIC = new Set(["AE", "BH", "EG", "JO", "KW", "OM", "QA", "SA"]);
const VALUES_PER_QUERY = 240;
const ITEMS_PER_QUERY = 300;
/** Answers are kept here (not committed), so a build that stops halfway goes on where it was. */
const CACHE_DIR = path.join(import.meta.dirname, "overture/city-names");

export async function buildRestaurantCities(restaurants: Bundle, capitals: Bundle): Promise<RestaurantCities> {
  const named = new Map<string, Set<string>>();
  for (const { countries, attributes } of restaurants.entities) {
    if (typeof attributes.city !== "string") continue;
    named.set(countries[0], (named.get(countries[0]) ?? new Set()).add(attributes.city));
  }
  const countries = new Map((await cached("countries", fetchCountries)).map((row) => [row.code, row.item]));
  // Wikidata gives the code to the whole Kingdom, but puts places in the Netherlands.
  countries.set("NL", "Q55");
  const candidates: Candidate[] = [];
  for (const [country, names] of [...named].sort((a, b) => a[1].size - b[1].size)) {
    const inFull = [...names].map((name) => fullName(country, name)).filter((name) => !names.has(name));
    for (const batch of [[...names].sort(), [...new Set(inFull)].sort()]) {
      candidates.push(...(await fetchCandidates(country, countries.get(country) ?? "", batch)));
    }
  }
  const classes = {
    settlements: await subclassesOf("Q486972"),
    municipalities: await subclassesOf("Q15284"),
    // Neighbourhoods, ancient cities, archaeological sites and metropolitan areas: never the city of an address ("Hispalis" for Seville).
    districts: new Set((await Promise.all(["Q123705", "Q15661340", "Q839954", "Q1907114"].map(subclassesOf))).flatMap((x) => [...x])),
  };
  const { restaurants: links, cities, review } = matchCities(restaurants, candidates, classes);

  // Capitals are listed too: one in a territory, such as Taipei, is on no list, and a load leaves the
  // others as they are. Their names are asked apart, so that a change to the capitals list asks little.
  const isCapital = new Set(capitals.entities.map((capital) => capital.qid));
  const english = new Map<string, string>();
  for (const capital of [false, true]) {
    const ids = cities.filter((city) => isCapital.has(city.qid) === capital).map((city) => city.qid);
    for (const [qid, name] of await englishNames(ids)) english.set(qid, name);
  }
  return {
    builtAt: new Date().toISOString().slice(0, 10),
    cities: cities
      .map(({ qid, names, lat, lng, country }) => {
        const name = english.get(qid) ?? [...names][0];
        return { qid, name, lat, lng, country, aliases: [...names].filter((other) => other !== name).sort() };
      })
      .sort((a, b) => (a.country + a.qid < b.country + b.qid ? -1 : 1)),
    restaurants: links,
    review,
  };
}

/** The links in the form that the loader takes for all places. */
export function toCityLinks({ restaurants }: RestaurantCities): CityLink[] {
  return Object.entries(restaurants).map(([key, city]) => ({
    source: OVERTURE, key, qid: null, name: "McDonald's", cities: [city],
  }));
}

/** Exported for tests. */
export function matchCities(bundle: Bundle, candidates: Candidate[], classes: Classes) {
  const byName = new Map<string, City[]>();
  const items = new Map<string, City>();
  for (const { item, name, country, point, class: type, links } of candidates) {
    const isSettlement = classes.settlements.has(type) && !classes.districts.has(type);
    if (!isSettlement && !classes.municipalities.has(type)) continue;
    const match = /^Point\((\S+) (\S+)\)$/.exec(point);
    if (!match) continue;
    const city: City = items.get(item) ?? {
      qid: item, lat: round(Number(match[2])), lng: round(Number(match[1])), isPart: false, links,
      isSettlement: false, names: new Set(),
    };
    city.isSettlement ||= isSettlement && type !== TOKYO_WARD;
    const whole = type === TOKYO_WARD ? TOKYO : PART_OF_CITY[item];
    if (whole) Object.assign(city, { qid: whole, isPart: true });
    items.set(item, city);
    const key = `${country} ${name}`;
    const same = byName.get(key) ?? [];
    if (!same.includes(city)) byName.set(key, [...same, city]);
  }

  const restaurants: Record<string, string> = {};
  const used = new Map<string, City & { country: string }>();
  const unmatched = new Map<string, number>();
  for (const { importKey, lat, lng, countries, attributes } of bundle.entities) {
    if (!importKey || lat === null || lng === null || typeof attributes.city !== "string") continue;
    const key = `${countries[0]} ${attributes.city}`;
    const inFull = `${countries[0]} ${fullName(countries[0], attributes.city)}`;
    // A municipality is only used where the city has no item of its own. Of the rest, the best known.
    const [city] = [...(byName.get(key) ?? []), ...(byName.get(inFull) ?? [])]
      .filter((c) => kilometres({ lat, lng }, c) <= MAX_KM)
      .sort((a, b) => Number(b.isSettlement) - Number(a.isSettlement) || b.links - a.links || (a.qid < b.qid ? -1 : 1));
    if (!city) {
      unmatched.set(key, (unmatched.get(key) ?? 0) + 1);
      continue;
    }
    restaurants[importKey] = city.qid;
    if (city.isPart) continue;
    const known = used.get(city.qid) ?? { ...city, names: new Set<string>(), country: countries[0] };
    known.names.add(attributes.city);
    used.set(city.qid, known);
  }
  const review = [...unmatched]
    .sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1))
    .map(([name, count]) => `${name}: no city found for ${count}`);
  return { restaurants, cities: [...used.values()], review };
}

function fullName(country: string, name: string): string {
  if (country !== "US") return name;
  return SHORTENED.reduce((text, [short, full]) => text.replace(short, full), name);
}

const round = (degrees: number) => Math.round(degrees * 1e5) / 1e5;

function kilometres(a: Point, b: Point): number {
  const perDegree = 111;
  return Math.hypot((a.lat - b.lat) * perDegree, (a.lng - b.lng) * perDegree * Math.cos((a.lat * Math.PI) / 180));
}

async function fetchCandidates(country: string, countryQid: string, names: string[]): Promise<Candidate[]> {
  const languages = ["en", "mul", ...(LANGUAGES[country] ?? (ARABIC.has(country) ? "ar" : "es")).split(" ")];
  const size = Math.floor(VALUES_PER_QUERY / languages.length);
  const found: Candidate[] = [];
  for (let i = 0; i < names.length; i += size) {
    const batch = names.slice(i, i + size);
    found.push(...(await cached(`${country}-${hashOf(batch)}`, () => queryCandidates(country, countryQid, batch, languages))));
  }
  return found;
}

async function queryCandidates(
  country: string, countryQid: string, names: string[], languages: string[],
): Promise<Candidate[]> {
  const values = names.flatMap((name) => languages.map((language) => `${JSON.stringify(name)}@${language}`)).join(" ");
  const rows = await sparql(`
    SELECT DISTINCT ?item ?name ?point ?class ?links WHERE {
      VALUES ?name { ${values} }
      VALUES ?land { ${[countryQid, PART_OF[country]].filter(Boolean).map((qid) => `wd:${qid}`).join(" ")} }
      ?item rdfs:label|skos:altLabel ?name ; wdt:P17 ?land ;
            wdt:P625 ?point ; wdt:P31 ?class ; wikibase:sitelinks ?links .
    }`);
  return rows.map(({ item, name, point, class: type, links }) => ({ item, name, country, point, class: type, links: Number(links) }));
}

const fetchCountries = () => sparql("SELECT ?item ?code WHERE { ?item wdt:P297 ?code }");

async function subclassesOf(qid: string): Promise<Set<string>> {
  const rows = await cached(`subclasses-${qid}`, () => sparql(`SELECT ?class WHERE { ?class wdt:P279* wd:${qid} }`));
  return new Set(rows.map((row) => row.class));
}

async function englishNames(ids: string[]): Promise<Map<string, string>> {
  const sorted = [...ids].sort();
  const names = new Map<string, string>();
  for (let i = 0; i < sorted.length; i += ITEMS_PER_QUERY) {
    const batch = sorted.slice(i, i + ITEMS_PER_QUERY);
    const items = batch.map((id) => `wd:${id}`).join(" ");
    // Since 2025, names that are the same in many languages are only stored as "mul".
    const rows = await cached(`names-${hashOf(batch)}`, () =>
      sparql(`
        SELECT ?item ?name (LANG(?name) AS ?language) WHERE {
          VALUES ?item { ${items} } ?item rdfs:label ?name . FILTER(LANG(?name) IN ("en", "mul"))
        }`),
    );
    for (const { item, name, language } of rows) if (language === "en" || !names.has(item)) names.set(item, name);
  }
  return names;
}

/** Names the answer after the question, so that other names never get an old answer. */
const hashOf = (names: string[]) => createHash("sha256").update(names.join("\n")).digest("hex").slice(0, 12);

async function cached<T>(name: string, fetchIt: () => Promise<T>): Promise<T> {
  const file = path.join(CACHE_DIR, `${name}.json`);
  try {
    return JSON.parse(await readFile(file, "utf8")) as T;
  } catch {
    const value = await fetchIt();
    await mkdir(CACHE_DIR, { recursive: true });
    await writeFile(file, JSON.stringify(value));
    return value;
  }
}
