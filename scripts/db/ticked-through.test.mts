import assert from "node:assert/strict";
import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import { after, before, beforeEach, test } from "node:test";
import { Client } from "pg";

// Ticks that come from another log, and unticking them on one list.
// Needs a server with PostGIS where a throwaway database may be created. Never point it at Supabase.
const serverUrl = process.env.TEST_DATABASE_URL;
const options = { skip: serverUrl ? false : "TEST_DATABASE_URL is not set" };
const DB_NAME = "ticked_through_test";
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
      public.lists, public.list_members, public.list_member_places, public.user_list_settings, public.profiles to anon, authenticated;`);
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
      (1, 'Netherlands', 'nl', 't', '1', 52, 5), (2, 'Amsterdam', 'ams', 't', '2', 52, 5), (3, 'Arena', 'arena', 't', '3', 52, 5),
      (3, 'Museum', 'museum', 't', '4', 52, 5), (2, 'Paris', 'paris', 't', '5', 48, 2);
    insert into public.containment_edges (parent_id, child_id, kind) values
      (${NL}, ${AMS}, 'geographic'), (${AMS}, ${ARENA}, 'geographic'), (${AMS}, ${MUSEUM}, 'geographic');
    insert into public.list_members (list_id, entity_id) values
      (${CAPITALS}, ${AMS}), (${CAPITALS}, ${PARIS}), (${CITIES}, ${AMS}), (${COUNTRIES}, ${NL});
    select public.rebuild_containment_closure();
    insert into auth.users (id, email) values ('${ALEX}', 'alex@example.com'), ('${NOOR}', 'noor@example.com');`);
});

type Row = { id: string; done: boolean; logged: boolean; via: { name: string; n: number } | null };
type Page = { total: number; done: number; through: number; matched: number; rows: Row[] };
const as = (id: string | null) => db.query(`reset role; select set_config('test.uid', '${id ?? ""}', false); set role ${id ? "authenticated" : "anon"}`);
const log = (entity: number, who = ALEX) =>
  db.query("insert into public.logs (user_id, entity_id, status, visibility) values ($1, $2, 'logged', 'private')", [who, entity]);
const untick = (list: number, entity: number) =>
  db.query("insert into public.list_tick_exceptions (user_id, list_id, entity_id) values ($1, $2, $3)", [ALEX, list, entity]);
const page = async (list: number, filter = "all") =>
  (await db.query<{ p: Page }>("select public.my_list_page($1, null, $2) as p", [list, filter])).rows[0].p;
const row = async (list: number, id: number) => (await page(list)).rows.find((r) => r.id === String(id))!;
const progress = async (list: number) =>
  (await db.query<{ done: number }>("select done from public.my_lists_progress_in_parts($1)", [[list]])).rows[0].done;
const pointsDone = async (list: number) =>
  (await db.query<{ p: { points: number[][] } }>("select public.my_list_points($1) as p", [list])).rows[0].p.points.reduce((n, p) => n + p[2], 0);
const stored = async (list: number) => {
  await db.query("select public.recompute_my_progress()");
  await db.query("reset role");
  const { rows } = await db.query<{ n: number }>("select logged_count as n from public.user_list_progress where user_id = $1 and list_id = $2", [ALEX, list]);
  await as(ALEX);
  return rows[0]?.n ?? 0;
};

test("a row ticked through other logs of one kind names the newest one and how many there are", options, async () => {
  await as(ALEX);
  await log(MUSEUM);
  await db.query("update public.logs set created_at = now() - interval '1 day'");
  await log(ARENA);
  const p = await page(CAPITALS);
  assert.equal(p.through, 1);
  const ams = await row(CAPITALS, AMS);
  assert.deepEqual([ams.done, ams.logged, ams.via], [true, false, { name: "Arena", n: 2 }]);
  assert.equal((await row(CAPITALS, PARIS)).via, null);
  assert.deepEqual((await page(CAPITALS, "through")).rows.map((r) => r.id), [String(AMS)]);
  const { rows } = await db.query("select public.my_through($1) as t", [AMS]);
  assert.deepEqual([rows[0].t.n, rows[0].t.items.map((i: { name: string }) => i.name)], [2, ["Arena", "Museum"]]);
});

