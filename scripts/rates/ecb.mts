import { parse } from "csv-parse/sync";
import { strFromU8, unzipSync } from "fflate";

export type Rate = { currency: string; year: number; perEuro: number };

/** Every daily euro reference rate of the ECB since 1999: one zipped table, a day per row and a currency per column. */
export const ECB_HISTORY = "https://www.ecb.europa.eu/stats/eurofxref/eurofxref-hist.zip";

export async function ecbHistory(): Promise<string> {
  const res = await fetch(ECB_HISTORY, { signal: AbortSignal.timeout(60_000) });
  if (!res.ok) throw new Error(`The ECB answered ${res.status}`);
  const [file] = Object.values(unzipSync(new Uint8Array(await res.arrayBuffer())));
  if (!file) throw new Error("The ECB sent an empty zip");
  return strFromU8(file);
}

/** The average per currency and year, from a year on, in five digits like the rates that are in the database. */
export function yearlyRates(csv: string, from: number): Rate[] {
  const days = parse(csv, { columns: true, skip_empty_lines: true, trim: true, relax_column_count: true }) as Record<string, string>[];
  const sums = new Map<string, { currency: string; year: number; sum: number; days: number }>();
  for (const { Date: day, ...currencies } of days) {
    if (!/^\d{4}-\d\d-\d\d$/.test(day ?? "")) throw new Error("The ECB sent something else than daily rates");
    const year = Number(day.slice(0, 4));
    if (year < from) continue;
    for (const [currency, value] of Object.entries(currencies)) {
      // N/A: no rate that day, or a currency that is gone.
      if (!/^[A-Z]{3}$/.test(currency) || !(Number(value) > 0)) continue;
      const s = sums.get(`${currency} ${year}`) ?? { currency, year, sum: 0, days: 0 };
      s.sum += Number(value);
      s.days++;
      sums.set(`${currency} ${year}`, s);
    }
  }
  return [...sums.values()].map((s) => ({ currency: s.currency, year: s.year, perEuro: Number((s.sum / s.days).toPrecision(5)) }));
}
