import type { Client } from "pg";
import { LICENCE, SOURCE, type Bundle } from "./types.mts";

/** Sources whose entities may be reused when they carry the same Wikidata id. */
const MATCHED_SOURCES = ["iso3166", "unesco"];

export type LoadOptions = {
  /** Without this the whole load runs and is then rolled back. */
  apply: boolean;
  /** Take entities that are no longer in the source off the list. Their logs are kept either way. */
  removeStale: boolean;
};

export type LoadReport = {
  inserted: number;
  updated: number;
  /** Things already loaded from another source, such as a park that is itself a World Heritage site. */
  reused: string[];
  /** Left out because none of their countries is in the database. */
  skipped: string[];
  membersAdded: number;
  membersTotal: number;
  /** On the list but no longer in the source. */
  stale: string[];
  /** Another entity with a similar name close by. For a person to check, never merged here. */
  possibleDuplicates: string[];
  usersRecomputed: number;
};

/**
 * Loads one catalogue in a single transaction. Everything runs set-based over a temp table,
 * so a list of several thousand entities takes a handful of round trips.
 */
export async function loadBundle(db: Client, bundle: Bundle, options: LoadOptions): Promise<LoadReport> {
  await db.query("begin");
  try {
    // Two loads at once would both rebuild the closure.
    await db.query("select pg_advisory_xact_lock(hashtext('catalogue-import'))");
    const report = await loadInTransaction(db, bundle, options);
    await db.query(options.apply ? "commit" : "rollback");
    return report;
  } catch (error) {
    await db.query("rollback");
    throw error;
  }
}

async function loadInTransaction(db: Client, bundle: Bundle, options: LoadOptions): Promise<LoadReport> {
  const { listId, typeId } = await findTargets(db, bundle);
  const names = async (sql: string, params: unknown[] = []) =>
    (await db.query<{ label: string }>(sql, params)).rows.map((row) => row.label);

  await db.query(`
    create temp table incoming (
      qid text primary key, name text not null, lat float8, lng float8,
      aliases text[] not null, attributes jsonb not null, countries text[] not null,
      entity_id bigint, is_new boolean not null default false, is_ours boolean not null default false
    ) on commit drop`);
  await db.query(
    `insert into incoming (qid, name, lat, lng, aliases, attributes, countries)
     select x.qid, x.name, x.lat, x.lng,
            array(select jsonb_array_elements_text(x.aliases)), x.attributes,
            array(select jsonb_array_elements_text(x.countries))
     from jsonb_to_recordset($1::jsonb)
       as x(qid text, name text, lat float8, lng float8, aliases jsonb, attributes jsonb, countries jsonb)`,
    [JSON.stringify(bundle.entities)],
  );

  await db.query(`
    create temp table country_ids on commit drop as
    select e.natural_key as iso2, public.resolve_entity(e.id) as id
    from public.entities e
    join public.entity_types t on t.id = e.entity_type_id
    where t.key = 'country' and e.source = 'iso3166'`);
  const countries = await db.query("select from country_ids");
  if (countries.rowCount === 0) throw new Error("No countries in the database, load those first");
  const skipped = await names(`
    delete from incoming i
    where not exists (select 1 from country_ids c where c.iso2 = any(i.countries))
    returning i.name || ' (' || array_to_string(i.countries, ', ') || ')' as label`);

  // 1. Already loaded from Wikidata.
  await db.query(
    `update incoming i set entity_id = e.id, is_ours = true
     from public.entities e where e.source = $1 and e.natural_key = i.qid`,
    [SOURCE],
  );
  // 2. The same thing loaded as a country or a World Heritage site, which keeps its Wikidata id in
  //    its attributes. Other sources are not matched: a cycling climb, for one, may carry the id of
  //    the mountain it is on, and hiking the mountain must not count as cycling the climb.
  const ambiguous = await names(
    `select i.name || ' [' || i.qid || ']' as label
     from incoming i join public.entities e on e.attributes->>'wikidata' = i.qid
     where i.entity_id is null and e.source = any($1) and e.status <> 'merged'
     group by i.qid, i.name having count(*) > 1`,
    [MATCHED_SOURCES],
  );
  if (ambiguous.length > 0) {
    throw new Error(`Several entities share one Wikidata id, merge them first: ${ambiguous.join("; ")}`);
  }
  const reused = await names(
    `update incoming i set entity_id = e.id
     from public.entities e
     where i.entity_id is null and e.attributes->>'wikidata' = i.qid
       and e.source = any($1) and e.status <> 'merged'
     returning i.name || ' [' || i.qid || '] is already ' || e.source || ' ' || coalesce(e.natural_key, '?') as label`,
    [MATCHED_SOURCES],
  );
  // 3. New.
  const inserted = await db.query(
    `with added as (
       insert into public.entities (entity_type_id, canonical_name, slug, source, source_ref, natural_key, lat, lng, attributes)
       select $1, i.name, public.slugify(i.name), $2, 'https://www.wikidata.org/wiki/' || i.qid, i.qid,
              i.lat, i.lng, i.attributes || jsonb_build_object('wikidata', i.qid)
       from incoming i where i.entity_id is null
       returning id, natural_key
     )
     update incoming i set entity_id = a.id, is_new = true, is_ours = true
     from added a where a.natural_key = i.qid`,
    [typeId, SOURCE],
  );
  // The entity's own type and status are left alone: another catalogue may have loaded it first.
  const updated = await db.query(`
    update public.entities e
    set canonical_name = i.name, slug = public.slugify(i.name), lat = i.lat, lng = i.lng,
        attributes = e.attributes || i.attributes || jsonb_build_object('wikidata', i.qid), updated_at = now()
    from incoming i
    where e.id = i.entity_id and i.is_ours and not i.is_new
      and (e.canonical_name, e.lat, e.lng, e.attributes)
        is distinct from (i.name, i.lat, i.lng, e.attributes || i.attributes || jsonb_build_object('wikidata', i.qid))`);

  // From here on, work with the surviving entity where one was merged into another.
  await db.query(
    `update incoming i set entity_id = survivor.id, is_ours = survivor.source = $1
     from public.entities survivor where survivor.id = public.resolve_entity(i.entity_id)`,
    [SOURCE],
  );

  await db.query(
    `insert into public.entity_aliases (entity_id, alias, locale, source)
     select distinct on (i.entity_id, lower(a.alias)) i.entity_id, a.alias, 'en', $1
     from incoming i cross join unnest(i.aliases) as a(alias)
     where i.is_ours
     on conflict do nothing`,
    [SOURCE],
  );
  // Entities from another source keep the geography that source gave them. A serial World
  // Heritage property must have no location edges at all.
  await db.query(`
    insert into public.containment_edges (child_id, parent_id, kind)
    select distinct i.entity_id, c.id, 'geographic'::public.containment_kind
    from incoming i join country_ids c on c.iso2 = any(i.countries)
    where i.is_ours and c.id <> i.entity_id
    on conflict do nothing`);

  const stale = await names(
    `select e.canonical_name || ' [' || coalesce(e.natural_key, e.id::text) || ']' as label
     from public.list_members lm join public.entities e on e.id = lm.entity_id
     where lm.list_id = $1 and not lm.pinned and not lm.excluded
       and not exists (select 1 from incoming i where i.entity_id = lm.entity_id)
     order by 1`,
    [listId],
  );
  if (options.removeStale) {
    await db.query(
      `delete from public.list_members lm
       where lm.list_id = $1 and not lm.pinned and not lm.excluded
         and not exists (select 1 from incoming i where i.entity_id = lm.entity_id)`,
      [listId],
    );
  }
  // An existing row wins, so an entity that an editor excluded stays excluded.
  const added = await db.query(
    `insert into public.list_members (list_id, entity_id)
     select distinct $1::bigint, i.entity_id from incoming i
     on conflict do nothing`,
    [listId],
  );
  const total = await db.query<{ n: number }>(
    "select count(*)::int as n from public.list_members where list_id = $1 and not excluded",
    [listId],
  );

  await db.query(
    `update public.catalogues set attribution = $2, licence = $3, source_url = $4, last_synced_at = now()
     where key = $1`,
    [bundle.catalogueKey, LICENCE.attribution, LICENCE.licence, LICENCE.sourceUrl],
  );

  const possibleDuplicates = await names(`
    select distinct i.name || ' [' || i.qid || '] and ' || e.canonical_name || ' [' || e.source || ' ' || coalesce(e.natural_key, '?') || ']' as label
    from incoming i
    join public.entities n on n.id = i.entity_id
    join public.entities e on e.id <> n.id and e.status = 'active'
      and extensions.st_dwithin(e.geog, n.geog, 2000)
      and extensions.similarity(lower(e.canonical_name), lower(n.canonical_name)) > 0.5
    where i.is_new and not exists (
      select 1 from incoming other where other.entity_id = e.id and other.is_new and other.qid < i.qid)
    order by 1`);

  await db.query("select public.rebuild_containment_closure()");
  await db.query("select public.refresh_list_member_places()");
  const usersRecomputed = await recomputeProgress(db, listId);

  return {
    inserted: inserted.rowCount ?? 0,
    updated: updated.rowCount ?? 0,
    reused,
    skipped,
    membersAdded: added.rowCount ?? 0,
    membersTotal: total.rows[0].n,
    stale,
    possibleDuplicates,
    usersRecomputed,
  };
}

