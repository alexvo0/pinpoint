import assert from "node:assert/strict";
import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import { after, before, beforeEach, test } from "node:test";
import { Client } from "pg";

// Following a part of a list (a continent, country or city) as a list of its own.
// Needs a server with PostGIS where a throwaway database may be created. Never point it at Supabase.
const serverUrl = process.env.TEST_DATABASE_URL;
const options = { skip: serverUrl ? false : "TEST_DATABASE_URL is not set" };
const DB_NAME = "follow_parts_test";
const ALEX = "00000000-0000-0000-0000-000000000001", NOOR = "00000000-0000-0000-0000-000000000002";
const root = path.join(import.meta.dirname, "../..");
// Ids in the order they are inserted below: four places, then 30 branches (12 in Amsterdam, 3 elsewhere in the Netherlands, 15 in France).
const EUROPE = 1, NL = 2, FR = 3, AMS = 4, BRANCH = 5, FRENCH = BRANCH + 15;
const CHAIN = 1, SMALL = 2;
const MIGRATION = "20261222200000_follow_parts.sql";

let db: Client;
let moved: { follows: unknown[]; whole: unknown[]; settings: unknown[] };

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
    if (file === MIGRATION) await chooseThePartsOfBefore();
    await db.query((await readFile(path.join(migrations, file), "utf8")).replace(/^create extension .*\bhttp\b.*$/m, ""));
  }
  await db.query(`
    create or replace function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('test.uid', true), '')::uuid $$;
    grant usage on schema auth, public, extensions to anon, authenticated;
    grant select, insert, update, delete on public.logs to authenticated;
    grant select on public.logs, public.entity_merges, public.containment_closure, public.entities, public.entity_types,
      public.lists, public.list_members, public.list_member_places, public.user_list_settings, public.profiles, public.entity_aliases to anon, authenticated;
    grant select, insert, delete on public.list_follows to authenticated;`);
  moved = {
    follows: (await db.query("select list_id::int, part_id::int, position from public.list_part_follows")).rows,
    whole: (await db.query("select list_id::int from public.list_follows")).rows,
    settings: (await db.query("select part_id, progress_hidden from public.user_list_settings order by list_id")).rows,
  };
});

after(async () => {
  if (!serverUrl) return;
  await db.end();
  await withServer(`drop database ${DB_NAME}`);
});

/** What people had before: a chosen part that replaced the count of the list. Only the first is on a followed list. */
async function chooseThePartsOfBefore() {
  await db.query(`
    insert into public.entity_types (key, name, primitive) values ('continent', 'Continent', 'place') on conflict do nothing;
    insert into public.entities (id, entity_type_id, canonical_name, slug, source, natural_key)
      select 900, id, 'Europe', 'europe', 't', 'old' from public.entity_types where key = 'continent';
    insert into public.lists (id, name, slug, kind) values (900, 'Followed', 'followed', 'manual'), (901, 'Not followed', 'not-followed', 'manual');
    insert into auth.users (id, email) values ('${ALEX}', 'alex@example.com');
    insert into public.list_follows (user_id, list_id, position) values ('${ALEX}', 900, 3);
    insert into public.user_list_settings (user_id, list_id, part_id, progress_hidden) values ('${ALEX}', 900, 900, true), ('${ALEX}', 901, 900, false);`);
}

