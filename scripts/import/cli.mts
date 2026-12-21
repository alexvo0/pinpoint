import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { parseArgs } from "node:util";
import { Client } from "pg";
import { buildCapitals } from "./catalogues/capitals.mts";
import { CURATED_BUILDERS } from "./catalogues/curated.mts";
import { buildNationalParks } from "./catalogues/national-parks.mts";
import { buildF1Circuits, buildRaceTracks } from "./catalogues/race-tracks.mts";
import { buildStadiums } from "./catalogues/stadiums.mts";
import { loadBundle } from "./load.mts";
import type { Builder, Bundle } from "./types.mts";
import { validateBundle } from "./validate.mts";

const BUILDERS: Record<string, Builder> = {
  capitals: buildCapitals,
  "national-parks": buildNationalParks,
  stadiums: buildStadiums,
  "f1-circuits": buildF1Circuits,
  "race-tracks": buildRaceTracks,
  ...CURATED_BUILDERS,
};
const OUTPUT_DIR = ".import";
const USAGE = `Usage:
  npm run import -- build <${Object.keys(BUILDERS).join("|")}>
  npm run import -- load <name> [--apply] [--remove-stale]`;

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: { apply: { type: "boolean", default: false }, "remove-stale": { type: "boolean", default: false } },
});
const [command, name] = positionals;
if (!Object.hasOwn(BUILDERS, name ?? "") || !["build", "load"].includes(command)) {
  console.error(USAGE);
  process.exit(1);
}
const file = path.join(OUTPUT_DIR, `${name}.json`);

if (command === "build") {
  const bundle = await BUILDERS[name]();
  await mkdir(OUTPUT_DIR, { recursive: true });
  await writeFile(file, JSON.stringify(bundle, null, 1));
  console.log(`${bundle.entities.length} entities and ${bundle.review.length} review notes written to ${file}`);
  stopOnProblems(bundle);
} else {
  const bundle = JSON.parse(await readFile(file, "utf8")) as Bundle;
  stopOnProblems(bundle);
  const connectionString = process.env.DATABASE_URL;
  if (!connectionString) throw new Error("Set DATABASE_URL to the database to load into");

  const db = new Client({ connectionString });
  await db.connect();
  try {
    const report = await loadBundle(db, bundle, {
      apply: values.apply,
      removeStale: values["remove-stale"],
    });
    console.log(JSON.stringify(report, null, 2));
    console.log(values.apply ? "Loaded." : "Dry run: everything was rolled back. Add --apply to keep it.");
  } finally {
    await db.end();
  }
}

function stopOnProblems(bundle: Bundle): void {
  const problems = validateBundle(bundle);
  if (problems.length === 0) return;
  console.error(`${problems.length} problems:\n${problems.slice(0, 50).join("\n")}`);
  process.exit(1);
}
