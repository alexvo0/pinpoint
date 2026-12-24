import { parse } from "csv-parse/sync";

export type Rate = { currency: string; year: number; perEuro: number };

/** The daily euro reference rates of the ECB, of every currency it publishes, from the first of January of a year. */
export const ecbUrl = (from: number) =>
  `https://data-api.ecb.europa.eu/service/data/EXR/D..EUR.SP00.A?startPeriod=${from}-01-01&detail=dataonly&format=csvdata`;

/** The average per currency and year, in five digits like the rates that are in the database. */
export function yearlyRates(csv: string): Rate[] {
  const days = parse(csv, { columns: true, skip_empty_lines: true }) as Record<string, string>[];
  const sums = new Map<string, { currency: string; year: number; sum: number; days: number }>();
  for (const { CURRENCY: currency, TIME_PERIOD: day, OBS_VALUE: value } of days) {
    if (!/^[A-Z]{3}$/.test(currency ?? "") || !/^\d{4}-\d\d-\d\d$/.test(day ?? "")) throw new Error("The ECB sent something else than daily rates");
    // A currency without a rate on a day has an empty value or NaN there.
    if (!(Number(value) > 0)) continue;
    const key = `${currency} ${day.slice(0, 4)}`;
    const s = sums.get(key) ?? { currency, year: Number(day.slice(0, 4)), sum: 0, days: 0 };
    s.sum += Number(value);
    s.days++;
    sums.set(key, s);
  }
  return [...sums.values()].map((s) => ({ currency: s.currency, year: s.year, perEuro: Number((s.sum / s.days).toPrecision(5)) }));
}
