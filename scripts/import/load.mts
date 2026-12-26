import type { Client } from "pg";
import type { CityLinks } from "./city-links.mts";
import type { CityInput } from "./mcdonalds-cities.mts";
import { CURATED, F1DB, OURAIRPORTS, OVERTURE, REBRICKABLE, WIKIDATA, WIKIDATA_CREDIT, type Bundle } from "./types.mts";

/** Sources whose entities may be reused when they carry the same Wikidata id. */
const MATCHED_SOURCES = ["iso3166", "unesco"];
/** Sources that these imports own, so they may change the geography of such entities. */
const IMPORTED_SOURCES = [WIKIDATA, CURATED, F1DB, REBRICKABLE, OVERTURE, OURAIRPORTS];
/** Sources whose city links are all in the city links file. City edges of other sources are left alone. */
const CITY_LINK_SOURCES = [WIKIDATA, CURATED, F1DB, OVERTURE, "unesco"];

export type LoadOptions = {
  /** Without this the whole load runs and is then rolled back. */
  apply: boolean;
  /** Take entities that are no longer in the source off the list. Their logs are kept either way. */
  removeStale: boolean;
  /** Which places are inside which city. All of them are applied, whichever lists are loaded. */
  cityLinks?: CityLinks;
  /** Cities that the links need and that are on no list. */
  cities?: CityInput[];
};

export type CityReport = {
  linked: number;
  added: number;
  /** Links to a city that the file no longer has. */
  removed: string[];
  /** World Heritage numbers that turn out to be somewhere else. Not linked. */
  farAway: string[];
  /** Not in the database, so not linked. */
  missingPlaces: string[];
  missingCities: string[];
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
  /** Pairs new to the table of doubles in the back-end. */
  doublesNoted: number;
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
    // Two loads at once would both rebuild the closure. Waiting for the other one can take longer than the
    // database's two minutes per statement.
    await db.query("set local statement_timeout = '10min'");
    await db.query("select pg_advisory_xact_lock(hashtext('catalogue-import'))");
    // Everything that got another place, another list or is new. Only that is worked out again at the end.
    await db.query("drop table if exists pg_temp.touched");
    await db.query("create temp table touched (id bigint primary key) on commit drop");
    const reports: LoadReport[] = [];
    for (const bundle of bundles) {
      await db.query("drop table if exists pg_temp.incoming, pg_temp.country_ids");
      reports.push({ ...(await loadInTransaction(db, bundle, options)), usersRecomputed: 0 });
    }
    if (options.cities) await loadCities(db, options.cities);
    if (options.cityLinks) {
      const report = await linkCities(db, options.cityLinks);
      console.log("city links", JSON.stringify(report, null, 2));
    }
    // A trial stops here: what follows is worked out from the rows above, takes the longest, and would keep the
    // live app waiting for something that is thrown away.
    if (!options.apply) {
      await db.query("rollback");
      return reports;
    }
    await refreshTouched(db);
    // Details may have been filled in or gone missing: the page Health counts them again when somebody opens it.
    if (await hasTable(db, "health_gaps")) await db.query("update public.health_gaps set stale = true where not stale");
    const usersRecomputed = await recomputeProgress(db, [
      ...bundles.map((bundle) => bundle.catalogueKey),
      ...(options.cityLinks ? ["capitals"] : []),
    ]);
    for (const report of reports) report.usersRecomputed = usersRecomputed;
    await db.query("commit");
    return reports;
  } catch (error) {
    await db.query("rollback");
    throw error;
  }
}

/** More than this and working out everything again is quicker than one thing at a time. */
const REBUILD_FROM = 20_000;

/**
 * Brings the closure and the places of lists up to date, once for all lists together. Only for what this load touched:
 * a rebuild reads the whole catalogue and sorts it on disk, however little changed.
 */
