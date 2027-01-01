import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { parseArgs } from "node:util";
import { Client } from "pg";
import { buildCapitals } from "./catalogues/capitals.mts";
import { buildKartingTracks } from "./catalogues/karting.mts";
import { buildAirlines, buildAirports, buildPlaneTypes } from "./catalogues/transport.mts";
import { CURATED_BUILDERS } from "./catalogues/curated.mts";
import { buildMcDonalds } from "./catalogues/mcdonalds.mts";
import { buildNationalParks } from "./catalogues/national-parks.mts";
import { buildMuseums, museumLinks, type Museums } from "./catalogues/museums.mts";
import { buildF1Circuits, buildRaceTracks } from "./catalogues/race-tracks.mts";
import { buildStadiums } from "./catalogues/stadiums.mts";
import { buildCityLinks, type CityLinks } from "./city-links.mts";
import { allMigrations, connection } from "./connection.mts";
import { alone, besideLoad, filesFor } from "../shelves/beside.mts";
import { back, make } from "../shelves/shelve.mts";
import { loadBundles } from "./load.mts";
import { buildRestaurantCities, toCityLinks, type RestaurantCities } from "./mcdonalds-cities.mts";
import { readFinder } from "./branch-names.mts";
import { buildKnownNames } from "./mcdonalds-names.mts";
import type { Builder, Bundle } from "./types.mts";
import { validateBundle } from "./validate.mts";

const BUILDERS: Record<string, Builder> = {
  capitals: buildCapitals,
  "national-parks": buildNationalParks,
  stadiums: buildStadiums,
  "f1-circuits": buildF1Circuits,
  "race-tracks": buildRaceTracks,
  mcdonalds: buildMcDonalds,
  airports: buildAirports,
  airlines: buildAirlines,
  "plane-types": buildPlaneTypes,
  "karting-tracks": buildKartingTracks,
  ...CURATED_BUILDERS,
  museums: buildMuseums,
};
/** Built files are committed, so a load puts in exactly what was reviewed. */
const OUTPUT_DIR = path.join(import.meta.dirname, "built");
/** Race tracks come first: other lists put events on them. */
const LOAD_ORDER = ["race-tracks", ...Object.keys(BUILDERS).filter((name) => name !== "race-tracks")];
/** Not a list: which places are inside which city, worked out from the built lists. Loaded with every list. */
const CITY_LINKS = "city-links";
/** The same for McDonald's, with the cities it needs. */
const RESTAURANT_CITIES = "mcdonalds-cities";
/** Names people know: airports, stations, and what McDonald's calls its own restaurants. Build this after the two above, and then McDonald's once more. */
const RESTAURANT_NAMES = "mcdonalds-names";
const USAGE = `Usage:
  npm run import -- build <${[...Object.keys(BUILDERS), CITY_LINKS, RESTAURANT_CITIES, RESTAURANT_NAMES].join("|")}>
  npm run import -- load <all|name...> [--apply] [--remove-stale]`;

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: { apply: { type: "boolean", default: false }, "remove-stale": { type: "boolean", default: false } },
});
const [command, name, ...more] = positionals;
// The two files with links are part of every load; naming only them loads them without a list. The names people know are in
// mcdonalds.json already, but the workflow gives the name of every file that changed.
const isKnown = (n: string | undefined) => Object.hasOwn(BUILDERS, n ?? "") || [CITY_LINKS, RESTAURANT_CITIES, RESTAURANT_NAMES].includes(n ?? "");
const known = command === "load" ? (name === "all" && !more.length) || [name, ...more].every(isKnown) : isKnown(name) && !more.length;
if (!known || !["build", "load"].includes(command)) {
  console.error(USAGE);
  process.exit(1);
}
const fileOf = (list: string) => path.join(OUTPUT_DIR, `${list}.json`);

const readBuilt = async <T,>(file: string) => JSON.parse(await readFile(fileOf(file), "utf8")) as T;

