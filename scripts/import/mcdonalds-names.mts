import { officialNames, type Official } from "./branch-names.mts";
import type { Bundle, EntityInput } from "./types.mts";
import type { RestaurantCities } from "./mcdonalds-cities.mts";
import { sparql } from "./wikidata.mts";

/**
 * Names people from elsewhere know for a McDonald's whose sign or address they can't read (Alex, 28 Dec 2026): "Arlanda Airport"
 * for Arlanda Flygplats, "Central Station" for Bahnhofplatz 2, "Near Ōtsuka Station" for 北大塚 2-13-1. An ordinary street stays
 * as it is. The local address stands below it in the app, so nothing gets lost. Airports come from our own list, stations from
 * Wikidata (CC0). Everywhere else the name is what McDonald's itself calls the restaurant (./branch-names.mts): "Liverpool Street".
 */
export type KnownNames = { builtAt: string; /** Overture id to the name, and the code of the airport. */ names: Record<string, [name: string, code?: string]> };
export type Station = { name: string; lat: number; lng: number };
type Spot = { lat: number; lng: number };

const AIRPORT = /airport|flygplats(?!v)|aeropuerto|a[ée]roport|flughafen(?!s)|luchthaven(?!weg)|lufthavn|lentoasema(?!n)|空港|机场|機場|공항|สนามบิน|ท่าอากาศยาน|havaliman|bandara/iu;
/** Only a road, a hotel or a shopping centre with that name. */
const NOT_THE_AIRPORT = /(?:airport|aeropuerto|a[ée]roport|havaliman\w*)\W+(?:\w+\W+)?(?:r(?:oa)?d|bl(?:vd|d)|boulevard|dr(?:ive)?|ave?(?:nue)?|h(?:ig)?h?wy|way|pkwy|parkway|fwy|creek|st(?:reet)?|avm|business|city|plaza|centre|center|mall|cad|caddesi|yolu|ln|loop|pike|expy|lane|retail|gas|petrol)\b|(?:avenida|av\.?|carretera|rue|route|frente al|estrada|via|calle|blvd\.?|boulevard)\W+(?:\w+\W+){0,2}a[ée]?r?o?(?:e?ropuerto|[ée]roport)|机场路|機場路|机场大道|공항로|空港(?:通|東|西|南|北|町|本町)|\bW AIRPORT\b/iu;
const TERMINAL = /\bterminal\b|\bconcourse\b|\bgate \d|航站楼|ターミナル/iu;

const CENTRAL_WORD = /hauptbahnhof|\bhbf\b|centraal ?station|\bcentral ?station|centralstation|hovedbaneg|bahnhofs?pl(?:atz|\.)/iu;
const CENTRAL_LABEL = /(?:^|\s)(?:central|main)(?: railway| train)? station$|hauptbahnhof$|hbf$|\bcentraal(?: railway)?(?: station)?$/iu;
const NOT_CENTRAL = /airport|port|bus|\bmall\b/iu;
const NEAR_CENTRAL = 200;
/** A walk of ten to twelve minutes. Further away a station says little. */
const NEAR_STATION = 900;

export function metres(a: Spot, b: Spot): number {
  return Math.hypot((a.lat - b.lat) * 111_000, (a.lng - b.lng) * 111_000 * Math.cos((a.lat * Math.PI) / 180));
}
const cell = (s: Spot, down = 0, right = 0) => `${Math.floor(s.lat * 10) + down},${Math.floor(s.lng * 10) + right}`;
/** The closest one, within the pieces of the map around it (some 10 km). */
function finder<T extends Spot>(all: T[]): (s: Spot, max: number) => T | null {
  const grid = Map.groupBy(all, (x) => cell(x));
  return (s, max) => {
    let best: T | null = null, at = max;
    for (const d of [-1, 0, 1]) for (const r of [-1, 0, 1]) for (const x of grid.get(cell(s, d, r)) ?? []) {
      const m = metres(s, x);
      if (m <= at) { best = x; at = m; }
    }
    return best;
  };
}

/** Most letters are not ours: Japanese, Chinese, Arabic, Greek and so on. */
export function otherScript(text: string): boolean {
  const letters = [...text].filter((c) => /\p{L}/u.test(c));
  return letters.length > 0 && letters.filter((c) => !/\p{Script=Latin}/u.test(c)).length > letters.length / 2;
}

/** Called after a person, or longer than anybody says it. */
const AIRPORT_AS_SAID: Record<string, string> = {
  SYD: "Sydney", MAD: "Barajas", BCN: "El Prat", PMI: "Palma", ORY: "Orly", MXP: "Malpensa", BGY: "Bergamo", CTA: "Catania", LIS: "Lisbon", FRA: "Frankfurt", HAM: "Hamburg", IST: "Istanbul", SAW: "Sabiha Gökçen",
  ATL: "Atlanta", DFW: "Dallas Fort Worth", JFK: "JFK", MEX: "Mexico City", GYE: "Guayaquil", SCL: "Santiago", MVD: "Montevideo", LIM: "Lima", GRU: "Guarulhos", GIG: "Galeão", CGH: "Congonhas", BSB: "Brasília", POA: "Porto Alegre", CNF: "Belo Horizonte",
  BOM: "Mumbai", DEL: "Delhi", HYD: "Hyderabad", KHI: "Karachi", CMN: "Casablanca", AUH: "Abu Dhabi", GYD: "Baku",
};
const plain = (s: string) => s.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
/** "Stockholm-Arlanda Airport" in Stockholm is "Arlanda Airport"; "Dubai International Airport" stays "Dubai Airport". */
export function airportName(name: string, city?: string): string {
  let short = name.replace(/\s*\(.*?\)/g, "").replace(/\s*[/].*$/, "").replace(/\s+(?:International|Intl\.?|Regional|Municipal)\b/gi, "").trim();
  // "Amsterdam Airport Schiphol"
  short = short.replace(/^(.+?) Airport (\p{L}[\p{L} -]+)$/u, (_, before: string, own: string) => (city && plain(before) === plain(city) ? `${own} Airport` : `${before} ${own} Airport`));
  if (city && plain(short).startsWith(plain(city))) {
    const rest = short.slice(city.length).replace(/^[\s\-–/]+/, "");
    // "Beijing Capital Airport" and "Seattle–Tacoma Airport" say nothing without the city.
    if (rest && !/^(?:capital |city |central |metropolitan |executive |county )?airport$/i.test(rest) && !/^tacoma/i.test(rest)) short = rest;
  }
  return /airport$/i.test(short) ? short : `${short} Airport`;
}

