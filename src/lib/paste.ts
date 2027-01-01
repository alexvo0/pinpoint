// A list that somebody pasted, out of Notes, a chat or a sheet: what stands beside each name (a score, a year, a date, a tick)
// gets a column of its own, and from there it is brought in like a spreadsheet (lib/bring-in.ts).
import { guessColumns, parseTable, readDay, rowsOf, scoreOf, type FileTable } from "./bring-in.ts";
import { splitNames } from "./own-lists.ts";

type Line = { name: string; score?: string; year?: string; day?: string; done?: boolean };
type Part = "score" | "year" | "day";
const NUMBER = String.raw`\d{1,3}(?:[.,]\d{1,2})?`, END = String.raw`\s*[)\]]?\s*$`;
/** How people write a score behind a name, the clearest first. share: how many of the lines need it before it is one; most: the highest it can be. */
const SCORES: { at: RegExp; share: number; most: number }[] = [
  { at: new RegExp(String.raw`[\s\-–—:|,([]+(${NUMBER}\s*(?:/|out of)\s*(?:5|10|100)|[★⭐*]+½?[☆✩]*|${NUMBER}\s*(?:%|stars?|sterren))${END}`, "iu"), share: 0.3, most: 100 },
  { at: new RegExp(String.raw`\s*[([]\s*(${NUMBER})\s*[)\]]\s*$`), share: 0.5, most: 100 },
  { at: new RegExp(String.raw`(?:\s*[–—|=:,]\s*|\s+-\s*)(${NUMBER})\s*$`), share: 0.5, most: 100 },
  { at: new RegExp(String.raw`\s+(${NUMBER})\s*$`), share: 0.8, most: 10 },
  // In front: "8.5 - Dune".
  { at: new RegExp(String.raw`^(${NUMBER}(?:\s*/\s*10)?)\s*[-–—:|]\s+`), share: 0.8, most: 10 },
];
const YEAR = /\s*[([]\s*((?:18|19|20)\d\d)\s*[)\]]\s*$/, DAY = /(?:\s*[([]|\s*[,–—|:]|\s+-)\s*([^([,–—|:]*\d[^([–—|:]*?)\s*[)\]]?\s*$/u;
const BOX = /^\s*(?:[-*•]\s*)?(?:\[\s*([xX✓✔]?)\s*\]|(☑|✅|✓|✔)|(☐|⬜|◻))\s*/u, BULLET = /^\s*(?:[-*•–]\s+)?/, COUNTED = /^\s*(\d{1,4})\s*[.):]\s+/;
const clean = (s: string) => s.replace(/[\u00a0\s]+/g, " ").trim();

/** Takes one thing off the lines that have it, when enough of them do and every name still stands by itself. */
function take(lines: Line[], part: Part, at: RegExp, share: number, ok: (v: string) => boolean): boolean {
  const hits = lines.map((l) => { const m = at.exec(l.name), rest = m && clean(l.name.slice(0, m.index) + l.name.slice(m.index + m[0].length)); return m && rest && /[\p{L}\p{N}]/u.test(rest) && ok(m[1]) ? { rest, v: clean(m[1]) } : null; });
  const n = hits.filter(Boolean).length;
  if (!n || n < lines.length * share || (lines.length > 2 && n < 2)) return false;
  // "Rocky 1, Rocky 2, Rocky 3": the numbers are the names.
  const before = new Set(lines.map((l) => l.name.toLowerCase())).size, after = new Set(lines.map((l, i) => (hits[i]?.rest ?? l.name).toLowerCase())).size;
  if (part !== "day" && after < before) return false;
  hits.forEach((h, i) => { if (h) { lines[i].name = h.rest; lines[i][part] = h.v; } });
  return true;
}

/** What was pasted as a table, with words on top of its columns. extra: there is more in it than names. Null: fewer than two names. */
export function pastedTable(text: string): { table: FileTable; names: number; extra: boolean } | null {
  let raw = text.split(/\r?\n/).filter((l) => clean(l));
  if (raw.length < 2) return null;
  // Out of a sheet: the columns are there already.
  if (raw.filter((l) => l.trim().includes("\t")).length >= raw.length / 2) {
    const cells = parseTable(text);
    return cells.length > 1 ? { table: { name: "", cells }, names: cells.length, extra: true } : null;
  }
  // What stands on top without a number, or with a colon behind it, is what the list is called.
  let called = "";
  const numbered = raw.slice(1).filter((l) => COUNTED.test(l)).length >= (raw.length - 1) * 0.8;
  if (raw.length > 2 && (/:\s*$/.test(raw[0]) || (numbered && !COUNTED.test(raw[0])))) { called = clean(raw[0]).replace(/:$/, "").slice(0, 120); raw = raw.slice(1); }
  const counts = raw.map((l) => Number(COUNTED.exec(l)?.[1] ?? NaN)), inOrder = counts.every((n, i) => n === i + 1);
  const lines = raw.map((l): Line => {
    const box = BOX.exec(l), rest = box ? l.slice(box[0].length) : l.replace(BULLET, "");
    return { name: clean(rest.replace(COUNTED, "").replace(/\*\*/g, "")), ...(box && { done: !!(box[1] || box[2]) }) };
  }).filter((l) => l.name);
  if (lines.length < 2) return null;
  const score = () => SCORES.some(({ at, share, most }) => {
    const all = lines.flatMap((l) => scoreOf(at.exec(l.name)?.[1] ?? "") ?? []);
    return all.every((s) => s.n <= (s.of ?? most)) && take(lines, "score", at, share, (v) => !!scoreOf(v));
  });
  const year = () => take(lines, "year", YEAR, 0, () => true), day = () => take(lines, "day", DAY, 0.3, (v) => !/^\d{4}$/.test(v) && !!(readDay(v) ?? readDay(v, "mdy")));
  // They can stand in any order: "Dune (2021) 8/10", "Hamilton (9), 3 May 2024".
  for (let found = { score: false, year: false, day: false }, more = true; more;) {
    more = false;
    if (!found.day && day()) found = { ...found, day: more = true };
    if (!found.year && year()) found = { ...found, year: more = true };
    if (!found.score && score()) found = { ...found, score: more = true };
  }
  const has = (k: keyof Line) => lines.some((l) => l[k] !== undefined), stars = lines.map((l) => scoreOf(l.score ?? "")?.n ?? 0);
  // Counted lines are a ranking only when the scores, if there are any, go down with them.
  const ranked = inOrder && lines.length === raw.length && lines.length <= 25 && stars.every((n, i) => !i || n <= stars[i - 1]);
  const columns: [string, (l: Line, i: number) => string][] = [
    ...(ranked ? [["#", (_, i) => String(i + 1)] as [string, (l: Line, i: number) => string]] : []), ["Name", (l) => l.name],
    ...(has("score") ? [["Rating", (l: Line) => l.score ?? ""] as [string, (l: Line) => string]] : []), ...(has("year") ? [["Year", (l: Line) => l.year ?? ""] as [string, (l: Line) => string]] : []),
    ...(has("day") ? [["Date", (l: Line) => l.day ?? ""] as [string, (l: Line) => string]] : []), ...(has("done") ? [["Done", (l: Line) => (l.done ? "yes" : "no")] as [string, (l: Line) => string]] : []),
  ];
  return { table: { name: called, cells: [columns.map(([h]) => h), ...lines.map((l, i) => columns.map(([, v]) => v(l, i)))] }, names: lines.length, extra: columns.length > (ranked ? 2 : 1) };
}
/** Only the names, without what stands beside them. */
export function pastedNames(text: string, max = 2000): string[] {
  const t = pastedTable(text)?.table;
  return t ? [...new Set(rowsOf(t.cells, guessColumns(t.cells)).map((r) => r.name))].slice(0, max) : splitNames(text, max);
}
