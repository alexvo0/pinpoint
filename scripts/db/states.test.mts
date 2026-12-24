import assert from "node:assert/strict";
import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import { after, before, test } from "node:test";
import { Client } from "pg";

// US states as parts of a list, and lists near a city that fall back to its state or country.
// Needs a server with PostGIS where a throwaway database may be created. Never point it at Supabase.
const serverUrl = process.env.TEST_DATABASE_URL;
const options = { skip: serverUrl ? false : "TEST_DATABASE_URL is not set" };
const DB_NAME = "states_test";
const root = path.join(import.meta.dirname, "../..");

let db: Client;
async function withServer(sql: string): Promise<void> {
  const server = new Client({ connectionString: serverUrl });
  await server.connect();
  await server.query(sql);
  await server.end();
}
const one = async <T,>(sql: string) => Object.values((await db.query(sql)).rows[0] ?? {})[0] as T;
const id = (name: string) => one<string>(`select id from public.entities where canonical_name = '${name}'`);

before(async () => {
  if (!serverUrl) return;
  await withServer(`drop database if exists ${DB_NAME}`);
  await withServer(`create database ${DB_NAME}`);
  const url = new URL(serverUrl);
  url.pathname = `/${DB_NAME}`;
  db = new Client({ connectionString: url.toString() });
  await db.connect();
  await db.query(await readFile(path.join(root, "scripts/import/test/setup.sql"), "utf8"));
  const migrations = path.join(root, "supabase/migrations");
  for (const file of (await readdir(migrations)).sort()) {
    // What is in the database before the states: they have to be given to it.
    if (file.endsWith("_us_states.sql")) await seed();
    await db.query((await readFile(path.join(migrations, file), "utf8")).replace(/^create extension .*\bhttp\b.*$/m, ""));
  }
});
after(async () => {
  if (!serverUrl) return;
  await db.end();
  await withServer(`drop database ${DB_NAME}`);
});

/** Twelve museums in Seattle, three in Spokane, one in Portland, one airport in Seattle, and 92 museums in Amsterdam. */
async function seed() {
  await db.query(`
    insert into public.entity_types (key, name, primitive) values ('continent', 'Continent', 'place'), ('country', 'Country', 'place'),
      ('city', 'City', 'place'), ('museum', 'Museum', 'place') on conflict (key) do nothing;
    insert into public.entities (entity_type_id, canonical_name, slug, source, natural_key, lat, lng)
      select t.id, v.name, public.slugify(v.name), v.source, v.key, v.lat, v.lng from (values
        ('country', 'United States', 'iso3166', 'US', 39.8, -98.6), ('country', 'Netherlands', 'iso3166', 'NL', 52.2, 5.3),
        ('city', 'Seattle', 'wikidata', 'Q5083', 47.61, -122.33), ('city', 'Spokane', 'wikidata', 'Q187805', 47.66, -117.43),
        ('city', 'Portland', 'wikidata', 'Q6106', 45.52, -122.68), ('city', 'Amsterdam', 'wikidata', 'Q727', 52.37, 4.9)
      ) v(type, name, source, key, lat, lng) join public.entity_types t on t.key = v.type;
    insert into public.entities (entity_type_id, canonical_name, slug, source, natural_key, lat, lng)
      select t.id, v.city || ' museum ' || n, lower(v.city) || n, 'curated', v.city || n, v.lat, v.lng
      from (values ('Seattle', 12, 47.61, -122.33), ('Spokane', 3, 47.66, -117.43), ('Portland', 1, 45.52, -122.68), ('Amsterdam', 92, 52.37, 4.9)) v(city, many, lat, lng)
      cross join lateral generate_series(1, v.many) n join public.entity_types t on t.key = 'museum';
    insert into public.entities (entity_type_id, canonical_name, slug, source, natural_key, lat, lng)
      select id, 'Sea-Tac', 'sea-tac', 'curated', 'SEA', 47.45, -122.31 from public.entity_types where key = 'airport';
    insert into public.containment_edges (child_id, parent_id, kind)
      select e.id, p.id, 'geographic' from public.entities e join public.entity_types t on t.id = e.entity_type_id
      join public.entities p on p.natural_key = case when e.canonical_name in ('Amsterdam') or e.canonical_name like 'Amsterdam %' then 'NL' else 'US' end
      where t.key in ('city', 'museum', 'airport');
    insert into public.containment_edges (child_id, parent_id, kind)
      select e.id, c.id, 'geographic'::public.containment_kind from public.entities e join public.entities c on e.canonical_name like c.canonical_name || ' museum %'
      union all select e.id, c.id, 'geographic'::public.containment_kind from public.entities e, public.entities c where e.natural_key = 'SEA' and c.canonical_name = 'Seattle';
    insert into public.catalogues (key, name, entity_type_id, size_class) select 'm', 'm', id, 'finite' from public.entity_types where key = 'museum';
    insert into public.lists (catalogue_id, name, slug, kind, is_official, visibility)
      select id, 'Museums', 'museums', 'manual', true, 'public' from public.catalogues where key = 'm';
    insert into public.list_members (list_id, entity_id)
      select l.id, e.id from public.lists l, public.entities e where l.slug = 'museums' and (e.canonical_name like '%museum %' or e.natural_key = 'SEA');
    select public.rebuild_containment_closure();
    select public.refresh_list_member_places();`);
}

