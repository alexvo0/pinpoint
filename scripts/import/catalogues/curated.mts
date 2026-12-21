import { readFile } from "node:fs/promises";
import path from "node:path";
import { parse } from "csv-parse/sync";
import type { Builder, Bundle, Credit, EntityInput } from "../types.mts";

/**
 * The hand-picked lists. Each file in ../curated is one tab of the review sheet, downloaded as CSV,
 * and only its rows marked "Keep" are loaded. Edit the sheet, not the files.
 */
type Row = Record<string, string>;

type CuratedList = {
  file: string;
  nameColumn: string;
  catalogueKey: string;
  entityTypeKey: string;
  credit: Credit;
  attributes: (row: Row) => Record<string, string | number | undefined>;
  expected: Bundle["expected"];
};

const HAND_PICKED: Credit = {
  attribution: "Hand-picked. Identifiers and most coordinates from Wikidata",
  licence: null,
  sourceUrl: "https://www.wikidata.org/",
};

const LISTS: Record<string, CuratedList> = {
  climbs: {
    file: "climbs.csv",
    nameColumn: "Climb",
    catalogueKey: "climbs",
    entityTypeKey: "climb",
    credit: HAND_PICKED,
    attributes: (row) => ({
      area: row.Area,
      known_for: row["Known for"],
      height_m: number(row["Height (m)"]),
    }),
    expected: { min: 80, max: 150 },
  },
  festivals: {
    file: "festivals.csv",
    nameColumn: "Festival",
    catalogueKey: "festivals",
    entityTypeKey: "festival",
    credit: HAND_PICKED,
    attributes: (row) => ({
      town: row.Town,
      usual_month: row["Usual month"],
      music: row.Music,
      first_year: number(row["First year"]),
    }),
    expected: { min: 80, max: 150 },
  },
  wonders: {
    file: "wonders.csv",
    nameColumn: "Wonder",
    catalogueKey: "wonders",
    entityTypeKey: "wonder",
    credit: HAND_PICKED,
    attributes: (row) => ({ group: row.Group, today: row["What is there today"] }),
    expected: { min: 14, max: 14 },
  },
  restaurants: {
    file: "restaurants.csv",
    nameColumn: "Restaurant",
    catalogueKey: "restaurants",
    entityTypeKey: "restaurant",
    credit: {
      attribution: "The 50 Best Restaurants 2026. Identifiers and some coordinates from Wikidata",
      licence: null,
      sourceUrl: "https://www.the50.com/",
    },
    attributes: (row) => ({ city: row.City, address: row.Address, website: row.Website }),
    expected: { min: 50, max: 50 },
  },
};

export const CURATED_BUILDERS: Record<string, Builder> = Object.fromEntries(
  Object.entries(LISTS).map(([name, list]) => [
    name,
    async () => {
      const file = path.join(import.meta.dirname, "../curated", list.file);
      return curatedBundle(list, await readFile(file, "utf8"));
    },
  ]),
);

export function curatedBundle(list: CuratedList, csv: string): Bundle {
  const rows = parse(csv, { columns: true, bom: true, skip_empty_lines: true, trim: true }) as Row[];
  const kept = rows.filter((row) => row.Decision === "Keep");
  const review: string[] = [];

  const entities = kept.map((row): EntityInput => {
    const name = row[list.nameColumn];
    const key = row["Import key"];
    const byHand = row["Point from"] === "Placed by hand";
    if (byHand) review.push(`${name}: position placed by hand, check it on a map`);

    // A climb may carry the id of the mountain or village it is on. That is a pointer, not its identity.
    const isNearby = row["Wikidata item is"]?.startsWith("Nearby");
    const qid = row["Wikidata ID"] || null;

    const heritageRef = row["World Heritage no."];
    const isHeritageSite = row["Match with World Heritage"] === "Same place";
    if (heritageRef && !isHeritageSite) {
      review.push(`${name}: World Heritage ${heritageRef}, not linked: ${row["Match with World Heritage"]}`);
    }

    const attributes = {
      ...list.attributes(row),
      nearby_wikidata: isNearby ? qid : undefined,
      approximate_position: byHand ? "yes" : undefined,
    };
    return {
      qid: isNearby ? null : qid,
      ...(key === qid ? {} : { importKey: key }),
      ...(isHeritageSite ? { whsRef: heritageRef } : {}),
      ...(row["Rank 2026"] ? { rank: Number(row["Rank 2026"]) } : {}),
      name,
      lat: number(row.Latitude) ?? null,
      lng: number(row.Longitude) ?? null,
      aliases: [],
      attributes: Object.fromEntries(Object.entries(attributes).filter(([, value]) => value)),
      countries: [row["Country code"]],
    };
  });

  return {
    catalogueKey: list.catalogueKey,
    entityTypeKey: list.entityTypeKey,
    builtAt: new Date().toISOString(),
    entities,
    review,
    credit: list.credit,
    keepWithoutCountry: true,
    expected: list.expected,
  };
}

function number(text: string | undefined): number | undefined {
  return text ? Number(text) : undefined;
}