beforeEach(async () => {
  if (!serverUrl) return;
  await db.query(`
    reset role;
    truncate public.entity_types, public.catalogues, public.entities, public.lists, auth.users restart identity cascade;
    insert into public.entity_types (key, name, primitive) values
      ('continent', 'Continent', 'place'), ('country', 'Country', 'place'), ('city', 'City', 'place'), ('mcdonalds', 'Chain', 'place');
    insert into public.catalogues (key, name, entity_type_id, size_class) values ('c', 'c', 4, 'finite');
    insert into public.lists (catalogue_id, name, slug, kind, is_official) values (1, 'McDonald''s', 'mcdonalds', 'manual', true), (1, 'Small', 'small', 'manual', true);
    insert into public.entities (entity_type_id, canonical_name, slug, source, natural_key) values
      (1, 'Europe', 'europe', 't', 'eu'), (2, 'Netherlands', 'nl', 't', 'NL'), (2, 'France', 'fr', 't', 'FR'), (3, 'Amsterdam', 'ams', 't', 'Q727');
    insert into public.entity_aliases (entity_id, alias) values (${NL}, 'Holland');
    insert into public.entities (entity_type_id, canonical_name, slug, source, natural_key) select 4, 'Branch ' || n, 'b' || n, 't', 'b' || n from generate_series(1, 30) n;
    insert into public.containment_edges (parent_id, child_id, kind) values
      (${EUROPE}, ${NL}, 'geographic'), (${EUROPE}, ${FR}, 'geographic'), (${NL}, ${AMS}, 'geographic');
    insert into public.containment_edges (parent_id, child_id, kind)
      select case when n < 12 then ${AMS} when n < 15 then ${NL} else ${FR} end, ${BRANCH} + n, 'geographic' from generate_series(0, 29) n;
    insert into public.list_members (list_id, entity_id) select ${CHAIN}, ${BRANCH} + n from generate_series(0, 29) n;
    insert into public.list_members (list_id, entity_id) select ${SMALL}, ${BRANCH} + n from generate_series(10, 19) n;
    select public.rebuild_containment_closure();
    select public.refresh_list_member_places();
    insert into auth.users (id, email) values ('${ALEX}', 'alex@example.com'), ('${NOOR}', 'noor@example.com');`);
});

const as = (id: string | null) => db.query(`reset role; select set_config('test.uid', '${id ?? ""}', false); set role ${id ? "authenticated" : "anon"}`);
const log = (entity: number) =>
  db.query("insert into public.logs (user_id, entity_id, status, visibility) values ($1, $2, 'logged', 'private')", [ALEX, entity]);
const follow = (list: number, part: number, who = ALEX) =>
  db.query("insert into public.list_part_follows (user_id, list_id, part_id) values ($1, $2, $3)", [who, list, part]);
const parts = async (...pairs: [number, number][]) =>
  (await db.query("select part_id::int as part, done, total from public.my_parts_progress($1, $2) order by list_id, part_id",
    [pairs.map((p) => p[0]), pairs.map((p) => p[1])])).rows.map((r) => [r.part, r.done, r.total]);
const page = async (part: number | null) =>
  (await db.query("select public.my_list_page($1, $2) as p", [CHAIN, part])).rows[0].p as { done: number; total: number };
const find = async (q: string) => (await db.query("select name from public.search_list_parts($1)", [q])).rows.map((r) => r.name);

test("a chosen part on a followed list becomes a follow beside the whole list, and nothing else is lost", options, () => {
  assert.deepEqual(moved.follows, [{ list_id: 900, part_id: 900, position: 3 }]);
  assert.deepEqual(moved.whole, [{ list_id: 900 }]);
  assert.deepEqual(moved.settings, [{ part_id: null, progress_hidden: true }, { part_id: null, progress_hidden: false }]);
});

test("each part has its own count, next to the whole list and equal to the page it opens", options, async () => {
  await as(ALEX);
  await log(BRANCH); await log(BRANCH + 1); await log(BRANCH + 13); await log(FRENCH);
  assert.deepEqual(await parts([CHAIN, NL], [CHAIN, FR], [CHAIN, AMS]), [[NL, 3, 15], [FR, 1, 15], [AMS, 2, 12]]);
  const whole = (await db.query("select done, total from public.my_lists_progress_in_parts($1)", [[CHAIN]])).rows[0];
  assert.deepEqual([whole.done, whole.total], [4, 30]);
  for (const [part, done, total] of await parts([CHAIN, NL], [CHAIN, FR], [CHAIN, AMS])) {
    const p = await page(part);
    assert.deepEqual([p.done, p.total], [done, total]);
  }
});

