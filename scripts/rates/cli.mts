import { parseArgs } from "node:util";
import { Client } from "pg";
import { connection } from "../import/connection.mts";
import { ecbUrl, yearlyRates } from "./ecb.mts";
import { saveRates } from "./save.mts";

const { values } = parseArgs({ options: { apply: { type: "boolean", default: false } } });
// Last year too: in January its average is only just complete.
const res = await fetch(ecbUrl(new Date().getUTCFullYear() - 1), { signal: AbortSignal.timeout(60_000) });
if (!res.ok) throw new Error(`The ECB answered ${res.status}`);
const rates = yearlyRates(await res.text());
const db = new Client(await connection());
await db.connect();
try {
  const changes = await saveRates(db, rates, { apply: values.apply });
  console.table(changes);
  console.log(`${changes.length} rates differ. ${values.apply ? "Saved." : "Nothing saved. Add --apply to save them."}`);
} finally {
  await db.end();
}
