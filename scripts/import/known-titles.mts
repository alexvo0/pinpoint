import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { Client } from "pg";
import { perItem } from "./catalogues/museums.mts";
import { allMigrations, connection } from "./connection.mts";
import { saveNames } from "../names/save.mts";
import * as wd from "./wikidata.mts";

/**
 * Fills `known_titles` and the files that the app searches (scripts/names): films and books that at least two Wikipedias write about, series and video games from one. Only
 * names to search in, with who made it and the year to tell two of one name apart, from Wikidata (CC0); see the migration
 * that makes the table.
 *   node scripts/import/known-titles.mts          (DATABASE_URL, SUPABASE_URL and SUPABASE_SECRET_KEY; without --apply it only counts)
 *   --keep <folder>                               (keeps what was fetched there, for a next run)
 */
type Kind = { key: string; id: number; classes: string[]; least: number; /** Who made it, best first. */ by: string; /** Left out when nobody made it. */ signed?: true };
/** A title that is of two kinds goes with the first. The numbers are those of `known_titles.kind`. */
const KINDS: Kind[] = [
  // Film, short, television, animated, silent, serial, in parts; no projects, trailers or music videos.
  { key: "film", id: 1, least: 2, by: "P57", classes: ["Q11424", "Q24862", "Q506240", "Q202866", "Q17517379", "Q226730", "Q20650540", "Q1261214", "Q220898", "Q20667187", "Q98701476", "Q7751682",
    "Q98807719", "Q123126551", "Q117209498", "Q104775758", "Q112158242", "Q20442589", "Q127402430", "Q122914758", "Q29168811", "Q93204", "Q370630", "Q3585697", "Q25110269"] },
  { key: "series", id: 3, least: 1, by: "P170", classes: ["Q5398426", "Q1259759", "Q117467246", "Q63952888", "Q526877", "Q117467240", "Q113671041", "Q113687694", "Q1366112", "Q581714", "Q89273633", "Q23745",
    "Q137723542", "Q137613441", "Q7724161", "Q29982285", "Q1273568", "Q9335576", "Q113480583", "Q170238", "Q62573441", "Q23739", "Q28195059", "Q21232614", "Q140159753", "Q24855895"] },
  // With an author: without one it is mostly scripture, a law or a journal. Comics and manga are read too.
  { key: "book", id: 2, least: 2, by: "P50", signed: true, classes: ["Q7725634", "Q47461344", "Q571", "Q8261", "Q21198342", "Q14406742", "Q2831984", "Q104213567", "Q1004", "Q725377", "Q1760610", "Q20540385", "Q74262765", "Q137637896"] },
  { key: "video_game", id: 4, least: 1, by: "P178", classes: ["Q7889", "Q209163", "Q16070115", "Q848991", "Q116634", "Q1121542", "Q123002395", "Q744038", "Q65963104", "Q175173"] },
];
const at = process.argv.indexOf("--keep"), KEEP = at > 0 ? process.argv[at + 1] : null;
if (KEEP) await mkdir(KEEP, { recursive: true });
async function once<T>(name: string, make: () => Promise<T>): Promise<T> {
  if (!KEEP) return make();
  const file = path.join(KEEP, `${name}.json`);
  try { return JSON.parse(await readFile(file, "utf8")) as T; } catch { /* not fetched yet */ }
  const made = await make();
  await writeFile(file, JSON.stringify(made));
  return made;
}
/** Two questions at a time is what the service allows without getting slow. */
async function inParts<T>(all: T[], size: number, one: (part: T[]) => Promise<void>) {
  const parts: T[][] = [];
  for (let i = 0; i < all.length; i += size) parts.push(all.slice(i, i + size));
  await Promise.all([1, 2].map(async () => { for (let p = parts.shift(); p; p = parts.shift()) await one(p); }));
}

