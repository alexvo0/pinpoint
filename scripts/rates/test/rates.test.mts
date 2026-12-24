import assert from "node:assert/strict";
import { test } from "node:test";
import { Client } from "pg";
import { yearlyRates, type Rate } from "../ecb.mts";
import { saveRates } from "../save.mts";

const row = (currency: string, day: string, value: string) => `EXR.D.${currency}.EUR.SP00.A,D,${currency},EUR,SP00,A,${day},${value}`;
const csv = (...rows: string[]) => ["KEY,FREQ,CURRENCY,CURRENCY_DENOM,EXR_TYPE,EXR_SUFFIX,TIME_PERIOD,OBS_VALUE", ...rows].join("\n");

test("daily rates become an average per year, days without a rate left out", () => {
  assert.deepEqual(
    yearlyRates(csv(row("USD", "2026-12-30", "1.1"), row("USD", "2026-12-31", "1.2"), row("USD", "2027-01-04", "1.234567"), row("ISK", "2026-12-30", "NaN"))),
    [{ currency: "USD", year: 2026, perEuro: 1.15 }, { currency: "USD", year: 2027, perEuro: 1.2346 }],
  );
  assert.throws(() => yearlyRates("a,b\n1,2"));
});

const url = process.env.TEST_DATABASE_URL;
test("only what differs is saved, and nothing when it looks wrong", { skip: !url && "needs TEST_DATABASE_URL" }, async () => {
  const db = new Client({ connectionString: url });
  await db.connect();
  try {
    // A temporary table would not be found under public, so this one lives in a transaction that is rolled back.
    await db.query("begin");
    await db.query("drop table if exists public.currency_rates cascade");
    await db.query("create table public.currency_rates (currency text, year int, per_euro numeric not null, primary key (currency, year))");
    const codes = Array.from({ length: 25 }, (_, i) => `A${String.fromCharCode(65 + i)}A`);
    await db.query("insert into public.currency_rates select unnest($1::text[]), 2026, 2", [codes]);
    const rates: Rate[] = [...codes.map((currency) => ({ currency, year: 2026, perEuro: 2 })), { currency: "AAA", year: 2027, perEuro: 2.5 }, { currency: "ZZZ", year: 2027, perEuro: 1 }];
    const count = async () => Number((await db.query("select count(*) n from public.currency_rates")).rows[0].n);

    assert.deepEqual(await saveRates(db, rates, { apply: false }), [{ currency: "AAA", year: 2027, was: null, per_euro: "2.5" }]);
    assert.equal(await count(), 25);
    await saveRates(db, rates, { apply: true });
    assert.equal(await count(), 26);
    assert.deepEqual(await saveRates(db, rates, { apply: true }), []);
    await assert.rejects(saveRates(db, [...rates, { currency: "ABA", year: 2027, perEuro: 200 }], { apply: true }), /ABA 2027/);
    await assert.rejects(saveRates(db, rates.slice(0, 3), { apply: true }), /Fewer than 20/);
    assert.equal(await count(), 26);
  } finally {
    await db.query("rollback");
    await db.end();
  }
});
