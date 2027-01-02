import { before, inSpans, type Shelf, type ShelfRow, type Spans, type Trail } from "./files.ts";
import { alike, onBall, onEarth, threes, wholeWordsAlike, wordsAlike } from "./near.ts";

/**
 * Puts the things of a list that stand in files between those of the database, question by question. Each of these does for
 * the files what the function of the same name does in SQL, for things nobody did anything with: never ticked, saved, closed or
 * ranked. So a change of such a function belongs here too; scripts/shelves/same.test.mts compares the two.
 */

type Json = Record<string, unknown>;
export type View = { shelf: Shelf; /** In the database after all: the row there is right. */ off: Spans; /** Places that went into another since the files were made. */ moved: Map<string, string> };
/** What with_shelf() gives. */
export type Asked = { answer: unknown; more: Json };

const live = (v: View) => (r: ShelfRow) => !inSpans(v.off, r.id);
const num = (x: unknown) => (x === null || x === undefined || x === "" ? null : Number(x));
const text = (x: unknown) => (typeof x === "string" && x !== "" ? x : null);
const words = (q: string) => q.split(/\s+/).filter(Boolean);
/** Asked once per trail: there are far fewer of those than things. */
function byTrail(test: (t: Trail) => boolean) {
  const known = new Map<Trail, boolean>();
  return (r: ShelfRow) => { let x = known.get(r.trail); if (x === undefined) known.set(r.trail, x = test(r.trail)); return x; };
}
function inPlaces(v: View, ids: Iterable<string>) {
  const want = new Set(ids), at = new Set<number>();
  v.shelf.head.places.forEach(([id], i) => { if (want.has(id) || want.has(v.moved.get(id) ?? "")) at.add(i); });
  return byTrail((t) => t.up.some((i) => at.has(i)) || t.also.some((i) => at.has(i)));
}
/** fact_matches() */
export function factFits(attributes: Json, fact: string): boolean {
  const [key, value] = fact.split(":"), has = attributes[key];
  return Array.isArray(has) ? has.some((x) => String(x).toLowerCase() === value) : has !== undefined && has !== null && String(has).toLowerCase() === value;
}
/** What of the files is in the part and has the fact that a question is about. */
function within(v: View, a: Json): ShelfRow[] {
  const part = num(a.p_part) === null ? null : inPlaces(v, [String(a.p_part)]), fact = text(a.p_fact), on = live(v);
  const only = Array.isArray(a.p_only) ? a.p_only.flatMap((id) => v.shelf.byId.get(Number(id)) ?? []) : null;
  return (only ?? v.shelf.rows).filter((r) => on(r) && (!part || part(r)) && (!fact || factFits(r.attributes, fact)));
}

/** Which rows a search inside the list finds: by name, by a place, by both, by the town or by the street. */
function finder(v: View, typed: string, /** Of a very long list one or two letters only find how a word begins. */ long = false): ((r: ShelfRow) => boolean) | null {
  const { head, plain } = v.shelf, q = plain(typed.trim());
  if (!q) return null;
  const all = words(q), named = (parts: string[]) => (r: ShelfRow) => parts.every((w) => r.key.includes(w));
  const under = (word: string) => {
    const at = new Set<number>();
    head.places.forEach((p, i) => { if (p[3] !== "type" && p[2].startsWith(word)) at.add(i); });
    return at.size ? byTrail((t) => t.up.some((i) => at.has(i))) : () => false;
  };
  const town = (name: string) => {
    const word = name.replace(/\s+/g, " ");
    if (word.length < 3) return () => false;
    const at = new Set<number>(), also = new Set<string>();
    for (const n of head.names) {
      const other = n.also.some((x) => x.startsWith(word));
      if (other && n.at !== null) at.add(n.at);
      if (n.city && (other || n.key.startsWith(word))) for (const x of other ? [n.key, ...n.also] : n.also) if (x.length > 2 && !x.startsWith(word)) also.add(x);
    }
    const place = at.size ? byTrail((t) => t.up.some((i) => at.has(i))) : () => false;
    return (r: ShelfRow) => place(r) || (r.town !== null && (r.town.startsWith(word) || also.has(r.town)));
  };
  const inStreet = (parts: string[]) => new Set(streetsOf(v.shelf).filter((x) => parts.every((w) => x.whole.includes(w))).map((x) => x.r));
  const [longest] = [...all].sort((a, b) => b.length - a.length), whole = named(all);
  const tests = [long && q.length > 1 && longest.length < 3 ? (r: ShelfRow) => whole(r) && (r.key.startsWith(longest) || r.key.includes(` ${longest}`)) : whole, under(q)];
  if (all.length <= 8) {
    tests.push(town(q));
    if (all.some((w) => w.length > 2)) { const at = inStreet(all); if (at.size) tests.push((r) => at.has(r)); }
    for (let k = 1; k < all.length; k++) for (const [place, rest] of [[all.slice(0, k), all.slice(k)], [all.slice(k), all.slice(0, k)]]) {
      const name = place.join(" ");
      if (name.length < 3) continue;
      const here = under(name), there = town(name), byName = named(rest), street = inStreet(rest), fits = (r: ShelfRow) => byName(r) || street.has(r);
      tests.push((r) => fits(r) && (here(r) || there(r)));
    }
  }
  return (r) => tests.some((t) => t(r));
}