/** "Xizhimen station" is "Xizhimen Station", without the line behind it. */
export function stationName(label: string): string | null {
  const short = label.replace(/\s*[（(].*?[)）]/g, "").replace(/\s+(?:railway|metro|subway|MRT|train|HSR|MTR|BTS|light rail)?\s*station.*$/i, "").replace(/\s+/g, " ").trim();
  return short && short.length <= 34 && !otherScript(short) && !/^\d|^Q\d/.test(short) ? short[0].toUpperCase() + short.slice(1) : null;
}

export function knownNames(places: EntityInput[], airports: EntityInput[], stations: Station[], cityOf: (id: string) => string | null): KnownNames["names"] {
  const airport = finder(airports.filter((a) => a.attributes?.iata).map((a) => ({ lat: a.lat!, lng: a.lng!, name: a.name, city: String(a.attributes!.city ?? ""), code: String(a.attributes!.iata) })));
  const central = finder(stations.filter((s) => CENTRAL_LABEL.test(s.name) && !NOT_CENTRAL.test(s.name))), station = finder(stations.filter((s) => stationName(s.name)));
  const names: KnownNames["names"] = {};
  for (const p of places) {
    const address = String(p.attributes?.address ?? ""), at = { lat: p.lat!, lng: p.lng! };
    if (!address) continue;
    const says = AIRPORT.test(address) && !NOT_THE_AIRPORT.test(address);
    const flies = says ? airport(at, 9000) : TERMINAL.test(address) && !/\bbus\b|ferry/i.test(address) ? airport(at, 2500) : null;
    if (flies) names[p.importKey!] = [AIRPORT_AS_SAID[flies.code] ? `${AIRPORT_AS_SAID[flies.code]} Airport` : airportName(flies.name, flies.city), flies.code];
    // The word alone will do, but not for "Central Station Road" far from it.
    else if (central(at, NEAR_CENTRAL) || (CENTRAL_WORD.test(address) && central(at, 700))) names[p.importKey!] = ["Central Station"];
    else if (otherScript(address)) {
      const near = station(at, NEAR_STATION), city = cityOf(p.importKey!);
      const name = near ? `Near ${stationName(near.name)} Station` : city;
      if (name) names[p.importKey!] = [name];
    }
  }
  return names;
}

const point = (wkt: string): Spot | null => {
  const m = /^Point\((\S+) (\S+)\)$/.exec(wkt);
  return m && { lat: Number(m[2]), lng: Number(m[1]) };
};
/** Countries whose addresses most people from elsewhere can't read, and where many live by the station. */
const BY_STATION = { JP: "Q17", CN: "Q148", TW: "Q865", KR: "Q884", TH: "Q869" };
/** Without the United Kingdom, where "Central" is often a stop of the Underground, or a station that is gone. */
const EUROPE = "Q183 Q55 Q34 Q20 Q35 Q31 Q40 Q39 Q33 Q38 Q36 Q28 Q213";
async function allStations(): Promise<Station[]> {
  const ask = [
    ...Object.values(BY_STATION).map((c) => `SELECT DISTINCT ?s ?l ?c WHERE { ?s wdt:P31/wdt:P279* wd:Q55488; wdt:P17 wd:${c}; wdt:P625 ?c; rdfs:label ?l. FILTER(lang(?l) = "en") }`),
    `SELECT DISTINCT ?s ?l ?c WHERE { VALUES ?n { ${EUROPE.split(" ").map((q) => `wd:${q}`).join(" ")} } ?s wdt:P17 ?n; wdt:P31 ?k; wdt:P625 ?c; rdfs:label ?l. ?k wdt:P279* wd:Q55488.
      FILTER(lang(?l) = "en" && REGEX(?l, "central|centraal|hauptbahnhof|main (railway )?station", "i")) }`,
  ];
  const all: Station[] = [];
  for (const query of ask) for (const r of await sparql(query)) {
    const at = point(r.c);
    if (at) all.push({ name: r.l, ...at });
  }
  return all;
}

export async function buildKnownNames(mcdonalds: Bundle, airports: Bundle, cities: RestaurantCities, all: Official[], stations?: Station[]): Promise<KnownNames> {
  const byId = new Map(cities.cities.map((c) => [c.qid, c.name]));
  const ours = Object.entries(officialNames(mcdonalds.entities, all)).map(([key, name]): [string, [string]] => [key, [name]]);
  const known = knownNames(mcdonalds.entities, airports.entities, stations ?? (await allStations()), (id) => byId.get(cities.restaurants[id]) ?? null);
  // An airport or central station goes first: people look for those by that word.
  const names = { ...Object.fromEntries(ours), ...known };
  return { builtAt: new Date().toISOString(), names: Object.fromEntries(Object.entries(names).sort(([a], [b]) => (a < b ? -1 : 1))) };
}
