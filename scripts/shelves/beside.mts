import { setTimeout as sleep } from "node:timers/promises";
import { isDeepStrictEqual } from "node:util";
import type { Client } from "pg";
import type { CityLinks } from "../import/city-links.mts";
import { oneAnswer } from "../import/one-answer.mts";
import { CURATED, WIKIDATA, type Bundle } from "../import/types.mts";
import { bucket, type Bucket } from "../places/bucket.mts";
import { filed, stateOf, type Kept, type State } from "./build.mts";
import { back, type Patch } from "./shelve.mts";

/** What a load or a hand-in does with lists that are mostly in files: only what changed comes back into the database (README). */

/** The files as anybody can read them. Nothing is ever saved through this one, so a trial on a copy can't change them. */
export const readOnly = (url = process.env.SUPABASE_URL ?? "https://sxqaoithdivwygfomkjy.supabase.co"): Bucket => ({
  async get(path) { const res = await fetch(`${url}/storage/v1/object/public/shelves/${path}`); return res.ok ? Buffer.from(await res.arrayBuffer()) : null; },
  async ready() {}, async put() {}, async list() { return []; }, async remove() {},
});
/** With the key files can be made too, but never beside a database that isn't the live one. */
export const filesFor = (db: Client): { files: Bucket; saves: boolean } => {
  const local = ["localhost", "127.0.0.1"].includes(db.host);
  return process.env.SUPABASE_SECRET_KEY && process.env.SUPABASE_URL && !local ? { files: bucket("shelves"), saves: true } : { files: readOnly(), saves: local };
};
/** One load at a time, for as long as the connection lasts. Asked again and again, because waiting inside the database can take longer than it allows. */
export async function alone(db: Client): Promise<void> {
  while (!(await db.query<{ yes: boolean }>("select pg_try_advisory_lock(hashtext('catalogue-load')) as yes")).rows[0].yes) await sleep(5_000);
}
/** Every list that has files. */
export async function shelvesOf(db: Client): Promise<(State & { slug: string })[]> {
  if (!(await db.query("select 1 from pg_catalog.pg_class where oid = to_regclass('public.shelves')")).rowCount) return [];
  const { rows } = await db.query<{ list: string; slug: string }>("select h.list_id::text as list, l.slug from public.shelves h join public.lists l on l.id = h.list_id order by 1");
  const all: (State & { slug: string })[] = [];
  for (const r of rows) { const s = await stateOf(db, r.list); if (s) all.push({ ...s, slug: r.slug }); }
  return all;
}
const nameOf = (source: string, key: string) => `${source}|${key}`;

/** Things that a file is about and that are only in our files come back first: it looks for them in the database. */
export async function bringBack(db: Client, things: { source: string; key: string }[], /** An update of this list: then all of it, because the update also looks for what left the source. */ list?: string, files = filesFor(db).files): Promise<number> {
  const wanted = new Set(things.map((t) => nameOf(t.source, t.key)));
  let n = 0;
  for (const s of await shelvesOf(db)) n += await back(db, files, s.list, (k) => s.slug === list || wanted.has(nameOf(k.source, k.key)));
  return n;
}

export type Beside = { list: string; /** Still the same, or only another name or detail. */ stay: number; /** Those get new files. */ patch: Patch; /** Moved, or gone from the source: a load looks after them as always. */ back: Set<number> };

/**
 * Leaves out of a load what stands in the files and didn't change. `bundles` and `links` come back without those. Changes
 * nothing in the database; `patch` and `back` say what is left to do.
 */
export async function besideLoad(db: Client, files: Bucket, bundles: Bundle[], links: CityLinks["links"], /** New files can be made. Otherwise what has another name comes back too. */ saves = true): Promise<{ bundles: Bundle[]; links: CityLinks["links"]; lists: Beside[] }> {
  const lists: Beside[] = [];
  for (const s of await shelvesOf(db)) {
    const rows = (await filed(files, s)).map((f) => f.kept), at = new Map(rows.map((k) => [nameOf(k.source, k.key), k])), patch: Patch = new Map(), gone = new Set<number>();
    const { rows: [list] } = await db.query<{ key: string }>("select c.key from public.lists l join public.catalogues c on c.id = l.catalogue_id where l.id = $1", [s.list]);
    const { rows: known } = await db.query<{ id: string; kind: string; code: string; now: string }>(`
      select e.id, t.key as kind, e.natural_key as code, public.resolve_entity(e.id) as now from public.entities e join public.entity_types t on t.id = e.entity_type_id
      where (t.key in ('country', 'territory') and e.source = 'iso3166') or (t.key = 'city' and e.source = $1)`, [WIKIDATA]);
    const idOf = new Map(known.map((p) => [`${p.kind === "city"}|${p.code}`, Number(p.now)])), lands = new Set(known.filter((p) => p.kind !== "city").map((p) => Number(p.now))), cities = new Set(known.filter((p) => p.kind === "city").map((p) => Number(p.now)));
    // Another city than before. A link that a load leaves out because it is far away was no city before either.
    const cityOf = new Map<string, Set<number>>();
    for (const l of links) {
      const name = nameOf(l.source, l.key);
      if (at.has(name)) cityOf.set(name, new Set([...(cityOf.get(name) ?? []), ...l.cities.flatMap((q) => idOf.get(`true|${q}`) ?? [])]));
    }
    if (links.length) for (const [name, k] of at) {
      const linked = cityOf.get(name) ?? new Set<number>();
      if ([...linked].some((c) => !k.edges.includes(c)) || k.edges.some((c) => cities.has(c) && !linked.has(c))) gone.add(k.id);
    }
    bundles = bundles.map((b) => {
      if (b.catalogueKey !== list.key) return b;
      const seen = new Set<string>();
      const entities = b.entities.filter((e) => {
        const name = nameOf(e.importKey ? b.source ?? CURATED : WIKIDATA, e.importKey ?? e.qid!), k = at.get(name);
        if (!k) return true;
        seen.add(name);
        // For its city it comes back after all, so it is loaded with the rest.
        if (gone.has(k.id)) return true;
        const attributes = JSON.parse(JSON.stringify({ ...k.attributes, ...oneAnswer(e.attributes ?? {}), ...(e.qid ? { wikidata: e.qid } : {}) })) as Record<string, unknown>;
        const here = new Set(k.places.filter((p) => lands.has(p))), there = new Set(e.countries.flatMap((c) => idOf.get(`false|${c}`) ?? []));
        if (e.lat !== k.lat || e.lng !== k.lng || e.rank != null || e.whsRef || e.aliases.length || attributes.closed || here.size !== there.size || [...there].some((c) => !here.has(c))) { gone.add(k.id); return true; }
        if (e.name !== k.name || !isDeepStrictEqual(attributes, k.attributes)) { if (!saves) { gone.add(k.id); return true; } patch.set(k.id, { name: e.name, attributes }); }
        return false;
      });
      const off = new Set((b.takenOff ?? []).map((key) => nameOf(b.source ?? CURATED, key)));
      for (const [name, k] of at) if (off.has(name) || (!seen.has(name) && !k.pinned)) gone.add(k.id);
      return { ...b, entities };
    });
    links = links.filter((l) => { const k = at.get(nameOf(l.source, l.key)); return !k || gone.has(k.id); });
    lists.push({ list: s.list, stay: rows.length - gone.size, patch: new Map([...patch].filter(([id]) => !gone.has(id))), back: gone });
  }
  return { bundles, links, lists };
}
