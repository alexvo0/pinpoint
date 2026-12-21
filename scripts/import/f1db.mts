import { parse } from "csv-parse/sync";
import { strFromU8, unzipSync } from "fflate";
import type { Credit } from "./types.mts";

/** F1DB publishes all of Formula 1 as one archive of CSV files after every race. */
const ARCHIVE_URL = "https://github.com/f1db/f1db/releases/latest/download/f1db-csv.zip";

/** The licence asks for this credit, and for a note that the data was changed. */
export const F1DB_CREDIT: Credit = {
  attribution: "F1DB (f1db.com), adapted. Identifiers and some coordinates from Wikidata",
  licence: "CC BY 4.0",
  sourceUrl: "https://github.com/f1db/f1db",
};

export type Row = Record<string, string>;

export type F1Data = {
  circuits: Row[];
  countries: Row[];
  grandsPrix: Row[];
  /** Only races that have been run: the archive can hold the coming ones too. */
  races: Row[];
};

export async function downloadF1Data(): Promise<F1Data> {
  const res = await fetch(ARCHIVE_URL, { signal: AbortSignal.timeout(120_000) });
  if (!res.ok) throw new Error(`F1DB answered ${res.status}`);
  const files = unzipSync(new Uint8Array(await res.arrayBuffer()));
  const read = (name: string): Row[] => {
    const file = files[`f1db-${name}.csv`];
    if (!file) throw new Error(`F1DB no longer has a ${name} file`);
    return parse(strFromU8(file), { columns: true, bom: true, skip_empty_lines: true }) as Row[];
  };

  const withResults = new Set(read("races-race-results").map((row) => row.raceId));
  return {
    circuits: read("circuits"),
    countries: read("countries"),
    grandsPrix: read("grands-prix"),
    races: read("races").filter((race) => withResults.has(race.id)),
  };
}
