import { readFile } from "node:fs/promises";
import path from "node:path";
import { parse } from "csv-parse/sync";
import { REBRICKABLE, type Builder, type Bundle, type Credit, type EntityInput } from "../types.mts";

/**
 * The hand-picked lists. Each file in ../curated is one tab of the review sheet, downloaded as CSV,
 * and only its rows marked "Keep" are loaded. Edit the sheet, not the files.
 */
type Row = Record<string, string>;

type CuratedList = {
  file: string;
  nameColumn: string;
  /** Which kept rows belong to this list, where several lists share one file. */
  only?: (row: Row) => boolean;
  catalogueKey: string;
  entityTypeKey: string;
  credit: Credit;
  attributes: (row: Row) => Record<string, unknown>;
  expected: Bundle["expected"];
  /** Where the import keys come from, if they are not our own. */
  source?: string;
  /** Import key to the number of the World Heritage site that is the same thing. */
  sameAsHeritage?: Record<string, string>;
  /** The column "No." is the order of the list. */
  ranked?: boolean;
  /** Which of the row's countries a log counts for. All of them if left out. */
  countries?: (all: string[]) => string[];
  /** Import key to the Wikidata id of the race track where the event is held. */
  tracks?: Record<string, string>;
};

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

const HAND_PICKED: Credit = {
  attribution: "Hand-picked. Identifiers and most coordinates from Wikidata",
  licence: null,
  sourceUrl: "https://www.wikidata.org/",
};

