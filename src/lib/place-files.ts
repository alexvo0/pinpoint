import type { KnownPlace } from "./own-lists.ts";

// Places from Overture Maps to find while somebody types. They are no things of ours and not in the database: they stand in
// small files, one per piece of the map, that scripts/places makes. Only the files around one spot are ever opened.

export type PlaceRow = [id: string, name: string, kind: string, address: string, city: string, country: string, lat: number, lng: number];
export type FileCity = { name: string; also?: string[]; lat: number; lng: number };
/** The file that says what there is. The others stand under the name of their release and never change. */
export type PlaceIndex = { release: string; cities: FileCity[]; /** Size of each file, by its piece of the map. */ files: Record<string, number>; places: number };
export const INDEX_FILE = "index.json";
export const cellPath = (release: string, cell: string) => `${release}/${cell}.json.gz`;

/** A piece of the map, about 7 by 7 kilometres in Amsterdam. The middle of Paris is the fullest: it has to stay well under the 2 MB that the shared cache takes. */
const LAT = 0.06, LNG = 0.1, AROUND = [-2, -1, 0, 1, 2];
const cellOf = (lat: number, lng: number, down = 0, right = 0) => `${Math.floor(lat / LAT) + down}_${Math.floor(lng / LNG) + right}`;
export const placeCell = (lat: number, lng: number) => cellOf(lat, lng);
/** That piece and the two rows around it, of which there is a file: everything within some 13 kilometres. */
export const cellsAround = (index: PlaceIndex, lat: number, lng: number): string[] =>
  AROUND.flatMap((d) => AROUND.map((r) => cellOf(lat, lng, d, r))).filter((c) => c in index.files);

/** Without accents, capitals and signs: "Café 't Hart" is "cafe t hart". */
export const plainWords = (s: string) => s.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().replace(/['’`]/g, "").replace(/[^\p{L}\p{N}]+/gu, " ").trim();

/** A row with the words it is found by, made once per file. */
export type SearchRow = { row: PlaceRow; name: string; kind: string; words: string };
export const searchRow = (row: PlaceRow): SearchRow => {
  const name = plainWords(row[1]), kind = plainWords(row[2]);
  return { row, name, kind, words: ` ${name} ${kind} ${plainWords(row[4])} ` };
};

const FILL = new Set(["in", "near", "the", "a", "at", "of", "te", "bij", "op", "best", "good", "nice", "beste"]);
/** The city somebody named, with what is left of their words. The longest name first: "Port Elizabeth". */
export function cityIn(q: string, cities: FileCity[]): { city: FileCity; rest: string } | null {
  const text = ` ${plainWords(q)} `;
  const names = cities.flatMap((city) => [city.name, ...(city.also ?? [])].map((n) => ({ city, n: ` ${plainWords(n)} ` }))).sort((a, b) => b.n.length - a.n.length);
  const hit = names.find(({ n }) => text.includes(n));
  return hit ? { city: hit.city, rest: text.replace(hit.n, " ").trim() } : null;
}

/**
 * The places that have every word somebody typed in their name, kind or city. Those that start with the words, or are that
 * kind of place, come first, and of those the nearest.
 */
export function searchPlaces(rows: Iterable<SearchRow>, q: string, at: { lat: number; lng: number }, limit = 12): PlaceRow[] {
  const all = plainWords(q).split(" ").filter(Boolean), typed = all.filter((w) => !FILL.has(w)), use = typed.length ? typed : all;
  if (use.join("").length < 2) return [];
  // "studios" finds a studio. The last word may be half typed, any other stands at the start of a word too.
  const words = use.map((w) => [` ${w}`, ...(/[^s]s$/.test(w) && w.length > 4 ? [` ${w.slice(0, -1)}`] : [])]);
  const start = use.join(" "), wide = Math.cos((at.lat * Math.PI) / 180);
  const found: { row: PlaceRow; first: number; far: number }[] = [];
  for (const r of rows) {
    if (!words.every((w) => w.some((x) => r.words.includes(x)))) continue;
    const kind = ` ${r.kind}`;
    const first = r.name === start ? 0 : r.name.startsWith(start) || words.every((w) => w.some((x) => kind.includes(x))) ? 1 : 2;
    found.push({ row: r.row, first, far: Math.hypot(r.row[6] - at.lat, (r.row[7] - at.lng) * wide) });
  }
  return found.sort((a, b) => a.first - b.first || a.far - b.far).slice(0, limit).map((f) => f.row);
}

/** What a name often has behind it without being another place: "Bak" is "Restaurant Bak". */
const COMMON = new Set("the de het la le il restaurant ristorante cafe coffee roasters espresso bar bistro hotel museum".split(" "));
/**
 * The place each of these names most likely is, or null: the same name, or one that only says more ("Lot Sixty One" and
 * "Lot Sixty One Coffee Roasters"). Of several with that name the one nearest to the middle of the city.
 */
export function matchPlaces(rows: SearchRow[], names: string[], at: { name: string; lat: number; lng: number }): (PlaceRow | null)[] {
  const city = plainWords(at.name), wide = Math.cos((at.lat * Math.PI) / 180);
  const bare = (s: string) => ` ${s} `.replace(` ${city} `, " ").trim();
  const far = (r: PlaceRow) => Math.hypot(r[6] - at.lat, (r[7] - at.lng) * wide);
  // By first word, so a long list of names doesn't go through every place again for each of them.
  const first = new Map<string, SearchRow[]>();
  for (const r of rows) for (const w of new Set(r.name.split(" ").slice(0, 3))) { const have = first.get(w); if (have) have.push(r); else first.set(w, [r]); }
  const core = (s: string) => s.split(" ").filter((w) => !COMMON.has(w)).join(" ");
  return names.map((name) => {
    const n = bare(plainWords(name)), few = !n.includes(" "), c = core(n);
    if (n.length < 2) return null;
    let best: { row: PlaceRow; score: number } | null = null;
    for (const r of first.get((c || n).split(" ")[0]) ?? []) {
      const own = bare(r.name), left = ` ${own} `.includes(` ${n} `) ? ` ${own} `.replace(` ${n} `, " ").trim().split(" ").filter(Boolean) : null;
      const same = !left ? (c && core(own) === c ? 1 : null) : !left.length ? 0 : left.every((w) => COMMON.has(w) || ` ${r.kind} `.includes(` ${w} `)) ? 1 : !few && own.startsWith(`${n} `) ? 2 : c && core(own) === c ? 1 : null;
      if (same === null) continue;
      const score = same * 100 + far(r.row);
      if (!best || score < best.score) best = { row: r.row, score };
    }
    return best?.row ?? null;
  });
}

// The few kinds we have a category for.
const typeOf = (kind: string) => (/(^| )restaurant$/.test(kind) ? "restaurant" : /(^| )museum$/.test(kind) ? "museum" : undefined);
/** near: the city they are in, whose name says nothing new there. */
export function toKnown([id, name, kind, address, city, country, lat, lng]: PlaceRow, near: string | null): KnownPlace {
  const type = typeOf(kind);
  return {
    // Close by the street says enough; elsewhere the city comes first, because a long line is cut off.
    name, kind, line: (city === near ? [address || city] : [city, address]).filter(Boolean).join(", "), ...(type && { type }),
    place: { lat, lng, overture: id, kind, ...(country && { country }), ...(city && { city }), ...(address && { address }) },
  };
}