const LAND = new Set(["country", "territory"]);
const placeOf = (v: View, r: ShelfRow, kinds: Set<string>) => {
  const i = r.trail.up.find((x) => kinds.has(v.shelf.head.places[x][3]));
  if (i === undefined) return null;
  const p = v.shelf.head.places[i], to = v.moved.get(p[0]), at = to === undefined ? undefined : v.shelf.placeAt.get(to);
  return at === undefined ? p : v.shelf.head.places[at];
};
const CITY = new Set(["city"]);
const landsOf = (v: View, r: ShelfRow) => r.trail.up.map((i) => v.shelf.head.places[i]).filter((p) => LAND.has(p[3]));
const codeOf = (v: View, r: ShelfRow) => landsOf(v, r).map((p) => p[4] ?? "").sort(before)[0] ?? null;
export const yearOf = (r: ShelfRow) => num(String(r.attributes.year ?? r.attributes.dateInscribed ?? "").match(/^\d{4}/)?.[0]);

/** A row of a list, as my_list_page() gives one that nobody did anything with. */
function listRow(v: View, r: ShelfRow, metres: number | null = null): Json {
  const a = r.attributes;
  return {
    id: String(r.id), name: r.name, slug: r.slug, rank: null, type: v.shelf.head.type.key, done: false, logged: false, wished: false, rating: null, year: yearOf(r), logged_year: null,
    metres: metres === null ? null : Math.round(metres), moments: null, closed: null, shut: null, reopens: null, street: text(a.known) ?? text(a.address),
    local: "known" in a ? a.address ?? null : a.artist ?? a.designer ?? a.author ?? a.director ?? a.composer ?? null,
    place: placeOf(v, r, CITY)?.[1] ?? text(a.city) ?? placeOf(v, r, LAND)?.[1] ?? null, note: null, via: null, country: codeOf(v, r),
  };
}

type Spot = { /** What goes first whatever the name. */ group: number; value: number; sort: string; id: number };
const inOrder = (a: Spot, b: Spot) => a.group - b.group || (a.value === b.value ? 0 : a.value < b.value ? -1 : 1) || before(a.sort, b.sort) || a.id - b.id;
const LAST = Infinity;

/** The rows of the files that can be among the first `want` of the list, in its order. */
function first(rows: ShelfRow[], spot: (r: ShelfRow) => [group: number, value: number], want: number): { r: ShelfRow; at: Spot }[] {
  const all = rows.map((r) => { const [group, value] = spot(r); return { r, group, value }; });
  // The files have the order of the names already, so what only has to be chosen from is what comes before the name.
  const worth = (x: { group: number; value: number }) => x.group * 1e12 + Math.min(x.value, 1e11);
  const edge = all.length > want ? Float64Array.from(all, worth).sort()[want - 1] : LAST;
  const out: typeof all = [];
  let level = 0;
  for (const x of all) if (worth(x) < edge) out.push(x); else if (worth(x) === edge && level < want) { out.push(x); level++; }
  return out.map(({ r, group, value }) => ({ r, at: { group, value, sort: r.sort, id: r.id } })).sort((a, b) => inOrder(a.at, b.at)).slice(0, want);
}

/** my_list_page() and my_long_list_page(). long: the second gives no word about ranks and years. */
export function page(v: View, a: Json, got: Asked, long: boolean): Json {
  const db = got.answer as Json & { rows: Json[] }, more = got.more as { keys: Record<string, string>; far?: Record<string, number>; been?: string[]; near?: string[] };
  const limit = Math.min(500, Math.max(1, num(a.p_limit) ?? 16)), from = Math.max(0, num(a.p_offset) ?? 0), sort = text(a.p_sort) ?? "az";
  const base = within(v, a), find = finder(v, text(a.p_q) ?? "", long);
  const hits = find ? base.filter(find) : ["logged", "through", "later"].includes(text(a.p_filter) ?? "all") ? [] : base;
  const lat = num(a.p_lat), lng = num(a.p_lng), far = sort === "near" && lat !== null && lng !== null && Math.abs(lat) <= 90 && Math.abs(lng) <= 180 ? onBall(lat, lng) : null;
  const been = sort === "logged" && more.been?.length ? inPlaces(v, more.been) : null, near = new Set(more.near);
  const year = (y: number | null) => (y === null ? LAST : sort === "newest" ? 9999 - y : y);
  // Where a row of the database stands before its name counts. Among each other those keep the order they came in.
  const spotOf = (r: Json): [number, number] => {
    const id = String(r.id);
    if (sort === "rank") return [0, num(r.rank) ?? LAST];
    if (sort === "newest" || sort === "oldest") return [0, year(num(r.year))];
    if (sort === "stars") return [r.rating !== null ? 0 : r.logged ? 1 : r.done ? 2 : 3, 0];
    if (sort === "logged") return [r.logged || r.done ? 0 : near.has(id) ? 1 : 2, 0];
    if (sort === "visited") return [r.done ? 0 : 1, 0];
    if (sort === "near") return [0, more.far?.[id] ?? LAST];
    return [0, 0];
  };
  const mine = (r: ShelfRow): [number, number] =>
    sort === "newest" || sort === "oldest" ? [0, year(yearOf(r))] : sort === "stars" ? [3, 0] : sort === "logged" ? [been?.(r) ? 1 : 2, 0]
      : sort === "visited" ? [1, 0] : far ? [0, far(r.lat, r.lng)] : [0, sort === "rank" || sort === "near" ? LAST : 0];
  const files = first(hits, mine, from + limit), rows: Json[] = [];
  const theirs = db.rows.map((r) => { const [group, value] = spotOf(r); return { r, at: { group, value, sort: more.keys[String(r.id)] ?? "", id: Number(r.id) } }; });
  for (let i = 0, j = 0; rows.length < from + limit && (i < theirs.length || j < files.length);) {
    if (j >= files.length || (i < theirs.length && inOrder(theirs[i].at, files[j].at) < 0)) rows.push(theirs[i++].r);
    else rows.push(listRow(v, files[j].r, far ? files[j++].at.value : (j++, null)));
  }
  const total = Number(db.total) + base.length, dated = db.years ? Number(db.total) : 0;
  return {
    ...db, total, matched: Number(db.matched) + hits.length, rows: rows.slice(from),
    // Without a row of its own the database has no word on these.
    rated: db.rated ?? (total > 0 ? false : null), dated: db.dated ?? (total > 0 ? false : null), ranked: long ? null : db.ranked ?? (total > 0 ? false : null), years: long ? null : base.length ? base.filter((r) => yearOf(r) !== null).length + dated > total / 2 : db.years,
  };
}

