import type { Client } from "pg";
import { CURATED, F1DB, OVERTURE, REBRICKABLE, WIKIDATA, WIKIDATA_CREDIT, type Bundle } from "./types.mts";

/** Sources whose entities may be reused when they carry the same Wikidata id. */
const MATCHED_SOURCES = ["iso3166", "unesco"];
/** Sources that these imports own, so they may change the geography of such entities. */
const IMPORTED_SOURCES = [WIKIDATA, CURATED, F1DB, REBRICKABLE, OVERTURE];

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
  /** None of their countries is in the database, so they were left out. */
  skipped: string[];
  /** The same, but loaded without a country because the list asks for that. */
  withoutCountry: string[];
  membersAdded: number;
  membersTotal: number;
  /** On the list but no longer in the source. */
  stale: string[];
  /** Another entity with a similar name close by. For a person to check, never merged here. */
  possibleDuplicates: string[];
  /** For all lists of the load together. */
  usersRecomputed: number;
};

/** Loads one catalogue, see `loadBundles`. */
export async function loadBundle(db: Client, bundle: Bundle, options: LoadOptions): Promise<LoadReport> {
  return (await loadBundles(db, [bundle], options))[0];
}

/**
 * Loads catalogues in the given order in a single transaction: all of them, or none if one fails.
 * Everything runs set-based over a temp table, so a list of several thousand entities takes a
 * handful of round trips.
 */
export async function loadBundles(db: Client, bundles: Bundle[], options: LoadOptions): Promise<LoadReport[]> {
  await db.query("begin");
  try {
    // Two loads at once would both rebuild the closure.
    await db.query("select pg_advisory_xact_lock(hashtext('catalogue-import'))");
    const reports: LoadReport[] = [];
    for (const bundle of bundles) {
      await db.query("drop table if exists pg_temp.incoming, pg_temp.country_ids");
      reports.push({ ...(await loadInTransaction(db, bundle, options)), usersRecomputed: 0 });
    }
    // Once for all lists together: this is by far the slowest part.
    await db.query("select public.rebuild_containment_closure()");
    await db.query("select public.refresh_list_member_places()");
    const usersRecomputed = await recomputeProgress(db, bundles.map((bundle) => bundle.catalogueKey));
    for (const report of reports) report.usersRecomputed = usersRecomputed;
    await db.query(options.apply ? "commit" : "rollback");
    return reports;
  } catch (error) {
    await db.query("rollback");
    throw error;
  }
}

