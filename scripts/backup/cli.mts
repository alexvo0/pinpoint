import { parseArgs } from "node:util";
import { Client, DatabaseError } from "pg";
import { connection } from "../import/connection.mts";
import { bringBack } from "./bring-back.mts";
import { bringPhotosBack, copiedLately, findCopy, nightly, openCopy } from "./nightly.mts";
import { supabaseStore } from "./store.mts";

// The log of a run on GitHub is public: only counts are printed, and of an error of the database never what a row says.
const { values, positionals: [what] } = parseArgs({
  allowPositionals: true,
  options: {
    apply: { type: "boolean" }, changed: { type: "boolean" }, accounts: { type: "boolean" },
    "if-needed": { type: "boolean" }, person: { type: "string" }, tables: { type: "string" }, day: { type: "string" },
  },
});

async function run(): Promise<void> {
  if (what !== "nightly" && what !== "bring-back") throw new Error("Say nightly or bring-back");
  if (values.day && !/^\d{4}-\d\d-\d\d$/.test(values.day)) throw new Error("Write the day as 2026-12-25");
  const { SUPABASE_URL, SUPABASE_SECRET_KEY } = process.env;
  if (!SUPABASE_URL || !SUPABASE_SECRET_KEY) throw new Error("Set SUPABASE_URL and SUPABASE_SECRET_KEY");
  const store = supabaseStore(SUPABASE_URL, SUPABASE_SECRET_KEY);
  const db = new Client({ ...(await connection()), keepAlive: true });
  await db.connect();
  try {
    if (what === "nightly") {
      if (values["if-needed"] && await copiedLately(db)) {
        console.log("There is a copy of this night already.");
        return;
      }
      const night = await nightly(db, store);
      console.log(night);
      // The free plan has 1 GB for all files together.
      if (night.megabytes > 700) console.log(`::warning::All files together take ${night.megabytes} MB of the 1,000 MB there is`);
      return;
    }
    const copy = await openCopy(store, await findCopy(db, values.day));
    const tables = values.tables?.split(/[\s,]+/).filter(Boolean);
    const results = await bringBack(db, copy, {
      apply: values.apply, changed: values.changed, accounts: values.accounts, username: values.person, tables: tables?.length ? tables : undefined,
    });
    console.log(`Copy of ${copy.at}`);
    console.table(results.filter((r) => r.gone || r.differs || r.leftOut));
    const photos = await bringPhotosBack(db, store, values.apply ?? false);
    console.log(`Photo files that come back: ${photos.back}. Without a copy: ${photos.lost}.`);
    console.log(values.apply ? "Put back." : "Nothing is changed. Add --apply to put it back.");
  } finally {
    await db.end();
  }
}

try {
  await run();
} catch (e) {
  console.error(e instanceof DatabaseError ? `The database refused it: error ${e.code}${e.table ? ` on ${e.table}` : ""}` : e instanceof Error ? e.message : "Failed");
  process.exitCode = 1;
}
