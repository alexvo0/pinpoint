// What somebody kept elsewhere: the files Letterboxd, Goodreads, The StoryGraph and IMDb give when you ask for your data. Each
// has its own words for the same things (the day it was written down, a shelf, a list of what is still to come), so they are
// put in one table here, with the columns known beforehand. Runs in the browser, like the rest of lib/bring-in.ts.
import type { Columns, FileTable } from "./bring-in.ts";

export type App = "Letterboxd" | "Goodreads" | "StoryGraph" | "IMDb";
type Cells = string[][];
type Line = { title: string; year: string; by: string; day: string; stars: string; done: boolean; note: string };

const HEAD = ["Title", "Year", "By", "Date", "Rating", "Done", "Note"];
const IS: Columns = { name: 0, note: 6, lat: -1, lng: -1, address: -1, url: -1, heading: true, date: 3, order: "dmy", stars: 4, outOf: 5, done: { at: 5, is: "yes" }, where: -1, city: -1, with: -1, longNotes: true };
const NAMES: Record<string, string> = { film: "Films", book: "Books", series: "Series", video_game: "Video games" };
const word = (s: string) => s.toLowerCase().replace(/[^a-z]/g, "");
/** The lines of a file by the words above them. */
const lines = (cells: Cells) => { const head = cells[0].map(word); return cells.slice(1).map((r) => (h: string) => (head.indexOf(h) < 0 ? "" : r[head.indexOf(h)] ?? "")); };
const has = (cells: Cells, ...heads: string[]) => { const head = (cells[0] ?? []).map(word); return heads.every((h) => head.includes(h)); };
const untagged = (s: string) => s.replace(/<(br|p|div|\/p)[^>]*>/gi, " ").replace(/<[^>]*>/g, "").replace(/&quot;/g, '"').replace(/&#0?39;/g, "'").replace(/&amp;/g, "&").replace(/\s+/g, " ").trim();

function table(app: App, kind: string, all: Line[], outOf = 5): FileTable[] {
  if (!all.length) return [];
  // Two films of one name are two films: "Dune (1984)" and "Dune (2021)".
  const years = new Map<string, Set<string>>();
  for (const l of all) years.set(l.title, (years.get(l.title) ?? new Set()).add(l.year));
  const name = (l: Line) => (years.get(l.title)!.size > 1 && l.year ? `${l.title} (${l.year})` : l.title);
  return [{ name: NAMES[kind], app, kind, is: { ...IS, outOf }, cells: [HEAD, ...all.map((l) => [name(l), l.year, l.by, l.day, l.stars, l.done ? "yes" : "no", l.note])] }];
}

/** Everything of Letterboxd in one: the diary says when, the ratings how good, the rest only that it was seen. What was thrown away stays away. */
function letterboxd(files: { path: string; cells: Cells }[]): FileTable[] {
  const mine = files.filter((f) => !/(^|\/)(deleted|orphaned|likes)\//i.test(f.path));
  const films = mine.filter((f) => has(f.cells, "letterboxduri", "name")), of = (re: RegExp) => films.filter((f) => re.test(f.path.split("/").pop()!)).flatMap((f) => lines(f.cells));
  const key = (g: (h: string) => string) => `${g("name")}|${g("year")}`, seen = new Map<string, Line[]>(), later = new Map<string, Line>();
  const line = (g: (h: string) => string, more: Partial<Line>): Line => ({ title: g("name"), year: g("year"), by: "", day: "", stars: "", done: true, note: "", ...more });
  const put = (g: (h: string) => string, more: Partial<Line>) => { const k = key(g); if (g("name")) seen.set(k, [...(seen.get(k) ?? []), line(g, more)]); };
  // "Date" is the day it was written down, "Watched Date" the day it was seen.
  for (const g of films.filter((f) => has(f.cells, "watcheddate") && !has(f.cells, "review")).flatMap((f) => lines(f.cells))) put(g, { day: g("watcheddate"), stars: g("rating") });
  for (const g of films.filter((f) => has(f.cells, "review")).flatMap((f) => lines(f.cells))) {
    const had = seen.get(key(g)), same = had?.find((l) => l.day === g("watcheddate")) ?? (g("watcheddate") ? undefined : had?.[0]);
    if (same) { same.note ||= untagged(g("review")); same.stars ||= g("rating"); } else put(g, { day: g("watcheddate"), stars: g("rating"), note: untagged(g("review")) });
  }
  for (const g of films.filter((f) => has(f.cells, "rating") && !has(f.cells, "watcheddate")).flatMap((f) => lines(f.cells))) {
    const had = seen.get(key(g));
    if (!had) put(g, { stars: g("rating") });
    else if (had.every((l) => !l.stars)) had.at(-1)!.stars = g("rating");
  }
  for (const g of films.filter((f) => !has(f.cells, "rating") && !/watchlist/i.test(f.path)).flatMap((f) => lines(f.cells))) if (!seen.has(key(g))) put(g, {});
  for (const g of of(/watchlist/i)) if (g("name") && !seen.has(key(g))) later.set(key(g), line(g, { done: false }));
  // Their lists: some lines about the list, then the films in their order.
  const lists = mine.flatMap(({ path, cells }): FileTable[] => {
    if (!/^letterboxd list export/i.test(cells[0]?.[0] ?? "")) return [];
    const at = cells.findIndex((r) => word(r[0] ?? "") === "position"), about = cells.findIndex((r) => word(r[1] ?? "") === "name");
    return at > 0 && cells.length > at + 1 ? [{ name: (about > 0 && about < at && cells[about + 1]?.[1]) || path.split("/").pop()!.replace(/\.[^.]+$/, ""), cells: cells.slice(at) }] : [];
  });
  return [...table("Letterboxd", "film", [...[...seen.values()].flat(), ...later.values()]), ...lists];
}

/** "Dune (Dune, #1)" is Dune. */
const book = (title: string) => title.replace(/\s*\([^()]*#[^()]*\)\s*$/, "").trim();
/** Neither read nor still to read. */
const STOPPED = /dnf|did-?not-?finish|abandon|gave-?up|unfinished/i;
const goodreads = (cells: Cells) => table("Goodreads", "book", lines(cells).filter((g) => g("title") && !STOPPED.test(g("exclusiveshelf"))).map((g) => {
  const done = g("exclusiveshelf") === "read";
  return { title: book(g("title")), year: g("originalpublicationyear") || g("yearpublished"), by: g("author"), day: done ? g("dateread") : "", stars: g("myrating"), done, note: untagged(g("myreview") || g("privatenotes")) };
}));
/** Every time it was read is there, as "2023/08/01-2023/08/14, 2019/05/02". */
const storygraph = (cells: Cells) => table("StoryGraph", "book", lines(cells).filter((g) => g("title") && !STOPPED.test(g("readstatus"))).flatMap((g) => {
  const done = g("readstatus") === "read", days = done ? g("datesread").split(",").map((d) => d.trim().split(/\s*-\s*/).pop()!).filter(Boolean) : [];
  if (!days.length) days.push(done ? g("lastdateread") : "");
  return days.map((day, i) => ({ title: book(g("title")), year: "", by: g("authors").split(",")[0], day, stars: i ? "" : g("starrating"), done, note: i ? "" : untagged(g("review")) }));
}));
/** "Date Rated" is when they rated it, never when they saw it. An episode is no series. */
function imdb(cells: Cells): FileTable[] {
  const kindOf = (t: string) => (/episode|podcast|music video/i.test(t) ? null : /series/i.test(t) ? "series" : /game/i.test(t) ? "video_game" : "film"), all = lines(cells).filter((g) => g("title"));
  return ["film", "series", "video_game"].flatMap((kind) => table("IMDb", kind, all.filter((g) => kindOf(g("titletype")) === kind)
    .map((g) => ({ title: g("title"), year: g("year"), by: g("directors"), day: "", stars: g("yourrating"), done: !!g("yourrating"), note: "" })), 10));
}

/** The tables of a file from one of these, or null when it is something else. */
export function historyOf(files: { path: string; cells: Cells }[]): FileTable[] | null {
  if (files.some((f) => has(f.cells, "letterboxduri") || /^letterboxd list export/i.test(f.cells[0]?.[0] ?? ""))) return letterboxd(files);
  const out = files.flatMap(({ cells }) => (has(cells, "title", "exclusiveshelf") ? goodreads(cells) : has(cells, "title", "readstatus", "starrating") ? storygraph(cells) : has(cells, "const", "titletype", "title") ? imdb(cells) : []));
  return out.length ? out : null;
}
