import { isDeepStrictEqual } from "node:util";
import { setTimeout as sleep } from "node:timers/promises";
import type { Client } from "pg";
import { inSpans } from "../../src/lib/shelf/files.ts";
import type { Bucket } from "../places/bucket.mts";
import { filed, makeFiles, stateOf, type Kept } from "./build.mts";

/** The app shares a small machine with this, so after every step it gets as long for itself, half a second at least. */
const rested = async <T,>(what: () => Promise<T>): Promise<T> => {
  const start = performance.now(), got = await what();
  await sleep(process.env.HURRY === "yes" ? 0 : Math.min(5000, Math.max(500, performance.now() - start)));
  return got;
};
const newRelease = () => new Date().toISOString().replace(/\D/g, "").slice(0, 14);

/** What a load brought for things that are only in the files. */
export type Patch = Map<number, { name: string; attributes: Record<string, unknown> }>;

/** A place that goes straight into the files. country: ISO code; city: Wikidata id, when it is one of ours. */
export type Straight = { source: string; key: string; name: string; lat: number; lng: number; country: string; city: string | null; attributes: Record<string, unknown> };

/** Those of `places` that are nowhere yet, as they would have come out of the database: with a number, their country, state and city. */
async function asKept(db: Client, list: string, places: Straight[], before: Kept[]): Promise<Kept[]> {
  const filed = new Set(before.map((k) => `${k.source} ${k.key}`)), seen = new Set<string>(), fresh: Straight[] = [];
  for (const p of places) {
    const id = `${p.source} ${p.key}`;
    if (!p.source || !p.key || !p.name.trim() || !(Math.abs(p.lat) <= 90 && Math.abs(p.lng) <= 180) || seen.has(id)) throw new Error(`${id}: not complete, or twice`);
    seen.add(id);
    if (!filed.has(id)) fresh.push(p);
  }
  const { rows: [about] } = await db.query<{ type: number }>("select c.entity_type_id as type from public.lists l join public.catalogues c on c.id = l.catalogue_id where l.id = $1", [list]);
  const out: Kept[] = [];
  for (let i = 0; i < fresh.length; i += 2000) out.push(...await rested(async () => {
    const part = fresh.slice(i, i + 2000);
    const { rows } = await db.query<{ n: string; id: string; slug: string; country: string | null; edges: string[] }>(`
      select x.n, nextval(pg_get_serial_sequence('public.entities', 'id')) as id, public.slugify(x.name) as slug, c.id as country,
        array(select distinct v from unnest(array[c.id, public.resolve_entity(t.id), case when x.country = 'US' then public.state_at(x.lat, x.lng) end]) v where v is not null order by 1) as edges
      from jsonb_to_recordset($1) x(n int, name text, source text, key text, lat float8, lng float8, country text, city text)
      left join public.entities c on c.source = 'iso3166' and c.natural_key = x.country
      left join public.entities t on t.source = 'wikidata' and t.natural_key = x.city
      where not exists (select 1 from public.entities e where e.source = x.source and e.natural_key = x.key)`, [JSON.stringify(part.map(({ name, source, key, lat, lng, country, city }, n) => ({ n, name, source, key, lat, lng, country, city })))]);
    return rows.map((r): Kept => {
      const p = part[Number(r.n)];
      if (!r.country) throw new Error(`${p.name}: ${p.country} is no country of ours`);
      return { id: Number(r.id), list: Number(list), type: about.type, name: p.name, slug: r.slug, source: p.source, ref: null, key: p.key, lat: p.lat, lng: p.lng, attributes: p.attributes, edges: r.edges.map(Number), places: [], pinned: false, made: new Date().toISOString() };
    });
  }));
  return out;
}

