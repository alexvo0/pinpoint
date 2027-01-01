import { readSaw, sawText, TOOK_PART } from "./venues.ts";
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
  const acts = (Array.isArray(f.acts) ? f.acts : []).flatMap((a) => (a && typeof a.name === "string" ? [a.name as string] : []));
  const p = f.progress as { done?: number; total?: number | null } | undefined;
  return [
    MODE_LABEL[l.mode], venue, readSaw(f.saw).filter((k) => k !== TOOK_PART).map(sawText).join(", ") || null, acts.length ? `Saw ${acts.join(", ")}` : null, text("series"), text("stand"), text("best_dish"), typeof f.generation === "number" ? `From ${f.generation}` : text("generation"),
    text("flight"), text("cabin"), text("version"), text("division"), text("lap_time"), text("finish_time"), p ? `${p.done ?? 0}${p.total ? ` of ${p.total}` : ""}` : null,
    l.companions.length ? `With ${l.companions.join(", ")}` : null, l.price ? priceText(l.price) : null, l.private ? "Private" : null,
  ].filter((x): x is string => !!x);
}

/** A tick and nothing more. */
export const isBare = (l: Log): boolean => !l.year && !l.rating && !l.note && !logLines(l).length;

/** One of your logs of a thing on a list, with where it was and who you saw: a concert, a festival. */
export type Moment = { id: string; year: number | null; month: number | null; day: number | null; venue: string | null; /** The venue, when it is a thing of ours. */ at: string | null; acts: string[] };
type RawMoment = { id: string; on?: string; prec: string; venue?: string; at?: string; acts?: string[] };
/** What `my_moments()` answers. */
export const readMoments = (raw: unknown): Moment[] => ((raw ?? []) as RawMoment[]).map(({ id, on, prec, venue, at, acts }) => ({
  id, year: on ? Number(on.slice(0, 4)) : null, month: on && (prec === "month" || prec === "day") ? Number(on.slice(5, 7)) : null,
  day: on && prec === "day" ? Number(on.slice(8, 10)) : null, venue: venue ?? null, at: at ?? null, acts: acts ?? [],
}));
const artists = (n: number) => `${n} ${n === 1 ? "artist" : "artists"} seen`;
/** "Johan Cruijff ArenA, Jun 2024", or "2025, 3 artists seen". */
export const momentText = (m: Omit<Moment, "id">): string => [m.venue, logDate(m), m.acts.length ? artists(m.acts.length) : null].filter(Boolean).join(", ");
/** All of them on one line: "Twice, last in 2024". Newest first. */
export function momentsLine(all: Omit<Moment, "id">[]): string {
  if (all.length < 2) return all.length ? momentText(all[0]) : "";
  const year = Math.max(...all.map((m) => m.year ?? 0));
  return `${all.length === 2 ? "Twice" : `${all.length} times`}${year ? `, last in ${year}` : ""}`;
}
