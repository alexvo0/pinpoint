import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { parseArgs } from "node:util";
import { Client } from "pg";
import { buildCapitals } from "./catalogues/capitals.mts";
import { CURATED_BUILDERS } from "./catalogues/curated.mts";
import { buildMcDonalds } from "./catalogues/mcdonalds.mts";
import { buildNationalParks } from "./catalogues/national-parks.mts";
import { buildF1Circuits, buildRaceTracks } from "./catalogues/race-tracks.mts";
import { buildStadiums } from "./catalogues/stadiums.mts";
import { connection } from "./connection.mts";
import { loadBundles } from "./load.mts";
import type { Builder, Bundle } from "./types.mts";
import { validateBundle } from "./validate.mts";

const BUILDERS: Record<string, Builder> = {
  capitals: buildCapitals,
  "national-parks": buildNationalParks,
  stadiums: buildStadiums,
  "f1-circuits": buildF1Circuits,
  "race-tracks": buildRaceTracks,
  mcdonalds: buildMcDonalds,
  ...CURATED_BUILDERS,
};
/** Built files are committed, so a load puts in exactly what was reviewed. */
const OUTPUT_DIR = path.join(import.meta.dirname, "built");
/**
 * Built, but left out of `load all`, so that merging does not put them live. The list page still sends
 * a whole list to the browser, which is 13 MB for McDonald's.
 */
const NOT_LIVE_YET = ["mcdonalds"];
/** Race tracks come first: other lists put events on them. */
const LOAD_ORDER = [
  "race-tracks",
  ...Object.keys(BUILDERS).filter((name) => name !== "race-tracks" && !NOT_LIVE_YET.includes(name)),
];
const USAGE = `Usage:
  npm run import -- build <${Object.keys(BUILDERS).join("|")}>
  npm run import -- load <name|all> [--apply] [--remove-stale]`;

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: { apply: { type: "boolean", default: false }, "remove-stale": { type: "boolean", default: false } },
});
const [command, name] = positionals;
const known = Object.hasOwn(BUILDERS, name ?? "") || (command === "load" && name === "all");
if (!known || !["build", "load"].includes(command)) {
  console.error(USAGE);
  process.exit(1);
}
const fileOf = (list: string) => path.join(OUTPUT_DIR, `${list}.json`);

if (command === "build") {
  const bundle = await BUILDERS[name]();
  await mkdir(OUTPUT_DIR, { recursive: true });
  await writeFile(fileOf(name), bundleText(bundle));
  console.log(`${bundle.entities.length} entities and ${bundle.review.length} review notes written to ${fileOf(name)}`);
  stopOnProblems(bundle);
} else {
  const lists = name === "all" ? LOAD_ORDER : [name];
  const bundles: Bundle[] = [];
  for (const list of lists) bundles.push(JSON.parse(await readFile(fileOf(list), "utf8")) as Bundle);
  bundles.forEach(stopOnProblems);

  const db = new Client(await connection());
  await db.connect();
  try {
    const reports = await loadBundles(db, bundles, {
      apply: values.apply,
      removeStale: values["remove-stale"],
    });
    reports.forEach((report, i) => console.log(lists[i], JSON.stringify(report, null, 2)));
    console.log(values.apply ? "Loaded." : "Dry run: everything was rolled back. Add --apply to keep it.");
  } finally {
    await db.end();
  }
}

/** One line per entity on very long lists, which keeps the file a third smaller and the differences readable. */
function bundleText(bundle: Bundle): string {
  if (bundle.entities.length < 10_000) return JSON.stringify(bundle, null, 1);
  const { entities, ...rest } = bundle;
  const lines = entities.map((entity) => JSON.stringify(entity)).join(",\n");
  return JSON.stringify({ ...rest, entities: [] }, null, 1).replace(/"entities": \[\]/, () => `"entities": [\n${lines}\n]`);
}

function stopOnProblems(bundle: Bundle): void {
  const problems = validateBundle(bundle);
  if (problems.length === 0) return;
  console.error(`${problems.length} problems:\n${problems.slice(0, 50).join("\n")}`);
  process.exit(1);
}
