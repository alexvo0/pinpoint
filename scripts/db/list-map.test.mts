import assert from "node:assert/strict";
import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import { after, before, beforeEach, test } from "node:test";
import { Client } from "pg";

// What the explorable map of a list reads: my_list_map, list_map_view and my_list_things.
// Needs a server with PostGIS where a throwaway database may be created. Never point it at Supabase.
const serverUrl = process.env.TEST_DATABASE_URL;
const options = { skip: serverUrl ? false : "TEST_DATABASE_URL is not set" };
const DB_NAME = "list_map_test";
const ALEX = "00000000-0000-0000-0000-000000000001", NOOR = "00000000-0000-0000-0000-000000000002";
const root = path.join(import.meta.dirname, "../..");
// Ids in the order they are inserted below.
const NL = 1, AMS = 2, ARENA = 3, MUSEUM = 4, PARIS = 5;
const CAPITALS = 1, CITIES = 2, COUNTRIES = 3;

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
    grant select, insert, update, delete on public.logs to authenticated;
    grant select on public.logs, public.entity_merges, public.containment_closure, public.entities, public.entity_types,
      public.lists, public.list_members, public.user_list_settings, public.profiles, public.list_member_places to anon, authenticated;`);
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
    truncate public.entity_types, public.catalogues, public.entities, public.lists, auth.users, public.tick_explained restart identity cascade;
    insert into public.entity_types (key, name, primitive) values
      ('country', 'Country', 'place'), ('city', 'City', 'place'), ('stadium', 'Stadium', 'place');
    insert into public.catalogues (key, name, entity_type_id, size_class) values ('c', 'c', 2, 'finite');
    insert into public.lists (catalogue_id, name, slug, kind, is_official)
      select 1, x, x, 'manual', true from unnest(array['capitals', 'cities', 'countries']) x;
    insert into public.entities (entity_type_id, canonical_name, slug, source, natural_key, lat, lng) values
      (1, 'Netherlands', 'nl', 't', 'NL', 52.5, 5.75), (2, 'Amsterdam', 'ams', 't', '2', 52.37, 4.9), (3, 'Arena', 'arena', 't', '3', 52.31, 4.94),
      (3, 'Museum', 'museum', 't', '4', 52.36, 4.88), (2, 'Paris', 'paris', 't', '5', 48.86, 2.35);
    insert into public.containment_edges (parent_id, child_id, kind) values
      (${NL}, ${AMS}, 'geographic'), (${AMS}, ${ARENA}, 'geographic'), (${AMS}, ${MUSEUM}, 'geographic');
    insert into public.list_members (list_id, entity_id) values
      (${CAPITALS}, ${AMS}), (${CAPITALS}, ${PARIS}), (${CITIES}, ${AMS}), (${COUNTRIES}, ${NL});
    select public.rebuild_containment_closure();
    select public.refresh_list_member_places();
    insert into auth.users (id, email) values ('${ALEX}', 'alex@example.com'), ('${NOOR}', 'noor@example.com');`);
});

type Point = [lng: number, lat: number, done: number, n: number, id: string | null, iso: string | null];
type MapPage = { whole: boolean; points: Point[] };
type Thing = { id: string; name: string; place: string | null; done: boolean; logged: boolean; via: { name: string; n: number } | null };
const as = (id: string | null) => db.query(`reset role; select set_config('test.uid', '${id ?? ""}', false); set role ${id ? "authenticated" : "anon"}`);
const log = (entity: number, who = ALEX) =>
  db.query("insert into public.logs (user_id, entity_id, status, visibility) values ($1, $2, 'logged', 'private')", [who, entity]);
/** `whole` 0 makes a short list behave like a very long one. */
const map = async (list: number, o: { whole?: number; part?: number } = {}) =>
  (await db.query<{ m: MapPage }>("select public.my_list_map($1, $2, p_whole => $3) as m", [list, o.part ?? null, o.whole ?? 4000])).rows[0].m;
const view = async (list: number, [w, s, e, n]: number[], o: { part?: number; fact?: string; most?: number } = {}) =>
  (await db.query<{ v: [number, number, string][] | null }>("select public.list_map_view($1, $2, $3, $4, $5, $6, $7, $8) as v",
    [list, w, s, e, n, o.part ?? null, o.fact ?? null, o.most ?? 400])).rows[0].v;
const things = async (list: number, ids: number[]) =>
  (await db.query<{ t: Thing[] }>("select public.my_list_things($1, $2) as t", [list, ids])).rows[0].t;
const byId = (m: MapPage) => Object.fromEntries(m.points.map((p) => [p[4], p]));

