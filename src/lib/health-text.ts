import { plural } from "./categories.ts";

/** What admin_health() gives: how the app did since a day ago. */
export type State = "good" | "look" | "bad";
export type PartKey = "errors" | "gaps" | "speed" | "storage" | "copy";
export type Area = "list" | "search" | "explore" | "thing" | "home" | "rest" | "admin";
export type Why = "time" | "refused" | "away" | "broke";
export type Gap = { type: string; detail: string; missing: number; total: number; look: boolean };
export type Health = {
  now: string; since: string; states: Record<PartKey, State>; calls: number; slow: number; failed: number;
  areas: { area: Area; calls: number; avg: number | null; slow: number; longest: number | null }[];
  failures: { id: string; at: string; area: Area; why: Why; ms: number }[];
  gaps: Gap[]; db: number; files: number; copy: string | null; copies: number;
  days: { day: string; part: PartKey; state: State }[];
};
/** How long a tap took on the phones of people, over seven days: half was quicker than this, and nine in ten than `most`. */
export type Pace = { area: "open" | "home" | "explore" | "list" | "thing" | "profile" | "rest" | "tick" | "admin"; n: number; shown: number; ready: number | null; most: number | null };
export const SCREENS: Record<Pace["area"], string> = { open: "Opening the app", home: "Home", explore: "Explore", list: "A list", thing: "A thing", profile: "A profile", rest: "Other pages", tick: "Saving a tick", admin: "The back-end" };
/** Times are kept in steps, so "under". */
export const under = (ms: number | null) => (ms === null ? "" : ms >= 60000 ? "over 10 s" : `< ${ms / 1000} s`);
export type HealthPart = { key: PartKey; state: State; name: string; value: string; line: string; days: (State | null)[] };

/** The free plan at Supabase. The database uses the same (health_now() in the migrations). */
export const ROOM = { db: 500e6, files: 1e9 };
export const AREAS: Record<Area, string> = { list: "A list", search: "Search", explore: "Explore", thing: "A thing", home: "Home", rest: "Everything else", admin: "Back-end" };
export const WHY: Record<Why, string> = {
  time: "Took too long, so it was stopped", refused: "The database gave an error", away: "The database didn\u2019t answer", broke: "The page broke",
};
/** What is missing and what goes wrong because of it. */
const GAPS: Record<string, [what: string, so: string, without: string]> = {
  year: ["No year", "Newest first is wrong", "without a year"],
  spot: ["No spot", "Not on the map", "without a spot"],
  country: ["No country", "Left out of every country", "without a country"],
  "a.setting": ["Not known if indoor or outdoor", "Left out of both parts", "not known if indoor or outdoor"],
  "a.museum_type": ["No kind", "Left out of parts like Art museums", "without a kind"],
};
export const gapText = (detail: string) => GAPS[detail] ?? ["Missing", "", "with something missing"];

/** The things of a category at the start of a line: "Race tracks". */
export const thingsOf = (type: string) => { const p = plural(type, 2); return p[0].toUpperCase() + p.slice(1); };

const mb = (n: number) => Math.round(n / 1e6);
export const seconds = (ms: number) => `${(ms / 1000).toFixed(ms < 1000 ? 2 : 1)} s`;
const share = (part: number, of: number) => (of ? Math.floor((part / of) * 100) : 100);
const both = (words: string[]) => (words.length > 1 ? `${words.slice(0, -1).join(", ")} and ${words.at(-1)}` : words[0]);
function ago(at: string, now: number): string {
  const hours = Math.max(0, Math.floor((now - Date.parse(at)) / 3.6e6));
  return hours < 1 ? "Just now" : hours < 48 ? `${hours} h ago` : `${Math.floor(hours / 24)} days ago`;
}
/** Two weeks of days, the newest last; null where nothing was kept yet. */
function daysOf(h: Health, part: PartKey): (State | null)[] {
  const last = h.days.map((d) => d.day).sort().at(-1);
  if (!last) return [];
  const known = new Map(h.days.filter((d) => d.part === part).map((d) => [d.day, d.state]));
  return Array.from({ length: 14 }, (_, i) => known.get(new Date(Date.parse(last) - (13 - i) * 864e5).toISOString().slice(0, 10)) ?? null);
}

/** The five parts in words, those that need somebody first. */
export function healthParts(h: Health): HealthPart[] {
  const look = h.gaps.filter((g) => g.look);
  const where = [...new Set(h.failures.map((f) => AREAS[f.area]))].map((x, i) => (i ? x[0].toLowerCase() + x.slice(1) : x));
  const db = share(h.db, ROOM.db), files = share(h.files, ROOM.files), fuller = files > db;
  const parts: Omit<HealthPart, "state" | "days">[] = [
    { key: "errors", name: "Errors", value: h.failed.toLocaleString("en"), line: h.failed ? both(where) : "Every page opened" },
    { key: "gaps", name: "Missing data", value: look.reduce((n, g) => n + g.missing, 0).toLocaleString("en"),
      line: look.length ? both(look.map((g, i) => `${i ? plural(g.type, 2) : thingsOf(g.type)} ${gapText(g.detail)[2]}`)) : "Nothing that breaks an order or a map" },
    { key: "speed", name: "Speed", value: h.calls ? `${share(h.calls - h.slow, h.calls)}%` : "\u2013", line: h.calls ? "Of all answers came within a second" : "Nothing counted yet" },
    { key: "storage", name: "Storage", value: `${Math.max(db, files)}%`, line: fuller ? `${mb(h.files)} MB of 1 GB for photos and copies` : `${mb(h.db)} of 500 MB in the database` },
    { key: "copy", name: "Back-up", value: h.copy ? ago(h.copy, Date.parse(h.now)) : "None", line: h.copy ? `${h.copies} ${h.copies === 1 ? "copy" : "copies"} kept, each for 30 days` : "No copy found" },
  ];
  return parts.map((p) => ({ ...p, state: h.states[p.key], days: daysOf(h, p.key) })).sort((a, b) => Number(a.state === "good") - Number(b.state === "good"));
}

const COUNT = ["No", "One", "Two", "Three", "Four", "Five"];
export function verdict(parts: HealthPart[]): { state: State; title: string; line: string } {
  const off = parts.filter((p) => p.state !== "good").length, fine = parts.length - off;
  return {
    state: parts.some((p) => p.state === "bad") ? "bad" : off ? "look" : "good",
    title: off ? `${COUNT[off]} thing${off === 1 ? "" : "s"} to check` : "All is well",
    line: !off ? "Nothing for you to do." : !fine ? "Every part needs a look." : fine === 1 ? "The other one is fine." : `The other ${COUNT[fine].toLowerCase()} are fine.`,
  };
}