type Row = { qid: number; kind: number; name: string; maker: string | null; year: number | null; pages: number };
const rows: Row[] = [], seen = new Set<string>();
for (const k of KINDS) {
  const pages = new Map(await once(`${k.key}-ids`, async () => {
    const found = new Map<string, number>();
    // One number of pages at a time, and the large class (the first) apart: the service gives up on all at once.
    const steps = [...Array.from({ length: 6 - k.least }, (_, i) => `?n = ${k.least + i}`), "?n >= 6 && ?n < 10", "?n >= 10"];
    for (const step of steps) for (const classes of [k.classes.slice(0, 1), k.classes.slice(1)]) for (const r of await wd.sparql(`SELECT DISTINCT ?i ?n WHERE { VALUES ?c { ${classes.map((c) => `wd:${c}`).join(" ")} } ?i wdt:P31 ?c ; wikibase:sitelinks ?n . FILTER(${step}) }`)) found.set(r.i, Number(r.n));
    return [...found];
  }));
  const ids = [...pages.keys()].filter((id) => !seen.has(id));
  for (const id of ids) seen.add(id);
  // The English name, else the one for all languages; when it came out; and who made it, by id.
  const facts = await once(`${k.key}-facts`, async () => {
    const out: Record<string, { en?: string; mul?: string; year?: number; by: string[] }> = {};
    await inParts(ids, 1500, async (part) => {
      for (const r of await perItem(part, `{ ?i rdfs:label ?t FILTER(LANG(?t) IN ("en", "mul")) BIND(LANG(?t) AS ?g) } UNION { ?i wdt:P577|wdt:P580|wdt:P571 ?d BIND(YEAR(?d) AS ?y) } UNION { ?i wdt:${k.by} ?p }`)) {
        const o = (out[r.i] ??= { by: [] });
        if (r.t) o[r.g as "en" | "mul"] = r.t;
        if (r.y) o.year = Math.min(o.year ?? 9999, Number(r.y));
        if (r.p && /^Q\d+$/.test(r.p) && !o.by.includes(r.p)) o.by.push(r.p);
      }
    });
    return out;
  });
  const makers = [...new Set(Object.values(facts).flatMap((f) => f.by))];
  const people = new Map(await once(`${k.key}-by`, async () => {
    const out = new Map<string, { name: string; pages: number }>();
    await inParts(makers, 2000, async (part) => {
      for (const r of await perItem(part, '?i wikibase:sitelinks ?n ; rdfs:label ?t FILTER(LANG(?t) IN ("en", "mul")) BIND(LANG(?t) AS ?g)')) if (r.g === "en" || !out.has(r.i)) out.set(r.i, { name: r.t, pages: Number(r.n) });
    });
    return [...out];
  }));
  let nameless = 0;
  for (const id of ids) {
    const f = facts[id], name = f?.en ?? f?.mul;
    if (!name || name.length > 160 || !/\p{Script=Latin}|\d/u.test(name)) { nameless++; continue; }
    if (k.signed && !f.by.length) continue;
    // The best known two: Wikidata keeps no order of its own.
    const by = f.by.flatMap((p) => people.get(p) ?? []).sort((a, b) => b.pages - a.pages).slice(0, 2).map((p) => p.name).join(", ");
    const year = f.year && f.year > 0 && f.year < 2100 ? f.year : null;
    rows.push({ qid: Number(id.slice(1)), kind: k.id, name, maker: by ? by.slice(0, 80) : null, year, pages: pages.get(id)! });
  }
  const mine = rows.filter((r) => r.kind === k.id);
  console.log(`${k.key}: ${mine.length}, ${nameless} without a name in English, ${mine.filter((r) => r.maker).length} with a maker, ${mine.filter((r) => r.year).length} with a year`);
}
if (KEEP) await writeFile(path.join(KEEP, "rows.json"), JSON.stringify(rows));

if (process.argv.includes("--apply")) {
  const db = new Client(await connection());
  await db.connect();
  try {
    await allMigrations(db);
    await db.query("begin");
    await db.query("set local statement_timeout = '10min'");
    await db.query("create temp table incoming (qid int primary key, kind smallint, name text, maker text, year smallint, pages int) on commit drop");
    for (let i = 0; i < rows.length; i += 10_000) {
      await db.query("insert into incoming select * from jsonb_to_recordset($1) as x(qid int, kind smallint, name text, maker text, year smallint, pages int)", [JSON.stringify(rows.slice(i, i + 10_000))]);
    }
    // A third of a kind gone is a fault at the source or in ours, never news.
    const { rows: short } = await db.query<{ kind: number; had: number; now: number }>(`select h.kind, h.n::int as had, coalesce(i.n, 0)::int as now
      from (select kind, count(*) as n from public.known_titles group by 1) h left join (select kind, count(*) as n from incoming group by 1) i using (kind) where coalesce(i.n, 0) < h.n * 0.7`);
    if (short.length) throw new Error(`Far fewer than last time: ${JSON.stringify(short)}`);
    // Only what differs is written: rewriting everything makes the app wait. By name, so that a search finds its rows side by side.
    await db.query("delete from public.known_titles k where not exists (select 1 from incoming i where i.qid = k.qid)");
    const done = await db.query(`insert into public.known_titles as k (qid, kind, name, maker, year, pages)
      select qid, kind, name, maker, year, least(pages, 32000) from incoming order by public.plain_title(name)
      on conflict (qid) do update set kind = excluded.kind, name = excluded.name, maker = excluded.maker, year = excluded.year, pages = excluded.pages
      where (k.kind, k.name, k.maker, k.year, k.pages) is distinct from (excluded.kind, excluded.name, excluded.maker, excluded.year, excluded.pages)`);
    await db.query("select public.count_names()");
    await db.query("commit");
    console.log(`${done.rowCount} written`);
    console.log(await saveNames(db, "titles", rows.map(({ maker, ...r }) => ({ ...r, by: maker }))));
  } finally {
    await db.end();
  }
}