const five = (x: number) => Math.round(x * 1e5) / 1e5;
/** list_map_view() */
export function mapView(v: View, a: Json, got: Asked): unknown {
  const most = Math.min(4000, num(a.p_most) ?? 400), db = got.answer as unknown[] | null;
  if (!db) return null;
  const [w, s, e, n] = [a.p_west, a.p_south, a.p_east, a.p_north].map(Number), part = num(a.p_part) === null ? null : inPlaces(v, [String(a.p_part)]), fact = text(a.p_fact), on = live(v), out = [...db];
  // The box first: it leaves out nearly everything, and moving a map asks this again and again.
  for (const r of v.shelf.rows) {
    if (r.lng < w || r.lng > e || r.lat < s || r.lat > n || !on(r) || (part && !part(r)) || (fact && !factFits(r.attributes, fact))) continue;
    if (out.length >= most) return null;
    out.push([five(r.lng), five(r.lat), String(r.id)]);
  }
  return out;
}
const two = (x: number) => Math.round(x * 100) / 100;
/** my_list_points(): the still map, in squares when there are many. */
export function points(v: View, a: Json, got: Asked): Json {
  const db = got.answer as { count: number; points: [number, number, number, number][] }, rows = within(v, a), count = db.count + rows.length, side = count <= (num(a.p_max) ?? 4000) ? 0 : 4;
  const at = new Map<string, [x: number, y: number, done: number, n: number]>();
  const add = (x: number, y: number, done: number, n: number) => {
    const key = side ? `${Math.floor(x / side)} ${Math.floor(y / side)}` : `${x} ${y}`, had = at.get(key);
    if (had) { had[0] += x * n; had[1] += y * n; had[2] += done; had[3] += n; } else at.set(key, [x * n, y * n, done, n]);
  };
  for (const p of db.points) add(...p);
  for (const r of rows) {
    const lat = (Math.min(82, Math.max(-82, r.lat)) * Math.PI) / 180;
    add(((r.lng + 180) / 360) * 1000, ((1 - Math.log(Math.tan(Math.PI / 4 + lat / 2)) / Math.PI) / 2) * 1000, 0, 1);
  }
  return { count, grouped: side > 0, points: [...at.values()].map(([x, y, done, n]) => [two(x / n), two(y / n), done, n]) };
}
/** my_list_map(): a longer part than p_whole gives only what somebody ticked, and that is never in a file. */
export function map(v: View, a: Json, got: Asked): Json {
  const db = got.answer as { whole: boolean; points: unknown[] };
  return db.whole ? { ...db, points: [...db.points, ...within(v, a).map((r) => [five(r.lng), five(r.lat), 0, 1, String(r.id), null])] } : db;
}
/** my_list_things(): what stands in the small pop-up on a map. */
export function things(v: View, a: Json, got: Asked): Json[] {
  const keys = (got.more as { keys: Record<string, string> }).keys, on = live(v);
  const files = (a.p_ids as unknown[]).flatMap((id) => v.shelf.byId.get(Number(id)) ?? []).filter(on).map((r) => {
    const city = placeOf(v, r, CITY)?.[1], land = placeOf(v, r, new Set(["country"]))?.[1], written = text(r.attributes.city), lands = landsOf(v, r);
    const place = city || land ? (city || !written ? "" : `${written}, `) + [city, land].filter(Boolean).join(", ") : lands.length === 1 ? lands[0][1] : lands.length ? `${lands.length} countries` : null;
    return { sort: r.sort, id: r.id, j: { id: String(r.id), name: r.name, slug: r.slug, type: v.shelf.head.type.key, year: yearOf(r), done: false, logged: false, rating: null, place, via: null } as Json };
  });
  return [...(got.answer as Json[]).map((j) => ({ sort: keys[String(j.id)] ?? "", id: Number(j.id), j })), ...files].sort((x, y) => before(x.sort, y.sort) || x.id - y.id).slice(0, 20).map((x) => x.j);
}
/** list_same_place(): the counts of the database are whole already, only what a thing is comes along. */
export function samePlace(v: View, a: Json, got: Asked): Json {
  const db = got.answer as { city: string | null; things: Json };
  if (db.city === null) return db;
  const more: Json = {};
  for (const r of within(v, { p_part: a.p_part })) {
    const area = text(String(r.attributes.area ?? "").trim()), what = text(String(r.attributes.landmark_type ?? "").trim()) ?? (v.shelf.head.checked ? text(String(r.attributes.museum_type ?? "").trim()) : null);
    if (area || what) more[r.id] = [what, area];
  }
  return { ...db, things: { ...db.things, ...more } };
}
type Fact = { key: string; known: number; values: ({ id: string; value: string; members: number } & Json)[] };
/** list_facts() */
export function facts(v: View, a: Json, got: Asked): Json {
  const db = got.answer as { total: number; facts: Fact[] }, { head } = v.shelf;
  if (!head.facts.length) return db;
  const rows = within(v, { p_part: a.p_part }), part = num(a.p_part) !== null, all = (got.more as { all?: { facts: Fact[] } }).all?.facts ?? db.facts, count = new Map<string, number>();
  for (const r of rows) for (const i of r.trail.also) count.set(head.places[i][0], (count.get(head.places[i][0]) ?? 0) + 1);
  return { ...db, facts: all.flatMap((f): Fact[] => {
    const { many } = head.facts.find((x) => x.key === f.key) ?? { many: false }, mine = db.facts.find((x) => x.key === f.key);
    const values = !part ? f.values : f.values.map((x) => ({ ...x, members: (mine?.values.find((y) => y.id === x.id)?.members ?? 0) + (count.get(x.id) ?? 0) })).filter((x) => x.members)
      .sort((x, y) => y.members - x.members || before(x.value, y.value));
    const ids = new Set(f.values.map((x) => x.id)), known = many ? (mine?.known ?? 0) + rows.filter((r) => r.trail.also.some((i) => ids.has(head.places[i][0]))).length : values.reduce((n, x) => n + x.members, 0);
    return values.length ? [{ ...f, known, values }] : [];
  }) };
}

