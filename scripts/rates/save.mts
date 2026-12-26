import type { Client } from "pg";
import type { Rate } from "./ecb.mts";

export type RateChange = { currency: string; year: number; was: string | null; per_euro: string };

/**
 * Writes the rates that differ, for the currencies we have. One that the ECB stopped publishing keeps its last rate.
 * Stops without writing when something looks wrong: hardly any currencies, or a rate that is suddenly far off.
 */
export async function saveRates(db: Client, rates: Rate[], options: { apply: boolean }): Promise<RateChange[]> {
  const { rows: changes } = await db.query<RateChange & { near: string | null }>(
    `select r.currency, r.year, r.per_euro::text, c.per_euro::text as was,
       (select n.per_euro from public.currency_rates n where n.currency = r.currency and n.year <= r.year order by n.year desc limit 1)::text as near
     from unnest($1::text[], $2::int[], $3::numeric[]) r(currency, year, per_euro)
     left join public.currency_rates c on c.currency = r.currency and c.year = r.year
     where r.currency in (select currency from public.currency_rates) and c.per_euro is distinct from r.per_euro
     order by r.currency, r.year`,
    [rates.map((r) => r.currency), rates.map((r) => r.year), rates.map((r) => r.perEuro)],
  );
  if (new Set(rates.map((r) => r.currency)).size < 20) throw new Error("Fewer than 20 currencies came in: nothing saved");
  const odd = changes.filter((c) => c.near && (Number(c.per_euro) > 3 * Number(c.near) || Number(c.per_euro) < Number(c.near) / 3));
  if (odd.length > 0) throw new Error(`Far from what we had, so nothing saved: ${odd.map((c) => `${c.currency} ${c.year}`).join(", ")}`);
  if (options.apply && changes.length > 0)
    await db.query(
      `insert into public.currency_rates (currency, year, per_euro) select * from unnest($1::text[], $2::int[], $3::numeric[])
       on conflict (currency, year) do update set per_euro = excluded.per_euro`,
      [changes.map((c) => c.currency), changes.map((c) => c.year), changes.map((c) => c.per_euro)],
    );
  return changes.map(({ currency, year, was, per_euro }) => ({ currency, year, was, per_euro }));
}