/** The prizes in prize-books.csv, each a list of its own. */
function prizeBooks(prize: string, catalogueKey: string, expected: Bundle["expected"]): CuratedList {
  return {
    file: "prize-books.csv",
    nameColumn: "Title",
    only: (row) => row.Prize === prize,
    catalogueKey,
    entityTypeKey: "book",
    credit: { ...HAND_PICKED, attribution: `Winners of the ${prize}. Identifiers from Wikidata` },
    // "year" is when the book came out (a translated one in its own language); that of the award stands with the prize.
    attributes: (row) => ({ author: row.Author, year: number(row.Published) }),
    expected,
  };
}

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
  "modern-season": {
    file: "modern-season.csv",
    nameColumn: "Event",
    catalogueKey: "modern_season",
    entityTypeKey: "event",
    credit: { ...HAND_PICKED, attribution: "Events picked by Symosportandculture on Instagram. Identifiers and most coordinates from Wikidata" },
    attributes: (row) => ({
      venue: row.Venue,
      town: row.Town,
      usual_month: row["Usual month"],
      event_type: row.Type,
    }),
    expected: { min: 50, max: 50 },
    tracks: { "event/british-grand-prix": "Q171402", "event/goodwood-revival": "Q953716" },
  },
  "endurance-races": {
    file: "endurance-races.csv",
    nameColumn: "Race",
    catalogueKey: "endurance_races",
    entityTypeKey: "event",
    credit: HAND_PICKED,
    attributes: (row) => ({
      venue: row.Circuit,
      town: row.Town,
      usual_month: row["Usual month"],
      event_type: row.Kind,
    }),
    expected: { min: 15, max: 30 },
    tracks: {
      "race/24-hours-of-le-mans": "Q174090",
      "race/24-hours-of-daytona": "Q1179250",
      "race/12-hours-of-sebring": "Q172883",
      "race/24-hours-nurburgring": "Q152207",
      "race/24-hours-of-spa": "Q172851",
      "race/petit-le-mans": "Q964148",
      "race/6-hours-of-watkins-glen": "Q171449",
      "race/qatar-1812-km": "Q547535",
      "race/6-hours-of-spa-francorchamps": "Q172851",
      "race/6-hours-of-sao-paulo": "Q171387",
      "race/6-hours-of-fuji": "Q171399",
      "race/8-hours-of-bahrain": "Q171332",
      "race/bathurst-1000": "Q1950645",
      "race/bathurst-12-hour": "Q1950645",
      "race/dubai-24-hour": "Q588356",
      "race/suzuka-1000km": "Q174170",
      "race/kyalami-9-hour": "Q171667",
    },
  },
  "michelin-three-star": {
    file: "michelin-three-star.csv",
    nameColumn: "Restaurant",
    catalogueKey: "michelin_three_star",
    entityTypeKey: "restaurant",
    credit: {
      attribution: "Three-star restaurants of the MICHELIN Guide. Identifiers and most coordinates from Wikidata",
      licence: null,
      sourceUrl: "https://guide.michelin.com/",
    },
    attributes: (row) => ({ city: row.City, michelin_three_stars_since: number(row["Stars since"]) }),
    expected: { min: 140, max: 180 },
  },
  "rail-journeys": {
    file: "rail-journeys.csv",
    nameColumn: "Journey",
    catalogueKey: "rail_journeys",
    entityTypeKey: "rail_journey",
    credit: HAND_PICKED,
    // The position of a journey is its start. The countries are in travel order, and only the first
    // and last count: passing through a country is not visiting it.
    countries: (all) => [...new Set([all[0], all[all.length - 1]])],
    attributes: (row) => ({
      from: row.From,
      to: row.To,
      end: { lat: Number(row["End latitude"]), lng: Number(row["End longitude"]) },
      length_km: number(row["Approx. km"]),
      journey_type: row.Kind,
    }),
    expected: { min: 40, max: 60 },
    sameAsHeritage: { "rail/semmering-railway": "785" },
  },
  "london-museums": {
    file: "london-museums.csv",
    nameColumn: "Museum",
    catalogueKey: "london_museums",
    entityTypeKey: "museum",
    credit: HAND_PICKED,
    attributes: (row) => ({
      area: row.Area,
      museum_type: row.Kind,
      ...closed(row),
      whs_refs: row["Inside World Heritage no."] ? [row["Inside World Heritage no."]] : undefined,
    }),
    expected: { min: 60, max: 80 },
    sameAsHeritage: { "museum/london/tower-of-london": "488" },
  },
  musicals: {
    file: "musicals.csv",
    nameColumn: "Musical",
    catalogueKey: "musicals",
    entityTypeKey: "musical",
    credit: { ...HAND_PICKED, attribution: "Hand-picked. Identifiers from Wikidata" },
    attributes: (row) => ({ first_year: number(row["First staged"]) }),
    expected: { min: 50, max: 80 },
  },
  cars: {
    file: "cars.csv",
    nameColumn: "Car",
    catalogueKey: "cars",
    entityTypeKey: "car",
    credit: { ...HAND_PICKED, attribution: "Hand-picked. Identifiers from Wikidata" },
    // No country: a log of a car must never count as a visit to the country it was made in.
    attributes: (row) => ({ make: row.Make, group: row["First pick"], generations: parseGenerations(row.Generations) }),
    expected: { min: 800, max: 1500 },
  },
  "lego-sets": {
    file: "lego-sets.csv",
    nameColumn: "Set",
    catalogueKey: "lego_sets",
    entityTypeKey: "lego_set",
    // The import key is Rebrickable's set number, such as 10182-1.
    source: REBRICKABLE,
    credit: {
      attribution: "Set data from Rebrickable. LEGO® is a trademark of the LEGO Group, which does not sponsor, authorize or endorse this app",
      licence: "Free for any use, including commercial",
      sourceUrl: "https://rebrickable.com/",
    },
    // Never load the box pictures that Rebrickable links to: their copyright is the LEGO Group's.
    attributes: (row) => ({
      set_number: row["Set number"],
      year: number(row.Year),
      pieces: number(row.Pieces),
      group: row.Group,
    }),
    expected: { min: 200, max: 400 },
  },
  "best-picture": {
    file: "best-picture.csv",
    nameColumn: "Film",
    catalogueKey: "best_picture",
    entityTypeKey: "film",
    credit: { ...HAND_PICKED, attribution: "Winners of the Academy Award for Best Picture. Identifiers from Wikidata" },
    // "year" is the year of the film, as on every list of films; that of the award stands with the prize. The release can span two, as in "1927/28".
    attributes: (row) => ({
      year: number(row["Film released"]?.slice(0, 4)),
      released: row["Film released"],
      awards: [{ name: "Academy Award for Best Picture", year: number(row["Award year"]) }],
    }),
    expected: { min: 95, max: 130 },
  },
  "booker-prize": prizeBooks("Booker Prize", "booker_prize", { min: 55, max: 90 }),
  "womens-prize-fiction": prizeBooks("Women's Prize for Fiction", "womens_prize_fiction", { min: 28, max: 60 }),
  "pulitzer-fiction": prizeBooks("Pulitzer Prize for Fiction", "pulitzer_fiction", { min: 90, max: 130 }),
  "international-booker": prizeBooks("International Booker Prize", "international_booker", { min: 10, max: 40 }),
};

