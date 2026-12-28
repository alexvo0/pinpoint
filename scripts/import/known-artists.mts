import { Client } from "pg";
import { perItem } from "./catalogues/museums.mts";
import { allMigrations, connection } from "./connection.mts";
import { saveNames } from "../names/save.mts";
import * as wd from "./wikidata.mts";

/**
 * Fills `known_artists` and the files that the app searches (scripts/names): every artist with a page at MusicBrainz that a Wikipedia writes about. Only names to search in, from Wikidata (CC0); see the migration that makes the table.
 *   node scripts/import/known-artists.mts          (DATABASE_URL, SUPABASE_URL and SUPABASE_SECRET_KEY; without --apply it only counts)
 */
const MUSIC = /\b(sing\w*|rapper|dj|drag|disc jockey|songwriter|guitarist|drummer|bassist|vocal\w*|band|duo|trio|quartet|group|ensemble|music\w*|composer|record producer|soprano|mezzo\w*|tenor|baritone|conductor|pianist|violinist|cellist|organist|\w*phonist|orchestra|choir|idol|entertainer|rock|pop|hip.?hop|jazz|blues|metal|techno|artist|mc|project|collective|troubadour|chansonnier)\b/i;
/** Has a page at MusicBrainz, for a book or a speech: without a word about music they are not somebody to see. */
const known = new Map<string, number>();
const add = async (where: string) => {
  for (const r of await wd.sparql(`SELECT DISTINCT ?i ?n WHERE { ${where} }`)) known.set(r.i, Number(r.n));
  console.log(`${known.size} after ${where}`);
};
/** One number of pages at a time, the fullest ones first: the service gives up on all at once. */
const PAGED = "?i wikibase:sitelinks ?n ; wdt:P434 [] .";
for (let n = 1; n <= 12; n++) await add(`VALUES ?n { ${n} } ${PAGED}`);
await add(`${PAGED} FILTER(?n >= 13)`);
const ids = [...known.keys()];
const english = async (what: string) => new Map((await perItem(ids, `?i ${what} ?t FILTER(LANG(?t) IN ("en", "mul")) BIND(LANG(?t) AS ?g)`))
  .sort((a, b) => Number(a.g === "en") - Number(b.g === "en")).map((r) => [r.i, r.t]));
const names = await english("rdfs:label"), about = await english("schema:description");

const rows = ids.flatMap((id) => {
  const name = names.get(id), said = about.get(id) ?? "";
  if (!name || name.length > 120 || !/\p{Script=Latin}|\d/u.test(name) || (said && !MUSIC.test(said))) return [];
  return [{ qid: Number(id.slice(1)), name, about: said ? (said[0].toUpperCase() + said.slice(1)).slice(0, 60) : null, pages: known.get(id)! }];
});
console.log(`${rows.length} artists to know by name`);

if (process.argv.includes("--apply")) {
  const db = new Client(await connection());
  await db.connect();
  try {
    await allMigrations(db);
    await db.query("begin");
    await db.query("set local statement_timeout = '10min'");
    const had = (await db.query<{ n: number }>("select count(*)::int as n from public.known_artists")).rows[0].n;
    // A third gone is a fault at the source or in ours, never news.
    if (rows.length < had * 0.7) throw new Error(`Only ${rows.length} artists instead of ${had}`);
    await db.query("create temp table incoming (qid int primary key, name text, about text, pages int) on commit drop");
    for (let i = 0; i < rows.length; i += 10_000) {
      await db.query("insert into incoming select * from jsonb_to_recordset($1) as x(qid int, name text, about text, pages int) on conflict do nothing", [JSON.stringify(rows.slice(i, i + 10_000))]);
    }
    // Only what differs is written: rewriting everything makes the app wait.
    await db.query("delete from public.known_artists k where not exists (select 1 from incoming i where i.qid = k.qid)");
    const done = await db.query(`insert into public.known_artists as k (qid, name, plain, about, pages)
      select qid, name, public.plain_artist(name), about, least(pages, 32000) from incoming
      on conflict (qid) do update set name = excluded.name, plain = excluded.plain, about = excluded.about, pages = excluded.pages
      where (k.name, k.about, k.pages) is distinct from (excluded.name, excluded.about, excluded.pages)`);
    await db.query("select public.count_names()");
    await db.query("commit");
    console.log(`${done.rowCount} written`);
    console.log(await saveNames(db, "artists", rows.map(({ about, ...r }) => ({ ...r, kind: 5, by: about, year: null }))));
  } finally {
    await db.end();
  }
}