const snapshot = () => Promise.all(["containment_closure", "list_member_places", "list_place_counts"].map(async (t) =>
  (await db.query(`select x::text from public.${t} x order by 1`)).rows.map((r) => r.x as string)));
const near = async (city: string) => (await db.query(`select n.place, n.kind, n.members from public.lists_near(${await id(city)}) n
  join public.lists l on l.id = n.list_id where l.slug = 'museums'`)).rows.map((r) => `${r.place} ${r.kind} ${r.members}`);

test("what the migration added is what a full rebuild would give", options, async () => {
  const added = await snapshot();
  await db.query("select public.rebuild_containment_closure(); select public.refresh_list_member_places();");
  assert.deepEqual(await snapshot(), added);
});

test("a list near a city: the city, else its state, else its country", options, async () => {
  assert.deepEqual(await near("Seattle"), ["Seattle city 13"]);
  assert.deepEqual(await near("Spokane"), ["Washington state 16"]);
  assert.deepEqual(await near("Portland"), ["United States country 17"]);
  assert.deepEqual(await near("Amsterdam"), ["Amsterdam city 92"]);
});

test("an airport keeps its state as a location, so a log of it does not count for the state", options, async () => {
  const sea = await id("Sea-Tac"), wa = await id("Washington");
  assert.equal(await one(`select count(*)::int from public.entity_locations where entity_id = ${sea} and place_id = ${wa}`), 1);
  assert.equal(await one(`select count(*)::int from public.containment_closure where descendant_id = ${sea} and ancestor_id = ${wa}`), 0);
  assert.equal(await one(`select public.entity_country_codes(${sea})::text`), '["US"]');
});

test("a new thing gets its state, and loses it when it moves to another country", options, async () => {
  const thing = await one<string>(`insert into public.entities (entity_type_id, canonical_name, slug, source, natural_key, lat, lng)
    select id, 'New one', 'new-one', 'curated', 'new', 45.52, -122.68 from public.entity_types where key = 'museum' returning id`);
  const state = () => one<string | null>(`select p.canonical_name from public.containment_edges c join public.entities p on p.id = c.parent_id
    join public.entity_types t on t.id = p.entity_type_id and t.key = 'state' where c.child_id = ${thing}`);
  await db.query(`insert into public.containment_edges (child_id, parent_id, kind) values (${thing}, ${await id("United States")}, 'geographic')`);
  assert.equal(await state(), "Oregon");
  await db.query(`update public.entities set lat = 47.61, lng = -122.33 where id = ${thing}`);
  assert.equal(await state(), "Washington");
  await db.query(`delete from public.containment_edges where child_id = ${thing} and parent_id = ${await id("United States")}`);
  assert.equal(await state() ?? null, null);
});

test("the states of a country on a list, and the cities of a state", options, async () => {
  const list = await one<string>("select id from public.lists where slug = 'museums'");
  const names = async (sql: string) => (await db.query(sql)).rows.map((r) => `${r.name} ${r.members}`);
  assert.deepEqual(await names(`select * from public.list_state_parts(${list}, ${await id("United States")})`), ["Washington 16"]);
  assert.deepEqual(await names(`select * from public.list_city_parts(${list}, ${await id("Washington")})`), ["Seattle 13"]);
  assert.deepEqual(await names(`select name, members from public.search_list_parts('museums washington')`), ["Washington 16"]);
  // Where somebody is now: the state, when the city has too little.
  assert.deepEqual((await db.query(`select name, part_type from public.my_part_pills(${list}, ${await id("Spokane")})`)).rows[0], { name: "Washington", part_type: "state" });
});
