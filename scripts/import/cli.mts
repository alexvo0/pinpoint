import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { parseArgs } from "node:util";
import { Client, type ClientConfig } from "pg";
import { buildCapitals } from "./catalogues/capitals.mts";
import { CURATED_BUILDERS } from "./catalogues/curated.mts";
import { buildNationalParks } from "./catalogues/national-parks.mts";
import { buildF1Circuits, buildRaceTracks } from "./catalogues/race-tracks.mts";
import { buildStadiums } from "./catalogues/stadiums.mts";
import { loadBundles } from "./load.mts";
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
/** Built files are committed, so a load puts in exactly what was reviewed. */
const OUTPUT_DIR = path.join(import.meta.dirname, "built");
/** Race tracks come first: other lists put events on them. */
const LOAD_ORDER = ["race-tracks", ...Object.keys(BUILDERS).filter((name) => name !== "race-tracks")];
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
  await writeFile(fileOf(name), JSON.stringify(bundle, null, 1));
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

/** A database elsewhere is only reached over TLS, with its certificate checked against Supabase's own root. */
async function connection(): Promise<ClientConfig> {
  if (!process.env.DATABASE_URL) throw new Error("Set DATABASE_URL to the database to load into");
  let url: URL;
  try {
    url = new URL(process.env.DATABASE_URL.trim());
  } catch {
    // The original error would print the address with its password.
    throw new Error("DATABASE_URL is not a valid address. Special characters in the password have to be percent-encoded");
  }
  if (["localhost", "127.0.0.1"].includes(url.hostname)) return { connectionString: url.href };
  // These would override the setting below.
  for (const option of ["sslmode", "sslrootcert"]) url.searchParams.delete(option);
  const ca = await readFile(path.join(import.meta.dirname, "supabase-ca.crt"), "utf8");
  return { connectionString: url.href, ssl: { ca, rejectUnauthorized: true } };
}

function stopOnProblems(bundle: Bundle): void {
  const problems = validateBundle(bundle);
  if (problems.length === 0) return;
  console.error(`${problems.length} problems:\n${problems.slice(0, 50).join("\n")}`);
  process.exit(1);
}