test("something unticked on the list doesn't count in its parts either", options, async () => {
  await as(ALEX);
  await log(BRANCH); await log(BRANCH + 1);
  await db.query("insert into public.list_tick_exceptions (user_id, list_id, entity_id) values ($1, $2, $3)", [ALEX, CHAIN, BRANCH]);
  assert.deepEqual(await parts([CHAIN, NL], [CHAIN, AMS]), [[NL, 1, 15], [AMS, 1, 12]]);
  assert.equal((await page(NL)).done, 1);
});

test("only a part of 10 or more, and less than the whole list, can be followed", options, async () => {
  await as(ALEX);
  await follow(CHAIN, NL); await follow(CHAIN, AMS);
  await assert.rejects(follow(CHAIN, EUROPE), /row-level security/); // the whole list is in Europe
  await assert.rejects(follow(SMALL, NL), /row-level security/); // 5 things
  await assert.rejects(follow(CHAIN, BRANCH), /row-level security/); // not a place that splits lists
  assert.equal((await db.query("select 1 from public.list_part_follows")).rowCount, 2);
});

test("nobody else sees or changes which parts you follow", options, async () => {
  await as(ALEX);
  await follow(CHAIN, NL);
  await as(NOOR);
  assert.equal((await db.query("select 1 from public.list_part_follows")).rowCount, 0);
  assert.equal((await db.query("delete from public.list_part_follows")).rowCount, 0);
  await assert.rejects(follow(CHAIN, FR, ALEX), /row-level security/);
  await as(null);
  await assert.rejects(db.query("select 1 from public.list_part_follows"), /permission denied/);
  assert.deepEqual(await parts([CHAIN, NL]), [[NL, 0, 15]]);
});

test("a person who follows the list and two parts is one follower", options, async () => {
  await as(ALEX);
  await db.query("insert into public.list_follows (user_id, list_id) values ($1, $2)", [ALEX, CHAIN]);
  await follow(CHAIN, NL); await follow(CHAIN, FR);
  await as(NOOR);
  await follow(CHAIN, NL, NOOR);
  assert.equal(Number((await db.query("select followers from public.list_follower_counts($1)", [[CHAIN]])).rows[0].followers), 2);
});

test("the trail of a city names its country and continent; its country lists it", options, async () => {
  await as(ALEX);
  const trail = async (part: number) => Object.fromEntries((await db.query("select * from public.list_part_trail($1, $2)", [CHAIN, part])).rows
    .map((r) => [r.part_type, [r.name, r.members, r.code, r.can_follow]]));
  assert.deepEqual(await trail(AMS), {
    city: ["Amsterdam", 12, null, true], country: ["Netherlands", 15, "NL", false], continent: ["Europe", 30, null, false],
  });
  assert.deepEqual(await trail(BRANCH), {});
  assert.deepEqual((await db.query("select name, members from public.list_city_parts($1, $2)", [CHAIN, NL])).rows, [{ name: "Amsterdam", members: 12 }]);
  assert.equal((await db.query("select 1 from public.list_city_parts($1, $2)", [CHAIN, FR])).rowCount, 0);
});

test("search finds a part by place, by list and place, and by another name", options, async () => {
  await as(null);
  assert.deepEqual(await find("netherlands"), ["Netherlands"]);
  assert.deepEqual(await find("mcdonalds in the netherlands"), ["Netherlands"]);
  assert.deepEqual(await find("Amsterdam McDonald's"), ["Amsterdam"]);
  assert.deepEqual(await find("holland"), ["Netherlands"]);
  assert.deepEqual(await find("mcdonalds"), []);
  assert.deepEqual(await find("stadiums netherlands"), []);
  assert.deepEqual(await find("%"), []);
});