/** What is known by another name than its street, with that street: the others have it in their name. Worked out once. */
const streets = new WeakMap<Shelf, { r: ShelfRow; at: string; whole: string }[]>();
function streetsOf(shelf: Shelf) {
  let x = streets.get(shelf);
  if (!x) streets.set(shelf, x = shelf.rows.flatMap((r) => {
    const { address, brand } = r.attributes;
    if (typeof address !== "string" || (brand !== undefined && r.name.includes(address))) return [];
    const at = shelf.plain(address);
    return [{ r, at, whole: `${r.key} ${r.town ?? ""} ${at}` }];
  }));
  return x;
}
/** address_hits(): with the number of the house and a word of the street. */
function byStreet(v: View, q: string): Set<ShelfRow> {
  const all = words(q), numbers = all.filter((w) => /^\d+$/.test(w)).map((n) => new RegExp(`(?<!\\d)${n}(?!\\d)`)), names = all.filter((w) => /^\p{L}{3,}$/u.test(w));
  if (!numbers.length || !names.length || all.length > 8) return new Set();
  return new Set(streetsOf(v.shelf).filter((x) => all.every((w) => x.whole.includes(w)) && numbers.every((n) => n.test(x.at)) && names.some((w) => x.at.includes(w))).map((x) => x.r));
}
/** What a search by name through everything finds in the files, as search_candidates() does. */
function named(v: View, typed: string): { r: ShelfRow; score: number; prefix: boolean }[] {
  const q = v.shelf.plain(typed.trim()), all = words(q).sort((a, b) => b.length - a.length);
  if (q.length < 2 || !all.length) return [];
  const on = live(v), long = all[0].length >= 3, set = threes(q), of = new Set(set), end = set.at(-1)!.trimEnd(), out: { r: ShelfRow; score: number; prefix: boolean }[] = [];
  // Half a word that a name begins with has all its groups of letters but the last. Measuring forty thousand names takes a phone's patience.
  const half = all.length === 1 && /^[\p{L}\p{N}]+$/u.test(q) ? Math.fround((of.size - 1) / of.size) : null;
  const isEnd = (key: string, i: number) => i >= key.length || !/[\p{L}\p{N}]/u.test(key[i]);
  const likeness = (key: string) => {
    for (let i = key.indexOf(q); i >= 0; i = key.indexOf(q, i + 1)) if (isEnd(key, i - 1 < 0 ? key.length : i - 1) && isEnd(key, i + q.length)) return 1;
    if (half !== null && (key.startsWith(q) || key.includes(` ${q}`))) {
      let i = key.indexOf(end);
      while (i >= 0 && !isEnd(key, i + end.length)) i = key.indexOf(end, i + 1);
      if (i < 0) return half;
    }
    return wordsAlike(of, threes(key));
  };
  const street = byStreet(v, q);
  for (const r of v.shelf.rows) {
    if (!street.has(r) && (!all.every((w) => r.key.includes(w)) || (!long && !r.key.startsWith(all[0]) && !r.key.includes(` ${all[0]}`))) || !on(r)) continue;
    out.push({ r, prefix: r.key.startsWith(q), score: likeness(r.key) });
  }
  return out;
}
/** Those among which the first `n` are, by a number that says what goes first: sorting forty thousand names takes long. */
function few<T>(all: T[], n: number, worth: (x: T) => number): T[] {
  if (all.length <= n) return all;
  const each = Float64Array.from(all, worth), edge = Float64Array.from(each).sort()[n - 1];
  return all.filter((_, i) => each[i] <= edge);
}
const letters = (x: string) => [...x].length;
const english = new Intl.Collator("en");
const byName = (a: string, b: string) => letters(a) - letters(b) || english.compare(a, b);
const hitRow = (v: View, r: ShelfRow): Json => ({ id: String(r.id), name: r.name, slug: r.slug, type: v.shelf.head.type.key, category: v.shelf.head.type.shown, done: false, country: codeOf(v, r) });