test("a short list comes whole, with what is done", options, async () => {
  await as(ALEX);
  await log(ARENA);
  const m = await map(CAPITALS);
  assert.equal(m.whole, true);
  assert.deepEqual(byId(m)[AMS], [4.9, 52.37, 1, 1, String(AMS), null]);
  assert.deepEqual(byId(m)[PARIS], [2.35, 48.86, 0, 1, String(PARIS), null]);
  assert.equal((await map(COUNTRIES)).points[0][5], "NL");
});

test("of a long list your own come by themselves, and the rest per view", options, async () => {
  await as(ALEX);
  await log(ARENA);
  assert.deepEqual(await map(CAPITALS, { whole: 0 }), { whole: false, points: [[4.9, 52.37, 1, 1, String(AMS), null]] });
  assert.deepEqual(await view(CAPITALS, [2, 48, 3, 49]), [[2.35, 48.86, String(PARIS)]]);
  const all = [-180, -90, 180, 90];
  assert.equal((await view(CAPITALS, all))?.length, 2);
  // More than can be told apart: nothing, which is not the same as an empty view.
  assert.equal(await view(CAPITALS, all, { most: 1 }), null);
  assert.deepEqual(await view(CAPITALS, [100, 0, 110, 10]), []);
  assert.deepEqual((await view(CAPITALS, all, { part: NL }))?.map((p) => p[2]), [String(AMS)]);
  await db.query("insert into public.list_tick_exceptions (user_id, list_id, entity_id) values ($1, $2, $3)", [ALEX, CAPITALS, AMS]);
  assert.deepEqual((await map(CAPITALS, { whole: 0 })).points, []);
  await as(null);
  assert.deepEqual(await map(CAPITALS, { whole: 0 }), { whole: false, points: [] });
  assert.equal((await view(CAPITALS, all))?.length, 2);
});

test("a private list shows nothing of itself on the map to others", options, async () => {
  await db.query("update public.lists set visibility = 'private', owner_id = $1, is_official = false where id = $2", [ALEX, CAPITALS]);
  await as(NOOR);
  assert.deepEqual(await view(CAPITALS, [-180, -90, 180, 90]), []);
  await as(ALEX);
  assert.equal((await view(CAPITALS, [-180, -90, 180, 90]))?.length, 2);
});

test("a chosen part leaves out the rest", options, async () => {
  await as(null);
  assert.deepEqual((await map(CAPITALS, { part: NL })).points.map((p) => p[4]), [String(AMS)]);
});

test("an untick on the list shows on its map and in its pop-up", options, async () => {
  await as(ALEX);
  await log(ARENA);
  await log(MUSEUM);
  const [ams] = await things(CAPITALS, [AMS]);
  assert.deepEqual([ams.done, ams.logged, ams.via?.n, ams.place], [true, false, 2, "Netherlands"]);
  await db.query("insert into public.list_tick_exceptions (user_id, list_id, entity_id) values ($1, $2, $3)", [ALEX, CAPITALS, AMS]);
  assert.equal(byId(await map(CAPITALS))[AMS][2], 0);
  assert.deepEqual((await things(CAPITALS, [AMS])).map((t) => [t.done, t.via]), [[false, null]]);
  assert.equal((await things(CITIES, [AMS]))[0].done, true);
});

test("the pop-up only knows things on the list, and only your own logs", options, async () => {
  await as(ALEX);
  await log(PARIS);
  assert.deepEqual((await things(CAPITALS, [PARIS, ARENA])).map((t) => [t.name, t.done, t.logged, t.via]), [["Paris", true, true, null]]);
  for (const who of [NOOR, null]) {
    await as(who);
    assert.equal((await things(CAPITALS, [PARIS]))[0].done, false);
    assert.equal(byId(await map(CAPITALS))[PARIS][2], 0);
  }
});

test("the pop-up says the town of a building that is linked to no city", options, async () => {
  await db.query(`
    insert into public.entities (entity_type_id, canonical_name, slug, source, natural_key, lat, lng, attributes) values
      (3, 'Anfield', 'anfield', 't', '6', 53.43, -2.96, '{"city": "Liverpool"}');
    insert into public.containment_edges (parent_id, child_id, kind) values (${NL}, 6, 'geographic');
    insert into public.list_members (list_id, entity_id) values (${CAPITALS}, 6), (${CAPITALS}, ${ARENA});
    select public.rebuild_containment_closure();`);
  await db.query(`update public.entities set attributes = '{"city": "Elsewhere"}' where id = ${ARENA}`);
  await as(ALEX);
  const place = Object.fromEntries((await things(CAPITALS, [6, ARENA]) as unknown as { id: string; place: string }[]).map((t) => [t.id, t.place]));
  assert.deepEqual(place, { 6: "Liverpool, Netherlands", [ARENA]: "Amsterdam, Netherlands" });
});
