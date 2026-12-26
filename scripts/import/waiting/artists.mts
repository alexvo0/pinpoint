import { writeFile } from "node:fs/promises";
import path from "node:path";
import { perItem } from "../catalogues/museums.mts";
import { WIKIDATA, WIKIDATA_CREDIT } from "../types.mts";
import * as wd from "../wikidata.mts";
import { genresOf } from "./genres.mts";
import type { WaitingFile, WaitingThing } from "./types.mts";

/**
 * Singers, bands, DJs and rappers, to look at in the back-end, so a concert can be of an artist we have. Writes the file
 * that hand-in.mts takes.
 *   node scripts/import/waiting/artists.mts
 * Artists get no country as a place: seeing one would then tick the country they come from. It is kept in `from`.
 */
const OUT = path.join(import.meta.dirname, "artists.json");
/** The fewest Wikipedia pages somebody can pick in the back-end. */
const MIN_PAGES = 20;
/**
 * Where the test users are. Fewer Wikipedias write about their artists, even ones who fill halls: from NEAR_MIN pages
 * their pages count NEAR_TIMES, and never less than NEAR_FLOOR, so they are on at the start.
 */
const NEAR = new Set(["NL", "BE", "ZA"]), NEAR_TIMES = 3, NEAR_MIN = 4, NEAR_FLOOR = 25;
/** Musical group, with everything below it. */
const GROUP = "Q215380";
/** Singer, rapper, disc jockey (with everything below), and the instruments people go and hear. */
const SINGING = ["Q177220", "Q2252262", "Q130857", "Q488205"];
const PLAYING = ["Q639669", "Q855091", "Q386854", "Q584301", "Q486748", "Q1259917"];
const MUSIC = /\b(sing\w*|musician|rapper|rap |dj|disc jockey|songwriter|guitarist|drummer|bassist|vocalist|band|duo|trio|group|ensemble|entertainer|pianist|violinist|record producer|chansonnier|music|music\w+|soprano|mezzo\w*|tenor|baritone|composer|conductor|organist|cellist|\w+phonist|trumpeter|sitar|keyboard|percussionist|harpist|flautist|vocal\w*|idol|collective|project)\b/i;
const ELSE = /\b(actor|actress|politician|model|footballer|comedian|presenter|writer|author|poet|director|journalist|wrestler|boxer|youtuber|personality|dancer|athlete|painter|activist|businessperson|businessman|physician|lawyer|priest|monarch|king|football|filmmaker|philosopher|novelist|mayor|chancellor|diplomat|instructor|criminal|nun|cyclist|scientist|chef|designer|architect|surgeon|anthropologist|chemist|economist|historian|engineer|queen consort|president)\b/i;
const CLASSICAL = /\b(classical|opera|operatic|soprano|mezzo\w*|tenor|baritone|contralto|countertenor|conductor|orchestra|choir|philharmonic|string quartet)\b/i;
/** These are classical too, unless the description also says they sing or produce: Aretha Franklin was a pianist. */
const WRITES_OR_PLAYS = /\b(composer|pianist|violinist|cellist|organist)\b/i, SINGS = /\b(singer|songwriter|rapper|record producer|dj)\b/i;
const POPULAR = /\b(pop|rock|jazz|rapper|hip.?hop|singer-songwriter|soul|country|folk|metal|dj|electronic|reggae|blues)\b/i;

