import assert from "node:assert/strict";
import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import { after, before, test } from "node:test";
import { Client } from "pg";

// The counts behind Home and Explore, read as people in the app do: they start from what somebody reached and from
// list_sizes, so they must stay equal to counting the members one by one.
// Needs a server with PostGIS where a throwaway database may be created. Never point it at Supabase.
const serverUrl = process.env.TEST_DATABASE_URL;
const options = { skip: serverUrl ? false : "TEST_DATABASE_URL is not set" };
const DB_NAME = "counts_test";
const root = path.join(import.meta.dirname, "../..");
const ANNA = "00000000-0000-0000-0000-00000000000a", BEN = "00000000-0000-0000-0000-00000000000b";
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
    grant select on public.logs, public.entity_merges, public.containment_closure, public.entities, public.entity_types, public.lists,
      public.list_members, public.user_list_settings, public.profiles, public.list_member_places, public.list_follows,
      public.list_tick_exceptions to anon, authenticated;
    truncate public.entity_types, public.catalogues, public.entities, public.lists restart identity cascade;
    insert into auth.users (id, email) values ('${ANNA}', 'anna@example.com'), ('${BEN}', 'ben@example.com');
    insert into public.profiles (id, username, display_name) values ('${ANNA}', 'anna', 'Anna'), ('${BEN}', 'ben', 'Ben') on conflict (id) do update set username = excluded.username, display_name = excluded.display_name;
    insert into public.entity_types (key, name, primitive) values ('country', 'Country', 'place'), ('stadium', 'Stadium', 'place');
    insert into public.catalogues (key, name, entity_type_id, size_class) values ('c', 'c', 2, 'finite');
    insert into public.lists (catalogue_id, name, slug, kind, is_official, visibility, owner_id) values
      (1, 'Stadiums', 'stadiums', 'manual', true, 'public', null), (1, 'Countries', 'countries', 'manual', true, 'public', null),
      (1, 'Anna''s own', 'annas-own', 'manual', false, 'private', '${ANNA}');
    insert into public.entities (entity_type_id, canonical_name, slug, source, natural_key) values
      (1, 'Italy', 'italy', 'iso3166', 'IT'), (1, 'Spain', 'spain', 'iso3166', 'ES'),
      (2, 'San Siro', 'san-siro', 'x', '1'), (2, 'San Paolo', 'san-paolo', 'x', '2'), (2, 'Camp Nou', 'camp-nou', 'x', '3');
    insert into public.containment_edges (parent_id, child_id, kind) values (1, 3, 'geographic'), (1, 4, 'geographic'), (2, 5, 'geographic');
    insert into public.list_members (list_id, entity_id) values (1, 3), (1, 4), (1, 5), (2, 1), (2, 2), (3, 3);
    select public.rebuild_containment_closure();
    select public.refresh_list_member_places();
    insert into public.logs (user_id, entity_id, status) values ('${ANNA}', 3, 'logged'), ('${ANNA}', 5, 'wishlisted');
    insert into public.list_follows (user_id, list_id) values ('${ANNA}', 1), ('${ANNA}', 2);`);
});

after(async () => {
  if (!serverUrl) return;
  await db.end();
  await withServer(`drop database if exists ${DB_NAME}`);
});

/** Runs a query as a person in the app (null: somebody who is not signed in). */
async function as(uid: string | null, sql: string) {
  await db.query("begin");
  try {
    await db.query("select set_config('test.uid', $1, true)", [uid ?? ""]);
    await db.query(`set local role ${uid ? "authenticated" : "anon"}`);
    return (await db.query({ text: sql, rowMode: "array" })).rows.map((r) => r.map(Number));
  } finally {
    await db.query("rollback");
  }
}
const ALL = "select list_id, done, total from public.my_lists_progress_in_parts(array[1, 2, 3]) order by 1";

test("counts what somebody reached, on the lists they can see", options, async () => {
  // San Siro ticks Italy too. Anna's private list is hers alone.
  assert.deepEqual(await as(ANNA, ALL), [[1, 1, 3], [2, 1, 2], [3, 1, 1]]);
  assert.deepEqual(await as(BEN, ALL), [[1, 0, 3], [2, 0, 2]]);
  assert.deepEqual(await as(null, ALL), [[1, 0, 3], [2, 0, 2]]);
  assert.deepEqual(await as(ANNA, "select list_id, done, total from public.my_followed_progress() order by 1"), [[1, 1, 3], [2, 1, 2]]);
  assert.deepEqual(await as(ANNA, "select list_id, done, total from public.my_lists_reached() order by 1"), [[1, 1, 3], [2, 1, 2], [3, 1, 1]]);
});

test("how near each list is, and which can be offered", options, async () => {
  // San Siro is on Stadiums itself; Countries is there through Italy. Anna's private list is hers and never offered.
  const REACH = "select list_id, reach, total, offered::int from public.thing_list_reach(3) order by 1";
  assert.deepEqual(await as(null, REACH), [[1, 0, 3, 1], [2, 3, 2, 1]]);
  assert.deepEqual(await as(ANNA, REACH), [[1, 0, 3, 1], [2, 3, 2, 1], [3, 0, 1, 0]]);
});

test("an untick on one list and a thing taken off count", options, async () => {
  await db.query(`insert into public.list_tick_exceptions (user_id, list_id, entity_id) values ('${ANNA}', 2, 1)`);
  assert.deepEqual((await as(ANNA, ALL))[1], [2, 0, 2]);
  await db.query("delete from public.list_tick_exceptions; update public.list_members set excluded = true where list_id = 1 and entity_id = 3");
  assert.deepEqual((await as(ANNA, ALL))[0], [1, 0, 2]);
  await db.query("update public.list_members set excluded = false");
});

test("the lines of every list you follow come in one call", options, async () => {
  await db.query(`insert into public.list_part_choices (user_id, list_id, part_id, shown) values ('${ANNA}', 1, 1, true)`);
  assert.deepEqual(await as(ANNA, "select list_id, part_id, done, total from public.my_followed_lines()"), [[1, 1, 1, 2]]);
  assert.deepEqual(await as(BEN, "select list_id from public.my_followed_lines()"), []);
  await assert.rejects(as(null, "select * from public.my_followed_lines()"), /permission denied/);
});

test("the size of a list follows every change, also when the list goes", options, async () => {
  const wrong = "select l.id from public.lists l left join public.list_sizes z on z.list_id = l.id "
    + "where coalesce(z.members, 0) <> (select count(*) from public.list_members m where m.list_id = l.id and not m.excluded)";
  for (const change of [
    "delete from public.list_members where list_id = 1 and entity_id = 5",
    "insert into public.list_members (list_id, entity_id) values (1, 5), (3, 4)",
    "update public.list_members set excluded = true where entity_id = 4",
    "delete from public.lists where id = 3",
  ]) {
    await db.query(change);
    assert.deepEqual((await db.query(wrong)).rows, [], change);
  }
});

test("a thing counts for the lists that hold it or something around it", options, async () => {
  assert.deepEqual((await as(null, "select * from public.thing_lists(3) order by 1")).flat(), [1, 2]);
});

test("people can read sizes but not change them, and drafts stay hidden", options, async () => {
  await assert.rejects(as(ANNA, "update public.list_sizes set members = 0"), /permission denied/);
  await assert.rejects(as(ANNA, "select public.count_list_sizes(array[1])"), /permission denied/);
  await db.query("update public.entities set status = 'draft' where id = 5");
  assert.deepEqual(await as(ANNA, "select id from public.entities where id = 5"), []);
  await db.query("update public.entities set status = 'active' where id = 5");
});
