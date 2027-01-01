import { gzipSync, gunzipSync } from "node:zlib";
import type { Client } from "pg";
import { backPath, backsPath, folder, headPath, IN_BACK, IN_PIECE, inSpans, piecePath, readSpans, slugText, sortText, type BackRow, type Backs, type ShelfHead, type ShelfPiece, type ShelfPlace, type Spans } from "../../src/lib/shelf/files.ts";
import type { Bucket } from "../places/bucket.mts";

/** A thing as it goes back into the database, see off_shelf(). places: every part it counts in. */
export type Kept = { id: number; list: number; type: number; name: string; slug: string; source: string; ref: string | null; key: string; lat: number; lng: number; attributes: Record<string, unknown>; edges: number[]; places: number[]; pinned: boolean; made: string };
export type State = { list: string; release: string; off: Spans };
export const unzip = <T,>(b: Buffer): T => JSON.parse(gunzipSync(b).toString()) as T;
const zip = (x: unknown) => gzipSync(JSON.stringify(x), { level: 9 });

export async function stateOf(db: Client, list: string): Promise<State | null> {
  const { rows } = await db.query("select release, off::text as off from public.shelves where list_id = $1", [list]);
  return rows[0] ? { list, release: rows[0].release, off: readSpans(rows[0].off) } : null;
}
/** What stands in the files and nowhere else, with the text that brings it back. */
export async function filed(from: Bucket, s: State): Promise<{ kept: Kept; row: string; mark: string }[]> {
  const open = async <T,>(path: string) => { const b = await from.get(path); if (!b) throw new Error(`${path} is not there`); return unzip<T>(b); };
  const backs = await open<Backs>(backsPath(s.list, s.release)), out: { kept: Kept; row: string; mark: string }[] = [];
  for (let n = 0; n < backs.length; n++) for (const [row, mark] of await open<BackRow[]>(backPath(s.list, s.release, n))) {
    const kept = JSON.parse(row) as Kept;
    if (!inSpans(s.off, kept.id)) out.push({ kept, row, mark });
  }
  return out;
}

const PLACES = ["continent", "country", "territory", "state", "city"];