async function refreshTouched(db: Client): Promise<void> {
  // A country of something that is in it without counting for it (an airport) is put apart by a trigger, which reports nothing back.
  if (await hasLocations(db)) {
    await db.query(`
      insert into touched
      select distinct el.entity_id from public.entity_locations el
      join public.list_members lm on lm.entity_id = el.entity_id and not lm.excluded
      where not exists (select 1 from public.list_member_places p
        where p.list_id = lm.list_id and p.place_id = el.place_id and p.entity_id = el.entity_id)
      on conflict do nothing`);
  }
  // Something added by hand, in a migration for instance, that nobody worked out yet.
  await db.query(`
    insert into touched
    select e.id from public.entities e
    where not exists (select 1 from public.containment_closure c where c.descendant_id = e.id and c.kind = 'geographic' and c.ancestor_id = e.id)
    on conflict do nothing`);
  const { rows } = await db.query<{ n: number }>("select count(*)::int as n from touched");
  console.log(`${rows[0].n} things to work out again`);
  if (rows[0].n > REBUILD_FROM) {
    await db.query("select public.rebuild_containment_closure()");
    await db.query("select public.refresh_list_member_places()");
  } else if (rows[0].n > 0) {
    await db.query("select public.refresh_entities(array(select id from touched))");
  }
}