const known = new Map<string, number>(), groups = new Set<string>();
const add = (rows: Record<string, string>[], group: boolean) => {
  for (const r of rows) { known.set(r.i, Number(r.n)); if (group) groups.add(r.i); }
};
const below = async (ids: string[]) => (await wd.sparql(`SELECT DISTINCT ?t WHERE { VALUES ?c { ${ids.map((id) => `wd:${id}`).join(" ")} } ?t wdt:P279* ?c }`)).map((r) => r.t);
const found = async (property: string, values: string[], min: number, extra = "") => {
  const rows: Record<string, string>[] = [];
  for (let i = 0; i < values.length; i += 20) {
    rows.push(...(await wd.sparql(`SELECT DISTINCT ?i ?n WHERE { VALUES ?v { ${values.slice(i, i + 20).map((v) => `wd:${v}`).join(" ")} } ?i wdt:${property} ?v ; wikibase:sitelinks ?n . FILTER(?n >= ${min}) ${extra} }`)));
  }
  console.log(`${property} at least ${min}: ${rows.length}`);
  return rows;
};
const groupTypes = await below([GROUP]), jobs = [...new Set([...(await below(SINGING)), ...PLAYING])];
add(await found("P31", groupTypes, MIN_PAGES), true);
add(await found("P106", jobs, MIN_PAGES), false);
console.log(`${known.size} with ${MIN_PAGES} pages or more`);
// Netherlands, Belgium and South Africa again, with fewer pages.
for (const country of ["Q55", "Q31", "Q258"]) add(await found("P31", groupTypes, NEAR_MIN, `?i wdt:P495 wd:${country} .`), true);
// People are asked for by their page at MusicBrainz or Spotify: by occupation, the service gives up.
for (const citizen of ["Q29999", "Q31", "Q258"]) {
  add(await wd.sparql(`SELECT DISTINCT ?i ?n WHERE { ?i wdt:P27 wd:${citizen} ; wikibase:sitelinks ?n . FILTER(?n >= ${NEAR_MIN}) { ?i wdt:P434 [] } UNION { ?i wdt:P1902 [] } }`), false);
}
console.log(`${known.size} with the three countries near by`);

const items = new Map<string, wd.Item>(), ids = [...known.keys()];
for (let i = 0; i < ids.length; i += 2000) {
  for (const [id, item] of await wd.fetchItems(ids.slice(i, i + 2000), ["P31", "P27", "P495", "P569", "P570", "P434", "P1902", ...wd.END_PROPERTIES])) items.set(id, item);
  console.log(`read ${items.size} of ${ids.length}`);
}
const codes = await wd.isoCodes([...items.values()].flatMap((i) => [...wd.values(i, "P27"), ...wd.values(i, "P495")]));
const said = new Map((await perItem([...items.keys()], '?i schema:description ?d FILTER(LANG(?d) = "en")')).map((r) => [r.i, r.d]));

// Who does music as one of their jobs: a footballer who once recorded a song is not an artist.
const musical = new Set((await perItem([...items.keys()].filter((id) => !groups.has(id)), "?i wdt:P106 ?job")).filter((r) => jobs.includes(r.job)).map((r) => r.i));

const year = (v: string | undefined) => (v ? Number(/^-?\d+/.exec(v)?.[0]) || null : null);
/** What the description calls them first decides: "American actress and singer" is an actress. */
const first = (text: string, words: RegExp) => words.exec(text)?.index ?? Infinity;

const rows: WaitingThing[] = [];
for (const item of items.values()) {
  if (!item.name || item.name.length > 120) continue;
  const group = groups.has(item.id), human = wd.values(item, "P31").includes("Q5");
  if (!group && !(human && musical.has(item.id))) continue;
  const born = year(wd.values(item, "P569")[0]), died = year(wd.values(item, "P570")[0]);
  if (human && ((born !== null && born < 1900) || (died !== null && died < 1960))) continue;
  // Without a page at MusicBrainz or Spotify it is rarely somebody whose music is out.
  const mbid = wd.values(item, "P434")[0];
  if (!mbid && !wd.values(item, "P1902").length) continue;
  const description = said.get(item.id) ?? "";
  const from = [...new Set(wd.values(item, group ? "P495" : "P27").flatMap((id) => codes.get(id) ?? []))];
  const pages = known.get(item.id)!;
  const score = from.some((c) => NEAR.has(c)) ? Math.max(pages * NEAR_TIMES, NEAR_FLOOR) : pages;
  if (score < MIN_PAGES) continue;
  const elsewhere = !group && first(description, ELSE) < first(description, MUSIC);
  if (elsewhere && !MUSIC.test(description)) continue;
  const unsure = !group && !elsewhere && !MUSIC.test(description);
  const classical = !POPULAR.test(description) && (CLASSICAL.test(description) || (WRITES_OR_PLAYS.test(description) && !SINGS.test(description)));
  const gone = died !== null || wd.hasEnded(item);
  rows.push({
    source: WIKIDATA, key: item.id, qid: item.id, name: item.name,
    place: description ? description[0].toUpperCase() + description.slice(1, 90) : group ? "Band" : "Artist",
    lat: null, lng: null, countries: [], city: null,
    aliases: item.aliases.filter((a) => a.length >= 2 && a.length <= 60).slice(0, 6),
    attributes: { ...(mbid && { musicbrainz: mbid }), ...(from.length === 1 && { from: from[0] }) },
    score, tags: [...(classical ? ["classical"] : []), ...(gone ? ["gone"] : [])],
    group: elsewhere ? "other" : unsure ? "unsure" : undefined,
  });
}
rows.sort((a, b) => b.score - a.score || a.key.localeCompare(b.key));