async function loadInTransaction(db: Client, bundle: Bundle, options: LoadOptions): Promise<Omit<LoadReport, "usersRecomputed">> {
  const { listId, typeId } = await findTargets(db, bundle);
  const names = async (sql: string, params: unknown[] = []) =>
    (await db.query<{ label: string }>(sql, params)).rows.map((row) => row.label);

  await db.query(`
    create temp table incoming (
      source text not null, key text not null, qid text, whs_ref text, rank int,
      name text not null, lat float8, lng float8,
      aliases text[] not null, attributes jsonb not null, countries text[] not null, track_qid text,
      entity_id bigint, is_new boolean not null default false, is_ours boolean not null default false,
      primary key (source, key)
    ) on commit drop`);
  await db.query(
    `insert into incoming (source, key, qid, whs_ref, rank, name, lat, lng, aliases, attributes, countries, track_qid)
     select case when x."importKey" is null then $2 else $3 end, coalesce(x."importKey", x.qid),
            x.qid, x."whsRef", x.rank, x.name, x.lat, x.lng,
            array(select jsonb_array_elements_text(x.aliases)),
            x.attributes || case when x.qid is null then '{}' else jsonb_build_object('wikidata', x.qid) end,
            array(select jsonb_array_elements_text(x.countries)), x."trackQid"
     from jsonb_to_recordset($1::jsonb)
       as x(qid text, "importKey" text, "whsRef" text, rank int, name text, lat float8, lng float8, aliases jsonb, attributes jsonb, countries jsonb, "trackQid" text)`,
    [JSON.stringify(bundle.entities), WIKIDATA, bundle.source ?? CURATED],
  );

  await db.query(`
    create temp table country_ids on commit drop as
    select e.natural_key as iso2, public.resolve_entity(e.id) as id
    from public.entities e
    join public.entity_types t on t.id = e.entity_type_id
    where t.key = 'country' and e.source = 'iso3166'`);
  const countries = await db.query("select from country_ids");
  if (countries.rowCount === 0) throw new Error("No countries in the database, load those first");
  const unknownCountry = "not exists (select 1 from country_ids c where c.iso2 = any(i.countries))";
  const label = "i.name || ' (' || array_to_string(i.countries, ', ') || ')' as label";
  const withoutCountry = bundle.keepWithoutCountry
    ? await names(`select ${label} from incoming i where ${unknownCountry}`)
    : [];
  const skipped = bundle.keepWithoutCountry
    ? []
    : await names(`delete from incoming i where ${unknownCountry} returning ${label}`);

  // 0. Said to be a World Heritage site, by its number.
  const reusedByRef = await names(`
    update incoming i set entity_id = e.id
    from public.entities e
    where e.source = 'unesco' and e.natural_key = i.whs_ref
    returning i.name || ' is already unesco ' || i.whs_ref as label`);
  const missingSites = await names(
    "select name || ' (' || whs_ref || ')' as label from incoming where whs_ref is not null and entity_id is null",
  );
  if (missingSites.length > 0) {
    throw new Error(`World Heritage sites not in the database: ${missingSites.join("; ")}`);
  }
  // 1. Already loaded by an import.
  await db.query(`
    update incoming i set entity_id = e.id, is_ours = true
    from public.entities e
    where i.entity_id is null and e.source = i.source and e.natural_key = i.key`);
  // 2. The same thing loaded as a country or a World Heritage site, which keeps its Wikidata id in
  //    its attributes. Other sources are not matched: a cycling climb, for one, may carry the id of
  //    the mountain it is on, and hiking the mountain must not count as cycling the climb.
  //    Several can carry one id: Vatican City is a country and a World Heritage site, and a park can
  //    be split into numbered parts of a site. The country wins, then the whole site, then its first part.
  const reusedByQid = await names(
    `update incoming i set entity_id = e.id
     from (
       select distinct on (attributes->>'wikidata') id, source, natural_key, attributes->>'wikidata' as qid
       from public.entities
       where attributes->>'wikidata' in (select qid from incoming) and source = any($1) and status <> 'merged'
       order by attributes->>'wikidata', source = 'iso3166' desc, natural_key like '%-%', natural_key
     ) e
     where i.entity_id is null and e.qid = i.qid
     returning i.name || ' [' || i.qid || '] is already ' || e.source || ' ' || coalesce(e.natural_key, '?') as label`,
    [MATCHED_SOURCES],
  );
  // 3. New.
  const inserted = await db.query(
    `with added as (
       insert into public.entities (entity_type_id, canonical_name, slug, source, source_ref, natural_key, lat, lng, attributes)
       select $1, i.name, public.slugify(i.name), i.source, 'https://www.wikidata.org/wiki/' || i.qid, i.key,
              i.lat, i.lng, i.attributes
       from incoming i where i.entity_id is null
       returning id, source, natural_key
     )
     update incoming i set entity_id = a.id, is_new = true, is_ours = true
     from added a where a.source = i.source and a.natural_key = i.key`,
    [typeId],
  );
  // The entity's own type and status are left alone: another catalogue may have loaded it first.
  // Fields in overrides were changed by hand in the back-end. They keep their value, and only the
  // source's value kept beside them is brought up to date.
  const updated = await db.query(`
    update public.entities e
    set canonical_name = n.name, slug = public.slugify(n.name), lat = n.lat, lng = n.lng,
        attributes = n.attributes, overrides = n.overrides, updated_at = now()
    from (
      select o.id,
             case when o.overrides ? 'name' then o.canonical_name else i.name end as name,
             case when o.overrides ? 'place' then o.lat else i.lat end as lat,
             case when o.overrides ? 'place' then o.lng else i.lng end as lng,
             o.attributes || (i.attributes - array(
               select substr(k, 3) from jsonb_object_keys(o.overrides) k where k like 'a.%')) as attributes,
             (select coalesce(jsonb_object_agg(k, case
                when k = 'name' then to_jsonb(i.name)
                when k = 'place' then jsonb_build_array(i.lat, i.lng)
                when k = 'countries' then (select coalesce(jsonb_agg(c order by c), '[]') from unnest(i.countries) c)
                when k like 'a.%' and i.attributes ? substr(k, 3) then i.attributes -> substr(k, 3)
                else v end), '{}')
              from jsonb_each(o.overrides) as x(k, v)) as overrides
      from incoming i join public.entities o on o.id = i.entity_id
      where i.is_ours and not i.is_new
    ) n
    where e.id = n.id
      and (e.canonical_name, e.lat, e.lng, e.attributes, e.overrides)
        is distinct from (n.name, n.lat, n.lng, n.attributes, n.overrides)`);

  // From here on, work with the surviving entity where one was merged into another.
  await db.query(
    `update incoming i set entity_id = survivor.id, is_ours = survivor.source = any($1)
     from public.entities survivor where survivor.id = public.resolve_entity(i.entity_id)`,
    [IMPORTED_SOURCES],
  );

  await db.query(
    `insert into public.entity_aliases (entity_id, alias, locale, source)
     select distinct on (i.entity_id, lower(a.alias)) i.entity_id, a.alias, 'en', i.source
     from incoming i cross join unnest(i.aliases) as a(alias)
     where i.is_ours and not exists (select 1 from public.entities h where h.id = i.entity_id and h.overrides ? 'aliases')
     on conflict do nothing`,
  );
  // A country that the source no longer gives, on any of the rows that ended up on this entity.
  // Countries set by hand stay as they are, here and below.
  await db.query(`
    delete from public.containment_edges ce
    using country_ids c
    where ce.parent_id = c.id and ce.kind = 'geographic'
      and ce.child_id in (select i.entity_id from incoming i where i.is_ours)
      and not exists (select 1 from public.entities h where h.id = ce.child_id and h.overrides ? 'countries')
      and not exists (
        select 1 from incoming i
        where i.entity_id = ce.child_id and i.track_qid is null and c.iso2 = any(i.countries))`);
  // Entities from another source keep the geography that source gave them. A serial World
  // Heritage property must have no location edges at all.
  await db.query(`
    insert into public.containment_edges (child_id, parent_id, kind)
    select distinct i.entity_id, c.id, 'geographic'::public.containment_kind
    from incoming i join country_ids c on c.iso2 = any(i.countries)
    where i.is_ours and c.id <> i.entity_id and i.track_qid is null
      and not exists (select 1 from public.entities h where h.id = i.entity_id and h.overrides ? 'countries')
    on conflict do nothing`);
  const missingTracks = await names(
    `select i.name || ' (' || i.track_qid || ')' as label from incoming i
     where i.track_qid is not null and not exists (
       select 1 from public.entities e where e.source = $1 and e.natural_key = i.track_qid)`,
    [WIKIDATA],
  );
  if (missingTracks.length > 0) {
    throw new Error(`Load the race tracks first, these are held on one: ${missingTracks.join("; ")}`);
  }
  await db.query(
    `insert into public.containment_edges (child_id, parent_id, kind)
     select distinct i.entity_id, public.resolve_entity(e.id), 'geographic'::public.containment_kind
     from incoming i join public.entities e on e.source = $1 and e.natural_key = i.track_qid
     where i.is_ours
     on conflict do nothing`,
    [WIKIDATA],
  );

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
    `insert into public.list_members (list_id, entity_id, rank)
     select $1::bigint, i.entity_id, min(i.rank) from incoming i group by i.entity_id
     on conflict do nothing`,
    [listId],
  );
  // Not when the order was set by hand.
  await db.query(
    `update public.list_members lm set rank = i.rank
     from incoming i
     where lm.list_id = $1 and lm.entity_id = i.entity_id and lm.rank is distinct from i.rank
       and not (select order_locked from public.lists where id = $1)`,
    [listId],
  );
  const total = await db.query<{ n: number }>(
    "select count(*)::int as n from public.list_members where list_id = $1 and not excluded",
    [listId],
  );

  const credit = bundle.credit ?? WIKIDATA_CREDIT;
  await db.query(
    `update public.catalogues set attribution = $2, licence = $3, source_url = $4, last_synced_at = now()
     where key = $1`,
    [bundle.catalogueKey, credit.attribution, credit.licence, credit.sourceUrl],
  );

  const possibleDuplicates = bundle.similarNames ? [] : await names(`
    select distinct i.name || ' [' || i.key || '] and ' || e.canonical_name || ' [' || e.source || ' ' || coalesce(e.natural_key, '?') || ']' as label
    from incoming i
    join public.entities n on n.id = i.entity_id
    join public.entities e on e.id <> n.id and e.status = 'active'
      and extensions.st_dwithin(e.geog, n.geog, 2000)
      and extensions.similarity(lower(e.canonical_name), lower(n.canonical_name)) > 0.5
    where i.is_new and not exists (
      select 1 from incoming other where other.entity_id = e.id and other.is_new and other.entity_id < i.entity_id)
    order by 1`);

  return {
    inserted: inserted.rowCount ?? 0,
    updated: updated.rowCount ?? 0,
    reused: [...reusedByRef, ...reusedByQid],
    skipped,
    withoutCountry,
    membersAdded: added.rowCount ?? 0,
    membersTotal: total.rows[0].n,
    stale,
    possibleDuplicates,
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

/** Once per person whose logs reach one of the lists, or who already has progress on one. */
async function recomputeProgress(db: Client, catalogueKeys: string[]): Promise<number> {
  const users = await db.query<{ user_id: string }>(
    `with loaded as (
       select l.id from public.lists l join public.catalogues c on c.id = l.catalogue_id where c.key = any($1)
     )
     select user_id from public.user_list_progress where list_id in (select id from loaded)
     union
     select l.user_id
     from public.logs l
     join public.containment_closure cc on cc.descendant_id = public.resolve_entity(l.entity_id)
     join public.list_members lm on lm.entity_id = cc.ancestor_id and lm.list_id in (select id from loaded)
     where l.status = 'logged'`,
    [catalogueKeys],
  );
  for (const { user_id } of users.rows) {
    await db.query("select public.recompute_user_progress($1)", [user_id]);
  }
  return users.rows.length;
}
