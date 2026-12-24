/**
 * Things that may be on here twice: which belong together, what they share, and which answer we fill in ourselves.
 * The database only holds pairs and what was decided; all of this is worked out from what the things say today.
 */
export type DoubleThing = {
  id: string; name: string; type: string; lat: number | null; lng: number | null; city: string | null; address: string | null; website: string | null;
  closed: boolean; country: string | null; facts: number; by_hand: boolean; /** People who logged it. */ logs: number; lists: number;
};
export type DoublePair = { id: string; a: string; b: string; /** When it was kept apart before, and somebody reported it since. */ kept: string | null };
export type DoubleReport = { id: string; pair: string | null; entity: string; value: string; note: string | null; at: string; who: string | null };
export type DoublesQueue = { total: number; pairs: DoublePair[]; reports: DoubleReport[]; things: DoubleThing[] };

/** Something close by that may be the same one, for "it is on here twice". */
export type Same = { id: string; name: string; metres: number; place: string | null };

export type Answer = "merge" | "keep";
export type Know = "name" | "other_name" | "address" | "street" | "website" | "one_closed";
export type DoubleCase = {
  key: string; type: string; /** What stays comes first, unless somebody picks another. */ things: DoubleThing[]; pairs: DoublePair[]; reports: DoubleReport[];
  know: Know[]; /** Metres, the closest and the furthest two. */ apart: [number, number] | null;
  /** Ours, where we are sure. Null: a person decides. */ answer: Answer | null; /** Those that are the same one as the first. */ same: string[];
  kept: string | null;
};

const plain = (text: string | null | undefined) =>
  (text ?? "").normalize("NFKD").replace(/\p{M}/gu, "").toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();
/** Words that many streets share, so that they say nothing about which address it is. */
const STREET_WORDS = new Set(("avenida avenue calle carrer carretera ctra contrada corso road route rue strada strasse straße street ulitsa prospekt via viale poligono industrial "
  + "estate business park lane drive square place close highway platz laan plein north south east west rodovia estrada улица ulica rruga utca caddesi sokak").split(" "));
/** What is left of an address without numbers, those words, the town and the name of the thing itself. */
function streetWords(t: DoubleThing): Set<string> {
  const own = new Set(`${plain(t.name)} ${plain(t.city)}`.split(" "));
  return new Set(plain(t.address).split(" ").filter((w) => w.length >= 4 && !/\d/.test(w) && !STREET_WORDS.has(w) && !own.has(w)).map((w) => w.slice(0, 8)));
}
const numbers = (address: string) => new Set(address.match(/\d+/g) ?? []);
const share = (a: Set<string>, b: Set<string>) => [...a].some((x) => b.has(x));