/** Runs an insert, update or delete that ends in `returning <the thing> as id` and remembers those things. */
async function touching(db: Client, sql: string, params: unknown[] = []): Promise<number> {
  const done = await db.query<{ n: number }>(
    `with changed as (${sql}), noted as (insert into touched select distinct id from changed on conflict do nothing)
     select count(*)::int as n from changed`,
    params,
  );
  return done.rows[0].n;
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
  await db.query("analyze incoming");

  // Countries and territories, such as Hong Kong. A thing is linked to either, but only a country
  // decides whether it is loaded: a territory must not put new capitals or parks on a list.
  await db.query(`
    create temp table country_ids on commit drop as
    select e.natural_key as iso2, public.resolve_entity(e.id) as id, t.key = 'country' as sovereign
    from public.entities e
    join public.entity_types t on t.id = e.entity_type_id
    where t.key in ('country', 'territory') and e.source = 'iso3166'`);
  const countries = await db.query("select from country_ids where sovereign");
  if (countries.rowCount === 0) throw new Error("No countries in the database, load those first");
  const unknownCountry = "not exists (select 1 from country_ids c where c.sovereign and c.iso2 = any(i.countries))";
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
  // 0b. A country or a World Heritage site that is on this list already stays the one on it, also when another
  //     import has since brought the same thing as well: Singapore the country is on the capitals, and the
  //     McDonald's cities added Singapore the city. Matching the city would put it on the list twice.
  const reusedOnList = await names(
    `update incoming i set entity_id = e.id
     from (
       select distinct on (e.attributes->>'wikidata') e.id, e.source, e.natural_key, e.attributes->>'wikidata' as qid
       from public.list_members lm join public.entities e on e.id = lm.entity_id
       where lm.list_id = $2 and e.source = any($1) and e.status <> 'merged'
       order by e.attributes->>'wikidata', e.source = 'iso3166' desc, e.natural_key like '%-%', e.natural_key
     ) e
     where i.entity_id is null and e.qid = i.qid
     returning i.name || ' [' || i.qid || '] is already ' || e.source || ' ' || coalesce(e.natural_key, '?') as label`,
    [MATCHED_SOURCES, listId],
  );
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
  await db.query("insert into touched select distinct entity_id from incoming where is_new on conflict do nothing");
  // What is here already and moves more than 500 metres may land beside another one.
  await db.query("drop table if exists pg_temp.moved");
  await db.query(`
    create temp table moved on commit drop as
    select e.id from incoming i join public.entities e on e.id = i.entity_id
    where i.is_ours and not i.is_new and not e.overrides ? 'place' and i.lat is not null and i.lng is not null
      and (e.geog is null or not extensions.st_dwithin(e.geog,
        extensions.st_setsrid(extensions.st_makepoint(i.lng, i.lat), 4326)::extensions.geography, 500))`);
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
  await touching(db, `
    delete from public.containment_edges ce
    using country_ids c
    where ce.parent_id = c.id and ce.kind = 'geographic'
      and ce.child_id in (select i.entity_id from incoming i where i.is_ours)
      and not exists (select 1 from public.entities h where h.id = ce.child_id and h.overrides ? 'countries')
      and not exists (
        select 1 from incoming i
        where i.entity_id = ce.child_id and i.track_qid is null and c.iso2 = any(i.countries))
    returning ce.child_id as id`);
  // The same for things that are in a country without counting for it. The table is not there before its migration.
  if (await hasLocations(db)) {
    await touching(db, `
      delete from public.entity_locations el
      using country_ids c
      where el.place_id = c.id
        and el.entity_id in (select i.entity_id from incoming i where i.is_ours)
        and not exists (select 1 from public.entities h where h.id = el.entity_id and h.overrides ? 'countries')
        and not exists (
          select 1 from incoming i where i.entity_id = el.entity_id and c.iso2 = any(i.countries))
      returning el.entity_id as id`);
  }
  // Entities from another source keep the geography that source gave them. A serial World
  // Heritage property must have no location edges at all.
  await touching(db, `
    insert into public.containment_edges (child_id, parent_id, kind)
    select distinct i.entity_id, c.id, 'geographic'::public.containment_kind
    from incoming i cross join unnest(i.countries) x(iso2) join country_ids c on c.iso2 = x.iso2
    where i.is_ours and c.id <> i.entity_id and i.track_qid is null
      and not exists (select 1 from public.entities h where h.id = i.entity_id and h.overrides ? 'countries')
    on conflict do nothing returning child_id as id`);
  const missingTracks = await names(
    `select i.name || ' (' || i.track_qid || ')' as label from incoming i
     where i.track_qid is not null and not exists (
       select 1 from public.entities e where e.source = $1 and e.natural_key = i.track_qid)`,
    [WIKIDATA],
  );
  if (missingTracks.length > 0) {
    throw new Error(`Load the race tracks first, these are held on one: ${missingTracks.join("; ")}`);
  }
  await touching(
    db,
    `insert into public.containment_edges (child_id, parent_id, kind)
     select distinct i.entity_id, public.resolve_entity(e.id), 'geographic'::public.containment_kind
     from incoming i join public.entities e on e.source = $1 and e.natural_key = i.track_qid
     where i.is_ours
     on conflict do nothing returning child_id as id`,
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
    await touching(
      db,
      `delete from public.list_members lm
       where lm.list_id = $1 and not lm.pinned and not lm.excluded
         and not exists (select 1 from incoming i where i.entity_id = lm.entity_id)
       returning lm.entity_id as id`,
      [listId],
    );
  }
  if (bundle.takenOff) {
    await touching(
      db,
      `update public.list_members lm set excluded = true
       from public.entities e
       where lm.list_id = $1 and e.id = lm.entity_id and e.source = $2 and e.natural_key = any($3)
         and not lm.excluded
       returning lm.entity_id as id`,
      [listId, bundle.source ?? CURATED, bundle.takenOff],
    );
  }
  // An existing row wins, so an entity that an editor excluded stays excluded.
  const added = await touching(
    db,
    `insert into public.list_members (list_id, entity_id, rank)
     select $1::bigint, i.entity_id, min(i.rank) from incoming i group by i.entity_id
     on conflict do nothing returning entity_id as id`,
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

  // Pairs that may be one thing go to the back-end ("To review", Doubles). Only what is new or moved is looked at, and a
  // pair that was settled before stays settled. The table is not there before its migration.
  let doublesNoted = 0;
  const canNote = await db.query<{ yes: boolean }>("select to_regclass('public.double_pairs') is not null as yes");
  if (canNote.rows[0].yes) {
    // A pair can be older than the thing, for a list that waited to go live.
    await db.query(`
      update public.double_pairs p set a_id = i.entity_id from incoming i
      where p.a_id is null and p.a_source = i.source and p.a_key = i.key and i.is_new`);
    await db.query(`
      update public.double_pairs p set b_id = i.entity_id from incoming i
      where p.b_id is null and p.b_source = i.source and p.b_key = i.key and i.is_new`);
    const before = "select count(*)::int as n from public.double_pairs";
    const had = (await db.query<{ n: number }>(before)).rows[0].n;
    await db.query(
      `select public.note_doubles(array(
         select entity_id from incoming where is_new union select public.resolve_entity(id) from moved), $1)`,
      [!bundle.similarNames],
    );
    doublesNoted = (await db.query<{ n: number }>(before)).rows[0].n - had;
  }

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
    reused: [...reusedByRef, ...reusedOnList, ...reusedByQid],
    skipped,
    withoutCountry,
    membersAdded: added,
    membersTotal: total.rows[0].n,
    stale,
    possibleDuplicates,
    doublesNoted,
  };
}

