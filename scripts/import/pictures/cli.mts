import { readFile } from "node:fs/promises";
import path from "node:path";
import { parseArgs } from "node:util";
import { Client } from "pg";
import { allMigrations, connection } from "../connection.mts";
import { loadPictures, pictureProblems, removeOldSizes, storageRemove, storageUpload, type Picture } from "./load.mts";

const { values } = parseArgs({ options: { apply: { type: "boolean", default: false } } });
const pictures = JSON.parse(await readFile(path.join(import.meta.dirname, "pictures.json"), "utf8")) as Picture[];
const problems = pictureProblems(pictures);
if (problems.length > 0) {
  console.error(problems.join("\n"));
  process.exit(1);
}

const { SUPABASE_URL, SUPABASE_SECRET_KEY } = process.env;
const upload = SUPABASE_URL && SUPABASE_SECRET_KEY ? storageUpload(SUPABASE_URL, SUPABASE_SECRET_KEY) : undefined;
const db = new Client({ ...(await connection()), keepAlive: true });
await db.connect();
try {
  // A migration of the same merge can bring a thing that has a picture here.
  if (values.apply && process.env.GITHUB_ACTIONS) await allMigrations(db);
  const report = await loadPictures(db, pictures, { apply: values.apply, upload });
  console.log(JSON.stringify(report, null, 2));
  const remove = values.apply && SUPABASE_URL && SUPABASE_SECRET_KEY ? storageRemove(SUPABASE_URL, SUPABASE_SECRET_KEY) : undefined;
  console.log(`${remove ? "Removed" : "Would remove"} files in a size no photo uses:`, await removeOldSizes(db, remove));
  if (report.failed.length > 0) process.exitCode = 1;
  console.log(values.apply ? "Loaded." : "Dry run, nothing kept. Add --apply to keep the result.");
  if (!upload) console.log("SUPABASE_URL and SUPABASE_SECRET_KEY are not both set, so --apply leaves the photos out.");
} finally {
  await db.end();
}