if (command === "build" && name === CITY_LINKS) {
  const bundles: Record<string, Bundle> = {};
  for (const list of LOAD_ORDER) bundles[list] = await readBuilt<Bundle>(list);
  const cityLinks = await buildCityLinks(bundles);
  await writeFile(fileOf(name), JSON.stringify(cityLinks, null, 1));
  console.log(`${cityLinks.links.length} places in a city and ${cityLinks.review.length} review notes written to ${fileOf(name)}`);
} else if (command === "build" && name === RESTAURANT_CITIES) {
  const built = await buildRestaurantCities(await readBuilt<Bundle>("mcdonalds"), await readBuilt<Bundle>("capitals"));
  await writeFile(fileOf(name), restaurantCitiesText(built));
  console.log(
    `${Object.keys(built.restaurants).length} restaurants in a city, ${built.cities.length} cities ` +
      `and ${built.review.length} review notes written to ${fileOf(name)}`,
  );
} else if (command === "build" && name === RESTAURANT_NAMES) {
  const built = await buildKnownNames(await readBuilt<Bundle>("mcdonalds"), await readBuilt<Bundle>("airports"), await readBuilt<RestaurantCities>(RESTAURANT_CITIES), await readFinder());
  await writeFile(fileOf(name), JSON.stringify(built).replaceAll('],"', '],\n"') + "\n");
  console.log(`${Object.keys(built.names).length} restaurants with a name people know written to ${fileOf(name)}`);
} else if (command === "build") {
  const bundle = await BUILDERS[name]();
  await mkdir(OUTPUT_DIR, { recursive: true });
  await writeFile(fileOf(name), bundleText(bundle));
  console.log(`${bundle.entities.length} entities and ${bundle.review.length} review notes written to ${fileOf(name)}`);
  stopOnProblems(bundle);
} else {
  const lists = name === "all" ? [...LOAD_ORDER] : LOAD_ORDER.filter((list) => [name, ...more].includes(list));
  const bundles: Bundle[] = [];
  for (const list of lists) bundles.push(await readBuilt<Bundle>(list));
  const cityLinks = await readBuilt<CityLinks>(CITY_LINKS);
  const restaurantCities = await readBuilt<RestaurantCities>(RESTAURANT_CITIES);
  const museums = await readBuilt<Museums>("museums");
  bundles.forEach(stopOnProblems);

  const db = new Client(await connection());
  await db.connect();
  try {
    await waitForMigrations(db, lists, bundles);
    const all = [...cityLinks.links, ...toCityLinks(restaurantCities), ...museumLinks(museums)], { files, saves } = filesFor(db);
    // What is only in files and didn't change stays there (scripts/shelves).
    if (values.apply) await alone(db);
    const beside = values.apply ? await besideLoad(db, files, bundles, all, saves) : { bundles, links: all, lists: [] };
    for (const b of beside.lists) {
      console.log(`List ${b.list}: ${b.stay} things stay in the files, ${b.patch.size} of them with another name or detail, ${b.back.size} come back first`);
      if (b.back.size) await back(db, files, b.list, (k) => b.back.has(k.id));
    }
    const reports = await loadBundles(db, beside.bundles, {
      apply: values.apply,
      removeStale: values["remove-stale"],
      cityLinks: { ...cityLinks, links: beside.links },
      cities: [...restaurantCities.cities, ...museums.newCities],
    });
    for (const b of beside.lists) if (b.patch.size) console.log(`List ${b.list}: new files, ${(await make(db, files, b.list, b.patch)).things} things`);
    reports.forEach((report, i) => console.log(lists[i], JSON.stringify(report, null, 2)));
    console.log(values.apply ? "Loaded." : "Dry run: everything was rolled back. Add --apply to keep it.");
  } finally {
    await db.end();
  }
}

/**
 * A list made by a migration of the same merge: "Database migrations" runs beside this load. A real load
 * waits for it. A dry run (a pull request, where it is not applied yet) leaves such lists out.
 */
async function waitForMigrations(db: Client, lists: string[], bundles: Bundle[]): Promise<void> {
  const missing = async (name: string) =>
    (await db.query("select 1 from supabase_migrations.schema_migrations where name = $1", [name])).rows.length === 0;
  const deadline = Date.now() + 8 * 60_000;
  // A load that is quicker would keep them, and the new version of the app, waiting.
  if (values.apply && process.env.GITHUB_ACTIONS) await allMigrations(db);
  for (let i = bundles.length - 1; i >= 0; i--) {
    const name = bundles[i].needsMigration;
    if (!name) continue;
    while (await missing(name)) {
      if (!values.apply) {
        console.log(`${lists[i]}: left out of this dry run, migration "${name}" is not applied yet`);
        lists.splice(i, 1);
        bundles.splice(i, 1);
        break;
      }
      if (Date.now() > deadline) throw new Error(`Migration "${name}" was not applied`);
      await new Promise((resolve) => setTimeout(resolve, 15_000));
    }
  }
}

/** One line per entity on very long lists, which keeps the file a third smaller and the differences readable. */
function bundleText(bundle: Bundle): string {
  if (bundle.entities.length < 5_000) return JSON.stringify(bundle, null, 1);
  const { entities, ...rest } = bundle;
  const lines = entities.map((entity) => JSON.stringify(entity)).join(",\n");
  return JSON.stringify({ ...rest, entities: [] }, null, 1).replace(/"entities": \[\]/, () => `"entities": [\n${lines}\n]`);
}

/** One city or restaurant per line. */
function restaurantCitiesText({ builtAt, cities, restaurants, review }: RestaurantCities): string {
  const lines = (rows: unknown[]) => rows.map((row) => JSON.stringify(row)).join(",\n");
  const links = Object.entries(restaurants).map(([key, city]) => `${JSON.stringify(key)}:${JSON.stringify(city)}`);
  return `{"builtAt":${JSON.stringify(builtAt)},\n"cities":[\n${lines(cities)}\n],\n"restaurants":{\n${links.join(",\n")}\n},\n"review":[\n${lines(review)}\n]}\n`;
}

function stopOnProblems(bundle: Bundle): void {
  const problems = validateBundle(bundle);
  if (problems.length === 0) return;
  console.error(`${problems.length} problems:\n${problems.slice(0, 50).join("\n")}`);
  process.exit(1);
}