/** Adds cities that are on no list, each inside its country. A city that is there already is left as it is. */
export async function loadCities(db: Client, cities: CityInput[]): Promise<void> {
  await db.query("drop table if exists pg_temp.incoming_cities");
  await db.query(
    "create temp table incoming_cities (qid text primary key, name text, lat float8, lng float8, country text, aliases text[]) on commit drop",
  );
  await db.query(
    `insert into incoming_cities
     select x.qid, x.name, x.lat, x.lng, x.country, array(select jsonb_array_elements_text(x.aliases))
     from jsonb_to_recordset($1::jsonb) as x(qid text, name text, lat float8, lng float8, country text, aliases jsonb)`,
    [JSON.stringify(cities)],
  );
  const added = await touching(
    db,
    `insert into public.entities (entity_type_id, canonical_name, slug, source, source_ref, natural_key, lat, lng, attributes)
     select t.id, c.name, public.slugify(c.name), $1, 'https://www.wikidata.org/wiki/' || c.qid, c.qid, c.lat, c.lng,
            jsonb_build_object('wikidata', c.qid)
     from incoming_cities c join public.entity_types t on t.key = 'city'
     where not exists (select 1 from public.entities e where e.source = $1 and e.natural_key = c.qid)
     returning id`,
    [WIKIDATA],
  );
  await db.query(
    `insert into public.entity_aliases (entity_id, alias, locale, source)
     select distinct on (e.id, lower(a.alias)) e.id, a.alias, 'und', $1
     from incoming_cities c join public.entities e on e.source = $1 and e.natural_key = c.qid
     cross join unnest(c.aliases) as a(alias)
     on conflict do nothing`,
    [WIKIDATA],
  );
  await touching(
    db,
    `insert into public.containment_edges (child_id, parent_id, kind)
     select city.id, public.resolve_entity(country.id), 'geographic'::public.containment_kind
     from incoming_cities c
     join public.entities city on city.source = $1 and city.natural_key = c.qid
     join public.entities country on country.source = 'iso3166' and country.natural_key = c.country
     on conflict do nothing returning child_id as id`,
    [WIKIDATA],
  );
  console.log(`cities: ${added} added, ${cities.length} in the file`);
}

/**
 * Makes the edges from places to cities equal to the file, for places from `CITY_LINK_SOURCES`. The
 * edge to the country stays. A serial World Heritage property gets none.
 */