/** The city lists: the top attractions and museums of a city, from the city lists sheet. */
export const CITIES: Record<string, { name: string; attractions: Bundle["expected"]; museums: Bundle["expected"] }> = {
  amsterdam: { name: "Amsterdam", attractions: { min: 20, max: 40 }, museums: { min: 20, max: 40 } },
  london: { name: "London", attractions: { min: 40, max: 60 }, museums: { min: 20, max: 40 } },
  "cape-town": { name: "Cape Town", attractions: { min: 20, max: 40 }, museums: { min: 12, max: 30 } },
  brussels: { name: "Brussels", attractions: { min: 20, max: 40 }, museums: { min: 20, max: 40 } },
};
for (const [city, { attractions, museums }] of Object.entries(CITIES)) {
  const shared = { nameColumn: "Name", credit: HAND_PICKED, ranked: true };
  LISTS[`museums-${city}`] = {
    ...shared, file: `museums-${city}.csv`, catalogueKey: `museums_${city.replace("-", "_")}`, entityTypeKey: "museum", expected: museums,
    attributes: (row) => ({ area: row.Area, museum_type: row["What it is"], ...closed(row) }),
    sameAsHeritage: { "museum/london/tower-of-london": "488" },
  };
  LISTS[`attractions-${city}`] = {
    ...shared, file: `attractions-${city}.csv`, catalogueKey: `attractions_${city.replace("-", "_")}`, entityTypeKey: "wonder", expected: attractions,
    attributes: (row) => ({ area: row.Area, landmark_type: row["What it is"], ...closed(row) }),
    // "whs 1349" is the World Heritage site with that number.
    sameAsHeritage: { "museum/london/tower-of-london": "488", "whs 1349": "1349", "whs 857": "857", "whs 916": "916", "whs 1084": "1084" },
  };
}
const PRIZE_BOOK_LISTS = ["booker-prize", "womens-prize-fiction", "pulitzer-fiction", "international-booker"];

export const CURATED_BUILDERS: Record<string, Builder> = Object.fromEntries(
  Object.entries(LISTS).map(([name, list]) => [name, async () => curatedBundle(list, await readCsv(list.file))]),
);
CURATED_BUILDERS["michelin-three-star"] = async () =>
  withSharedRestaurants(
    curatedBundle(LISTS["michelin-three-star"], await readCsv("michelin-three-star.csv")),
    await CURATED_BUILDERS.restaurants(),
  );
CURATED_BUILDERS.musicals = async () =>
  withVenues(
    curatedBundle(LISTS.musicals, await readCsv("musicals.csv")),
    parseRows(await readCsv("musical-theatres.csv")),
  );

for (const city of Object.keys(CITIES)) {
  const museums = `museums-${city}`, attractions = `attractions-${city}`;
  const build = async (name: string) => curatedBundle(LISTS[name], await readCsv(`${name}.csv`));
  const older = async () => (city === "london" ? [await CURATED_BUILDERS["london-museums"]()] : []);
  CURATED_BUILDERS[museums] = async () => withKnownThings(await build(museums), await older());
  CURATED_BUILDERS[attractions] = async () =>
    withKnownThings(await build(attractions), [...(await older()), await CURATED_BUILDERS[museums](), await builtBundle("stadiums")]);
}

