// Names of artists, films, books, series and video games to find while somebody types. They are no things of ours and not in
// the database: they stand in alphabetical order in small files, that scripts/names makes. A search opens one or a few.

export const NAME_KINDS = ["film", "book", "series", "video_game", "artist"] as const;
/** kind: its place in NAME_KINDS, from 1. by: who made it, for an artist what they are. mark: proof that it comes from our file (my_take_name()). also: this row stands where its original title belongs ("Il conformista"); what it is called stays `name`. */
export type NameRow = [qid: number, name: string, by: string | null, year: number | null, kind: number, pages: number, mark: string, also?: string];
/** What a row is found by. */
export const foundBy = (r: NameRow): string => r[7] ?? r[1];
export const SETS = ["artists", "titles"] as const;
export type NameSet = (typeof SETS)[number];
/** The file that says what there is. The others stand under the name of their release and never change. starts: with what each file begins. */
export type NameIndex = { release: string; starts: string[]; names: Record<string, number> };
export const NAME_INDEX = "index.json";
export const namePath = (release: string, n: number) => `${release}/${n}.json.gz`;
export const setOf = (kind: string): NameSet | null => (kind === "artist" ? "artists" : (NAME_KINDS as readonly string[]).includes(kind) ? "titles" : null);

// Letters that are no plain letter with an accent on it.
const LETTERS: Record<string, string> = { ø: "o", đ: "d", ð: "d", ł: "l", ß: "ss", æ: "ae", œ: "oe", þ: "th", ı: "i", ħ: "h", ŧ: "t", "‘": "'", "’": "'", "ʻ": "'", "ʼ": "'", "´": "'", "`": "'", "…": "...", "\u00a0": " ", "“": '"', "”": '"', "–": "-", "—": "-", "‐": "-" };
/** What a search compares: without accents, capitals and the article in front. A band can be called "A" something, a title is found without it. */
export const plainName = (s: string, set: NameSet) => s.trim().toLowerCase().normalize("NFD").replace(/\p{M}/gu, "").replace(/[øđðłßæœþıħŧ‘’ʻʼ´`…\u00a0“”–—‐]/g, (c) => LETTERS[c])
  .replace(set === "artists" ? /^the +/ : /^(the|a|an) +/, "");

/** The files that can hold a name that begins with this. A file begins where the one before ends, so equal names may stand in both. */
export function filesFor(index: NameIndex, start: string): number[] {
  const out: number[] = [];
  for (let n = 0; n < index.starts.length; n++) {
    const next = index.starts[n + 1];
    if ((next === undefined || next >= start) && (index.starts[n] <= start || index.starts[n].startsWith(start))) out.push(n);
  }
  return out;
}

/** A row with what it is found by, made once per file. */
export type FoundRow = { row: NameRow; plain: string };
/** Those that begin with what somebody typed: the same name first, then the best known. More than are shown, because what we have as a thing drops out later. */
export function searchNames(rows: Iterable<FoundRow>, start: string, kind: string | null, limit = 100): NameRow[] {
  const only = kind ? NAME_KINDS.indexOf(kind as (typeof NAME_KINDS)[number]) + 1 : 0;
  const hits: FoundRow[] = [];
  for (const r of rows) if (r.plain.startsWith(start) && (!only || r.row[4] === only)) hits.push(r);
  const shown = new Set<number>();
  return hits.sort((a, b) => Number(b.plain === start) - Number(a.plain === start) || b.row[5] - a.row[5] || (a.row[1] < b.row[1] ? -1 : a.row[1] > b.row[1] ? 1 : a.row[0] - b.row[0]))
    .map((h) => h.row)
    // Its original title can begin with the same words.
    .filter((r) => !shown.has(r[0]) && shown.add(r[0])).slice(0, limit);
}
