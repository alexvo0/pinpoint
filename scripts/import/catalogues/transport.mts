import { readFile } from "node:fs/promises";
import path from "node:path";
import { parse } from "csv-parse/sync";
import { OURAIRPORTS, WIKIDATA, type Bundle, type EntityInput } from "../types.mts";
import * as wd from "../wikidata.mts";

/** Airports, airlines and plane types. A log of any of them never counts for a country (see the migration). */

type Row = Record<string, string>;

const AIRPORTS_CSV = "https://raw.githubusercontent.com/davidmegginson/ourairports-data/main/airports.csv";
/** An airline needs a Wikipedia article in this many languages. */
const MIN_LANGUAGES = 10;

const rows = (csv: string) => parse(csv, { columns: true, trim: true, skip_empty_lines: true }) as Row[];
const curated = async (file: string) => rows(await readFile(path.join(import.meta.dirname, "../curated", file), "utf8"));

/** Large and medium airports with scheduled flights and a code, and the closed ones we list by hand. */
export function airportsBundle(all: Row[], closed: Row[]): Bundle {
  const entities: EntityInput[] = all
    .filter((r) => (r.type === "large_airport" || r.type === "medium_airport") && r.scheduled_service === "yes" && r.iata_code)
    .map((r) => ({
      qid: null, importKey: r.ident, name: r.name, lat: Number(r.latitude_deg), lng: Number(r.longitude_deg),
      aliases: [r.iata_code], attributes: { city: r.municipality || undefined, iata: r.iata_code },
      countries: [r.iso_country],
    }));
  for (const r of closed) {
    entities.push({
      qid: null, importKey: `closed/${r.IATA}`, name: r.Name, lat: Number(r.Latitude), lng: Number(r.Longitude),
      aliases: [r.IATA], attributes: { city: r.City || undefined, iata: r.IATA, closed: r.Closed }, countries: [r.Country],
    });
  }
  return {
    catalogueKey: "airports",
    entityTypeKey: "airport",
    builtAt: new Date().toISOString(),
    source: OURAIRPORTS,
    credit: { attribution: "OurAirports", licence: "Public domain", sourceUrl: "https://ourairports.com/data/" },
    entities,
    review: [`${closed.length} closed airports added by hand`],
    keepWithoutCountry: true,
    similarNames: true,
    needsMigration: "transport_karting",
    expected: { min: 3000, max: 3600 },
  };
}

export async function buildAirports(): Promise<Bundle> {
  const res = await fetch(AIRPORTS_CSV);
  if (!res.ok) throw new Error(`OurAirports answered ${res.status}`);
  return airportsBundle(rows(await res.text()), await curated("closed-airports.csv"));
}

/** Kingdoms that carry no country code of their own on Wikidata. */
const ISO_OF: Record<string, string> = { Q29999: "NL", Q55: "NL", Q756617: "DK" };

export async function buildAirlines(): Promise<Bundle> {
  const found = await wd.sparql(`
    SELECT ?a ?aLabel ?iata ?links ?country ?iso ?end WHERE {
      ?a wdt:P31/wdt:P279* wd:Q46970 ; wdt:P229 ?iata ; wikibase:sitelinks ?links .
      FILTER(?links >= ${MIN_LANGUAGES})
      OPTIONAL { ?a wdt:P17 ?country OPTIONAL { ?country wdt:P297 ?iso } }
      OPTIONAL { ?a wdt:P576|wdt:P582|wdt:P3999 ?end }
      SERVICE wikibase:label { bd:serviceParam wikibase:language "en,mul". }
    }`);
  const ids = async (where: string) => new Set((await wd.sparql(`SELECT DISTINCT ?a WHERE { ${where} }`)).map((r) => r.a));
  const cargo = await ids(`?c rdfs:label "cargo airline"@en . ?a wdt:P31/wdt:P279* ?c ; wdt:P229 ?iata .`);
  const defunct = await ids(`?c rdfs:label "defunct airline"@en . ?a wdt:P31 ?c ; wdt:P229 ?iata .`);
  return airlinesBundle(found, cargo, defunct, await curated("closed-airlines.csv"));
}

export function airlinesBundle(found: Row[], cargo: Set<string>, defunct: Set<string>, byHand: Row[]): Bundle {
  const airlines = new Map<string, { name: string; iata: Set<string>; countries: Set<string>; end: string | null }>();
  const review: string[] = [];
  for (const r of found) {
    if (cargo.has(r.a) || /cargo/i.test(r.aLabel)) continue;
    let a = airlines.get(r.a);
    if (!a) airlines.set(r.a, (a = { name: r.aLabel, iata: new Set(), countries: new Set(), end: null }));
    a.iata.add(r.iata);
    const iso = r.iso || ISO_OF[r.country];
    if (iso) a.countries.add(iso);
    if (r.end) a.end = a.end && a.end < r.end ? a.end : r.end;
    else if (defunct.has(r.a)) a.end ??= "yes";
  }
  for (const r of byHand) {
    const a = airlines.get(r.Wikidata) ?? { name: r.Name, iata: new Set([r.IATA]), countries: new Set([r.Country]), end: null };
    a.end = r.Closed;
    airlines.set(r.Wikidata, a);
  }
  const entities: EntityInput[] = [];
  for (const [qid, a] of [...airlines].sort(([x], [y]) => x.localeCompare(y))) {
    if (/^Q\d+$/.test(a.name)) {
      review.push(`${qid}: no English name, left out`);
      continue;
    }
    const year = a.end === null ? null : /^(19|20)\d\d/.exec(a.end)?.[0] ?? "yes";
    entities.push({
      qid, name: a.name, lat: null, lng: null, aliases: [...a.iata],
      attributes: { iata: [...a.iata].sort().join(", "), ...(year ? { closed: year } : {}) },
      countries: [...a.countries].sort(),
    });
  }
  return {
    catalogueKey: "airlines",
    entityTypeKey: "airline",
    builtAt: new Date().toISOString(),
    entities,
    review,
    keepWithoutCountry: true,
    similarNames: true,
    needsMigration: "transport_karting",
    expected: { min: 900, max: 1500 },
  };
}

export async function buildPlaneTypes(): Promise<Bundle> {
  return planeTypesBundle(await curated("plane-types.csv"));
}

export function planeTypesBundle(planes: Row[]): Bundle {
  return {
    catalogueKey: "plane_types",
    entityTypeKey: "plane_type",
    builtAt: new Date().toISOString(),
    source: WIKIDATA,
    credit: { attribution: "Hand-picked. Identifiers from Wikidata", licence: null, sourceUrl: "https://www.wikidata.org/" },
    entities: planes.map((r) => ({
      qid: r.Wikidata, name: r.Name, lat: null, lng: null, aliases: [],
      attributes: { maker: r.Maker, group: r.Group, ...(r.Versions ? { versions: r.Versions.split(";") } : {}) },
      countries: [],
    })),
    review: [],
    keepWithoutCountry: true,
    similarNames: true,
    needsMigration: "transport_karting",
    expected: { min: 70, max: 120 },
  };
}