/** search_things() */
export function search(vs: View[], a: Json, got: Asked): Json[] {
  const db = got.answer as Json[], typed = text(a.p_q) ?? "", only = text(a.p_category), limit = Math.min(100, Math.max(1, num(a.p_limit) ?? 30));
  const files = vs.filter((v) => !only || v.shelf.head.type.shown === only).flatMap((v) => few(named(v, typed), limit, (h) => (h.prefix ? 0 : 10) - h.score + h.r.name.length * 1e-7).map((h) => ({ ...h, name: h.r.name, id: h.r.id, j: () => hitRow(v, h.r) })));
  if (!files.length) return db;
  const { plain } = vs[0].shelf, q = plain(typed.trim()), of = new Set(threes(q));
  return [...db.map((j) => { const key = plain(String(j.name)); return { name: String(j.name), id: Number(j.id), prefix: key.startsWith(q), score: wordsAlike(of, threes(key)), j: () => j }; }), ...files]
    .sort((x, y) => Number(y.prefix) - Number(x.prefix) || y.score - x.score || byName(x.name, y.name) || x.id - y.id).slice(0, limit).map((x) => x.j());
}

/** The words of all names, each once, and which ones a name has: only made when somebody mistypes or pastes names. */
type Words = { /** How many. */ n: number; /** Which words have a group of three letters. */ having: Map<string, number[]>; /** Of name i: at[from[i]] up to at[from[i + 1]]. */ from: Uint32Array; at: Uint32Array };
const spelled = new WeakMap<Shelf, Words>();
function wordsOf(shelf: Shelf): Words {
  let x = spelled.get(shelf);
  if (x) return x;
  const number = new Map<string, number>(), at: number[] = [], from = new Uint32Array(shelf.rows.length + 1);
  shelf.rows.forEach((r, i) => {
    for (const w of r.key.match(/[\p{L}\p{N}]+/gu) ?? []) { let n = number.get(w); if (n === undefined) number.set(w, n = number.size); at.push(n); }
    from[i + 1] = at.length;
  });
  const having = new Map<string, number[]>();
  for (const [w, n] of number) for (const t of new Set(threes(w))) { const l = having.get(t); if (l) l.push(n); else having.set(t, [n]); }
  spelled.set(shelf, x = { n: number.size, having, from, at: Uint32Array.from(at) });
  return x;
}
const bits = (x: number) => { let n = 0; for (; x; x &= x - 1) n++; return n; };
/** What shares at least this part of the groups of three letters of the words, the most first and never more than a few hundred. */
function closeTo(v: View, q: string, least: number): ShelfRow[] {
  const { n: many, having, from, at } = wordsOf(v.shelf), of = [...new Set(threes(q))], min = Math.max(1, Math.ceil(least * of.length)), n = new Uint8Array(v.shelf.rows.length);
  // Per word which of the groups it has, one bit each, 31 at a time.
  for (let g = 0; g < of.length; g += 31) {
    const has = new Int32Array(many);
    of.slice(g, g + 31).forEach((t, k) => { for (const w of having.get(t) ?? []) has[w] |= 1 << k; });
    for (let i = 0; i < n.length; i++) { let x = 0; for (let k = from[i]; k < from[i + 1]; k++) x |= has[at[k]]; if (x) n[i] += bits(x); }
  }
  const found: number[] = [];
  n.forEach((x, i) => { if (x >= min) found.push(i); });
  return found.sort((x, y) => n[y] - n[x] || v.shelf.rows[x].name.length - v.shelf.rows[y].name.length).slice(0, 500).map((i) => v.shelf.rows[i]).filter(live(v));
}
/** search_close_candidates(): names that come close to what somebody typed. */
const likely = (q: string, key: string) => wholeWordsAlike(new Set(threes(q)), key) + 0.5 * alike(q, key);
const close = (v: View, typed: string) => {
  const q = v.shelf.plain(typed.trim()), of = new Set(threes(q));
  return typed.trim().length < 4 ? [] : closeTo(v, q, 0.45).filter((r) => wordsAlike(of, threes(r.key)) >= 0.45).map((r) => ({ r, score: likely(q, r.key) })).sort((x, y) => y.score - x.score || x.r.id - y.r.id).slice(0, 60);
};
/** search_close() */
export function searchClose(vs: View[], a: Json, got: Asked): Json[] {
  const db = got.answer as Json[], typed = text(a.p_q) ?? "", only = text(a.p_category), limit = Math.min(40, Math.max(1, num(a.p_limit) ?? 8));
  const files = vs.filter((v) => !only || v.shelf.head.type.shown === only).flatMap((v) => close(v, typed).map((h) => ({ ...h, name: h.r.name, id: h.r.id, j: () => hitRow(v, h.r) })));
  if (!files.length) return db;
  const { plain } = vs[0].shelf, q = plain(typed.trim()), all = [...db.map((j) => ({ name: String(j.name), id: Number(j.id), score: likely(q, plain(String(j.name))), j: () => j })), ...files];
  const best = Math.max(...all.map((x) => x.score));
  return all.filter((x) => x.score >= 0.75 * best).sort((x, y) => y.score - x.score || letters(x.name) - letters(y.name) || x.id - y.id).slice(0, limit).map((x) => x.j());
}
/** admin_find() */
export function find(vs: View[], a: Json, got: Asked): Json[] {
  const db = got.answer as Json[], only = text(a.p_type), { plain } = vs[0].shelf, s = plain((text(a.p_q) ?? "").trim()).replace(/[%_]/g, "");
  if (s.length < 2) return db;
  const files = vs.filter((v) => !only || v.shelf.head.type.key === only).flatMap((v) => v.shelf.rows.filter((r) => r.key.includes(s)).filter(live(v))
    .map((r) => ({ name: r.name, id: r.id, pre: r.key.startsWith(s), j: () => ({ id: String(r.id), name: r.name, type: v.shelf.head.type.key, draft: false, country: codeOf(v, r) }) as Json })));
  return [...db.map((j) => ({ name: String(j.name), id: Number(j.id), pre: plain(String(j.name)).startsWith(s), j: () => j })), ...files]
    .sort((x, y) => Number(y.pre) - Number(x.pre) || byName(x.name, y.name) || x.id - y.id).slice(0, 20).map((x) => x.j());
}

