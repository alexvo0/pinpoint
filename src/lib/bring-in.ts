// Reads names out of a file somebody has: a spreadsheet, or the places they saved in Google Maps. Runs in the browser,
// so the file itself never leaves the phone or computer; only the rows somebody adds do.
import { historyOf } from "./history.ts";
import { toHalf } from "./rating.ts";

export type Day = { year: number; month?: number; day?: number };
/** One line of a file. `place` when the file says where it is, `address` when it only has the words of it. `done` with the day and the rating (1 to 10, half points too), when it says those. */
export type FileRow = { name: string; note?: string; address?: string; place?: { lat: number; lng: number; address?: string; country?: string }; done?: Day | true; rating?: number; /** Where they saw it, in the words of the file. */ venue?: { name: string; city?: string }; /** Who came along. */ with?: string[] };
/** `name`: what to call it when a file holds more than one. */
export type FileTable = { name: string; cells: string[][]; /** Out of the file of another app: its columns are known, and what it is of. */ app?: string; kind?: string; is?: Columns };
export type FileRead = { rows: FileRow[]; tables: FileTable[] };
/** Which column is what. -1: none. */
export type Columns = {
  name: number; note: number; lat: number; lng: number; address: number; url: number; heading: boolean;
  date: number; /** What 3/4/2026 is. Null: the column can't say, so somebody has to. */ order: "dmy" | "mdy" | null;
  stars: number; outOf: number;
  /** Which lines are done: a column that says `is` ("" is anything at all), every line, no line, or (null) only those with a date or stars. */ done: { at: number; is: string } | "all" | "none" | null;
  /** Where they saw it (a theatre), its city when that has a column of its own, and who came along. */ where: number; city: number; with: number;
  /** A review somebody wrote elsewhere is longer than a remark in a sheet. */ longNotes?: boolean;
};
type Plain = "name" | "note" | "lat" | "lng" | "address" | "url";

