import { priceText, type Price } from "./currency.ts";

type Log = {
  year: number | null; month: number | null; day: number | null; rating: number | null; note: string; private: boolean; mode: string;
  fields: Record<string, unknown>; companions: string[]; price: Price | null;
};
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
export const MODE_LABEL: Record<string, string> = { driven: "Driven", owned: "Owned", passenger: "Ridden in" };

/** "3 Jun 2024", "Jun 2024", "2024", or nothing. */
export const logDate = (l: Pick<Log, "year" | "month" | "day">): string =>
  l.year ? [l.month && l.day, l.month && MONTHS[l.month - 1], l.year].filter(Boolean).join(" ") : "";

/** What is filled in on a log besides its date, rating and note, in a few words each. */
export function logLines(l: Log): string[] {
  const f = l.fields, text = (k: string) => (typeof f[k] === "string" && f[k] ? (f[k] as string) : null);
  const venue = typeof f.venue === "object" && f.venue ? (f.venue as { name?: string }).name : text("venue");
  const p = f.progress as { done?: number; total?: number | null } | undefined;
  return [
    MODE_LABEL[l.mode], venue, text("series"), text("stand"), text("best_dish"), typeof f.generation === "number" ? `From ${f.generation}` : text("generation"),
    text("flight"), text("cabin"), text("version"), text("lap_time"), p ? `${p.done ?? 0}${p.total ? ` of ${p.total}` : ""}` : null,
    l.companions.length ? `With ${l.companions.join(", ")}` : null, l.price ? priceText(l.price) : null, l.private ? "Private" : null,
  ].filter((x): x is string => !!x);
}

/** A tick and nothing more. */
export const isBare = (l: Log): boolean => !l.year && !l.rating && !l.note && !logLines(l).length;