/** Built before from Wikidata, not made again here. */
async function builtBundle(name: string): Promise<Bundle> {
  return JSON.parse(await readFile(path.join(import.meta.dirname, "../built", `${name}.json`), "utf8")) as Bundle;
}

/**
 * "October 2024", "Year 2018", "19 March 2027" or "Date unknown", as the sheet says it, in the form the app reads
 * (src/lib/closed.ts): 2024-10, 2018, 2027-03-19 or yes.
 */
export function closedDate(text: string | undefined): string | undefined {
  if (!text) return undefined;
  if (text === "Date unknown") return "yes";
  if (/^\d{4}(-\d{2}){0,2}$/.test(text)) return text;
  const match = /^(?:Year (\d{4})|(?:(\d{1,2}) )?([A-Z][a-z]+) (\d{4}))$/.exec(text);
  const month = match?.[3] ? MONTHS.indexOf(match[3]) + 1 : 0;
  if (!match || (match[3] && month === 0)) throw new Error(`Not a date: "${text}"`);
  if (match[1]) return match[1];
  return [match[4], String(month).padStart(2, "0"), match[2]?.padStart(2, "0")].filter(Boolean).join("-");
}

function closed(row: Row): Record<string, unknown> {
  return { closed: closedDate(row["Closed since"]), reopens: closedDate(row.Reopens) };
}

/**
 * "1974 Mk1; 1983 Mk2" becomes the choices of the generation field. A log stores the first year, so
 * the years must differ and go up.
 */
export function parseGenerations(text: string): { from: number; name: string }[] | undefined {
  if (!text) return undefined;
  const generations = text.split(";").map((part) => {
    const match = /^(\d{4}) (.+)$/.exec(part.trim());
    if (!match) throw new Error(`Not a generation: "${part.trim()}" in "${text}"`);
    return { from: Number(match[1]), name: match[2] };
  });
  if (generations.some((g, i) => i > 0 && g.from <= generations[i - 1].from)) {
    throw new Error(`Generations out of order: "${text}"`);
  }
  return generations;
}

for (const name of PRIZE_BOOK_LISTS) {
  CURATED_BUILDERS[name] = async () => {
    const csv = await readCsv("prize-books.csv");
    return withAwards(curatedBundle(LISTS[name], csv), keptRows(csv));
  };
}

function readCsv(file: string): Promise<string> {
  return readFile(path.join(import.meta.dirname, "../curated", file), "utf8");
}

function parseRows(csv: string): Row[] {
  return parse(csv, { columns: true, bom: true, skip_empty_lines: true, trim: true }) as Row[];
}

const keptRows = (csv: string) => parseRows(csv).filter((row) => row.Decision === "Keep");

const keyOf = (entity: EntityInput) => entity.importKey ?? entity.qid;

/**
 * A restaurant on both lists is one entity. It is described as on 50 Best here too, so that loading
 * one list never undoes the other.
 */
export function withSharedRestaurants(michelin: Bundle, fiftyBest: Bundle): Bundle {
  const shared = new Map(fiftyBest.entities.map((entity) => [keyOf(entity), entity]));
  return {
    ...michelin,
    entities: michelin.entities.map((entity) => {
      const known = shared.get(keyOf(entity));
      if (!known) return entity;
      return {
        ...known,
        rank: undefined,
        qid: known.qid ?? entity.qid,
        aliases: entity.name === known.name ? [] : [entity.name],
        attributes: {
          michelin_three_stars_since: entity.attributes.michelin_three_stars_since,
          ...known.attributes,
        },
      };
    }),
  };
}

/**
 * A thing that an earlier list describes already stays described that way, so that loading one list never undoes the
 * other. Only its place on this list is new.
 */
