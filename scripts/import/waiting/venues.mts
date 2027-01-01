import { mkdir, readdir, readFile, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { cityFinder, NOT_LINKED, perItem, readFacts, territoryOf, unknownCities, type Found } from "../catalogues/museums.mts";
import { CURATED, WIKIDATA, WIKIDATA_CREDIT, type Bundle } from "../types.mts";
import * as wd from "../wikidata.mts";
import type { WaitingFile, WaitingThing } from "./types.mts";

/**
 * Venues that at least two Wikipedias write about, by what happens there regularly (Alex, 26 Dec 2026): one list per
 * sport, concert venues and theatres, to look at in the back-end. One venue is one thing, on as many lists as it needs:
 * Madison Square Garden is on Basketball, Ice hockey and Concert venues. Writes a file per list for hand-in.mts; they are
 * not kept in the repository. Needs theatres.json (theatres.mts). What was fetched stays in a folder for the next run.
 *   node scripts/import/waiting/venues.mts [folder]
 */
const here = import.meta.dirname, KEEP = process.argv[2] ?? path.join(os.tmpdir(), "venues");
const MIN_PAGES = 2;
await mkdir(KEEP, { recursive: true });
async function once<T>(name: string, make: () => Promise<T>): Promise<T> {
  const file = path.join(KEEP, `${name}.json`);
  try { return JSON.parse(await readFile(file, "utf8")) as T; } catch { /* not fetched yet */ }
  const made = await make();
  await writeFile(file, JSON.stringify(made));
  return made;
}
const list = (ids: string[]) => ids.map((q) => `wd:${q}`).join(" ");
async function inParts(ids: string[], size: number, one: (part: string[]) => Promise<void>) {
  const parts: string[][] = [];
  for (let i = 0; i < ids.length; i += size) parts.push(ids.slice(i, i + size));
  await Promise.all([1, 2].map(async () => { for (let p = parts.shift(); p; p = parts.shift()) await one(p); }));
}

// 1. Everything Wikidata calls a music venue, arena, nightclub or stadium, and what music sites know as a venue.
type Pool = Record<string, { n: number; c: string[]; ids: string[] }>;
const pool = await once<Pool>("pool", async () => {
  const out: Pool = {}, get = (q: string, n: string) => { const o = (out[q] ??= { n: 0, c: [], ids: [] }); o.n = Number(n); return o; };
  for (const [kind, top] of Object.entries({ venue: "Q8719053", arena: "Q641226", club: "Q622425", stadium: "Q483110" })) {
    const types = (await wd.sparql(`SELECT DISTINCT ?t WHERE { ?t wdt:P279* wd:${top} }`)).map((r) => r.t);
    // "Olympic stadium" stands under none of these at Wikidata, and for Berlin and Barcelona it is all it says.
    if (kind === "stadium") types.push("Q589481");
    await inParts(types, 200, async (part) => {
      for (const r of await wd.sparql(`SELECT DISTINCT ?i ?n WHERE { VALUES ?t { ${list(part)} } ?i wdt:P31 ?t ; wikibase:sitelinks ?n }`)) { const o = get(r.i, r.n); if (!o.c.includes(kind)) o.c.push(kind); }
    });
  }
  // Setlist.fm, Songkick, MusicBrainz.
  for (const p of ["P5432", "P3977", "P1004"]) for (const r of await wd.sparql(`SELECT DISTINCT ?i ?n WHERE { ?i wdt:${p} [] ; wikibase:sitelinks ?n }`)) get(r.i, r.n).ids.push(p);
  return out;
});
const enough = Object.keys(pool).filter((q) => pool[q].n >= MIN_PAGES);
const onSetlists = (q: string) => pool[q].ids.some((p) => p !== "P1004");
const isGround = (q: string) => pool[q].c.includes("arena") || pool[q].c.includes("stadium");

// 2. Sports: what the ground is called, its own sports, and those of the clubs that play there now.
type Sports = Record<string, { c: string[]; own: string[]; club: Record<string, number> }>;
const sports = await once<Sports>("sports", async () => {
  const out: Sports = {}, get = (q: string) => (out[q] ??= { c: [], own: [], club: {} });
  await inParts(enough.filter(isGround), 700, async (part) => {
    for (const r of await wd.sparql(`SELECT ?g ?c ?s WHERE { VALUES ?g { ${list(part)} } OPTIONAL{?g wdt:P31/rdfs:label ?c FILTER(LANG(?c)="en")} OPTIONAL{?g wdt:P641/rdfs:label ?s FILTER(LANG(?s)="en")} }`)) {
      const o = get(r.g);
      if (r.c && !o.c.includes(r.c)) o.c.push(r.c);
      if (r.s && !o.own.includes(r.s)) o.own.push(r.s);
    }
    for (const r of await wd.sparql(`SELECT ?g ?t ?s WHERE { VALUES ?g { ${list(part)} } ?x ps:P115 ?g . ?t p:P115 ?x ; wdt:P641 ?sp . ?sp rdfs:label ?s FILTER(LANG(?s)="en") FILTER NOT EXISTS { ?x pq:P582 ?e } }`)) {
      const o = get(r.g);
      o.club[r.s] = (o.club[r.s] ?? 0) + 1;
    }
  });
  return out;
});
const SPORTS: [use: string, says: RegExp][] = [["football", /association football/], ["rugby", /rugby/], ["cricket", /^cricket/], ["american_football", /^American football|gridiron/],
  ["basketball", /^basketball/], ["baseball", /^baseball/], ["ice_hockey", /^ice hockey/]];

// 3. Concerts: halls and clubs by what they are; big grounds only with several concerts on record, or when Wikipedia says much about them.
const classes = await once<Record<string, string[]>>("classes", async () => {
  const out: Record<string, string[]> = {};
  for (const r of await perItem(enough.filter((q) => pool[q].c.length ? pool[q].c.includes("venue") || pool[q].ids.length : pool[q].ids.length), '?i wdt:P31/rdfs:label ?c FILTER(LANG(?c)="en")')) (out[r.i] ??= []).push(r.c);
  return out;
});
const events = await once<Record<string, number>>("events", async () => Object.fromEntries((await wd.sparql(
  `SELECT ?i (COUNT(DISTINCT ?x) AS ?k) WHERE { VALUES ?c { wd:Q182832 wd:Q1573906 wd:Q209939 wd:Q868557 wd:Q1445650 wd:Q276 wd:Q2136042 wd:Q105543609 wd:Q482994 } ?x wdt:P31 ?c . { ?x wdt:P276 ?i } UNION { ?x wdt:P483 ?i } } GROUP BY ?i`)).map((r) => [r.i, Number(r.k)])));
type Said = { concert: number; head: boolean; cat: boolean };
const said = await once<Record<string, Said>>("text", async () => {
  const ids = enough.filter((q) => isGround(q) && !pool[q].c.includes("venue") && (pool[q].ids.length || (pool[q].n >= 10 && pool[q].c.includes("arena"))));
  const page = new Map((await perItem(ids, "?a schema:about ?i ; schema:isPartOf <https://en.wikipedia.org/> ; schema:name ?t")).map((r) => [r.t, r.i])), out: Record<string, Said> = {};
  await inParts([...page.keys()], 25, async (titles) => {
    for (let tries = 1; ; tries++) {
      const r = await fetch("https://en.wikipedia.org/w/api.php", { method: "POST", headers: { "User-Agent": "catalogue-import/1.0 (Node.js)" },
        body: new URLSearchParams({ action: "query", titles: titles.join("|"), prop: "revisions", rvprop: "content", rvslots: "main", redirects: "1", format: "json", formatversion: "2", maxlag: "5" }) });
      if (!r.ok) {
        if (tries > 6) throw new Error(`Wikipedia answers ${r.status}`);
        await new Promise((done) => setTimeout(done, 1000 * Math.max(3, Number(r.headers.get("retry-after")) || 0) * tries));
        continue;
      }
      const { query } = (await r.json()) as { query: Record<"normalized" | "redirects", { from: string; to: string }[] | undefined> & { pages: { title: string; revisions?: { slots: { main: { content: string } } }[] }[] } };
      const from = new Map([...(query.normalized ?? []), ...(query.redirects ?? [])].map((x) => [x.to, x.from]));
      for (const p of query.pages) {
        const text = p.revisions?.[0]?.slots.main.content;
        let title = p.title;
        while (!page.has(title) && from.has(title)) title = from.get(title)!;
        if (!text || !page.has(title)) continue;
        const plain = text.replace(/<ref[\s\S]*?(<\/ref>|\/>)/g, "").replace(/\{\{cite[\s\S]*?\}\}/gi, "");
        out[page.get(title)!] = { concert: (plain.match(/\bconcerts?\b/gi) ?? []).length, head: /^=+[^=\n]*\b(concerts?|music|entertainment)\b[^=\n]*=+/im.test(plain), cat: /\[\[Category:[^\]]*music venues/i.test(text) };
      }
      return;
    }
  });
  return out;
});
const HALL = /concert hall|music venue|jazz club|live house|music club|outdoor concert|Zénith|philharmonic|sylvan theater/i, CLUB = /nightclub|discoth|techno club/i;
const STAGE = /event venue|^venue$|music|performance hall|performing arts|amphitheatre|sylvan|convention center/i, SHOWS = /performing arts|performance hall|event venue|music/i, NO_STAGE = /festival|school|archaeolog|museum/i;
function hasConcerts(q: string): boolean {
  const { c: kinds, ids } = pool[q], is = classes[q] ?? [];
  if (kinds.includes("venue")) return is.some((x) => HALL.test(x)) || (is.some((x) => CLUB.test(x)) && ids.length > 0);
  if (isGround(q)) {
    const t = said[q], arena = kinds.includes("arena");
    return events[q] >= 2 || !!t && (t.cat || t.concert >= (arena ? 2 : 5) || (t.concert >= 3 && t.head)) || (arena && onSetlists(q));
  }
  return !kinds.length && is.some((x) => STAGE.test(x)) && !is.some((x) => NO_STAGE.test(x)) && (onSetlists(q) || is.some((x) => SHOWS.test(x)));
}

const uses = new Map<string, Set<string>>(), addUse = (q: string, key: string) => { const at = uses.get(q) ?? new Set(); at.add(key); uses.set(q, at); };
for (const [q, s] of Object.entries(sports)) {
  // Clubs with every sport there is say nothing about the ground: they made a judo hall of Camp Nou.
  const clubs = Object.keys(s.club), many = clubs.length > 6;
  const sure = SPORTS.filter(([, re]) => s.c.some((x) => re.test(x)) || (s.own.some((x) => re.test(x)) && !many && clubs.some((x) => re.test(x))));
  for (const [key] of sure.length ? sure : SPORTS.filter(([, re]) => s.own.some((x) => re.test(x)))) addUse(q, key);
}
for (const q of enough) if (hasConcerts(q)) addUse(q, "artist");
// By hand: what the sources don't say, and the grounds that people picked before (rugby, Test cricket, the big leagues).
const byHand = new Map<string, { country?: string; at?: { lat: number; lng: number } }>();
for (const line of (await readFile(path.join(here, "venue-extras.tsv"), "utf8")).split("\n")) {
  const [q, key, , country, spot] = line.split("\t");
  if (!/^Q\d+$/.test(q)) continue;
  addUse(q, key);
  const [lat, lng] = (spot ?? "").split(",").map(Number);
  if (country || spot) byHand.set(q, { country, ...(spot && { at: { lat, lng } }) });
}
// Who has a home there (venue-homes.tsv): a list has the homes of its sport, a guest only comes on it for who saw it there.
const guests = new Map<string, Set<string>>();
for (const line of (await readFile(path.join(here, "venue-homes.tsv"), "utf8")).split("\n")) {
  const [q, key, how] = line.split("\t");
  if (!/^Q\d+$/.test(q)) continue;
  addUse(q, key);
  if (how === "guest") guests.set(q, (guests.get(q) ?? new Set()).add(key));
}
// A city or a festival is no venue, though a music site has it as one.
for (const q of ["Q1345", "Q10285"]) uses.delete(q);

// 4. Theatres keep their own file with its remarks; here they only get their other lists.
const theatres = JSON.parse(await readFile(path.join(here, "theatres.json"), "utf8")) as WaitingFile;
const theatre = new Map(theatres.things.map((t) => [t.key, t]));

// 5. Names, places, cities and seats, as for theatres.
const pages = new Map((await perItem([...uses.keys()].filter((q) => !pool[q]), "?i wikibase:sitelinks ?n")).map((r) => [r.i, Number(r.n)]));
const facts = await readFacts(new Map([...uses.keys()].map((q) => [q, pool[q]?.n ?? pages.get(q) ?? 0])));
const seats = new Map<string, number>();
for (const { i, v } of await perItem([...uses.keys()], "?i wdt:P1083 ?v")) seats.set(i, Math.max(seats.get(i) ?? 0, Number(v)));
const LANGUAGES = ["mul", "nl", "de", "fr", "es", "it"], local = new Map<string, { name: string; order: number }>();
for (const { i, l, g } of await perItem([...facts.items.values()].filter((x) => !x.name).map((x) => x.id), "?i rdfs:label ?l BIND(LANG(?l) AS ?g)")) {
  const at = LANGUAGES.indexOf(g), order = at < 0 ? LANGUAGES.length : at;
  if (order < (local.get(i)?.order ?? 99)) local.set(i, { name: l, order });
}
// What was picked by hand before keeps its own source and key, or it would come in twice: the Royal Albert Hall.
const known = new Map<string, { source: string; key: string }>();
for (const name of await readdir(path.join(here, "../built"))) {
  const bundle = JSON.parse(await readFile(path.join(here, "../built", name), "utf8")) as Partial<Bundle>;
  for (const e of bundle.entities ?? []) if (e.qid && e.importKey) known.set(e.qid, { source: bundle.source ?? CURATED, key: e.importKey });
}
const found: Found[] = [], rows: { thing: WaitingThing; found: Found }[] = [];
for (const item of facts.items.values()) {
  const name = item.name ?? local.get(item.id)?.name, fixed = byHand.get(item.id), at = fixed?.at ?? wd.coordinates(item), territory = territoryOf(item, facts.above);
  const countries = fixed?.country ? [fixed.country] : territory ? [territory] : [...new Set(wd.values(item, "P17").flatMap((id) => facts.isoByCountry.get(id) ?? []))];
  // Without a spot or one country nobody can find it.
  if (!name || !at || countries.length !== 1) continue;
  const closed = wd.hasEnded(item), capacity = seats.get(item.id);
  const thing: WaitingThing = {
    ...(known.get(item.id) ?? { source: WIKIDATA, key: item.id }), qid: item.id, name, place: "", lat: at.lat, lng: at.lng, countries, city: null, aliases: item.aliases,
    attributes: { ...(capacity && capacity >= 50 && { capacity }), ...(closed && { closed: "yes" }) }, score: facts.known.get(item.id) ?? 0, tags: closed ? ["closed"] : [], group: item.name ? undefined : "local",
  };
  const spot = { item, at, country: countries[0] };
  found.push(spot);
  rows.push({ thing, found: spot });
}
const cities = unknownCities(facts, found);
const cityOf = cityFinder({ ...facts, cities: [...facts.cities, ...cities.map((c) => ({ ...c, countries: [c.country], names: new Set([c.name]) }))] });
const countryName = new Intl.DisplayNames("en", { type: "region" });
for (const { thing, found: spot } of rows) {
  const city = cityOf(spot.item, spot.at, spot.country);
  if (city && !NOT_LINKED.has(city.qid)) thing.city = city.qid;
  thing.place = [city?.name, countryName.of(thing.countries[0])].filter(Boolean).join(", ");
}
rows.sort((a, b) => b.thing.score - a.thing.score || a.thing.key.localeCompare(b.thing.key));

const FILES: { use: string; file: string; key: string; name: string; description: string; such: string; /** Thousands, so it opens on what somebody logged. */ yoursFirst?: true }[] = [
  { use: "artist", file: "concert-venues", key: "concert_venues", name: "Concert venues", description: "Concert halls, clubs and arenas.", such: "CBGB", yoursFirst: true },
  { use: "football", file: "football-venues", key: "football_venues", name: "Football venues", description: "Where football clubs and countries play at home.", such: "Highbury", yoursFirst: true },
  // The key of the hand-picked list it takes the place of.
  { use: "rugby", file: "rugby-venues", key: "rugby_stadiums", name: "Rugby venues", description: "Where rugby clubs and countries play at home.", such: "Lansdowne Road" },
  { use: "cricket", file: "cricket-venues", key: "cricket_venues", name: "Cricket venues", description: "Where cricket clubs and countries play at home.", such: "an old ground" },
  { use: "basketball", file: "basketball-venues", key: "basketball_venues", name: "Basketball venues", description: "Where basketball teams play at home.", such: "the Boston Garden" },
  { use: "ice_hockey", file: "ice-hockey-venues", key: "ice_hockey_venues", name: "Ice hockey venues", description: "Where ice hockey teams play at home.", such: "the Boston Garden" },
  { use: "american_football", file: "american-football-venues", key: "american_football_venues", name: "American football venues", description: "Where American football teams play at home.", such: "the Astrodome" },
  { use: "baseball", file: "baseball-venues", key: "baseball_venues", name: "Baseball venues", description: "Where baseball teams play at home.", such: "Ebbets Field" },
];
const builtAt = new Date().toISOString();
const write = (name: string, file: WaitingFile) => writeFile(path.join(here, `${name}.json`), JSON.stringify(file));
for (const f of FILES) {
  const things = rows.filter(({ thing }) => uses.get(thing.qid!)?.has(f.use)).map(({ thing }): WaitingThing => (guests.get(thing.qid!)?.has(f.use) ? { ...thing, hosts: true } : thing)), needed = new Set(things.map((t) => t.city));
  await write(f.file, {
    key: f.key, name: f.name, source: "Wikidata and Wikipedia", credit: WIKIDATA_CREDIT, builtAt, score: "Wikipedia pages", order: "near", description: f.description, category: { key: "stadium" }, under: f.use, yoursFirst: f.yoursFirst, takesHosts: true,
    questions: [
      { key: "pages", kind: "score", label: "Wikipedia pages, at least", options: [2, 3, 5], start: 2 },
      { key: "closed", kind: "tag", label: "Closed venues", on: "Keep, marked closed", off: "Leave off", start: "on", things: "closed venues", such: f.such },
    ],
    groups: [{ key: "local", label: "No name in English", on: "Use local name", start: "on" }],
    cities: cities.filter((c) => needed.has(c.qid)), things,
  });
  console.log(`${f.name}: ${things.length}, ${things.filter((t) => t.hosts).length} only for who saw it there, ${things.filter((t) => t.tags?.length).length} closed, ${things.filter((t) => t.group).length} without an English name`);
}
// Theatres are venues too: the same kind of thing, on a list under Theatre.
await write("theatres", { ...theatres, builtAt: theatres.builtAt, order: "near", category: { key: "stadium" }, under: "musical", yoursFirst: true, things: theatres.things.map((t) => (t.qid && known.has(t.qid) ? { ...t, ...known.get(t.qid)! } : t)) });
console.log(`Theatres: ${theatres.things.length}; ${new Set([...rows.map((r) => r.thing.key), ...theatre.keys()]).size} venues together`);