test("the reason is the most telling log: a country before a sight, a sight before a chain", options, async () => {
  // Europe > Netherlands > Amsterdam > (Arena, Museum), plus a World Heritage Site and a McDonald's in the Netherlands.
  await db.query(`
    insert into public.entity_types (key, name, primitive, reason_rank) values
      ('continent', 'Continent', 'place', 10), ('whs', 'World Heritage Site', 'place', 30), ('mcdonalds', 'Chain restaurant', 'place', 90);
    update public.entity_types set reason_rank = 10 where key = 'country';
    insert into public.entities (id, entity_type_id, canonical_name, slug, source, natural_key, lat, lng) overriding system value values
      (11, 4, 'Europe', 'europe', 't', '11', 50, 5), (12, 5, 'Canals', 'canals', 't', '12', 52, 5), (13, 6, 'McDonalds', 'mc', 't', '13', 52, 5);
    insert into public.containment_edges (parent_id, child_id, kind) values
      (11, ${NL}, 'geographic'), (${NL}, 12, 'geographic'), (${NL}, 13, 'geographic');
    insert into public.list_members (list_id, entity_id) values (${COUNTRIES}, 11);
    select public.rebuild_containment_closure();`);
  await as(ALEX);
  const reasons = async (id: number) => {
    const things = (await db.query("select public.my_list_things($1, $2) as t", [COUNTRIES, [id]])).rows[0].t;
    const why = (await db.query("select public.my_through($1) as t", [id])).rows[0].t;
    const { via } = await row(COUNTRIES, id);
    assert.deepEqual(things[0].via, via);
    assert.deepEqual([why.items[0].name, why.n], [via!.name, via!.n]);
    return why.items.map((i: { name: string }) => i.name);
  };
  await log(MUSEUM);
  await log(ARENA);
  await log(12);
  await log(13);
  await db.query("update public.logs set created_at = now() - interval '1 day' where entity_id <> 13");
  await db.query("update public.logs set occurred_on = '2019-05-01' where entity_id = $1", [MUSEUM]);
  // The Netherlands is only linked itself, so it is no reason for Europe.
  assert.deepEqual(await reasons(NL), ["Canals", "Museum", "Arena", "McDonalds"]);
  assert.deepEqual(await reasons(11), ["Canals", "Museum", "Arena", "McDonalds"]);
  await log(NL);
  await db.query("update public.logs set created_at = now() - interval '9 days' where entity_id = $1", [NL]);
  assert.equal((await reasons(11))[0], "Netherlands");
});

test("unticking holds on that list only, in every count, and keeps the log", options, async () => {
  await as(ALEX);
  await log(ARENA);
  assert.equal(await stored(CAPITALS), 1);
  await untick(CAPITALS, AMS);
  assert.equal((await row(CAPITALS, AMS)).done, false);
  assert.deepEqual([(await page(CAPITALS)).done, await progress(CAPITALS), await pointsDone(CAPITALS), await stored(CAPITALS)], [0, 0, 0, 0]);
  for (const list of [CITIES, COUNTRIES]) {
    assert.deepEqual([(await page(list)).done, await progress(list), await pointsDone(list), await stored(list)], [1, 1, 1, 1]);
  }
  assert.equal((await db.query("select 1 from public.logs")).rowCount, 1);
});

test("it stays off after another log inside it, until the thing itself is ticked", options, async () => {
  await as(ALEX);
  await log(ARENA);
  await untick(CAPITALS, AMS);
  await log(MUSEUM);
  assert.equal((await row(CAPITALS, AMS)).done, false);
  await log(AMS);
  const ams = await row(CAPITALS, AMS);
  assert.deepEqual([ams.done, ams.logged, ams.via], [true, true, null]);
  await db.query("delete from public.logs where entity_id = $1", [AMS]);
  assert.equal((await row(CAPITALS, AMS)).done, true);
});

test("nobody else sees or changes your reasons and unticks", options, async () => {
  await as(ALEX);
  await log(ARENA);
  await untick(CAPITALS, AMS);
  await as(NOOR);
  assert.equal((await db.query("select 1 from public.list_tick_exceptions")).rowCount, 0);
  assert.equal((await db.query("select public.my_through($1) as t", [AMS])).rows[0].t.n, 0);
  await assert.rejects(untick(CAPITALS, PARIS), /row-level security/);
  await as(null);
  assert.deepEqual([(await page(CAPITALS)).done, await progress(CAPITALS), await pointsDone(CAPITALS)], [0, 0, 0]);
});