/** The website without what says nothing, and only where it belongs to the business itself. */
function site(url: string | null): { host: string; page: string } | null {
  const [host, ...rest] = (url ?? "").toLowerCase().replace(/^https?:\/\//, "").replace(/^www\./, "").replace(/[?#].*$/, "").split("/");
  if (!host || /facebook|instagram|google|linktr|wix|business|tripadvisor/.test(host)) return null;
  return { host, page: rest.filter(Boolean).join("/") };
}

export function metresApart(a: DoubleThing, b: DoubleThing): number | null {
  if (a.lat === null || a.lng === null || b.lat === null || b.lng === null) return null;
  const rad = Math.PI / 180;
  const h = Math.sin(((b.lat - a.lat) * rad) / 2) ** 2 + Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(((b.lng - a.lng) * rad) / 2) ** 2;
  return 2 * 6_371_000 * Math.asin(Math.sqrt(h));
}

/** 0 to 1: how many pairs of letters two names share, so that a typing mistake still looks alike. */
function alike(x: string, y: string): number {
  const pairs = (t: string) => Array.from({ length: Math.max(0, t.length - 1) }, (_, i) => t.slice(i, i + 2));
  const a = pairs(x), b = pairs(y), left = [...b];
  const both = a.filter((p) => { const i = left.indexOf(p); if (i >= 0) left.splice(i, 1); return i >= 0; }).length;
  return a.length + b.length ? (2 * both) / (a.length + b.length) : 0;
}

type Shared = { name: boolean; address: boolean; street: boolean; website: boolean; verdict: "one" | "two" | null };
/** What two things share. "one" and "two" only where hardly anybody would say otherwise. */
export function compare(a: DoubleThing, b: DoubleThing): Shared {
  const x = plain(a.name), y = plain(b.name), p = plain(a.address), q = plain(b.address);
  const name = x.replaceAll(" ", "") === y.replaceAll(" ", "");
  const street = share(streetWords(a), streetWords(b));
  const n = numbers(p), m = numbers(q);
  const address = (p.length >= 8 && p === q) || (street && share(n, m));
  const s = site(a.website), t = site(b.website);
  const website = s !== null && t !== null && s.host === t.host;
  const far = metresApart(a, b);
  const [less, more] = [x.split(" "), y.split(" ")].sort((v, w) => v.length - w.length);
  const inside = less.length >= 2 && less.every((w) => more.includes(w));
  // A track for children beside the big one is a track of its own.
  const other = /\b(mini|junior|kids)\b/.test(x) !== /\b(mini|junior|kids)\b/.test(y);
  // A chain gives each of its places a page of its own.
  const last = (page: string) => page.split("/").at(-1);
  const pages = website && s.page !== "" && t.page !== "" && last(s.page) !== last(t.page);
  const town = plain(a.city) !== "" && plain(a.city) === plain(b.city);
  const streets = streetWords(a).size > 0 && streetWords(b).size > 0;

  let verdict: Shared["verdict"] = null;
  if (a.country !== b.country && a.country && b.country) verdict = "two";
  else if (other || a.type !== b.type) verdict = null;
  else if (address && (name || website || inside)) verdict = "one";
  else if (name && !pages && (website && town || street && (website || far !== null && far < 6000))) verdict = "one";
  else if (inside && website && street && town && !pages) verdict = "one";
  else if (name && far !== null && far < 300 && !(streets && !street)) verdict = "one";
  else if (street || address || far === null || a.closed !== b.closed) verdict = null;
  else if (pages && far > 1000) verdict = "two";
  else if (website && far > 3000 && streets && a.city && b.city && !town && !inside && alike(x, y) < 0.75) verdict = "two";
  return { name, address, street, website, verdict };
}

/** Which one stays: the one people logged, then the one edited by hand, on most lists and with most details. */
const firstToStay = (a: DoubleThing, b: DoubleThing) =>
  b.logs - a.logs || Number(b.by_hand) - Number(a.by_hand) || Number(a.closed) - Number(b.closed) || b.lists - a.lists || b.facts - a.facts || Number(a.id) - Number(b.id);

export function caseOf(key: string, things: DoubleThing[], pairs: DoublePair[], reports: DoubleReport[]): DoubleCase {
  // What people reported comes first, and those are the ones that start ticked.
  const told = new Set(pairs.filter((p) => reports.some((r) => r.pair === p.id)).flatMap((p) => [p.a, p.b]));
  const sorted = things.toSorted((a, b) => Number(told.has(b.id)) - Number(told.has(a.id)) || firstToStay(a, b));
  const compared = sorted.flatMap((a, i) => sorted.slice(i + 1).map((b) => ({ a, b, ...compare(a, b), far: metresApart(a, b) })));
  const every = (of: (c: (typeof compared)[number]) => boolean) => compared.length > 0 && compared.every(of);
  const know: Know[] = [];
  if (every((c) => c.name)) know.push("name"); else if (compared.length) know.push("other_name");
  if (every((c) => c.address)) know.push("address"); else if (every((c) => c.street)) know.push("street");
  if (every((c) => c.website)) know.push("website");
  if (sorted.some((t) => t.closed) && !sorted.every((t) => t.closed)) know.push("one_closed");

  const kept = pairs.map((p) => p.kept).filter((k) => k !== null).sort().at(-1) ?? null;
  // Once kept apart and reported again: never filled in, however sure we are.
  const answer: Answer | null = kept ? null : every((c) => c.verdict === "one") ? "merge" : every((c) => c.verdict === "two") ? "keep" : null;
  // Of three, those that were reported, else only those that surely are the first one start ticked. With none of those, all of them.
  const sure = compared.filter((c) => c.a === sorted[0] && c.verdict === "one").map((c) => c.b.id);
  const same = told.size ? sorted.slice(1).filter((t) => told.has(t.id)).map((t) => t.id) : sure.length ? sure : sorted.slice(1).map((t) => t.id);
  const far = compared.map((c) => c.far).filter((m) => m !== null);
  return { key, type: sorted[0].type, things: sorted, pairs, reports, know, apart: far.length ? [Math.min(...far), Math.max(...far)] : null, answer, same, kept };
}

/** Pairs that share a thing are one case. Reported ones first, then by category in the order they were found. */
export function doubleCases(q: DoublesQueue): DoubleCase[] {
  const things = new Map(q.things.map((t) => [t.id, t]));
  const up = new Map<string, string>();
  const root = (id: string): string => { let r = id; while (up.has(r) && up.get(r) !== r) r = up.get(r)!; return r; };
  const pairs = q.pairs.filter((p) => things.has(p.a) && things.has(p.b));
  for (const p of pairs) { const a = root(p.a), b = root(p.b); up.set(a, a); up.set(b, a); }

  const groups = new Map<string, { things: Set<string>; pairs: DoublePair[]; reports: DoubleReport[] }>();
  const at = new Map<string, string>();
  for (const p of pairs) {
    const r = root(p.a);
    const g = groups.get(r) ?? { things: new Set<string>(), pairs: [], reports: [] };
    g.things.add(p.a).add(p.b); g.pairs.push(p);
    groups.set(r, g); at.set(p.id, r);
  }
  // Only a name was given, or the other one is gone: a row for the thing itself, once per thing.
  for (const r of q.reports) {
    const known = r.pair === null ? undefined : at.get(r.pair);
    if (known) { groups.get(known)!.reports.push(r); continue; }
    if (!things.has(r.entity)) continue;
    const key = `alone-${r.entity}`;
    const g = groups.get(key) ?? { things: new Set([r.entity]), pairs: [], reports: [] };
    g.reports.push(r); groups.set(key, g);
  }
  const cases = [...groups.values()].map((g) => caseOf(g.pairs[0] ? `p${g.pairs[0].id}` : `r${g.reports[0].id}`, [...g.things].map((id) => things.get(id)!), g.pairs, g.reports));
  const reported = cases.filter((c) => c.reports.length);
  return [...reported, ...cases.filter((c) => !c.reports.length).sort((a, b) => a.type.localeCompare(b.type))];
}
