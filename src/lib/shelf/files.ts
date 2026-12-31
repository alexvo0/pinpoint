/**
 * Long catalogues in files: what a file looks like and how it is read (README in scripts/shelves). Used by the script that
 * makes them and by the app, so it needs nothing of either.
 */

/** A place that things are in, or a type of thing that can be followed as a part (kind "type"). */
export type ShelfPlace = [id: string, name: string, /** As the database compares it. */ key: string, kind: string, code: string | null];
/** Where a thing is. up: what it is inside of, the nearest first. also: other parts it is in, such as its type. */
export type Trail = { up: number[]; also: number[] };
/** Columns, because a value beside its like takes half the room. A key that differs from what `sayer()` makes of the name stands apart. */
export type ShelfPiece = {
  ids: number[]; names: string[]; trails: number[]; lats: number[]; lngs: number[];
  attributes: Record<string, unknown[]>;
  odd: { slug: Record<number, string>; sort: Record<number, string>; key: Record<number, string>; town: Record<number, string> };
};
export type ShelfHead = {
  v: 1; list: string; release: string; things: number;
  type: { id: number; key: string; /** The category it is found under in search. */ shown: string };
  /** A list that somebody looked at, so what a computer guessed (the kind of a museum) may show. */
  checked: boolean;
  /** Letters as the database writes them down to compare: é is e. */
  fold: Record<string, string>;
  places: ShelfPlace[]; trails: Trail[];
  /** Other names of places. `at` says which place; without it it is a town that is on no place here. */
  names: { at: number | null; city: boolean; key: string; also: string[] }[];
  /** Attributes that make parts. */
  facts: { key: string; many: boolean }[];
  pieces: number;
};
/** The first thing in each of the files that a thing is taken off the shelf with. Apart, because a tick needs nothing else. */
export type Backs = number[];
/** One thing as it goes back into the database, and what proves that we wrote it. */
export type BackRow = [row: string, mark: string];

export const headPath = (list: string, release: string) => `${list}/${release}/head.json.gz`;
export const piecePath = (list: string, release: string, n: number) => `${list}/${release}/${n}.json.gz`;
export const backsPath = (list: string, release: string) => `${list}/${release}/back/first.json.gz`;
export const backPath = (list: string, release: string, n: number) => `${list}/${release}/back/${n}.json.gz`;
/** Things in one file: below a megabyte, so that the cache all servers share keeps it. */
export const IN_PIECE = 10_000, IN_BACK = 1000;

/** Text as the database compares it: f_unaccent(). */
export function folder(fold: Record<string, string>) {
  return (text: string) => {
    const low = text.toLowerCase();
    // Most names have only plain letters.
    // eslint-disable-next-line no-control-regex
    if (/^[\x00-\x7f]*$/.test(low)) return low.replace(/['`]/g, "");
    let out = "";
    for (const c of low) out += c < "\x80" ? c : fold[c] ?? c;
    return out.replace(/['’`]/g, "");
  };
}
/** What a name is sorted by: without "The" or a sign in front. */
export const sortText = (name: string, plain: (t: string) => string) => plain(name.replace(/^[^\p{L}\p{N}]+|^(The|De|La|Le|Il|El) /iu, ""));
export const slugText = (name: string, plain: (t: string) => string) => plain(name.replace(/['`’]/g, "-")).replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
/** Letter by letter, as the database does it. */
export const before = (a: string, b: string) => (a === b ? 0 : a < b ? -1 : 1);

export type ShelfRow = {
  id: number; name: string; lat: number; lng: number; trail: Trail; attributes: Record<string, unknown>;
  slug: string; sort: string; key: string; town: string | null;
};
export type Shelf = {
  head: ShelfHead; plain: (t: string) => string; rows: ShelfRow[]; byId: Map<number, ShelfRow>;
  /** Which of `places` a number is. */ placeAt: Map<string, number>;
};

class Row implements ShelfRow {
  // Worked out when somebody asks: most questions need them for a few rows only.
  #slug?: string; #sort?: string; #key?: string; #attributes?: Record<string, unknown>;
  readonly id: number; readonly name: string; readonly lat: number; readonly lng: number; readonly trail: Trail;
  readonly #piece: ShelfPiece; readonly #at: number; readonly #plain: (t: string) => string;
  constructor(piece: ShelfPiece, at: number, trails: Trail[], plain: (t: string) => string) {
    this.#piece = piece; this.#at = at; this.#plain = plain;
    this.id = piece.ids[at]; this.name = piece.names[at]; this.lat = piece.lats[at]; this.lng = piece.lngs[at]; this.trail = trails[piece.trails[at]];
  }
  get slug() { return this.#slug ??= this.#piece.odd.slug[this.#at] ?? slugText(this.name, this.#plain); }
  get sort() { return this.#sort ??= this.#piece.odd.sort[this.#at] ?? sortText(this.name, this.#plain); }
  get key() { return this.#key ??= this.#piece.odd.key[this.#at] ?? this.#plain(this.name); }
  get attributes() {
    if (this.#attributes) return this.#attributes;
    const all: Record<string, unknown> = {};
    for (const [k, values] of Object.entries(this.#piece.attributes)) if (values[this.#at] !== null) all[k] = values[this.#at];
    return this.#attributes = all;
  }
  get town() { const t = this.attributes.city ?? this.attributes.town; return typeof t === "string" ? this.#piece.odd.town[this.#at] ?? this.#plain(t) : null; }
}

/** All rows of a list, in its order. */
export function openShelf(head: ShelfHead, pieces: ShelfPiece[]): Shelf {
  const plain = folder(head.fold), rows = pieces.flatMap((p) => p.ids.map((_, i): ShelfRow => new Row(p, i, head.trails, plain)));
  return { head, plain, rows, byId: new Map(rows.map((r) => [r.id, r])), placeAt: new Map(head.places.map((p, i) => [p[0], i])) };
}

/** Numbers as the database gives a set of them: "{[3,9),[12,13)}". */
export type Spans = [number, number][];
export const readSpans = (text: string): Spans => [...text.matchAll(/\[(\d+),(\d+)\)/g)].map((m) => [Number(m[1]), Number(m[2])]);
export function inSpans(spans: Spans, id: number): boolean {
  let lo = 0, hi = spans.length - 1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (id < spans[mid][0]) hi = mid - 1; else if (id >= spans[mid][1]) lo = mid + 1; else return true;
  }
  return false;
}
