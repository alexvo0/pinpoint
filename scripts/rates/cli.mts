import { parseArgs } from "node:util";
import { Client } from "pg";
import { connection } from "../import/connection.mts";
import { ecbHistory, yearlyRates } from "./ecb.mts";
import { saveRates } from "./save.mts";

const { values } = parseArgs({ options: { apply: { type: "boolean", default: false } } });
// Last year too: in January its average is only just complete.
const rates = yearlyRates(await ecbHistory(), new Date().getUTCFullYear() - 1);
const db = new Client(await connection());
await db.connect();
try {
  const changes = await saveRates(db, rates, { apply: values.apply });
  console.table(changes);
  console.log(`${changes.length} rates differ. ${values.apply ? "Saved." : "Nothing saved. Add --apply to save them."}`);
} finally {
  await db.end();
}
