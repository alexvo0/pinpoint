// Where a file goes (Alex, 29 Dec 2026): into one of our lists when we recognise what it is of, else to a list of their own.
// Only works things out; what is asked and shown stands in components/make/goes-to.tsx.
import { ANYWHERE, autoPick, candidates, LITTLE, sameWords, sortOf, TOGETHER, type Fit, type Found, type NameMatch } from "./own-lists.ts";
import { close, plain } from "./list-words.ts";
import { foundBy, NAME_KINDS, type NameRow } from "./name-files.ts";
import { counted, fullTitles } from "./short-names.ts";

/** A list of ours, as `my_import_lists()` gives it. n: how many of the names stand on it. all: a catalogue. takes: it takes names we don't know. */
export type OurList = { id: string; name: string; slug: string; icon?: string; hue?: string; type: string; under?: string; all?: boolean; city?: boolean; takes?: boolean; ways?: string[]; n: number; size: number; followed?: boolean; way?: string };

const alone = new Map<string, string[]>();
/** The kinds that go together with this one: always the same array, so it can be counted by. */
export const groupOf = (type: string) => { const g = TOGETHER.find((t) => t.includes(type)) ?? alone.get(type) ?? [type]; if (g.length === 1) alone.set(type, g); return g; };
/** Numbered or a pick of the best: that is somebody's own list. */
const PICKED = /\b(top|best|beste|favou?rites?|favoriete?n?|ranking|ranked|\d+ (best|greatest))\b/i;
/** "Best musicals" and "Trips" are never offered to go into one of ours by themselves. */
export const isPick = (name: string): boolean => PICKED.test(name) || ANYWHERE.test(name.toLowerCase());
const RANK = /^(rank(ing)?|position|pos|positie|plek|plaats nr)\.?$/i, NUMBER = /^(#|nr|no|number|nummer)\.?$/i;
/** Headings that only one kind of file has: Letterboxd, Goodreads. */
const SAID_BY: [RegExp, string][] = [[/^(letterboxd uri|director|regisseur|directors)$/i, "film"], [/^(isbn(13)?|author|auteur|schrijver|authors)$/i, "book"]];

/** A column that numbers the lines. "#" is also how a long file counts its lines, so only a short one is a ranking. */
export function isRanked(cells: string[][], heading: boolean): boolean {
  if (!heading) return false;
  const rows = cells.slice(1);
  return cells[0].some((h, i) => (RANK.test(h) || (NUMBER.test(h) && rows.length <= 25)) && rows.length > 0 && rows.every((r) => /^\d+$/.test(r[i] ?? "")));
}

export type FileSays = { /** What it is called: the name of the list somebody is making, then that of the file. */ names: string[]; /** Its headings, that of the names first. */ heads: string[]; ranked: boolean; /** What it is of, when that is known beforehand. */ kind?: string };
/** The kinds a file is of, or null when it is a list of its own: mixed, a pick, or nothing we know. */
export function recognise({ names, heads, ranked, kind }: FileSays, rows: NameMatch[], ours: [string, string[]][] = []): string[] | null {
  if (kind) return groupOf(kind);
  if (ranked || names.some((n) => PICKED.test(n) || ANYWHERE.test(n.toLowerCase()))) return null;
  const hits = new Map<string[], number>();
  let known = 0;
  for (const r of rows) {
    const of = new Set([...(r.exact ?? []).filter((x) => !x.mine), ...(r.like ?? []).filter((x) => sameWords(r.name, x.name))].filter((x) => x.type !== "other" && x.type !== "event").map((x) => groupOf(x.type)));
    for (const g of of) hits.set(g, (hits.get(g) ?? 0) + 1);
    if (of.size) known++;
  }
  const n = (g: string[]) => hits.get(g) ?? 0, all = [...hits.keys()].sort((a, b) => n(b) - n(a));
  // The name says it, the heading above the names, or a heading that only such a file has.
  const by = heads.flatMap((h) => SAID_BY.filter(([w]) => w.test(h)).map(([, k]) => k))[0];
  const said = [...names, heads[0] ?? ""].map((w) => (w ? sortOf(w, null, ours) : null)).find((s) => s && s !== "places") ?? (by ? [by] : null);
  if (said && said !== "places") {
    // "Theatre" can be a show or a building: the names decide. Museums and restaurants together are a list of its own.
    const groups = [...new Set(said.map(groupOf))].sort((a, b) => n(b) - n(a)), [lead, next] = groups;
    if (next && n(next) * 5 >= n(lead) && n(next) > 0) return null;
    // Nearly all of it is something else than it is called.
    return all[0] && all[0] !== lead && n(all[0]) * 2 > rows.length && n(all[0]) > n(lead) ? null : lead;
  }
  return rows.length >= 3 && known * 2 >= rows.length && n(all[0]) >= known * 0.8 ? all[0] : null;
}

/** We have few films and books as things, and know 200,000 by name. So when nothing says what a list is of, the names tell: nearly all of one kind. */
export function kindOfNames(names: string[], files: Record<string, NameRow[]>): string[] | null {
  const kinds = new Map<number, number>();
  let known = 0;
  for (const n of names) { const [top] = (files[n] ?? []).toSorted((a, b) => b[5] - a[5]); if (top) { known++; kinds.set(top[4], (kinds.get(top[4]) ?? 0) + 1); } }
  const [lead] = [...kinds].sort((a, b) => b[1] - a[1]);
  return names.length >= 5 && known >= names.length * 0.7 && lead[1] >= known * 0.85 ? groupOf(NAME_KINDS[lead[0] - 1]) : null;
}

/** Which of our lists of those kinds, and others that some of them stand on (plays in a file of musicals). Null: none fits. */
export function goesTo(lists: OurList[], types: string[], names: number, /** The list they are on now. */ here?: string): { list: OurList; also: OurList[] } | null {
  const now = here && lists.find((l) => l.id === here);
  if (now) return { list: now, also: [] };
  const fit = lists.filter((l) => !l.city && types.includes(l.type)).sort((a, b) => b.n - a.n || Number(b.all ?? false) - Number(a.all ?? false) || types.indexOf(a.type) - types.indexOf(b.type));
  const open = fit.filter((l) => l.takes), [best] = open;
  // Venues have a catalogue per sort, and only the names say which.
  if (best && (types[0] !== "stadium" || best.n * 2 >= names)) return { list: best, also: open.filter((l) => l !== best && l.n > 0) };
  // One that takes nothing new only when nearly all of it is there.
  const full = [...fit.filter((l) => l.all), ...fit.filter((l) => !l.all)].find((l) => l.n > 0 && l.n >= names * 0.8);
  return full ? { list: full, also: [] } : null;
}

/** Something a name can be: a thing of ours, or a row of our name files. */
export type Option = Found & { line?: string; row?: NameRow };
/** out: it isn't on a list that takes nothing new. */
export type Choice = Option | "new" | "out";
/** "Are these the same?" on: we think so. */
export type Near = { name: string; options: Option[]; on: boolean };

const words = (s: string) => plain(s).split(" ").filter((w) => !LITTLE.has(w) && w !== "of" && w !== "van");
/** "Les Mis" is the beginning of each word of "Les Misérables". */
const begins = (typed: string, name: string) => { const all = words(name), own = words(typed); return own.length > 0 && own.join("").length >= 3 && own.every((w) => all.some((x) => x.startsWith(w))); };
/** How much of the name was typed: "Phantom" is half of "The Phantom of the Opera", "Rocky" a third of "The Rocky Horror Show". */
const share = (typed: string, name: string) => words(typed).length / Math.max(1, words(name).length);

export const rowOption = (r: NameRow): Option => ({ id: `q${r[0]}`, name: r[1], type: NAME_KINDS[r[4] - 1], country: null, line: [r[2], r[3]].filter(Boolean).join(", ") || undefined, row: r });
/** Of names that are the same: the one of that year, else one that is far better known than the next. `typed`: "The Silence" is not "Silence", so with the article right it counts twice. */
export function bestRow(rows: NameRow[], year?: number, typed?: string): NameRow | null {
  const same = year ? rows.filter((r) => r[3] && Math.abs(r[3] - year) <= 1) : [], weight = (r: NameRow) => r[5] * (typed && plain(foundBy(r)) === plain(typed) ? 2 : 1);
  const [a, b] = (same.length ? same : rows).toSorted((x, y) => weight(y) - weight(x));
  return a && (!b || weight(a) >= weight(b) * 2) ? a : null;
}
const bare = (s: string) => plain(s).split(" ").filter((w, i) => i > 0 || !LITTLE.has(w));
/** "31" and "31st", "hand" and "handed". */
const alike = (a: string, b: string) => a === b || (/\d/.test(a + b) ? /^(st|nd|rd|th)$/.test(a.length > b.length ? a.replace(b, "") : b.replace(a, "")) : close(a, b) || (Math.min(a.length, b.length) >= 4 && Math.abs(a.length - b.length) <= 3 && (a.startsWith(b) || b.startsWith(a))));
/** A title that is written a little differently. same: only the spaces, dots or one letter; like: asked. */
export function comesClose(typed: string, name: string): "same" | "like" | null {
  const a = bare(typed), b = bare(name);
  if (!a.length || a.join("").length < 4) return null;
  if (a.join("") === b.join("") || sameWords(typed, name)) return "same";
  // "Godfather 2" is "The Godfather Part II", "Toy Story 1" the one without a number.
  const x = counted(a), one = x.length > 1 && x.at(-1) === "1" ? x.slice(0, -1).join(" ") : null, cuts = [...name.matchAll(/[:\u2013\u2014]| - /g)].slice(1).map((m) => name.slice(0, m.index));
  if (/^\d+$/.test(x.at(-1)!) && x.length > 1 && [name, ...cuts].some((n) => [x.join(" "), one].includes(counted(bare(n)).join(" ")))) return "same";
  // "Anchorman 2" is "Anchorman 2: The Legend Continues".
  if (/[:\u2013\u2014]| - /.test(name) && bare(name.split(/[:\u2013\u2014]| - /)[0]).join(" ") === a.join(" ")) return "like";
  if (a.length !== b.length || a.length < 2) return null;
  const left = [...b];
  return a.every((w) => { const i = left.findIndex((x) => alike(w, x)); return i >= 0 && left.splice(i, 1); }) ? "like" : null;
}

const surname = (who: string) => plain(who.split(/[,;&]| and /)[0]).replace(/ (jr|sr|ii|iii|iv)$/, "").split(" ").pop() ?? "";
/** "J.R.R. Tolkien" and "John Ronald Reuel Tolkien" made the same. */
export const sameMaker = (a: string, b: string): boolean => { const x = surname(a), y = surname(b); return !!x && !!y && (plain(b).split(" ").includes(x) || plain(a).split(" ").includes(y)); };
/** What the file of another app says of a name: from which year it is and who made it. */
export type Told = { year?: number; by?: string };
/** Of rows with one name: the one that fits what the file says. "ask": there are some, and none of them fits. */
export function toldRow(rows: NameRow[], { year, by }: Told): NameRow | "ask" | null {
  if (!rows.length) return null;
  const near = (r: NameRow) => !!year && !!r[3] && Math.abs(r[3] - year) <= 1, best = (all: NameRow[]) => all.toSorted((x, y) => Number(near(y)) - Number(near(x)) || y[5] - x[5])[0];
  const made = by ? rows.filter((r) => r[2] && sameMaker(by, r[2])) : [];
  if (made.length) return best(made);
  // The year of a book is often that of the edition, so it says less than who wrote it.
  const open = rows.filter((r) => near(r) && !(by && r[2]));
  return open.length ? best(open) : year || by ? "ask" : bestRow(rows);
}

/** Little known by exactly this name, in that many languages: then something better known may be meant. */
const LITTLE_KNOWN = 25;
export const littleKnown = (rows: NameRow[]) => rows.every((r) => r[5] < LITTLE_KNOWN);

/** What each name is, and which ones to ask about. `files`: what our name files have, by name. */
export function sortOut(rows: NameMatch[], fit: Fit, files: Map<string, NameRow[]> = new Map(), years: Map<string, number> = new Map(), /** What comes close there, of names that are not in it. */ beside: Map<string, NameRow[]> = new Map(), told: Map<string, Told> | null = null): { sure: Map<string, Option>; near: Near[]; fresh: string[] } {
  const sure = new Map<string, Option>(), near: Near[] = [], fresh: string[] = [];
  for (const r of rows) {
    const says = told?.get(r.name), out = says && toldRow(files.get(r.name) ?? [], says);
    if (out && out !== "ask") { sure.set(r.name, rowOption(out)); continue; }
    if (out) { near.push({ name: r.name, options: files.get(r.name)!.toSorted((x, y) => y[5] - x[5]).slice(0, 6).map(rowOption), on: false }); continue; }
    // Typed by themselves before, and ours by now: ours it is, and my_import() puts the two together. What only comes close is
    // asked, as it is of somebody who never typed it.
    const theirs = { ...r, exact: (r.exact ?? []).filter((x) => !x.mine) }, of = Array.isArray(fit.sort) ? fit.sort : [];
    const m = candidates(theirs, fit).length || (r.like ?? []).some((x) => !x.mine && of.includes(x.type) && begins(r.name, x.name)) ? theirs : r;
    const auto = autoPick(m, fit), all = [...(m.exact ?? []), ...(m.like ?? [])], hit = all.find((x) => x.id === auto);
    if (hit) { sure.set(m.name, hit); continue; }
    // "The ladybird" is a film of 1927, but "Lady Bird" is meant: of little known ones, those with only other spaces or signs count too.
    const named = files.get(m.name) ?? [], joined = bare(m.name).join("");
    // "LOTR 1": a short name that everybody writes.
    const full = fullTitles(m.name, of), short = littleKnown(named) ? bestRow((beside.get(m.name) ?? []).filter((x) => full.includes(x[1])), years.get(m.name)) : null;
    if (short) { sure.set(m.name, rowOption(short)); continue; }
    const known = named.length && littleKnown(named) ? [...new Map([...named, ...(beside.get(m.name) ?? []).filter((x) => bare(foundBy(x)).join("") === joined)].map((x) => [x[0], x])).values()] : named, row = bestRow(known, years.get(m.name), m.name);
    if (row) { sure.set(m.name, rowOption(row)); continue; }
    if (known.length) { near.push({ name: m.name, options: known.toSorted((x, y) => y[5] - x[5]).slice(0, 6).map(rowOption), on: true }); continue; }
    const almost = beside.get(m.name) ?? [], one = bestRow(almost.filter((x) => comesClose(m.name, foundBy(x)) === "same"), years.get(m.name));
    // "Terminator 2" is no little film of 1990: what is far better known is asked first.
    if (one && !almost.some((x) => x[5] > one[5] * 2)) { sure.set(m.name, rowOption(one)); continue; }
    if (almost.length) { near.push({ name: m.name, options: almost.map(rowOption), on: true }); continue; }
    const found = candidates(m, fit);
    const options = found.length ? found : (m.like ?? []).filter((x) => of.includes(x.type) && begins(m.name, x.name)), [first, second] = options;
    if (!first) { fresh.push(m.name); continue; }
    const exact = (m.exact ?? []).some((x) => x.id === first.id), much = share(m.name, first.name);
    near.push({ name: m.name, options, on: exact || (much >= 0.5 && (!second || share(m.name, second.name) < much)) });
  }
  return { sure, near, fresh };
}

const YEAR = /^(year|jaar|released?|release year|year released|publication year|original publication year|premiere)$/i;
/** The year of the work itself, for "Dune, 1984". */
export function yearsOf(cells: string[][], heading: boolean, name: number): Map<string, number> {
  const at = heading ? cells[0].findIndex((h) => YEAR.test(h)) : -1;
  return new Map(at < 0 ? [] : cells.slice(1).flatMap((r) => (/^\d{4}$/.test(r[at] ?? "") && r[name] ? [[r[name].slice(0, 200), Number(r[at])] as [string, number]] : [])));
}

const TOPIC = /^(all )?(the |my |mijn )?(.+?)( (that )?(i|i.ve|i have|we|we.ve|we have|ik)( heb)? (ever )?(seen|been to|visited|read|watched|driven|spotted|played|climbed|been|done|flown( with)?|saw|gezien|bezocht|gelezen)( heb)?| (seen|visited|read|watched|driven|played|log|list))?$/i;
/** What a name is about when it says nothing more than what somebody saw: "Musicals I've seen" is "musicals". Null: a list of its own. */
export function plainTopic(name: string): string | null {
  const t = name.trim().replace(/[’‘]/g, "'").replace(/\s+/g, " "), m = PICKED.test(t) ? null : TOPIC.exec(t);
  return m && t.length <= 60 ? m[3].toLowerCase() : null;
}

const FILLER = /\b(nights?|visits?|outings?|log|list|diary|history|tracker|lijst|dagboek)\b/g;
/**
 * Whether a list of somebody is the same as one of ours, by its name: "Musicals", "Theatre nights". Anything more in it is an idea of their own
 * ("Amsterdam on a rainy day", "Shows with Mum"), so that one is never offered to merge (Alex, 2 Jan 2027). `names`: what ours is called.
 */
export function sameTopic(name: string, type: string, names: string[]): boolean {
  const topic = plainTopic(name), word = topic && plain(topic).replace(FILLER, " ").replace(/\s+/g, " ").trim();
  if (!word) return false;
  if (names.some((n) => plain(n) === word)) return true;
  const sort = word.includes(" ") ? null : sortOf(word, null);
  return Array.isArray(sort) && sort.some((k) => groupOf(k).includes(type));
}

/** The same out of the file of another app (lib/history.ts), which says who made it as well. */
export function toldOf(cells: string[][], name = 0, year = 1, by = 2): Map<string, Told> {
  return new Map(cells.slice(1).map((r) => [r[name].slice(0, 200), { ...(/^\d{4}$/.test(r[year]) && { year: Number(r[year]) }), ...(r[by] && { by: r[by] }) }]));
}
/** Shorter ways to write a title that nobody knows in full: "Dune (1984)", "Atomic Habits: An Easy & Proven Way". A shorter one only counts with the right maker, or for a second title ("Birdman or (The ...)") with the right year. */
export function shorter(name: string, { year, by }: Told): { name: string; maker: boolean } | null {
  const m = /^(.+) \((\d{4})\)$/.exec(name);
  if (m && Number(m[2]) === year) return { name: m[1], maker: false };
  const cut = by ? /^(.{3,}?)(?:: | [-\u2013\u2014] |, or,? | \()/.exec(name) : null;
  if (cut) return { name: cut[1], maker: true };
  const second = !by && year ? /^(.{3,}?),? or (?=[(A-Z])/.exec(name) : null;
  return second ? { name: second[1], maker: false } : null;
}