const MAX_FILE = 15_000_000;
const HEADS: Record<Plain, RegExp> = {
  name: /^(name|naam|title|titel|titre|nombre|place|plaats|plek|what|wat|thing)$/i,
  note: /^(notes?|remarks?|tips?|notitie|notiz|comments?|opmerking(en)?|description|beschrijving|why|waarom)$/i,
  lat: /^(lat(itude)?|breedtegraad)$/i, lng: /^(lng|lon|long(itude)?|lengtegraad)$/i,
  address: /^(address|adres|location|locatie)$/i, url: /^(url|link)$/i,
};
/** "Musical, Colour": words that only stand on top of a column of names. Says that there is a heading, not which column has the names. */
const THING_HEAD = /^(musicals?|shows?|films?|movies?|books?|boek(en)?|artists?|artiest(en)?|bands?|restaurants?|caf[eé]s?|bars?|museums?|musea|games?|series|cars?|auto'?s?|beach(es)?|strand(en)?|countr(y|ies)|land(en)?|birds?|vogels?|whisk(e)?y|wines?|wijn(en)?|beers?|bier(en)?)$/i;
/** Headings of what somebody did and gave, in English and Dutch. A file often has more dates and scores than those. */
const DATE_HEAD = /\b(date|datum|when|wanneer|day|dag|on|op|read|seen|watched|visited|tried|tasted|played|done|finished|gelezen|gezien|bezocht|geproefd|gespeeld)\b/i;
const OTHER_DATE = /\b(added|created|modified|updated|changed|bought|purchased|ordered|published|publication|released?|born|birth|started|due|toegevoegd|gewijzigd|gekocht|uitgave|verschenen)\b/i;
const STARS_HEAD = /\b(ratings?|scores?|stars?|sterren|cijfer|beoordeling|waardering|grade|points|punten)\b/i, OTHER_STARS = /\b(average|avg|gemiddelde?|imdb|critics?|tomatoes|metacritic|community|number|count|aantal)\b/i;
const DONE_HEAD = /\b(status|done|shelf|state|read|seen|watched|visited|tried|tasted|played|finished|completed|been|gedaan|klaar|gelezen|gezien|bezocht|geproefd|gespeeld)\b/i;
const YES = /^(x|v|✓|✔|✅|☑|yes|y|ja|j|true|waar|1|done|did it|read|seen|watched|visited|tried|tasted|drunk|played|finished|completed?|been|been there|gedaan|klaar|af|gelezen|gezien|bezocht|geproefd|gespeeld)$/i;
/** A theatre or a stadium, never "Location": that is where the thing itself stands. */
const WHERE_HEAD = /^(theat\w*|venues?|stadi(um|on)s?|arenas?|(concert)? ?halls?|(concert)?za(al|len)|podi(um|a)|cinemas?|biosco(op|pen)|where|waar)$/i;
const CITY_HEAD = /^(city|cities|town|stad|steden)$/i;
const WITH_HEAD = /^(with|(with )?who(m)?( with)?|together with|met|(met )?wie|companions?|company|gezelschap|friends|vrienden|people)\??$/i;
/** "Alone" is nobody. */
const NOBODY = /^(alone|solo|by myself|myself|just me|me|nobody|no ?one|none|alleen|niemand|ikzelf|-|\/|n\/?a)$/i;
/** "Mama, Caro & Jen" */
export const peopleIn = (text: string): string[] => [...new Set(text.split(/\s*(?:[,;&+]|\band\b|\ben\b)\s*/i).map((p) => p.trim().slice(0, 80)).filter((p) => p && !NOBODY.test(p)))].slice(0, 20);
const clean = (s: string) => s.replace(/\s+/g, " ").trim();
const spot = (lat: unknown, lng: unknown) => {
  const a = Number(String(lat).replace(",", ".")), o = Number(String(lng).replace(",", "."));
  // Google writes 0, 0 for a place it has no spot for.
  return Number.isFinite(a) && Number.isFinite(o) && Math.abs(a) <= 90 && Math.abs(o) <= 180 && (a !== 0 || o !== 0) ? { lat: a, lng: o } : null;
};

/** Text with commas, semicolons or tabs in between, with quotes around cells that need them. */
export function parseTable(text: string): string[][] {
  const t = text.replace(/^\uFEFF/, "");
  const first = t.slice(0, t.search(/\r?\n|$/)).replace(/"[^"]*"/g, "");
  const sep = /^letterboxd list/i.test(first) ? "," : ["\t", ";", ","].map((c) => [c, first.split(c).length] as const).sort((a, b) => b[1] - a[1])[0][0];
  const rows: string[][] = [];
  let row: string[] = [], cell = "", quoted = false;
  const end = () => { row.push(cell); cell = ""; };
  for (let i = 0; i < t.length; i++) {
    const c = t[i];
    if (quoted) { if (c !== '"') cell += c; else if (t[i + 1] === '"') { cell += c; i++; } else quoted = false; }
    else if (c === '"' && !cell) quoted = true;
    else if (c === sep) end();
    else if (c === "\n" || c === "\r") { if (c === "\r" && t[i + 1] === "\n") i++; end(); rows.push(row); row = []; }
    else cell += c;
  }
  if (cell || row.length) { end(); rows.push(row); }
  return rows.map((r) => r.map(clean)).filter((r) => r.some(Boolean));
}

const MONTHS = [/^jan/, /^f[eé]v?b?/, /^(mar|mrt|maa|mär)/, /^a[pv]r/, /^(may|mei|mai)/, /^(jun|juin)/, /^(jul|juil)/, /^(aug|ao[uû])/, /^sep/, /^o[ck]t/, /^nov/, /^d[eé][cz]/];
const monthOf = (word: string) => MONTHS.findIndex((m) => m.test(word.toLowerCase())) + 1;
/** "26" is this century, "98" the one before. */
const yearOf = (y: string) => (y.length > 2 ? Number(y) : Number(y) + (Number(y) <= (new Date().getFullYear() % 100) + 1 ? 2000 : 1900));
const NUMBERS = /^(\d{1,2})([/.-])(\d{1,2})\2(\d{4}|\d{2})(?=$|[ T,])/;
function dayOf(year: number, month?: number, day?: number): Day | null {
  if (year < 1900 || year > 2100 || (month !== undefined && (month < 1 || month > 12))) return null;
  if (day !== undefined && (day < 1 || day > new Date(year, month!, 0).getDate())) return null;
  return { year, ...(month && { month }), ...(month && day && { day }) };
}
/** Reads a date the way people write them, with or without its day and month. The time beside it is left out. */
export function readDay(text: string, order: Columns["order"] = "dmy"): Day | null {
  const t = text.trim();
  let m = /^(\d{4})[-/.](\d{1,2})(?:[-/.](\d{1,2}))?(?=$|[ T,])/.exec(t);
  if (m) return dayOf(Number(m[1]), Number(m[2]), m[3] ? Number(m[3]) : undefined);
  if ((m = NUMBERS.exec(t))) { const [a, b] = order === "mdy" ? [m[3], m[1]] : [m[1], m[3]]; return dayOf(yearOf(m[4]), Number(b), Number(a)); }
  if ((m = /^(\d{1,2})[/.-](\d{4})$/.exec(t))) return dayOf(Number(m[2]), Number(m[1]));
  if (/^(19|20)\d\d$/.test(t)) return dayOf(Number(t));
  // "Tue 3 February 2026", "3rd Feb 26", "February 3, 2026", "Feb 2026".
  if ((m = /^(?:\p{L}+\.?,? )?(\d{1,2})(?:st|nd|rd|th|e)?\.?[ -]+(\p{L}{3,})\.?,?[ -]+'?(\d{4}|\d{2})(?=$|[ T,])/u.exec(t)) && monthOf(m[2])) return dayOf(yearOf(m[3]), monthOf(m[2]), Number(m[1]));
  if ((m = /^(?:\p{L}+\.?,? )?(\p{L}{3,})\.? (\d{1,2})(?:st|nd|rd|th)?,? (\d{4})(?=$|[ T,])/u.exec(t)) && monthOf(m[1])) return dayOf(Number(m[3]), monthOf(m[1]), Number(m[2]));
  if ((m = /^(\p{L}{3,})\.?[ -]+(\d{4})$/u.exec(t)) && monthOf(m[1])) return dayOf(Number(m[2]), monthOf(m[1]));
  return null;
}
const body = (cells: string[][], c: { heading: boolean }) => (c.heading ? cells.slice(1) : cells);
const column = (rows: string[][], i: number) => rows.slice(0, 1000).flatMap((r) => r[i] || []);
/** Whether 3/4/2026 is in April or in March: another line of the same column often says it. Null when none does. */
export function orderOf(cells: string[][], heading: boolean, at: number): Columns["order"] {
  const both = body(cells, { heading }).flatMap((r) => { const m = NUMBERS.exec((r[at] ?? "").trim()); return m ? [[Number(m[1]), Number(m[3])]] : []; });
  if (both.some(([a]) => a > 12)) return "dmy";
  if (both.some(([, b]) => b > 12)) return "mdy";
  return both.some(([a, b]) => a !== b) ? null : "dmy";
}
const isDates = (values: string[], year: boolean) => values.length > 0 && values.filter((v) => (readDay(v) ?? readDay(v, "mdy")) && (year || !/^\d{4}$/.test(v))).length >= values.length * 0.8;

/** What a score says and out of how much: "8/10", "★★★★", "4,5". */
export function scoreOf(text: string): { n: number; of: number | null } | null {
  const t = text.trim(), drawn = /^([★⭐*]+)(½?)[☆✩]*$/u.exec(t.replace(/\uFE0F/g, ""));
  if (drawn) return { n: [...drawn[1]].length + (drawn[2] ? 0.5 : 0), of: 5 };
  const m = /^(\d+(?:[.,]\d+)?)(?:\s*(?:\/|out of|van|van de|uit)\s*(5|10|100)|\s*(%))?(?:\s*(?:stars?|sterren|points?|punten|pts))?$/i.exec(t);
  return m ? { n: Number(m[1].replace(",", ".")), of: m[3] ? 100 : m[2] ? Number(m[2]) : null } : null;
}
/** What the scores in a column can be out of, the likeliest first. Nothing: they are no scores. */
export function scalesOf(cells: string[][], heading: boolean, at: number): number[] {
  const values = column(body(cells, { heading }), at), scores = values.map(scoreOf);
  if (!values.length || scores.filter(Boolean).length < values.length * 0.8) return [];
  const said = scores.find((s) => s?.of)?.of ?? Number(/\b(5|10|100)\b/.exec(heading ? cells[0][at] ?? "" : "")?.[1] ?? 0);
  if (said) return [said];
  const top = Math.max(...scores.map((s) => s?.n ?? 0));
  return top > 0 ? [5, 10, 100].filter((x) => top <= x) : [];
}

/** The answers in a column that can say a line is done: a few that come back ("tried", "x"), never names or numbers. */
export function answersOf(cells: string[][], heading: boolean, at: number): string[] {
  const values = column(body(cells, { heading }), at), all = [...new Set(values)];
  const marks = all.length > 0 && all.every((v) => YES.test(v) || /^(0|no?|nee|false|onwaar)$/i.test(v));
  return marks || (all.length > 0 && all.length <= 6 && values.length > all.length && all.every((v) => v.length <= 30 && /\p{L}/u.test(v) && !readDay(v))) ? all : [];
}

/** A column without a heading that holds who came along: short names, and the same ones come back. */
function isPeople(values: string[]): boolean {
  const all = values.flatMap(peopleIn), times = new Map<string, number>();
  for (const p of all) times.set(p, (times.get(p) ?? 0) + 1);
  return values.length >= 4 && all.length > 0 && all.every((p) => /^\p{Lu}[\p{L}'’.-]*( \p{L}[\p{L}'’.-]*)?$/u.test(p) && p.length <= 30)
    && all.filter((p) => times.get(p)! > 1).length >= all.length / 2 && values.some((v) => peopleIn(v).length > 1);
}

/** A first idea of which column is what, from the headings, or from what stands in them. */
export function guessColumns(cells: string[][]): Columns {
  const head = cells[0] ?? [], width = Math.max(0, ...cells.slice(0, 200).map((r) => r.length)), all = Array.from({ length: width }, (_, i) => i);
  const at = (k: Plain) => head.findIndex((h) => HEADS[k].test(h));
  const c: Columns = { name: at("name"), note: at("note"), lat: at("lat"), lng: at("lng"), address: at("address"), url: at("url"), heading: false, date: -1, order: "dmy", stars: -1, outOf: 5, done: null, where: -1, city: -1, with: -1 };
  const named = (re: RegExp, not?: RegExp) => (i: number) => re.test(head[i] ?? "") && !not?.test(head[i]);
  c.heading = [c.name, c.note, c.lat, c.lng, c.address, c.url].some((i) => i >= 0) || head.some((h) => THING_HEAD.test(h))
    // "Whisky, Tasted on, Score": words on top of a column of dates or scores.
    || all.some((i) => /\p{L}/u.test(head[i] ?? "") && !readDay(head[i]) && ((isDates(column(cells.slice(1), i), true) && named(DATE_HEAD)(i)) || (scalesOf([[], ...cells.slice(1)], true, i).length > 0 && named(STARS_HEAD)(i))));
  const free = () => all.filter((i) => ![c.name, c.note, c.lat, c.lng, c.address, c.url, c.date, c.stars, c.where, c.city, c.with].includes(i)), rows = body(cells, c);
  if (c.heading) {
    c.where = free().find(named(WHERE_HEAD)) ?? -1; c.city = free().find(named(CITY_HEAD)) ?? -1;
    c.with = free().find(named(WITH_HEAD)) ?? free().find((i) => !head[i] && isPeople(column(rows, i))) ?? -1;
  }
  // A year by itself is often that of the book or the car, so its heading has to say more than "Year".
  const dates = free().filter((i) => !(c.heading && named(OTHER_DATE)(i)) && isDates(column(rows, i), c.heading && named(DATE_HEAD)(i)));
  c.date = dates.find(named(DATE_HEAD)) ?? dates[0] ?? -1;
  if (c.date >= 0) c.order = orderOf(cells, c.heading, c.date);
  const stars = c.heading ? free().filter((i) => named(STARS_HEAD, OTHER_STARS)(i) && scalesOf(cells, true, i).length > 0) : free().filter((i) => column(rows, i).every((v) => scoreOf(v)?.of));
  c.stars = stars.find(named(/\b(my|mijn|own)\b/i)) ?? stars.find((i) => column(rows, i).length > 0) ?? -1;
  if (c.stars >= 0) c.outOf = scalesOf(cells, c.heading, c.stars)[0];
  if (c.heading) for (const i of free().filter(named(DONE_HEAD))) {
    const is = answersOf(cells, true, i).find((v) => YES.test(v));
    if (is !== undefined) { c.done = { at: i, is }; break; }
  }
  if (c.name < 0) {
    // The column with the most different words in it; a column of numbers or links is no name.
    const score = (i: number) => new Set(rows.slice(0, 200).map((r) => r[i] ?? "").filter((v) => /\p{L}/u.test(v) && !/^https?:/.test(v))).size;
    const pick = (from: number[]) => from.filter((i) => typeof c.done !== "object" || c.done?.at !== i).reduce((best, i) => (score(i) > (best < 0 ? 0 : score(best)) ? i : best), -1);
    c.name = pick(free());
    // "Theatre, City, Date" is a list of theatres, "Show, Theatre" one of shows.
    if (c.where >= 0 && (c.name < 0 || score(c.name) < score(c.where) * 0.8)) { c.name = c.where; c.where = -1; }
    if (c.name < 0 && c.city >= 0) { c.name = c.city; c.city = -1; }
  }
  return c;
}
/** Some Google Maps links carry the spot; most only carry a number that nobody else can read. */
export function spotInLink(url: string) {
  const m = /!3d(-?\d+\.\d+)!4d(-?\d+\.\d+)/.exec(url) ?? /@(-?\d+\.\d+),(-?\d+\.\d+)/.exec(url) ?? /\/search\/(-?\d+\.\d+),\+?(-?\d+\.\d+)/.exec(url);
  return m ? spot(m[1], m[2]) : null;
}
/** `today`: a date after it is a plan, so that line is not done by its date. */
export function rowsOf(cells: string[][], c: Columns, today = new Date()): FileRow[] {
  const get = (r: string[], i: number) => (i >= 0 ? r[i] ?? "" : ""), now = [today.getFullYear(), today.getMonth() + 1, today.getDate()];
  const later = (d: Day) => d.year > now[0] || (d.year === now[0] && ((d.month ?? 1) > now[1] || (d.month === now[1] && (d.day ?? 1) > now[2])));
  return body(cells, c).flatMap((r): FileRow[] => {
    const name = get(r, c.name).slice(0, 200), note = get(r, c.note).slice(0, c.longNotes ? 2000 : 200), address = get(r, c.address).slice(0, 200), venue = get(r, c.where).slice(0, 120), city = c.where >= 0 ? get(r, c.city).split(",")[0].trim().slice(0, 80) : "", people = peopleIn(get(r, c.with));
    if (!name) return [];
    const at = (get(r, c.lat) && get(r, c.lng) ? spot(get(r, c.lat), get(r, c.lng)) : null) ?? spotInLink(get(r, c.url));
    const read = readDay(get(r, c.date), c.order), day = read && !later(read) ? read : null, score = scoreOf(get(r, c.stars));
    // 0 is how most files say that there is no score.
    const rating = score && score.n > 0 && score.n <= (score.of ?? c.outOf) ? toHalf((score.n / (score.of ?? c.outOf)) * 10) : 0;
    const done = c.done === "none" ? false : c.done === "all" || (c.done ? (c.done.is ? get(r, c.done.at).toLowerCase() === c.done.is.toLowerCase() : !!get(r, c.done.at)) : !!day || rating > 0);
    return [{ name, ...(note && { note }), ...(at ? { place: { ...at, ...(address && { address }) } } : address && { address }), ...(done && { done: day ?? true, ...(rating && { rating }), ...(venue && { venue: { name: venue, ...(city && { city }) } }), ...(people.length && { with: people }) }) }];
  });
}
/** Lines with the same name are one thing, done several times. */
export function togetherByName(rows: FileRow[]): (Omit<FileRow, "done" | "rating" | "venue" | "with"> & { done: { day: Day | null; rating: number | null; venue: FileRow["venue"] | null; with: string[] }[] })[] {
  const out = new Map<string, ReturnType<typeof togetherByName>[number]>();
  for (const { done, rating, venue, with: people, ...r } of rows) {
    const had = out.get(r.name) ?? { ...r, done: [] };
    if (done) had.done.push({ day: done === true ? null : done, rating: rating ?? null, venue: venue ?? null, with: people ?? [] });
    out.set(r.name, { ...r, ...had });
  }
  return [...out.values()];
}

/** Everything in a table of another app, with what they wrote each time in one note. */
export function appThings(t: FileTable) {
  const rows = rowsOf(t.cells, columnsOf(t)), notes = new Map<string, Set<string>>();
  for (const r of rows) if (r.note) notes.set(r.name, (notes.get(r.name) ?? new Set()).add(r.note));
  return togetherByName(rows).map((x) => { const all = notes.get(x.name); return all ? { ...x, note: [...all].join("\n\n").slice(0, 2000) } : x; });
}

type Feature = { geometry?: { coordinates?: unknown } | null; properties?: Record<string, unknown> | null };
/** GeoJSON, which is how Google hands over starred and labelled places. */
export function rowsOfGeo(json: unknown): FileRow[] {
  const all = (json as { features?: Feature[] } | null)?.features;
  if (!Array.isArray(all)) return [];
  const text = (v: unknown) => (typeof v === "string" ? clean(v).slice(0, 200) : "");
  return all.flatMap((f): FileRow[] => {
    const p = f.properties ?? {}, loc = (p.location ?? p.Location ?? {}) as Record<string, unknown>;
    const name = text(p.name) || text(p.Title) || text(p.title) || text(loc.name) || text(loc["Business Name"]);
    if (!name) return [];
    const at = Array.isArray(f.geometry?.coordinates) ? spot(f.geometry.coordinates[1], f.geometry.coordinates[0]) : null;
    const address = text(p.address) || text(loc.address) || text(loc.Address), country = text(loc.country_code), note = text(p.Comment) || text(p.description);
    return [{ name, ...(note && { note }), ...(at && { place: { ...at, ...(address && { address }), ...(/^[A-Z]{2}$/.test(country) && { country }) } }) }];
  });
}
/** KML, from Google My Maps. */
function rowsOfKml(text: string): FileRow[] {
  const doc = new DOMParser().parseFromString(text, "text/xml");
  const plain = (html: string) => clean(new DOMParser().parseFromString(html.replace(/<(br|\/p|\/div)\b/gi, " $&"), "text/html").body.textContent ?? "").slice(0, 200);
  return [...doc.getElementsByTagName("Placemark")].flatMap((m): FileRow[] => {
    const one = (tag: string) => m.getElementsByTagName(tag)[0]?.textContent ?? "";
    const name = clean(one("name")).slice(0, 200), note = plain(one("description"));
    const point = m.getElementsByTagName("Point")[0]?.getElementsByTagName("coordinates")[0]?.textContent?.trim().split(",");
    const at = point ? spot(point[1], point[0]) : null;
    return name ? [{ name, ...(note && { note }), ...(at && { place: at }) }] : [];
  });
}
/** Excel counts days from the end of 1899, on an old Mac from 1904. */
export const dayOfNumber = (n: number, old: boolean) => (Number.isFinite(n) && n >= 1 ? new Date(Date.UTC(1899, 11, 30) + (Math.floor(n) + (old ? 1462 : 0)) * 864e5).toISOString().slice(0, 10) : "");
/** The first sheet of an Excel file. A cell says where it belongs ("C4"), because empty ones are left out. */
function sheetOf(files: Record<string, string>): string[][] {
  const xml = (path: string) => new DOMParser().parseFromString(files[path] ?? "<x/>", "text/xml");
  const texts = (el: Element) => [...el.getElementsByTagName("t")].filter((t) => t.parentElement?.tagName !== "rPh").map((t) => t.textContent ?? "").join("");
  const shared = [...xml("xl/sharedStrings.xml").getElementsByTagName("si")].map(texts);
  // A date is a number of days with a way to show it, and only the styles say so.
  const styles = xml("xl/styles.xml"), old = /date1904="(1|true)"/.test(files["xl/workbook.xml"] ?? "");
  const shown = new Map([...styles.getElementsByTagName("numFmt")].map((f) => [Number(f.getAttribute("numFmtId")), (f.getAttribute("formatCode") ?? "").replace(/"[^"]*"|\[[^\]]*\]|\\./g, "")]));
  const dated = [...(styles.getElementsByTagName("cellXfs")[0]?.getElementsByTagName("xf") ?? [])].map((x) => { const n = Number(x.getAttribute("numFmtId")); return (n >= 14 && n <= 17) || n === 22 || (n >= 27 && n <= 36) || (n >= 50 && n <= 58) || /[yd]/i.test(shown.get(n) ?? ""); });
  const sheet = Object.keys(files).filter((f) => /^xl\/worksheets\/sheet\d+\.xml$/.test(f)).sort((a, b) => a.length - b.length || a.localeCompare(b))[0];
  if (!sheet) return [];
  return [...xml(sheet).getElementsByTagName("row")].map((r) => {
    const out: string[] = [];
    for (const c of r.getElementsByTagName("c")) {
      const col = [...(c.getAttribute("r") ?? "").replace(/\d/g, "")].reduce((n, l) => n * 26 + l.charCodeAt(0) - 64, 0) - 1, type = c.getAttribute("t");
      // Numbers and Google Sheets write the year 2013 as 2013.0.
      const v = (c.getElementsByTagName("v")[0]?.textContent ?? "").replace(!type || type === "n" ? /^(-?\d+)\.0+$/ : /(?!)/, "$1");
      out[col < 0 ? out.length : Math.min(col, 200)] = clean((!type || type === "n") && v && dated[Number(c.getAttribute("s") ?? -1)] ? dayOfNumber(Number(v), old) : type === "b" ? (v === "1" ? "yes" : "no") : type === "s" ? shared[Number(v)] ?? "" : type === "inlineStr" ? texts(c) : v);
    }
    return Array.from(out, (x) => x ?? "");
  }).filter((r) => r.some(Boolean));
}

export const columnsOf = (t: FileTable): Columns => t.is ?? guessColumns(t.cells);
const base = (path: string) => (path.split("/").pop() ?? path).replace(/\.[^.]+$/, "");
/** Reads Excel, CSV, GeoJSON, KML, or a zip with those in it (what Google sends). Throws a message for people. */
export async function readFile(file: File): Promise<FileRead> {
  if (file.size > MAX_FILE) throw new Error("This file is too large. Up to 15 MB works.");
  const out: FileRead = { rows: [], tables: [] }, read: { path: string; cells: string[][] }[] = [];
  const one = (path: string, text: string) => {
    if (/\.(geo)?json$/i.test(path)) { try { out.rows.push(...rowsOfGeo(JSON.parse(text))); } catch { /* Not a file with places. */ } }
    else if (/\.kml$/i.test(path)) out.rows.push(...rowsOfKml(text));
    else { const cells = parseTable(text); if (cells.length) read.push({ path, cells }); }
  };
  const bytes = new Uint8Array(await file.arrayBuffer());
  if (bytes[0] === 0x50 && bytes[1] === 0x4b) {
    const { unzipSync, strFromU8 } = await import("fflate");
    let room = 60_000_000;
    const wanted = /^xl\/(sharedStrings|styles|workbook|worksheets\/sheet\d+)\.xml$|\.(csv|json|geojson|kml)$/i;
    let files: Record<string, string>;
    try {
      files = Object.fromEntries(Object.entries(unzipSync(bytes, { filter: (f) => wanted.test(f.name) && (room -= f.originalSize) > 0 })).map(([k, v]) => [k, strFromU8(v)]));
    } catch { throw new Error("This file does not open. Try saving it as CSV."); }
    if (Object.keys(files).some((f) => f.startsWith("xl/"))) { const cells = sheetOf(files); if (cells.length) read.push({ path: file.name, cells }); }
    else for (const [path, text] of Object.entries(files)) one(path, text);
  } else if (/\.xls$/i.test(file.name)) throw new Error("This is an old Excel file. Save it as .xlsx or CSV first.");
  else if (!/\.(csv|tsv|txt|(geo)?json|kml)$/i.test(file.name)) throw new Error("We can't read this kind of file. Excel, CSV, KML and what Google sends work.");
  else one(file.name, new TextDecoder().decode(bytes));
  // A header without anything below it is no list.
  out.tables = (historyOf(read) ?? read.map(({ path, cells }) => ({ name: base(path), cells }))).filter((t) => rowsOf(t.cells, columnsOf(t)).length > 0);
  if (!out.rows.length && !out.tables.length) throw new Error("We found no names in this file.");
  return out;
}