/** Makes the files of a list anew and tells the database. What was only in the files stays there, with its places as they are now. */
export async function make(db: Client, to: Bucket, list: string, patch: Patch = new Map(), release = newRelease(), straight: Straight[] = []): Promise<{ things: number; bytes: number; added: number }> {
  await to.ready();
  const old = await stateOf(db, list), before = old ? (await filed(to, old)).map((f) => f.kept) : [];
  // A newer file of places can know the name of one that is in the files already.
  const newer = new Map(straight.map((p) => [`${p.source} ${p.key}`, p]));
  for (const k of before) {
    const p = newer.get(`${k.source} ${k.key}`);
    if (p && !(p.name === k.name && isDeepStrictEqual(p.attributes, k.attributes))) patch.set(k.id, { name: p.name, attributes: p.attributes });
  }
  if (patch.size) {
    const { rows } = await db.query<{ id: string; slug: string }>("select id, public.slugify(name) as slug from unnest($1::bigint[], $2::text[]) x(id, name)", [[...patch.keys()], [...patch.values()].map((p) => p.name)]);
    const slugs = new Map(rows.map((r) => [Number(r.id), r.slug]));
    for (const k of before) { const p = patch.get(k.id); if (p) Object.assign(k, p, { slug: slugs.get(k.id) }); }
  }
  const added = straight.length ? await asKept(db, list, straight, before) : [];
  const { head, files, ids, things } = await makeFiles(db, list, [...before, ...added], release);
  if (!things.length) throw new Error("Nothing on this list can leave the database");
  const paths = [...files.keys()];
  for (let i = 0; i < paths.length; i += 8) await Promise.all(paths.slice(i, i + 8).map((p) => to.put(p, files.get(p)!, 31_536_000)));
  await db.query("begin");
  try {
    // Somebody ticked one meanwhile: then it is in the database, and shelf_open() sees that. Another release meanwhile: start again.
    const now = await db.query("select release from public.shelves where list_id = $1 for update", [list]);
    if ((now.rows[0]?.release ?? null) !== (old?.release ?? null)) throw new Error("Somebody else made new files at the same time");
    await db.query("select public.shelf_open($1, $2, $3::bigint[], $4::bigint[])", [list, release, ids, head.places.map((p) => p[0])]);
    if (added.length) await db.query("update public.shelves set things = things + $2 where list_id = $1", [list, added.length]);
    const { off } = (await stateOf(db, list))!, count = new Map<number, number>();
    for (const k of things) if (!inSpans(off, k.id)) for (const p of k.places) count.set(p, (count.get(p) ?? 0) + 1);
    await db.query("select public.shelf_recount($1, $2::bigint[], $3::int[])", [list, [...count.keys()], [...count.values()]]);
    await db.query("commit");
  } catch (e) { await db.query("rollback"); throw e; }
  // The files before stay for whoever is still reading them.
  for (const r of await to.list(list)) if (r !== release && r !== old?.release) {
    const inside = await to.list(`${list}/${r}`), backs = await to.list(`${list}/${r}/back`);
    await to.remove([...inside.filter((f) => f.endsWith(".gz")).map((f) => `${list}/${r}/${f}`), ...backs.map((f) => `${list}/${r}/back/${f}`)]);
  }
  return { things: things.length, bytes: [...files.values()].reduce((n, b) => n + b.length, 0), added: added.length };
}

/** Puts new places straight into the files of a list, so that a list of thousands never fills the database first. Those we have already stay as they are. */
export const add = (db: Client, to: Bucket, list: string, places: Straight[]) => make(db, to, list, new Map(), newRelease(), places);

/** Takes out of the database what is in the files, a few hundred at a time. Only once every server knows the files: see README. */
export async function away(db: Client, to: Bucket, list: string, most = Infinity): Promise<number> {
  const s = await stateOf(db, list);
  if (!s) throw new Error("Make the files first");
  const { rows } = await db.query<{ id: string }>("select r as id from public.shelf_ready($1) r join public.shelves h on h.list_id = $1 and h.off @> r order by 1", [list]);
  let gone = 0;
  for (let i = 0; i < rows.length && gone < most; i += 500) {
    gone += await rested(async () => Number((await db.query("select public.shelf_step($1, $2::bigint[]) as n", [list, rows.slice(i, i + 500).map((r) => r.id)])).rows[0].n));
    if (i % 5000 === 0) console.log(`${gone} of ${rows.length}`);
  }
  return gone;
}

/** Brings things back into the database: all of them, or those that `which` says. */
export async function back(db: Client, from: Bucket, list: string, which: (k: Kept) => boolean = () => true): Promise<number> {
  const s = await stateOf(db, list);
  if (!s) return 0;
  const rows = (await filed(from, s)).filter((f) => which(f.kept));
  for (let i = 0; i < rows.length; i += 200) await rested(async () => {
    const part = rows.slice(i, i + 200);
    // Signed again, because a copy of the database has another secret than the one that made these files.
    await db.query("select public.off_shelf(array_agg(x order by o), array_agg(public.shelf_mark(x) order by o)) from unnest($1::text[]) with ordinality u(x, o)", [part.map((p) => p.row)]);
  });
  return rows.length;
}

/** What is wrong with a shelf: nothing, when all is well. */
export async function check(db: Client, from: Bucket, list: string): Promise<string[]> {
  const s = await stateOf(db, list);
  if (!s) return ["There are no files"];
  const rows = await filed(from, s), wrong: string[] = [];
  const { rows: [now] } = await db.query("select h.things, z.members, (select count(*)::int from public.list_members m where m.list_id = h.list_id and not m.excluded and not exists (select 1 from public.list_waiting w where w.list_id = m.list_id and w.entity_id = m.entity_id)) as here from public.shelves h join public.list_sizes z on z.list_id = h.list_id where h.list_id = $1", [list]);
  if (now.things !== rows.length) wrong.push(`${rows.length} only in the files, the database says ${now.things}`);
  if (now.members !== now.here + now.things) wrong.push(`The list says ${now.members} things, there are ${now.here + now.things}`);
  const both = await db.query("select count(*)::int as n from public.entities where id = any ($1::bigint[])", [rows.map((r) => r.kept.id)]);
  if (both.rows[0].n) wrong.push(`${both.rows[0].n} things are in both`);
  const { rows: off } = await db.query("select count(*)::int as n from public.list_place_counts c full join public.part_sizes p using (list_id, place_id) where list_id = $1 and c.members is distinct from p.members", [list]);
  if (off[0].n) wrong.push(`${off[0].n} places have a wrong count`);
  return wrong;
}
