import { readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import type { KnownNames } from "../mcdonalds-names.mts";
import { OVERTURE, type Bundle, type EntityInput } from "../types.mts";

/** A row as `overture/mcdonalds.py` writes it. */
export type Candidate = {
  id: string;
  confidence: number | null;
  brand: { wikidata: string | null; names: { primary: string | null } | null } | null;
  addresses: Address[] | null;
  names: { primary: string };
  sources: { dataset: string }[];
  operating_status: string | null;
  taxonomy: { primary: string | null } | null;
  bbox: { xmin: number; xmax: number; ymin: number; ymax: number };
};
type Address = { freeform: string | null; locality: string | null; country: string | null };

type Branch = {
  id: string;
  country: string;
  city: string | null;
  street: string | null;
  lat: number;
  lng: number;
  confidence: number;
  sources: Set<string>;
  open: boolean;
};

/**
 * Restaurants per market at the end of 2025, as McDonald's itself reports them (corporate.mcdonalds.com).
 * Used to spot leftovers, and to print the difference per country.
 */
export const OWN_COUNTS: Record<string, number> = {
  US: 13706, AU: 1092, AT: 212, BE: 128, CA: 1520, CZ: 140, FR: 1630, DE: 1382, IE: 95, IT: 805, LU: 11, NL: 266,
  NZ: 176, PL: 618, PT: 220, SK: 54, ES: 665, CH: 189, GB: 1507, UA: 135, BN: 7, IN: 757, ID: 314, MY: 372,
  PH: 851, SG: 153, KR: 401, TW: 430, TH: 242, VN: 45, MO: 41, HK: 266, CN: 7740, JP: 3025, AZ: 34, BG: 47,
  HR: 49, DK: 121, EE: 11, FI: 90, GE: 27, GR: 34, HU: 123, IL: 235, LV: 14, LT: 19, MT: 10, MD: 11,
  MA: 80, NO: 95, RO: 114, RS: 39, SI: 29, SE: 205, AR: 231, AW: 3, BS: 3, BR: 1230, CL: 125, CO: 73,
  CR: 79, CW: 5, DO: 25, EC: 36, SV: 28, GF: 3, GP: 9, GT: 124, HN: 16, MQ: 10, MX: 380, NI: 10,
  PA: 84, PY: 30, PE: 30, PR: 94, SX: 3, SR: 2, TT: 4, UY: 35, VE: 79, VI: 5, BH: 32, CY: 23,
  EG: 194, JO: 45, KW: 89, LB: 23, MU: 18, OM: 35, PK: 70, QA: 78, RE: 18, SA: 458, ZA: 407, TR: 306,
  AE: 222,
};
/** Places that McDonald's counts under another market. */
const INSIDE_ANOTHER_MARKET = ["AD", "AS", "FJ", "GG", "GI", "GU", "IM", "JE", "LI", "MC", "MF", "MP", "NC", "PF", "SM", "WS"];

const OWN_NAMES = /mc ?donald.?s|macdonald.?s|макдоналд|マクドナルド|麦当劳|麥當勞|맥도날드|ماكدونالدز|מקדונלד|แมคโดนัลด์/iu;
const OWN_BRANDS = /^(McDonald's|Restaurants McDonald’s|מקדונלד'ס|マクドナルド)$/u;
/** Cafés and dessert counters inside or beside a restaurant, offices and the charity. */
const NOT_A_RESTAURANT =
  /ronald|office|mc ?caf|corporate|headquarter|university|parking|playplace|dessert|centro de postres|quiosque|kiosk|quiosco|mcexpress|oficina|warehouse|distribution/i;
/** In Brazil the store codes CK and CKR mark dessert counters, and "fechada" means closed. */
const NOT_A_RESTAURANT_BR = /fechad|\bC[ -]?KR?\b/i;
const FOOD = new Set(["fast_food_restaurant", "burger_restaurant", "restaurant"]);
/** AllThePlaces reads the chain's own store finder, and Uberall publishes a chain's own listings. */
const FROM_THE_CHAIN = ["AllThePlaces", "Uberall"];

/**
 * Entries that are clearly wrong in the source, seen on the map: a restaurant in the United States with
 * the minus sign missing from its longitude shows up in western China.
 */
const WRONG_IN_SOURCE = [
  "35399c98-d62b-47c4-8b8d-252dd7c3fe66", // Henderson, 1421-A Hwy 39
  "41efa364-5a4b-478d-8d3f-abf0e98e71db", // La Loma
  "46948135-fa80-4e56-9245-6ea09b72f963", // Arlanda Flygplats, but in Solna; the real one is there too
];

export async function buildMcDonalds(): Promise<Bundle> {
  const file = path.join(import.meta.dirname, "../overture/candidates.json");
  const { release, rows } = JSON.parse(await readFile(file, "utf8")) as { release: string; rows: Candidate[] };
  const right = rows.filter((row) => !WRONG_IN_SOURCE.includes(row.id)), branches = cleanBranches(right);
  // The app looks in here when somebody misses one: src/lib/missing.ts.
  await writeFile(path.join(import.meta.dirname, "../../../src/lib/left-out/mcdonalds.json"), `[\n${leftOut(right, branches).map((b) => JSON.stringify(b)).join(",\n")}\n]\n`);
  const { names } = await readFile(path.join(import.meta.dirname, "../built/mcdonalds-names.json"), "utf8").then((t) => JSON.parse(t) as KnownNames, () => ({ names: {} as KnownNames["names"] }));
  return {
    catalogueKey: "mcdonalds",
    entityTypeKey: "mcdonalds",
    source: OVERTURE,
    builtAt: new Date().toISOString(),
    entities: branches.map((b) => toEntity(b, names[b.id])),
    review: [`Overture Maps release ${release}`, ...compareCounts(branches)],
    credit: {
      attribution:
        "Overture Maps Foundation, with data from Meta, Microsoft, Foursquare, AllThePlaces, Uberall and BrightQuery. Not affiliated with McDonald's",
      licence: "CDLA-Permissive-2.0, Apache-2.0 and CC0 1.0",
      sourceUrl: "https://docs.overturemaps.org/attribution/",
    },
    // Guam and other small territories are not in the database.
    keepWithoutCountry: true,
    similarNames: true,
    takenOff: WRONG_IN_SOURCE,
    expected: { min: 35_000, max: 46_000 },
  };
}

/** What the source has and we were not sure enough of, further than 150 metres from what we did take. Never on a list by itself. */
export type LeftOut = [id: string, street: string, city: string | null, country: string, lat: number, lng: number];
export function leftOut(rows: Candidate[], kept: Branch[]): LeftOut[] {
  const grid = Map.groupBy(kept, (b) => cellOf(b).join());
  const out: Branch[] = [];
  for (const b of openRestaurants(rows)) {
    if (!b.street || nearby(grid, b).some((other) => metres(b, other) < 150)) continue;
    const cell = cellOf(b).join();
    grid.set(cell, [...(grid.get(cell) ?? []), b]);
    out.push(b);
  }
  fillCities([...kept.map((b) => ({ ...b })), ...out]);
  return out.sort((a, b) => (a.country + a.id < b.country + b.id ? -1 : 1)).map((b) => [b.id.replaceAll("-", "").slice(0, 10), b.street!.slice(0, 100), b.city, b.country, b.lat, b.lng]);
}

function openRestaurants(rows: Candidate[]): Branch[] {
  const cafes = Map.groupBy(rows.filter(isOpenCafe).map(toBranch), (c) => cellOf(c).join());
  return rows
    .filter(isRestaurant)
    .map(toBranch)
    .map((b) => ({ ...b, open: b.open || nearby(cafes, b).some((c) => metres(b, c) < 75) }))
    .filter((b) => b.country in OWN_COUNTS || INSIDE_ANOTHER_MARKET.includes(b.country))
    .filter((b) => fromTheChain(b) || b.confidence >= 0.5)
    .sort(byEvidence);
}

/** Drops what is not a restaurant, joins double entries and removes leftovers of closed branches. */
export function cleanBranches(rows: Candidate[]): Branch[] {
  const found = openRestaurants(rows);

  const grid = new Map<string, Branch[]>();
  const kept: Branch[] = [];
  for (const branch of found) {
    if (nearby(grid, branch).some((other) => isSame(branch, other))) continue;
    const cell = cellOf(branch).join();
    grid.set(cell, [...(grid.get(cell) ?? []), branch]);
    kept.push(branch);
  }

  // Closed branches live on in single third-party sources. Where a country has more branches than
  // McDonald's itself counts, the weakest of those go first.
  const perCountry = Map.groupBy(kept, (b) => b.country);
  const leftovers = new Set<Branch>();
  for (const [country, branches] of perCountry) {
    const extra = branches.length - (OWN_COUNTS[country] ?? Infinity);
    if (extra <= 0) continue;
    const weakest = branches.filter(isWeak).sort((a, b) => a.confidence - b.confidence);
    for (const branch of weakest.slice(0, extra)) leftovers.add(branch);
  }
  const result = kept.filter((b) => !leftovers.has(b));
  fillCities(result);
  // A fixed order keeps the difference between two builds readable.
  return result.sort((a, b) => (a.country + a.id < b.country + b.id ? -1 : 1));
}

function isRestaurant(row: Candidate): boolean {
  const name = row.names.primary;
  const brand = row.brand?.names?.primary;
  // Many branches carry the brand name without its Wikidata id, and some have no brand at all.
  const isOwnBrand = row.brand?.wikidata === "Q38076" || OWN_BRANDS.test(brand ?? "");
  if (!isOwnBrand && (brand || !OWN_NAMES.test(name) || name.length > 40)) return false;
  if (NOT_A_RESTAURANT.test(name)) return false;
  if (row.addresses?.[0]?.country === "BR" && NOT_A_RESTAURANT_BR.test(name)) return false;
  const category = row.taxonomy?.primary;
  return (!category || FOOD.has(category)) && row.operating_status !== "permanently_closed";
}

/** A McCafé is no restaurant of its own, but one that the chain itself lists as open says that the restaurant around it is too. */
const isOpenCafe = (row: Candidate) =>
  /mc ?caf/i.test(row.names.primary) && row.operating_status === "open" && row.sources.some((s) => FROM_THE_CHAIN.includes(s.dataset));

function toBranch(row: Candidate): Branch {
  const address = row.addresses?.[0];
  return {
    id: row.id,
    country: address?.country ?? "",
    city: readableCase(address?.locality) ?? cityInAddress(address),
    street: streetOf(address) ?? storeName(row.names.primary),
    lat: round((row.bbox.ymin + row.bbox.ymax) / 2),
    lng: round((row.bbox.xmin + row.bbox.xmax) / 2),
    confidence: row.confidence ?? 0,
    sources: new Set(row.sources.map((s) => s.dataset).filter((name) => !name.startsWith("Overture"))),
    open: row.operating_status === "open",
  };
}

/** Five decimals is about a metre. */
const round = (degrees: number) => Math.round(degrees * 1e5) / 1e5;

const fromTheChain = (b: Branch) => FROM_THE_CHAIN.some((source) => b.sources.has(source));
/**
 * Of those from Microsoft alone, 10 of 14 with this confidence stood on another map too, and 0 of 10 below it (a sample
 * of December 2026). Muntplein in Amsterdam was one that went missing.
 */
const SURE = 0.95;
const isWeak = (b: Branch) =>
  !b.open && b.sources.size === 1 && (b.sources.has("Foursquare") || (b.sources.has("Microsoft") && b.confidence < SURE));

/** Best evidence first, so that the best of several double entries is the one that stays. */
function byEvidence(a: Branch, b: Branch): number {
  const rank = (x: Branch) => [fromTheChain(x), x.open, x.sources.size > 1, x.sources.has("meta"), x.confidence].map(Number);
  const [left, right] = [rank(a), rank(b)];
  const first = left.findIndex((value, i) => value !== right[i]);
  return first < 0 ? (a.id < b.id ? -1 : 1) : right[first] - left[first];
}

function isSame(branch: Branch, better: Branch): boolean {
  const distance = metres(branch, better);
  if (distance < 100) return true;
  const number = houseNumber(branch);
  if (distance < 1000 && number && number === houseNumber(better)) return true;
  // Two branches can be this close in a city centre, so only believe it from a well-supported entry, or from a sure one
  // at another address: Nieuwendijk 212 in Amsterdam is 300 metres from Kalverstraat 45.
  if (distance >= 400 || (branch.open && branch.sources.has("meta"))) return false;
  const other = houseNumber(better);
  return !(distance >= 150 && number && other && branch.confidence >= SURE && !isWeak(branch));
}

const houseNumber = (b: Branch) => b.street?.match(/\d+/)?.[0];

function metres(a: Branch, b: Branch): number {
  const perDegree = 111_000;
  return Math.hypot((a.lat - b.lat) * perDegree, (a.lng - b.lng) * perDegree * Math.cos((a.lat * Math.PI) / 180));
}

const cellOf = (b: Branch) => [Math.floor(b.lat * 100), Math.floor(b.lng * 100)];

/** Entries in the surrounding cells of about a kilometre. */
function nearby(grid: Map<string, Branch[]>, branch: Branch): Branch[] {
  const [row, column] = cellOf(branch);
  return [-1, 0, 1].flatMap((r) => [-2, -1, 0, 1, 2].flatMap((c) => grid.get(`${row + r},${column + c}`) ?? []));
}

/** "DEN HAAG" becomes "Den Haag". Anything not all in capitals is left alone. */
function readableCase(text: string | null | undefined): string | null {
  const trimmed = text?.trim().replace(/\s+/g, " ");
  if (!trimmed) return null;
  if (trimmed !== trimmed.toUpperCase() || trimmed === trimmed.toLowerCase()) return trimmed;
  return trimmed.toLowerCase().replace(/(^|[\s\-/(])\p{L}/gu, (start) => start.toUpperCase());
}

const JAPANESE_CITY = /^(?:東京都|北海道|(?:京都|大阪)府|.{2,3}県)?(.+?(?:市|区|町|村))/u;

/** Countries that write the house number after the street. Some entries have it the other way round. */
const NUMBER_AFTER_STREET = new Set(["AT", "CZ", "DE", "DK", "ES", "FI", "HR", "IT", "NL", "NO", "PL", "PT", "SE", "SI", "SK"]);
/** "45-47 Kalverstraat": a number, then a name without further numbers or commas. */
const NUMBER_FIRST = /^(\d+[a-z]?(?:-\d+[a-z]?)?) (\p{L}[^\d,]+)$/iu;

/** The address line, without the prefecture and city that Japanese ones start with. */
function streetOf(address: Address | undefined): string | null {
  const line = readableCase(address?.freeform);
  if (address?.country === "JP") return line?.replace(JAPANESE_CITY, "") || line;
  return NUMBER_AFTER_STREET.has(address?.country ?? "") ? (line?.replace(NUMBER_FIRST, "$2 $1") ?? null) : line;
}

/** Some store finders give no address but a name such as "JOS - JOINVILLE GARTEN SHOPPING". */
function storeName(name: string): string | null {
  if (OWN_NAMES.test(name)) return null;
  return readableCase(name.replace(/^[A-Z]{3} - |(?: - [A-Z]{3})$/g, ""));
}

/** Japanese, Chinese and Austrian address lines often hold the city. */
function cityInAddress(address: Address | undefined): string | null {
  const line = address?.freeform ?? "";
  if (address?.country === "JP") {
    return line.match(JAPANESE_CITY)?.[1] ?? null;
  }
  if (address?.country === "AT") return line.match(/,\s*(?:A-)?\d{4}\s+(.+)$/)?.[1] ?? null;
  if (address?.country === "TW" || address?.country === "CN") return line.match(/([^\d\s省]{2,3}[市縣县])/u)?.[1] ?? null;
  return null;
}

/** A branch without a city takes that of the closest branch within three kilometres. */
function fillCities(branches: Branch[]): void {
  const grid = Map.groupBy(branches.filter((b) => b.city), (b) => cellOf(b).join());
  for (const branch of branches) {
    if (branch.city) continue;
    const closest = nearby(grid, branch).sort((a, b) => metres(branch, a) - metres(branch, b))[0];
    if (closest && metres(branch, closest) < 3000) branch.city = closest.city;
  }
}

function toEntity(branch: Branch, known?: [name: string, code?: string]): EntityInput {
  // All branches have the same name, so the place is what tells them apart.
  const street = branch.street && branch.street.length > 60 ? branch.street.split(",")[0].slice(0, 60).trim() : branch.street;
  // The known name goes before the local one, so a search finds both, and an airport by its code too.
  const place = [branch.city, known && known[0] !== branch.city && (known[1] ? `${known[0]} (${known[1]})` : known[0]), street].filter(Boolean).join(", ");
  return {
    qid: null,
    importKey: branch.id,
    name: place ? `McDonald's ${place}` : "McDonald's",
    lat: branch.lat,
    lng: branch.lng,
    aliases: [],
    attributes: {
      brand: "McDonald's",
      ...(branch.city ? { city: branch.city } : {}),
      ...(branch.street ? { address: branch.street } : {}),
      ...(known && branch.street ? { known: known[0] } : {}),
    },
    countries: [branch.country],
  };
}

function compareCounts(branches: Branch[]): string[] {
  const perCountry = Map.groupBy(branches, (b) => b.country);
  return Object.entries(OWN_COUNTS)
    .map(([country, own]) => ({ country, own, found: perCountry.get(country)?.length ?? 0 }))
    .sort((a, b) => Math.abs(b.found - b.own) - Math.abs(a.found - a.own))
    .map(({ country, own, found }) => `${country}: ${found} found, McDonald's itself counts ${own}`);
}