type Sees = { list: string; name: string; slug: string; open: boolean; repeatable: boolean; follows: boolean; whole: boolean; way: string | null; parts: string[]; asks: unknown; own: [string, number, number][] };
type Plus = { here: Json | null; mine: Json[]; others: Json[]; lists: unknown[]; close: boolean };
/** my_log_things(): the pop-up behind the plus. */
export function plus(vs: View[], a: Json, got: Asked): Plus {
  const db = got.answer as Plus, sees = (got.more as { sees: Sees[] }).sees, lat = num(a.p_lat), lng = num(a.p_lng), spot = lat !== null && lng !== null && Math.abs(lat) <= 90 && Math.abs(lng) <= 180 ? { lat, lng } : null;
  const { plain } = vs[0].shelf, q = plain((text(a.p_q) ?? "").trim()), typed = q.length >= 2, of = new Set(threes(q));
  type Item = { id: number; name: string; type: string; mine: boolean; prefix: boolean; score: number; metres: number; exact: boolean; nr?: number; j: () => Json };
  const from = (v: View, s: Sees, rows: { r: ShelfRow; score: number; prefix: boolean }[]): Item[] => {
    const part = s.follows && !s.whole ? inPlaces(v, s.parts) : null;
    return rows.map(({ r, score, prefix }) => {
      const mine = s.follows && (s.whole || part!(r)), metres = spot ? onEarth(spot.lat, spot.lng, r.lat, r.lng) : LAST;
      return { id: r.id, name: r.name, type: v.shelf.head.type.key, mine, prefix, score, metres, exact: true, j: () => ({
        id: String(r.id), name: r.name, slug: r.slug, type: v.shelf.head.type.key, street: r.attributes.street ?? null, closed: null, reopens: null, repeatable: s.repeatable, kind: v.shelf.head.type.id,
        asks: s.asks ?? null, metres: spot ? Math.round(metres) : null, own: false, what: r.attributes.kind ?? null, city: r.attributes.city ?? null, uses: null, way: mine ? s.way : null, done: false, logged: false,
        country: landsOf(v, r).length === 1 ? codeOf(v, r) : null, list: !mine && s.open ? { name: s.name, slug: s.slug } : null,
      }) };
    });
  };
  const each = (rows: (v: View) => { r: ShelfRow; score: number; prefix: boolean }[]) => vs.flatMap((v) => { const s = sees.find((x) => x.list === v.shelf.head.list); return s ? from(v, s, rows(v)) : []; });
  const item = (j: Json, mine: boolean): Item => { const key = plain(String(j.name)); return { id: Number(j.id), name: String(j.name), type: String(j.type), mine, prefix: typed && key.startsWith(q), score: !typed ? 0 : db.close ? likely(q, key) : wordsAlike(of, threes(key)), metres: num(j.metres) ?? LAST, exact: false, j: () => j }; };
  let theirs = [...db.mine.map((j) => item(j, true)), ...db.others.map((j) => item(j, false))], files: Item[], near = db.close;
  const chain = (x: { type: string }) => x.type === "mcdonalds";
  const order = (x: Item, y: Item) => Number(y.prefix) - Number(x.prefix) || Math.round(y.score * 10) - Math.round(x.score * 10) || (x.metres === y.metres ? 0 : x.metres < y.metres ? -1 : 1) || byName(x.name, y.name) || x.id - y.id;
  if (typed) {
    const far = spot && onBall(spot.lat, spot.lng);
    // Sixty of everything and sixty of what is close, because what is far can drop out below.
    files = each((v) => {
      const all = named(v, q), worth = (h: (typeof all)[number]) => (h.prefix ? 0 : 1e10) - Math.round(h.score * 10) * 1e8 + (far ? far(h.r.lat, h.r.lng) : h.r.name.length);
      return [...new Set([...few(all, 60, worth), ...(far ? few(all.filter((h) => far(h.r.lat, h.r.lng) < 100_500), 60, worth) : [])])];
    });
    if (files.length) { if (near) theirs = []; near = false; }
    else if (near || !theirs.length) { files = each((v) => close(v, q).map((h) => ({ ...h, prefix: false }))); near ||= files.length > 0; }
    // As in the database: a street far away isn't meant, unless branches are all there is.
    const others = [...theirs, ...files].some((x) => !chain(x));
    const all = [...theirs, ...files.filter((x) => !(chain(x) && !x.prefix && x.metres > 100_000 && others))].sort(order);
    return { ...db, close: near, mine: all.filter((x) => x.mine).slice(0, 12).map((x) => x.j()), others: all.filter((x) => !x.mine).slice(0, 8).map((x) => x.j()) };
  }
  if (!spot) return db;
  const side = 25_000 / 111_000, wide = side / Math.max(0.01, Math.cos((spot.lat * Math.PI) / 180));
  files = each((v) => v.shelf.rows.filter((r) => Math.abs(r.lat - spot.lat) < side * 1.01 && Math.abs(r.lng - spot.lng) < wide * 1.01).filter(live(v)).map((r) => ({ r, score: 0, prefix: false }))).filter((x) => x.metres <= 25_000);
  if (!files.length) return db;
  // Where they are now: the nearest within a few streets, of what they follow first and a branch of a chain last.
  const was = db.here ? item(db.here, db.here.list === null) : null;
  const here = [...(was ? [was] : []), ...files.filter((x) => x.metres <= 150)].sort((x, y) => Number(y.mine) - Number(x.mine) || Number(chain(x)) - Number(chain(y)) || x.metres - y.metres || x.id - y.id)[0] ?? null;
  // What was logged right here counts among the nearest of its kind, though it isn't shown again.
  const logged = sees.flatMap((s) => s.own.map(([id, y, x]) => ({ id: Number(id), type: vs.find((v) => v.shelf.head.list === s.list)?.shelf.head.type.key ?? "", metres: onEarth(spot.lat, spot.lng, y, x) }))).filter((x) => x.metres <= 150);
  const all = [...theirs, ...files, ...(was && was !== here && !was.j().logged ? [was] : [])];
  const group = (mine: boolean) => {
    const rows = all.filter((x) => x.mine === mine), nr = new Map<string, number>();
    for (const x of [...rows, ...(here && here.mine === mine ? [here] : []), ...logged.filter((l) => !rows.some((x) => x.id === l.id) && l.id !== here?.id).map((l) => ({ ...l, nr: 0 }))].filter((x, i, l) => l.findIndex((y) => y.id === x.id) === i).sort((x, y) => x.metres - y.metres || x.id - y.id)) {
      nr.set(x.type, (nr.get(x.type) ?? 0) + 1);
      x.nr = nr.get(x.type);
    }
    return rows.filter((x) => x !== here && !(chain(x) && x.nr! > 2)).sort((x, y) => Number(x.nr! > 3) - Number(y.nr! > 3) || order(x, y)).slice(0, 5).map((x) => x.j()).filter((j) => mine || j.list !== null);
  };
  return { ...db, here: here ? here.j() : null, mine: group(true), others: group(false) };
}