export async function linkCities(db: Client, { links }: CityLinks): Promise<CityReport> {
  const names = async (sql: string, params: unknown[] = []) =>
    (await db.query<{ label: string }>(sql, params)).rows.map((row) => row.label);

  await db.query("drop table if exists pg_temp.city_links");
  await db.query(`
    create temp table city_links (
      source text not null, key text not null, qid text, name text not null, city_qid text not null,
      place_id bigint, city_id bigint
    ) on commit drop`);
  await db.query(
    `insert into city_links (source, key, qid, name, city_qid)
     select x.source, x.key, x.qid, x.name, city.qid
     from jsonb_to_recordset($1::jsonb) as x(source text, key text, qid text, name text, cities jsonb)
     cross join lateral jsonb_array_elements_text(x.cities) as city(qid)`,
    [JSON.stringify(links)],
  );
  // A site number is only trusted if the site does not carry another Wikidata id: UNESCO renumbers parts.
  await db.query(`
    update city_links l set place_id = public.resolve_entity(e.id)
    from public.entities e
    where e.source = l.source and e.natural_key = l.key
      and (l.source <> 'unesco' or l.qid is null or coalesce(e.attributes->>'wikidata', l.qid) = l.qid)`);
  await db.query(
    `update city_links l set place_id = public.resolve_entity(e.id)
     from (
       select distinct on (attributes->>'wikidata') id, attributes->>'wikidata' as qid
       from public.entities
       where attributes->>'wikidata' in (select qid from city_links where place_id is null)
         and source = any($1) and status <> 'merged'
       order by attributes->>'wikidata', source = 'iso3166' desc, natural_key like '%-%', natural_key
     ) e
     where l.place_id is null and l.qid = e.qid`,
    [MATCHED_SOURCES],
  );
  await db.query(
    `update city_links l set city_id = public.resolve_entity(e.id)
     from public.entities e where e.source = $1 and e.natural_key = l.city_qid`,
    [WIKIDATA],
  );
  const missingPlaces = await names(
    "select distinct name || ' (' || key || ')' as label from city_links where place_id is null order by 1",
  );
  const missingCities = await names(
    "select city_qid || ', for ' || string_agg(name, ', ' order by name) as label from city_links where city_id is null group by city_qid order by 1",
  );
  const farAway = await names(`
    delete from city_links l
    using public.entities place, public.entities city
    where l.source = 'unesco' and place.id = l.place_id and city.id = l.city_id
      and not extensions.st_dwithin(place.geog, city.geog, 25000)
    returning l.name || ' (' || l.key || ')' as label`);
  await db.query(`
    delete from city_links l
    where place_id is null or city_id is null or place_id = city_id
      or exists (select 1 from public.containment_edges part where part.parent_id = l.place_id and part.kind = 'component')`);

  // What came in through the back-end (list_drafts) has its city from there, and is in no file here.
  const drafts = await db.query<{ yes: boolean }>("select to_regclass('public.list_draft_things') is not null as yes");
  const ours = drafts.rows[0].yes ? " and not exists (select 1 from public.list_draft_things t where t.entity_id = ce.child_id and t.made)" : "";
  const removed = await names(
    `with gone as (
       delete from public.containment_edges ce
       using public.entities city, public.entity_types t, public.entities place
       where city.id = ce.parent_id and t.id = city.entity_type_id and t.key = 'city' and city.source = $1
         and place.id = ce.child_id and place.source = any($2) and ce.kind = 'geographic'${ours}
         and not exists (select 1 from city_links l where l.place_id = ce.child_id and l.city_id = ce.parent_id)
       returning ce.child_id as id, place.canonical_name || ' in ' || city.canonical_name as label
     ), noted as (insert into touched select distinct id from gone on conflict do nothing)
     select label from gone order by 1`,
    [WIKIDATA, CITY_LINK_SOURCES],
  );
  if (await hasLocations(db)) {
    await touching(
      db,
      `delete from public.entity_locations el
       using public.entities city, public.entity_types t, public.entities place
       where city.id = el.place_id and t.id = city.entity_type_id and t.key = 'city' and city.source = $1
         and place.id = el.entity_id and place.source = any($2)${ours.replace("ce.child_id", "el.entity_id")}
         and not exists (select 1 from city_links l where l.place_id = el.entity_id and l.city_id = el.place_id)
       returning el.entity_id as id`,
      [WIKIDATA, CITY_LINK_SOURCES],
    );
  }
  const added = await touching(db, `
    insert into public.containment_edges (child_id, parent_id, kind)
    select distinct place_id, city_id, 'geographic'::public.containment_kind from city_links
    on conflict do nothing returning child_id as id`);
  const linked = await db.query<{ n: number }>("select count(distinct place_id)::int as n from city_links");
  return { linked: linked.rows[0].n, added, removed, farAway, missingPlaces, missingCities };
}

const hasLocations = (db: Client) => hasTable(db, "entity_locations");
async function hasTable(db: Client, name: string): Promise<boolean> {
  const found = await db.query<{ yes: boolean }>("select to_regclass('public.' || $1) is not null as yes", [name]);
  return found.rows[0].yes;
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
