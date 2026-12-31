import { Client } from "pg";
import { allMigrations, connection } from "../import/connection.mts";
import { bucket } from "../places/bucket.mts";
import { alone } from "./beside.mts";
import { away, back, check, make } from "./shelve.mts";

// node scripts/shelves/cli.mts make | away | back | check <address of the list>, or week for every list that has files. See README.md.
const [what, slug] = process.argv.slice(2);
if (!(["make", "away", "back", "check"].includes(what) && slug) && what !== "week") {
  console.error("Usage: cli.mts make | away | back | check <address of the list>, or week");
  process.exit(1);
}
const db = new Client(await connection());
await db.connect();
try {
  await allMigrations(db);
  // Never beside a load: both change the same list.
  await alone(db);
  const files = bucket("shelves");
  const { rows } = what === "week" ? await db.query<{ id: string }>("select list_id as id from public.shelves order by 1") : await db.query<{ id: string }>("select id from public.lists where slug = $1 and is_official", [slug]);
  if (!rows[0] && what !== "week") throw new Error(`No list of ours at ${slug}`);
  for (const { id } of rows) {
    const list = String(id);
    // What stands in the files of last week and that nobody used since goes first: every server knows those by now.
    if (what === "week") console.log(`List ${list}: ${await away(db, files, list)} things out of the database`);
    if (what === "make" || what === "week") { const m = await make(db, files, list); console.log(`${m.things} things in the files, ${(m.bytes / 1e6).toFixed(1)} MB`); }
    if (what === "away") console.log(`${await away(db, files, list)} things out of the database`);
    if (what === "back") console.log(`${await back(db, files, list)} things back in the database`);
    const wrong = await check(db, files, list);
    console.log(wrong.length ? wrong.join("\n") : "All is well");
    if (wrong.length) process.exitCode = 1;
  }
} finally { await db.end(); }