/** What of a list is within so many metres of a spot, the nearest first. */
export function around(v: View, lat: number, lng: number, metres: number): { r: ShelfRow; metres: number }[] {
  const side = (metres / 111_000) * 1.02, wide = side / Math.max(0.01, Math.cos((lat * Math.PI) / 180)), on = live(v);
  return v.shelf.rows.filter((r) => Math.abs(r.lat - lat) < side && Math.abs(r.lng - lng) < wide && on(r)).map((r) => ({ r, metres: onEarth(lat, lng, r.lat, r.lng) })).filter((x) => x.metres <= metres).sort((x, y) => x.metres - y.metres || x.r.id - y.r.id);
}
const reach = (a: Json) => Math.min(2000, Math.max(0, num(a.p_metres) ?? 150));
/** list_close_by() */
export const closeBy = (v: View, a: Json, got: Asked): Json[] => [...(got.answer as Json[]), ...around(v, Number(a.p_lat), Number(a.p_lng), reach(a))
  .map(({ r, metres }) => ({ id: r.id, name: r.name, slug: r.slug, type: v.shelf.head.type.key, attributes: r.attributes, metres: Math.round(metres) }))].sort((x, y) => Number(x.metres) - Number(y.metres) || Number(x.id) - Number(y.id)).slice(0, 5);
/** list_has_close() */
export function hasClose(v: View, a: Json, got: Asked): number[] {
  const lngs = a.p_lngs as number[], had = new Set(got.answer as number[]);
  (a.p_lats as number[]).slice(0, 20).forEach((lat, i) => { if (!had.has(i + 1) && around(v, lat, lngs[i], reach(a)).length) had.add(i + 1); });
  return [...had].sort((x, y) => x - y);
}

type Start = { lat: number | null; lng: number | null; size: number; steps: { id: string; name: string; kind: string; members: number; order: [string, number | null, number | null, number | null][] }[]; rows: Json[] };
/** start_things(). nearest: the forty closest to the city, for a very long list that has too little there. */
export async function start(v: View, got: Asked, nearest: (lat: number, lng: number) => Promise<Json[]>): Promise<Json | null> {
  const db = got.answer as (Json & { known: Json[] }) | null, m = got.more as Partial<Start>;
  if (!db || !m.steps) return db;
  const { lat, lng, steps, size } = m as Start, rows = new Map(m.rows!.map((r) => [String(r.id), r])), none = (x: number | null) => x ?? LAST;
  let near: Json | null = null, wider: Json | null = null;
  const enough = (x: Json | null) => ((x?.rows as unknown[] | undefined)?.length ?? 0) >= 10;
  for (const [k, s] of steps.entries()) {
    if (!near && s.members < 3 && k < steps.length - 1) continue;
    if (wider || enough(near)) break;
    const files = within(v, { p_part: s.id }).map((r) => ({ id: r.id, rank: LAST, pages: LAST, far: lat === null || lng === null ? LAST : (r.lat - lat) ** 2 + ((r.lng - lng) * Math.cos((lat * Math.PI) / 180)) ** 2, j: () => listRow(v, r) }));
    const top = [...s.order.map(([id, rank, pages, far]) => ({ id: Number(id), rank: none(rank), pages: pages === null ? LAST : -pages, far: none(far), j: () => rows.get(id)! })), ...files]
      .sort((x, y) => (x.rank === y.rank ? 0 : x.rank - y.rank) || (x.pages === y.pages ? 0 : x.pages - y.pages) || (x.far === y.far ? 0 : x.far - y.far) || x.id - y.id).slice(0, 40).map((x) => x.j());
    if (!top.length) continue;
    const place = { id: s.id, name: s.name, kind: s.kind, rows: top };
    if (!near) near = place; else wider = place;
  }
  if (size > 10_000 && lat !== null && lng !== null && !wider && !enough(near)) wider = { id: null, name: null, kind: "around", rows: await nearest(lat, lng) };
  return { ...db, near, wider };
}