// Where only a name shows (who you saw at a festival), two of one name can't be told apart: look at the lesser known one.
const plain = (s: string) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
const taken = new Set<string>();
for (const r of rows) {
  if (r.group) continue;
  if (taken.has(plain(r.name))) r.group = "same";
  else taken.add(plain(r.name));
}
for (const r of rows) if (r.group) r.what = r.place;

const genres = await genresOf(rows.map((r) => ({ key: r.key, description: said.get(r.key) ?? "" })));
for (const r of rows) if (genres.has(r.key)) r.attributes = { ...r.attributes, genres: genres.get(r.key) };

const file: WaitingFile = {
  key: "artists", name: "Concerts", source: "Wikidata", credit: WIKIDATA_CREDIT, builtAt: new Date().toISOString(),
  score: "Wikipedia pages (Dutch, Belgian and South African artists count for more)",
  description: "Everyone you saw live.",
  // Nobody ticks off all artists: it opens on who somebody saw, and the rest is found by searching.
  yoursFirst: true,
  category: { key: "artist" },
  questions: [
    { key: "pages", kind: "score", label: "How well known: Wikipedia pages, at least", options: [MIN_PAGES, 25, 30, 40], start: 25 },
    { key: "classical", kind: "tag", label: "Classical music", off: "Leave off", on: "Keep", start: "off", things: "classical artists and composers", such: "Luciano Pavarotti" },
    { key: "gone", kind: "tag", label: "Died or split up", on: "Keep, people saw them", off: "Leave off", start: "on", things: "artists who died and bands that split up", such: "David Bowie" },
  ],
  groups: [
    { key: "other", label: "Known for something else first", start: "off" },
    { key: "unsure", label: "May not be an artist", start: "off" },
    { key: "same", label: "Same name as a better known artist", start: "off" },
  ],
  cities: [], things: rows,
};
await writeFile(OUT, JSON.stringify(file));
for (const min of file.questions[0].kind === "score" ? file.questions[0].options : []) {
  const n = rows.filter((r) => r.score >= min);
  console.log(`at ${min}: ${n.length}, ${n.filter((r) => !r.group && !r.tags!.includes("classical")).length} on at the start`);
}
console.log(`${rows.length} written: ${file.groups.map((g) => `${g.label} ${rows.filter((r) => r.group === g.key).length}`).join(", ")}`);
const has = (list: WaitingThing[]) => `${list.filter((r) => r.attributes.genres).length} of ${list.length}`;
const onAtStart = rows.filter((r) => r.score >= 25 && !r.group && !r.tags!.includes("classical"));
console.log(`A genre: ${has(rows)}, of those on at the start ${has(onAtStart)}`);
for (const g of new Set([...genres.values()].flat())) console.log(`  ${g}: ${onAtStart.filter((r) => (r.attributes.genres as string[] | undefined)?.includes(g)).length}`);