export function withKnownThings(bundle: Bundle, earlier: Bundle[]): Bundle {
  const known = new Map(earlier.toReversed().flatMap((b) => b.entities.map((entity) => [keyOf(entity), entity] as const)));
  return {
    ...bundle,
    entities: bundle.entities.map((entity) => {
      const same = known.get(keyOf(entity));
      return same ? { ...same, rank: entity.rank } : entity;
    }),
  };
}

/** A book that won two prizes is one entity on two lists, so both lists name all its prizes. */
export function withAwards(books: Bundle, rows: Row[]): Bundle {
  const byBook = Map.groupBy(rows, (row) => row["Import key"]);
  return {
    ...books,
    entities: books.entities.map((entity) => {
      const awards = (byBook.get(entity.importKey ?? "") ?? []).map((row) => ({
        name: row.Prize,
        year: Number(row["Award year"]),
      }));
      return { ...entity, attributes: { ...entity.attributes, awards } };
    }),
  };
}

/** The log of a musical asks in which theatre it was seen. Theatres are choices there, not entities. */
export function withVenues(musicals: Bundle, theatres: Row[]): Bundle {
  const byMusical = Map.groupBy(theatres, (row) => row["Import key"]);
  return {
    ...musicals,
    entities: musicals.entities.map((entity) => ({
      ...entity,
      attributes: {
        ...entity.attributes,
        venues: (byMusical.get(entity.importKey ?? "") ?? []).map((row) => ({
          name: row.Theatre,
          city: row.City,
          ...(row["Theatre Wikidata ID"] ? { wikidata: row["Theatre Wikidata ID"] } : {}),
        })),
      },
    })),
  };
}

export function curatedBundle(list: CuratedList, csv: string): Bundle {
  const kept = keptRows(csv).filter((row) => list.only?.(row) ?? true);
  const review: string[] = [];

  const entities = kept.map((row): EntityInput => {
    const name = row[list.nameColumn];
    const key = row["Import key"];
    const pointFrom = row["Point from"];
    const approximate = ["Placed by hand", "Town only", "Region only"].includes(pointFrom);
    if (approximate) review.push(`${name}: position is approximate (${pointFrom.toLowerCase()})`);

    // A climb may carry the id of the mountain or village it is on, and a restaurant that of its
    // building. That is a pointer, not its identity.
    const isNearby =
      row["Wikidata item is"]?.startsWith("Nearby") || pointFrom === "Wikidata (the building)";
    const qid = row["Wikidata ID"] || null;

    const sameAsRef = list.sameAsHeritage?.[key];
    const heritageRef = sameAsRef ?? row["World Heritage no."];
    const isHeritageSite = Boolean(sameAsRef) || row["Match with World Heritage"] === "Same place";
    const trackQid = list.tracks?.[key];
    if (heritageRef && !isHeritageSite) {
      review.push(`${name}: World Heritage ${heritageRef}, not linked: ${row["Match with World Heritage"]}`);
    }

    const countries = (row["Country code"] ?? row.Countries ?? "").split(",").filter(Boolean);
    const attributes = {
      ...list.attributes(row),
      nearby_wikidata: isNearby ? qid : undefined,
      approximate_position: approximate ? "yes" : undefined,
    };
    return {
      qid: isNearby ? null : qid,
      ...(key === qid ? {} : { importKey: key }),
      ...(isHeritageSite ? { whsRef: heritageRef } : {}),
      ...(list.ranked ? { rank: Number(row["No."]) } : {}),
      ...(row["Rank 2026"] ? { rank: Number(row["Rank 2026"]) } : {}),
      ...(trackQid ? { trackQid } : {}),
      name,
      lat: number(row.Latitude ?? row["Start latitude"]) ?? null,
      lng: number(row.Longitude ?? row["Start longitude"]) ?? null,
      aliases: [],
      attributes: Object.fromEntries(Object.entries(attributes).filter(([, value]) => value)),
      countries: list.countries && countries.length > 0 ? list.countries(countries) : countries,
    };
  });

  return {
    catalogueKey: list.catalogueKey,
    entityTypeKey: list.entityTypeKey,
    ...(list.source ? { source: list.source } : {}),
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
