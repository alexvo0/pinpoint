import { factText, type FieldValue } from "./facts.ts";

type Attrs = Record<string, unknown>;
export type AboutRow = { label: string; value: string; href?: string };

const num = (v: unknown): string | null => (typeof v === "number" ? v.toLocaleString("en") : null);
const text = (v: unknown): string | null => (typeof v === "string" && v.trim() ? v.trim() : typeof v === "number" ? String(v) : null);
const list = (v: unknown): string | null => factText(v as FieldValue) || null;
const span = (from: unknown, to: unknown, sep = " to "): string | null => {
  const a = text(from), b = text(to);
  return a && b && a !== b ? `${a}${sep}${b}` : a;
};

/** One answer, or "Both" when it is more than one: a track that is indoor and outdoor. */
const either = (v: unknown): string | null => (Array.isArray(v) && v.length > 1 ? "Both" : list(v)?.replace(/^./, (c) => c.toUpperCase()) ?? null);

/** "First (2002), Second (2009)". */
const generations = (v: unknown): string | null => (Array.isArray(v) ? v : [])
  .flatMap((g: { name?: string; from?: number }) => (g?.name ? [g.from ? `${g.name} (${g.from})` : g.name] : [])).join(", ") || null;

/** What tells you which one it is, beside the country: the line below the name. */
export function lineFor(key: string | null, a: Attrs, name: string): string[] {
  const out =
    key === "climb" || key === "mountain" || key === "museum" ? [text(a.area)]
    : key === "wonder" ? [text(a.architect), text(a.area)]
    : key === "stadium" ? [Array.isArray(a.clubs) ? text(a.clubs[0]) : null]
    : key === "book" ? [text(a.author)]
    : key === "album" ? [text(a.artist)]
    : key === "board_game" ? [text(a.designer)]
    : key === "musical" || key === "play" ? [text(a.writer)]
    : key === "opera" ? [text(a.composer)]
    : key === "film" ? [text(a.released ?? a.year)]
    : key === "series" ? [text(a.year)]
    : key === "video_game" ? [text(a.make)]
    : key === "festival" || key === "event" || key === "race_track" ? [text(a.town)]
    : key === "rail_journey" ? [text(a.from) && text(a.to) ? `${text(a.from)} to ${text(a.to)}` : null]
    : key === "restaurant" || key === "mcdonalds" || key === "pub" || key === "karting_track" ? [text(a.city)]
    : key === "airport" ? [text(a.city), text(a.iata)]
    : key === "airline" ? [text(a.iata)]
    : key === "food_chain" ? [text(a.from)]
    : key === "plane_type" ? [text(a.maker)]
    : key === "car" ? [text(a.make)]
    : key === "other" ? [text(a.kind)?.replace(/^./, (c) => c.toUpperCase()) ?? null, text(a.city)]
    : [];
  // "Citroën C3" says its make already.
  return out.filter((x): x is string => !!x && !name.startsWith(x));
}

/** A few facts further down the page: only what we know and what the line below the name doesn't say. None: no card. */
export function aboutFor(key: string | null, a: Attrs, name: string, /** What happens at a venue, in words. */ uses: string | null = null): AboutRow[] {
  const km = a.length_km != null ? `${num(a.length_km)} km` : null;
  const clubs = Array.isArray(a.clubs) && a.clubs.length > 1 ? list(a.clubs.slice(0, 4)) : null;
  const rows: [label: string, value: string | null][] =
    key === "climb" ? [["Height", a.height_m != null ? `${num(a.height_m)} m` : null], ["Known for", text(a.known_for)]]
    : key === "mountain" ? [["Height", a.height_m != null ? `${num(a.height_m)} m` : null]]
    : key === "stadium" ? [["What happens here", uses], ["Music", list(a.music)], ["Seats", num(a.capacity)], ["Clubs", clubs]]
    : key === "race_track" ? [["Length", km], ["Formula 1", span(a.f1_first_year, a.f1_last_year)]]
    : key === "festival" ? [["Sort of festival", a.festival_type === "Music" ? null : text(a.festival_type)], ["Music", list(a.music)], ["Usually in", text(a.usual_month)], ["First year", text(a.first_year)]]
    : key === "event" ? [["What", text(a.event_type)], ["Level", text(a.level)], ["Distance", a.km != null ? `${num(a.km)} km` : text(a.distance)], ["Where", text(a.venue)], ["Usually in", text(a.usual_month)]]
    : key === "rail_journey" ? [["Length", km], ["Kind of journey", text(a.journey_type)], ["Opened", text(a.opened)]]
    : key === "station" ? [["Lines", list(a.lines)], ["Zone", text(a.zone)], ["Opened", text(a.opened)]]
    : key === "musical" ? [["First year", text(a.first_year)], ["Prizes", list(a.awards)]]
    : key === "museum" ? [["Kind of museum", text(a.museum_type)], ["Prizes", list(a.awards)]]
    : key === "wonder" ? [["What it is", text(a.landmark_type)], ["What happens here", uses], ["Today", text(a.today)], ["Prizes", list(a.awards)]]
    : key === "play" || key === "opera" ? [["First year", text(a.first_year)], ["Prizes", list(a.awards)]]
    : key === "artist" ? [["Genres", list(a.genres)], ["Prizes", list(a.awards)]]
    : key === "film" ? [["Director", text(a.director)], ["Length", a.length_min != null ? `${num(a.length_min)} min` : null], ["Cast", list(a.cast)], ["Prizes", list(a.awards)]]
    : key === "series" ? [["Creator", text(a.creator)], ["Seasons", num(a.seasons)], ["Cast", list(a.cast)]]
    : key === "video_game" ? [["Year", text(a.year)], ["Platforms", list(a.platforms)]]
    : key === "album" || key === "board_game" ? [["Year", text(a.year)], ["Prizes", list(a.awards)]]
    : key === "book" ? [["First published", a.awards ? null : text(a.year)], ["Prizes", list(a.awards)]]
    : key === "car" ? [["Generations", generations(a.generations)]]
    : key === "lego_set" ? [["Set number", text(a.set_number)], ["Year", text(a.year)], ["Pieces", num(a.pieces)]]
    : key === "food_chain" ? [["Serves", list(a.serves)]]
    : key === "plane_type" ? [["Versions", list(a.versions)]]
    : key === "restaurant" ? [["Michelin Guide", text(a.michelin)], ["Three Michelin stars since", text(a.michelin_three_stars_since)], ["Address", text(a.address)]]
    : key === "mcdonalds" || key === "pub" || key === "other" ? [["Address", text(a.address)]]
    : key === "karting_track" ? [["Indoor or outdoor", either(a.setting)], ["Karts", either(a.karts)], ["Address", text(a.address)]]
    : key === "whs" ? [["Cultural or natural", text(a.category)], ["World Heritage since", text(a.dateInscribed)]]
    : key === "country" ? [["Capital", text(a.capital)], ["Region", text(a.subregion)], ["Official name", text(a.officialName) === name ? null : text(a.officialName)]]
    : [];
  const out = rows.flatMap(([label, value]): AboutRow[] => (value ? [{ label, value }] : []));
  const site = siteOf(a.website);
  return site ? [...out, site] : out;
}

