import assert from "node:assert/strict";
import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import { after, before, beforeEach, test } from "node:test";
import { Client } from "pg";

// The city around a spot, the lists in it, and who sees where somebody lives.
// Needs a server with PostGIS where a throwaway database may be created. Never point it at Supabase.
const serverUrl = process.env.TEST_DATABASE_URL;
const options = { skip: serverUrl ? false : "TEST_DATABASE_URL is not set" };
const DB_NAME = "nearby_test";
const ALEX = "00000000-0000-0000-0000-000000000001", NOOR = "00000000-0000-0000-0000-000000000002";
const root = path.join(import.meta.dirname, "../..");
// Ids in the order they are inserted below. Haarlem has more on our lists than Amsterdam, but no list of its own.
const NL = 1, AMS = 2, HAARLEM = 3, UTRECHT = 4;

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
    create or replace function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('test.uid', true), '')::uuid $$;
    grant usage on schema auth, public, extensions to anon, authenticated;
    grant select on public.logs, public.entity_merges, public.containment_closure, public.entities, public.entity_types,
      public.lists, public.list_member_places, public.profiles to anon, authenticated;`);
});
after(async () => {
  if (!serverUrl) return;
  await db.end();
  await withServer(`drop database ${DB_NAME}`);
});

beforeEach(async () => {
  if (!serverUrl) return;
  await db.query(`
    reset role;
    truncate public.entity_types, public.catalogues, public.entities, public.lists, public.friendships, auth.users restart identity cascade;
    insert into public.entity_types (key, name, primitive) values ('country', 'Country', 'place'), ('city', 'City', 'place'), ('museum', 'Museum', 'place');
    insert into public.entities (entity_type_id, canonical_name, slug, source, natural_key, lat, lng) values
      (1, 'Netherlands', 'nl', 'iso3166', 'NL', 52.2, 5.3), (2, 'Amsterdam', 'ams', 'wikidata', 'Q727', 52.37, 4.9),
      (2, 'Haarlem', 'haarlem', 'wikidata', 'Q9920', 52.38, 4.64), (2, 'Utrecht', 'utrecht', 'wikidata', 'Q803', 52.09, 5.12);
    insert into public.entities (entity_type_id, canonical_name, slug, source, natural_key, lat, lng)
      select 3, 'Museum ' || n, 'm' || n, 'curated', 'm' || n, 52.37, 4.9 from generate_series(1, 12) n;
    insert into public.containment_edges (child_id, parent_id, kind) select id, ${NL}, 'geographic' from public.entities where id in (2, 3, 4);
    -- Museums 1 to 5 in Amsterdam, 6 to 12 in Haarlem.
    insert into public.containment_edges (child_id, parent_id, kind) select id, case when id <= 9 then ${AMS} else ${HAARLEM} end, 'geographic' from public.entities where id > 4;
    insert into public.catalogues (key, name, entity_type_id, size_class) values ('all', 'all', 3, 'finite'), ('ams', 'ams', 3, 'finite');
    insert into public.lists (catalogue_id, name, slug, kind, is_official, visibility, city_id) values
      (1, 'Museums', 'museums', 'manual', true, 'public', null), (2, 'Top museums in Amsterdam', 'top', 'manual', true, 'public', ${AMS});
    insert into public.list_members (list_id, entity_id) select 1, id from public.entities where id > 4;
    insert into public.list_members (list_id, entity_id) select 2, id from public.entities where id between 5 and 9;
    insert into auth.users (id, email) values ('${ALEX}', 'a@example.com'), ('${NOOR}', 'n@example.com');
    insert into public.profiles (id, username, display_name, profile_public) values ('${ALEX}', 'alex', 'Alex', true), ('${NOOR}', 'noor', 'Noor', true)
      on conflict (id) do update set username = excluded.username, profile_public = true;
    select public.rebuild_containment_closure();
    select public.refresh_list_member_places();`);
});

async function as<T>(who: string | null, sql: string): Promise<T> {
  await db.query(`set test.uid = '${who ?? ""}'; set role ${who ? "authenticated" : "anon"}`);
  try { return Object.values((await db.query(sql)).rows[0] ?? {})[0] as T; } finally { await db.query("reset role"); }
}
const log = (from: number, to: number) => db.query(
  `insert into public.logs (user_id, entity_id, status, visibility) select '${ALEX}', id, 'logged', 'public' from public.entities where id between ${from} and ${to}`);
const placeSeenBy = async (who: string | null) => (await as<{ place: { city: string | null; code: string } | null }>(who, "select public.profile_page('alex')")).place;

test("the city around a spot: one with its own list first, else where our lists have most", options, async () => {
  const near = (lat: number, lng: number) => as<{ name: string } | null>(null, `select public.city_near(${lat}, ${lng})`);
  assert.equal((await near(52.38, 4.7))?.name, "Amsterdam");
  await db.query("delete from public.lists where id = 2");
  assert.equal((await near(52.38, 4.7))?.name, "Haarlem");
  assert.equal((await near(52.09, 5.12))?.name, "Utrecht");
  assert.equal((await near(0, 0)) ?? null, null);
});

test("the bigger lists in a city leave out the lists of one city", options, async () => {
  await db.query("set role anon");
  const { rows } = await db.query(`select * from public.lists_in_city(${AMS})`);
  await db.query("reset role");
  assert.deepEqual(rows.map((r) => [Number(r.list_id), r.members]), [[1, 5]]);
});

test("the question comes from five ticks in one city, and stops after an answer", options, async () => {
  const guess = () => as<{ name: string } | null>(ALEX, "select public.my_city_guess()");
  await log(5, 8);
  assert.equal((await guess()) ?? null, null);
  await log(9, 9);
  assert.equal((await guess())?.name, "Amsterdam");
  await as(ALEX, `select public.my_not_here(${AMS})`);
  assert.equal((await guess()) ?? null, null);
  await log(10, 16);
  assert.equal((await guess())?.name, "Haarlem");
  await as(ALEX, `select public.my_set_place(${UTRECHT})`);
  assert.equal((await guess()) ?? null, null);
});

test("where somebody lives is for friends, unless they choose otherwise", options, async () => {
  await as(ALEX, `select public.my_set_place(${AMS})`);
  assert.equal(await placeSeenBy(null), null);
  assert.equal(await placeSeenBy(NOOR), null);
  assert.equal((await as(NOOR, "select count(*)::int from public.profile_places")), 0);
  await db.query(`insert into public.friendships (asker, asked, status) values ('${ALEX}', '${NOOR}', 'friends')`);
  assert.deepEqual(await placeSeenBy(NOOR), { city: "Amsterdam", country: "Netherlands", code: "NL" });
  await as(ALEX, `select public.my_set_place(${AMS}, 'private')`);
  assert.equal(await placeSeenBy(NOOR), null);
  // Only the country, and the choice of who sees it stays.
  await as(ALEX, `select public.my_set_place(${NL})`);
  assert.equal(await placeSeenBy(NOOR), null);
  await as(ALEX, `select public.my_set_place(${NL}, 'public')`);
  assert.deepEqual(await placeSeenBy(null), { city: null, country: "Netherlands", code: "NL" });
  await as(ALEX, "select public.my_set_place(null)");
  assert.equal(await placeSeenBy(null), null);
});

test("only a city or a country, only for yourself", options, async () => {
  await assert.rejects(as(ALEX, "select public.my_set_place(5)"), /city or a country/);
  await assert.rejects(as(null, `select public.my_set_place(${AMS})`), /permission denied/);
  await assert.rejects(as(ALEX, `insert into public.profile_places (user_id, city_id) values ('${ALEX}', ${AMS})`), /permission denied/);
});