/** The files of a list, from what may leave the database and what left before. Changes nothing. */
export async function makeFiles(db: Client, list: string, before: Kept[], release: string): Promise<{ head: ShelfHead; files: Map<string, Buffer>; ids: number[]; things: Kept[] }> {
  const { rows: here } = await db.query<Kept & { id: string; edges: string[] }>(`
    select e.id, e.entity_type_id as type, e.canonical_name as name, e.slug, e.source, e.source_ref as ref, e.natural_key as key, e.lat, e.lng, e.attributes, e.created_at::text as made, m.pinned,
      array(select g.parent_id from public.containment_edges g where g.child_id = e.id order by 1) as edges
    from public.shelf_ready($1) r join public.entities e on e.id = r join public.list_members m on m.list_id = $1 and m.entity_id = r`, [list]);
  const all: Kept[] = [...before, ...here.map((r) => ({ ...r, id: Number(r.id), list: Number(list), edges: r.edges.map(Number) }))];
  if (new Set(all.map((k) => k.id)).size !== all.length) throw new Error("A thing is in the files and in the database");
  if (new Set(all.map((k) => k.type)).size !== 1) throw new Error("Things of more than one kind");
  // One question for all of them: how the database writes, sorts and places each.
  const { rows: said } = await db.query<{ id: string; sort: string; key: string; slug: string; town: string | null; up: string[]; also: string[] }>(`
    select x.id, public.f_unaccent(regexp_replace(x.name, '^[^[:alnum:]]+|^(The|De|La|Le|Il|El) ', '', 'gi')) as sort, public.f_unaccent(x.name) as key, x.slug,
      public.f_unaccent(coalesce(x.attributes ->> 'city', x.attributes ->> 'town')) as town,
      coalesce((select array_agg(u.id order by u.depth, u.id) from (select c.ancestor_id as id, min(c.depth) as depth from unnest(x.edges) g
        join public.containment_closure c on c.descendant_id = public.resolve_entity(g) and c.kind = 'geographic' group by 1) u), '{}') as up,
      coalesce((select array_agg(distinct t.id) from public.category_facts f join public.category_types t on t.entity_type_id = f.entity_type_id and t.key = f.key
        cross join lateral (select trim(x.attributes ->> f.key) as v where not f.many or jsonb_typeof(x.attributes -> f.key) <> 'array'
          union select trim(y) from jsonb_array_elements_text(case when f.many and jsonb_typeof(x.attributes -> f.key) = 'array' then x.attributes -> f.key else '[]' end) y) a
        where f.entity_type_id = $2 and a.v <> '' and t.value = lower(a.v)), '{}') as also
    from jsonb_to_recordset($1) x(id bigint, name text, slug text, attributes jsonb, edges bigint[])`, [JSON.stringify(all.map(({ id, name, slug, attributes, edges }) => ({ id, name, slug, attributes, edges }))), all[0]?.type ?? 0]);
  const at = new Map(said.map((s) => [Number(s.id), s]));
  all.sort((a, b) => { const x = at.get(a.id)!.sort, y = at.get(b.id)!.sort; return x === y ? a.id - b.id : Buffer.compare(Buffer.from(x), Buffer.from(y)); });

  const placeIds = [...new Set(said.flatMap((s) => [...s.up, ...s.also]))];
  const { rows: found } = await db.query<{ id: string; name: string; key: string; kind: string; code: string | null; also: string[] }>(`
    select e.id, e.canonical_name as name, e.name_key as key, t.key as kind, case when e.source = 'iso3166' then e.natural_key end as code,
      array(select public.f_unaccent(a.alias) from public.entity_aliases a where a.entity_id = e.id order by 1) as also
    from public.entities e join public.entity_types t on t.id = e.entity_type_id where e.id = any ($1)
    union all select c.id, c.name, c.name_key, 'type', c.key || ':' || c.value, '{}' from public.category_types c where c.id = any ($1) order by 1`, [placeIds]);
  const places: ShelfPlace[] = found.map((p) => [String(p.id), p.name, p.key, p.kind, p.code]), number = new Map(places.map((p, i) => [p[0], i]));
  const towns = [...new Set(said.flatMap((s) => (s.town ? [s.town] : [])))];
  // Towns that are only written down, with what else those cities are called.
  const { rows: other } = await db.query<{ key: string; also: string[] }>(`
    select e.name_key as key, array(select public.f_unaccent(a.alias) from public.entity_aliases a where a.entity_id = e.id order by 1) as also
    from public.entities e join public.entity_types t on t.id = e.entity_type_id and t.key = 'city'
    where e.status = 'active' and e.id <> all ($2) and exists (select 1 from public.entity_aliases a where a.entity_id = e.id)
      and (e.name_key = any ($1) or exists (select 1 from public.entity_aliases a where a.entity_id = e.id and public.f_unaccent(a.alias) = any ($1)))`, [towns, placeIds]);
  const names: ShelfHead["names"] = [
    ...found.flatMap((p, i) => (PLACES.includes(p.kind) && (p.also.length || p.kind === "city") ? [{ at: i, city: p.kind === "city", key: p.key, also: [...new Set(p.also)] }] : [])),
    ...other.map((o) => ({ at: null, city: true, key: o.key, also: [...new Set(o.also)] })),
  ];

  // Every letter that is not a plain one, as the database writes it.
  const letters = new Set<string>();
  const spell = (x: string) => { for (const c of x.toLowerCase()) if (c >= "\x80") letters.add(c); };
  for (const k of all) { spell(k.name); for (const v of Object.values(k.attributes)) if (typeof v === "string") spell(v); }
  for (const p of found) spell(p.name);
  // What people type, also where no name has it yet.
  for (let c = 0xc0; c < 0x250; c++) spell(String.fromCodePoint(c));
  const { rows: spelled } = await db.query<{ c: string; f: string }>("select c, public.f_unaccent(c) as f from unnest($1::text[]) c", [[...letters]]);
  const fold = Object.fromEntries(spelled.filter((s) => s.c !== s.f).map((s) => [s.c, s.f])), plain = folder(fold);

  const { rows: [about] } = await db.query(`select t.id, t.key, coalesce(u.key, t.key) as shown, l.review_state <> 'unchecked' as checked,
      (select coalesce(jsonb_agg(jsonb_build_object('key', f.key, 'many', f.many) order by f.position), '[]') from public.category_facts f where f.entity_type_id = t.id) as facts
    from public.lists l join public.catalogues c on c.id = l.catalogue_id join public.entity_types t on t.id = c.entity_type_id left join public.entity_types u on u.id = t.shown_under_id where l.id = $1`, [list]);
  if (all.length && about.id !== all[0].type) throw new Error("Not the kind of this list");

  const trails: ShelfHead["trails"] = [], trailAt = new Map<string, number>(), pieces: ShelfPiece[] = [];
  const things = all.map((k): Kept => { const s = at.get(k.id)!; return { ...k, places: [...s.up, ...s.also].map(Number) }; });
  for (let from = 0; from < all.length; from += IN_PIECE) {
    const part = all.slice(from, from + IN_PIECE), keys = [...new Set(part.flatMap((k) => Object.keys(k.attributes)))].sort();
    const p: ShelfPiece = { ids: [], names: [], trails: [], lats: [], lngs: [], attributes: Object.fromEntries(keys.map((k) => [k, []])), odd: { slug: {}, sort: {}, key: {}, town: {} } };
    part.forEach((k, i) => {
      const s = at.get(k.id)!, trail = { up: s.up.map((x) => number.get(String(x))!), also: s.also.map((x) => number.get(String(x))!) }, word = JSON.stringify(trail);
      if (!trailAt.has(word)) { trailAt.set(word, trails.length); trails.push(trail); }
      p.ids.push(k.id); p.names.push(k.name); p.trails.push(trailAt.get(word)!); p.lats.push(k.lat); p.lngs.push(k.lng);
      for (const key of keys) p.attributes[key].push(k.attributes[key] ?? null);
      if (slugText(k.name, plain) !== k.slug) p.odd.slug[i] = k.slug;
      if (sortText(k.name, plain) !== s.sort) p.odd.sort[i] = s.sort;
      if (plain(k.name) !== s.key) p.odd.key[i] = s.key;
      const town = k.attributes.city ?? k.attributes.town;
      if (s.town !== null && (typeof town !== "string" || plain(town) !== s.town)) p.odd.town[i] = s.town;
    });
    pieces.push(p);
  }

  const byId = [...things].sort((a, b) => a.id - b.id), backs: Backs = [], files = new Map<string, Buffer>();
  for (let from = 0; from < byId.length; from += IN_BACK) {
    const texts = byId.slice(from, from + IN_BACK).map((k) => JSON.stringify(k));
    const { rows } = await db.query<{ m: string }>("select public.shelf_mark(x) as m from unnest($1::text[]) with ordinality u(x, o) order by o", [texts]);
    files.set(backPath(list, release, backs.length), zip(texts.map((t, i): BackRow => [t, rows[i].m])));
    backs.push(byId[from].id);
  }
  files.set(backsPath(list, release), zip(backs));
  pieces.forEach((p, i) => files.set(piecePath(list, release, i), zip(p)));
  const head: ShelfHead = { v: 1, list, release, things: all.length, type: { id: about.id, key: about.key, shown: about.shown }, checked: about.checked, fold, places, trails, names, facts: about.facts, pieces: pieces.length };
  files.set(headPath(list, release), zip(head));
  return { head, files, ids: byId.map((k) => k.id), things };
}