type Offline = { things: [string, string, string, number, number, number, string | null, string | null][]; types: Json; left: string[] };
/** my_offline_things() */
export function offline(vs: View[], got: Asked): Offline {
  const db = got.answer as Offline, m = got.more as { pieces: { list: string; part: string | null; way: string | null }[]; types: Json }, more = new Map<number, Offline["things"][number]>(), types: Json = {}, three = (x: number) => Math.round(x * 1000) / 1000;
  for (const p of m.pieces) {
    const v = vs.find((x) => x.shelf.head.list === p.list);
    if (!v) continue;
    const { key } = v.shelf.head.type;
    for (const r of within(v, { p_part: p.part })) { more.set(r.id, [String(r.id), r.name, key, 0, three(r.lat), three(r.lng), text(r.attributes.street), p.way]); types[key] = m.types[key]; }
  }
  return more.size ? { ...db, types: { ...types, ...db.types }, things: [...db.things, ...more.values()].sort((x, y) => english.compare(x[1], y[1]) || Number(x[0]) - Number(y[0])) } : db;
}

type Match = { name: string; exact: (Json & { known: number | null; mine: boolean })[] | null; like: Json[] | null };
const exacts = new WeakMap<Shelf, Map<string, ShelfRow[]>>();
/** my_match(): which thing a pasted name is. */
export function match(vs: View[], got: Asked): Match[] {
  return (got.answer as Match[]).map((m) => {
    const rows = vs.flatMap((v) => {
      let at = exacts.get(v.shelf);
      if (!at) { exacts.set(v.shelf, at = new Map()); for (const r of v.shelf.rows) { const l = at.get(r.key); if (l) l.push(r); else at.set(r.key, [r]); } }
      return (at.get(v.shelf.plain(m.name)) ?? []).filter(live(v)).map((r) => ({ v, r }));
    });
    const one = ({ v, r }: { v: View; r: ShelfRow }) => ({ id: String(r.id), name: r.name, type: v.shelf.head.type.key, country: codeOf(v, r) });
    if (rows.length) {
      const exact = [...(m.exact ?? []), ...rows.map((x) => ({ ...one(x), known: null, mine: false }))].sort((x, y) => (x.known ?? 1e12) - (y.known ?? 1e12) || Number(x.id) - Number(y.id)).slice(0, 8);
      return { ...m, exact, like: m.exact?.some((x) => !x.mine) ? m.like : null };
    }
    // Something close only when nothing has the very name.
    if (m.exact?.some((x) => !x.mine)) return m;
    const q = vs[0].shelf.plain(m.name), of = new Set(threes(q)), like = q.length < 3 ? [] : vs.flatMap((v) => closeTo(v, q, 0.6).map((r) => ({ sim: wordsAlike(of, threes(r.key)), name: r.name, id: r.id, j: one({ v, r }) as Json })).filter((x) => x.sim >= 0.6));
    if (!like.length) return m;
    return { ...m, like: [...(m.like ?? []).map((j) => ({ sim: wordsAlike(of, threes(vs[0].shelf.plain(String(j.name)))), name: String(j.name), id: Number(j.id), j })), ...like]
      .sort((x, y) => y.sim - x.sim || letters(x.name) - letters(y.name) || x.id - y.id).slice(0, 3).sort((x, y) => y.sim - x.sim || x.id - y.id).map((x) => x.j) };
  });
}

/** thing_countries() */
export const countries = (v: View, r: ShelfRow) => landsOf(v, r).map((p) => ({ code: p[4], name: p[1] })).sort((x, y) => english.compare(x.name, y.name));
/** Every part a thing is in, as list_member_places has them. */
export const partsOf = (v: View, r: ShelfRow) => [...new Set([...r.trail.up, ...r.trail.also].map((i) => v.shelf.head.places[i][0]).map((id) => v.moved.get(id) ?? id))].map(Number);
/** A thing as a row of the database, as far as the files know. */
export const entity = (v: View, r: ShelfRow): Json => ({
  id: r.id, entity_type_id: v.shelf.head.type.id, canonical_name: r.name, slug: r.slug, summary: null, attributes: r.attributes, status: "active", created_by: null, overrides: {},
  lat: r.lat, lng: r.lng, geog: { type: "Point", crs: { type: "name", properties: { name: "EPSG:4326" } }, coordinates: [r.lng, r.lat] }, sort_key: r.sort, name_key: r.key, year_num: yearOf(r),
});
