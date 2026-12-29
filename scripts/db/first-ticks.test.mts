import assert from "node:assert/strict";
import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import { after, before, test } from "node:test";
import { Client } from "pg";

// What somebody can tick straight away on a long list in the first minutes (start_things()).
// Needs a server with PostGIS where a throwaway database may be created. Never point it at Supabase.
const serverUrl = process.env.TEST_DATABASE_URL;
const options = { skip: serverUrl ? false : "TEST_DATABASE_URL is not set" };
const DB_NAME = "first_ticks_test";
const root = path.join(import.meta.dirname, "../..");
const NL = 1, AMS = 2, HAARLEM = 3, UTRECHT = 4, FIRST = 5;

let db: Client;
async function withServer(sql: string): Promise<void> {
  const server = new Client({ connectionString: serverUrl });
  await server.connect();
  await server.query(sql);
  await server.end();
}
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
    await db.query((await readFile(path.join(migrations, file), "utf8")).replace(/^create extension .*\bhttp\b.*$/m, ""));
  }
  await db.query(`
    truncate public.entity_types, public.catalogues, public.entities, public.lists restart identity cascade;
    insert into public.entity_types (key, name, primitive) values ('country', 'Country', 'place'), ('city', 'City', 'place'), ('museum', 'Museum', 'place');
    insert into public.entities (entity_type_id, canonical_name, slug, source, natural_key, lat, lng) values
      (1, 'Netherlands', 'nl', 'iso3166', 'NL', 52.2, 5.3), (2, 'Amsterdam', 'ams', 'wikidata', 'Q727', 52.37, 4.9),
      (2, 'Haarlem', 'haarlem', 'wikidata', 'Q9920', 52.38, 4.64), (2, 'Utrecht', 'utrecht', 'wikidata', 'Q803', 52.09, 5.12);
    -- Museum 1 is in the middle of Amsterdam, each next one further out. 1 to 5 in Amsterdam, 6 in Haarlem, the rest only in the country.
    insert into public.entities (entity_type_id, canonical_name, slug, source, natural_key, lat, lng)
      select 3, 'Museum ' || n, 'm' || n, 'curated', 'm' || n, 52.37 + n * 0.001, 4.9 from generate_series(1, 20) n;
    insert into public.containment_edges (child_id, parent_id, kind) select id, ${NL}, 'geographic' from public.entities where id in (2, 3, 4);
    insert into public.containment_edges (child_id, parent_id, kind)
      select id, case when id < ${FIRST + 5} then ${AMS} when id = ${FIRST + 5} then ${HAARLEM} else ${NL} end, 'geographic' from public.entities where id >= ${FIRST};
    insert into public.catalogues (key, name, entity_type_id, size_class) values ('all', 'all', 3, 'finite'), ('ams', 'ams', 3, 'finite');
    insert into public.lists (catalogue_id, name, slug, kind, is_official, visibility, city_id) values
      (1, 'Museums', 'museums', 'manual', true, 'public', null), (2, 'Top museums in Amsterdam', 'top', 'manual', true, 'public', ${AMS}), (1, 'Mine', 'mine', 'manual', false, 'private', null);
    insert into public.list_members (list_id, entity_id) select 1, id from public.entities where id >= ${FIRST};
    -- The fourth is the best of the city, the third the best known, the second closed for good.
    insert into public.list_members (list_id, entity_id, rank) values (2, ${FIRST + 3}, 1);
    insert into public.known_things values (${FIRST + 2}, 30), (${FIRST + 10}, 90);
    insert into public.list_well_known values (1, 1, ${FIRST + 10}), (1, 2, ${FIRST + 2});
    update public.entities set attributes = '{"closed": "2019"}' where id = ${FIRST + 1};
    select public.rebuild_containment_closure();
    select public.refresh_list_member_places();`);
});
after(async () => {
  if (!serverUrl) return;
  await db.end();
  await withServer(`drop database ${DB_NAME}`);
});

type Place = { name: string | null; kind: string; rows: { id: string; name: string; place: string | null }[] } | null;
async function things(list: number, city: number | null): Promise<{ near: Place; wider: Place; known: { name: string }[] } | null> {
  return (await db.query("select public.start_things($1, $2) as v", [list, city])).rows[0].v;
}
const names = (rows: { name: string }[] | undefined) => rows?.map((r) => Number(r.name.replace("Museum ", "")));

test("in a city: our own best list first, then the best known, then the closest, and nothing that closed", options, async () => {
  const got = await things(1, AMS);
  assert.equal(got?.near?.name, "Amsterdam");
  assert.deepEqual(names(got?.near?.rows), [4, 3, 1, 5]);
  assert.equal(got?.near?.rows[0].place, "Amsterdam");
  assert.equal(got?.wider?.name, "Netherlands");
  assert.equal(names(got?.wider?.rows)?.[0], 4, "the best of the city goes first there too");
  assert.equal(names(got?.wider?.rows)?.[1], 11);
  assert.deepEqual(names(got?.known), [11, 3]);
});
test("a city with fewer than three starts with the country", options, async () => {
  for (const city of [HAARLEM, UTRECHT]) {
    const got = await things(1, city);
    assert.equal(got?.near?.name, "Netherlands");
    assert.equal(got?.near?.rows.length, 19);
    assert.equal(got?.wider, null);
  }
});
test("without a city only what is well known, and never a whole list", options, async () => {
  assert.deepEqual(await things(1, null).then((x) => [x?.near, x?.wider, names(x?.known)]), [null, null, [11, 3]]);
  assert.deepEqual((await things(2, null))?.known, []);
});
test("only lists of ours", options, async () => {
  assert.equal(await things(3, AMS), null);
  assert.equal(await things(99, AMS), null);
});
