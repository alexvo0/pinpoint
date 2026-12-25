import { once } from "node:events";
import { createInterface } from "node:readline";
import { finished } from "node:stream/promises";
import { parseArgs } from "node:util";
import { createGunzip, createGzip } from "node:zlib";
import { Client } from "pg";
import { connection } from "../import/connection.mts";
import { bringBack, readCopy } from "./bring-back.mts";
import { writeCopy } from "./copy.mts";

// `copy` writes to the next command and `bring-back` reads from the one before, so a copy is never on disk unlocked. See README.md.
const { values, positionals: [what] } = parseArgs({
  allowPositionals: true,
  options: {
    apply: { type: "boolean" }, changed: { type: "boolean" }, accounts: { type: "boolean" },
    person: { type: "string" }, table: { type: "string", multiple: true },
  },
});
if (what !== "copy" && what !== "bring-back") throw new Error("Say copy or bring-back");
if (what === "copy" && process.stdout.isTTY) throw new Error("A copy holds private logs. Send it to age, as README.md says");

const copy = what === "bring-back" ? await readCopy(createInterface({ input: process.stdin.pipe(createGunzip()), crlfDelay: Infinity })) : null;
const db = new Client(await connection());
await db.connect();
try {
  if (copy) {
    const results = await bringBack(db, copy, { apply: values.apply, changed: values.changed, accounts: values.accounts, username: values.person, tables: values.table });
    console.log(`Copy of ${copy.at}`);
    console.table(results.filter((r) => r.gone || r.differs || r.leftOut));
    console.log(values.apply ? "Put back." : "Nothing is changed. Add --apply to put it back.");
  } else {
    const zip = createGzip();
    zip.pipe(process.stdout);
    const counts = await writeCopy(db, async (line) => {
      if (!zip.write(line + "\n")) await once(zip, "drain");
    });
    zip.end();
    await finished(zip);
    // Only how many: the log of a run in GitHub is public.
    console.error(`${[...counts.values()].reduce((a, b) => a + b, 0)} rows from ${counts.size} tables`);
  }
} finally {
  await db.end();
}