/** Their own website, without what trackers hang on the address. */
function siteOf(v: unknown): AboutRow | null {
  if (typeof v !== "string" || !/^https?:\/\//i.test(v.trim())) return null;
  try {
    const u = new URL(v.trim());
    for (const k of [...u.searchParams.keys()]) if (/^(utm_|fbclid|gclid|igsh)/.test(k)) u.searchParams.delete(k);
    return { label: "Website", value: u.hostname.replace(/^www\./, ""), href: u.href };
  } catch { return null; }
}

/** "3 friends were here", in the words of the category's own button ("Been here", "Seen"). */
const DID: Record<string, [one: string, more: string]> = {
  "Been here": ["was here", "were here"], "Eaten here": ["ate here", "ate here"], Been: ["was there", "were there"], Seen: ["saw this", "saw this"],
  Read: ["read this", "read this"], Driven: ["drove this", "drove this"], Climbed: ["climbed this", "climbed this"], Own: ["has this", "have this"],
  "Been in": ["was in one", "were in one"], Done: ["did this", "did this"], Finished: ["finished this", "finished this"],
};
export const didThis = (label: string | undefined, n: number): string => (DID[label ?? ""] ?? ["logged this", "logged this"])[n === 1 ? 0 : 1];

const NUMBER = ["", "One", "Two", "Three", "Four", "Five", "Six", "Seven", "Eight", "Nine", "Ten"];
/** "Three years ago". */
export const yearsAgo = (n: number): string => `${NUMBER[n] ?? n} ${n === 1 ? "year" : "years"} ago`;

/** "Today", "Yesterday", "3 days ago", "2 weeks ago". Both are days as YYYY-MM-DD. */
export function daysAgo(day: string, today: string): string {
  const n = Math.round((Date.parse(today) - Date.parse(day)) / 86400000);
  if (n <= 0) return "Today";
  if (n === 1) return "Yesterday";
  if (n < 14) return `${n} days ago`;
  return `${Math.floor(n / 7)} weeks ago`;
}

/** What a thing had and lost, by the list it was on: a star until 2026. `yours`: you went in time, so it still counts for you there. */
export type ThingPast = { list: string; had: string; until: number; yours: boolean };
/** "Michelin Guide: Had a star until 2026". What it has less of now stays, with a line for before. */
export function withPast(rows: AboutRow[], past: ThingPast[]): AboutRow[] {
  if (!past.length) return rows;
  const p = past.find((p) => rows.some((r) => r.value === p.had)) ?? past[0], value = `${p.had} until ${p.until}`;
  if (rows.some((r) => r.value === p.had)) return rows.map((r) => (r.value === p.had ? { ...r, value } : r));
  return [...rows.slice(0, 1), { label: "Before", value }, ...rows.slice(1)];
}
/** "It had a star when you went", below the list it counts for. */
export function wentInTime(past: ThingPast[], list: string): string | null {
  const p = past.find((p) => p.list === list && p.yours);
  return p ? `It ${p.had.charAt(0).toLowerCase()}${p.had.slice(1)} when you went` : null;
}