/** The catalogue, its entity type and its one official list must already exist. */
async function findTargets(db: Client, bundle: Bundle): Promise<{ listId: string; typeId: number }> {
  const type = await db.query<{ id: number }>("select id from public.entity_types where key = $1", [
    bundle.entityTypeKey,
  ]);
  if (type.rows.length !== 1) throw new Error(`No entity type "${bundle.entityTypeKey}" in the database`);

  const lists = await db.query<{ id: string }>(
    `select l.id from public.lists l join public.catalogues c on c.id = l.catalogue_id
     where c.key = $1 and l.is_official and l.derived_from_entity_id is null and l.parent_list_id is null`,
    [bundle.catalogueKey],
  );
  if (lists.rows.length !== 1) {
    throw new Error(`Expected one official list in catalogue "${bundle.catalogueKey}", found ${lists.rows.length}`);
  }
  return { listId: lists.rows[0].id, typeId: type.rows[0].id };
}

/** Once per person whose logs reach the list, or who already has progress on it. */
async function recomputeProgress(db: Client, listId: string): Promise<number> {
  const users = await db.query<{ user_id: string }>(
    `select user_id from public.user_list_progress where list_id = $1
     union
     select l.user_id
     from public.logs l
     join public.containment_closure cc on cc.descendant_id = public.resolve_entity(l.entity_id)
     join public.list_members lm on lm.entity_id = cc.ancestor_id and lm.list_id = $1
     where l.status = 'logged'`,
    [listId],
  );
  for (const { user_id } of users.rows) {
    await db.query("select public.recompute_user_progress($1)", [user_id]);
  }
  return users.rows.length;
}
