import assert from "node:assert/strict";
import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import { after, before, test } from "node:test";
import { Client } from "pg";

// A thing the back-end removes or marks as closed, on its own page and in the table of doubles.
// Needs a server with PostGIS where a throwaway database may be created. Never point it at Supabase.
const serverUrl = process.env.TEST_DATABASE_URL;
const options = { skip: serverUrl ? false : "TEST_DATABASE_URL is not set" };
const DB_NAME = "removed_things_test";
const root = path.join(import.meta.dirname, "../..");
const ANNA = "00000000-0000-0000-0000-00000000000a", BEN = "00000000-0000-0000-0000-00000000000b";
const ENGLAND = 1, CAMBERLEY = 2, FARNBOROUGH = 3, THIRD = 4;
const OURS = 1, ANNAS = 2, NEXT = 3;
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
    grant select on all tables in schema public to authenticated;
    truncate public.entity_types, public.catalogues, public.entities, public.lists, public.double_pairs restart identity cascade;
    insert into auth.users (id, email) values ('${ANNA}', 'anna@example.com'), ('${BEN}', 'ben@example.com');
    insert into public.profiles (id, username, display_name) values ('${ANNA}', 'anna', 'Anna'), ('${BEN}', 'ben', 'Ben') on conflict (id) do update set username = excluded.username, display_name = excluded.display_name;
    update public.profiles set role = 'admin' where username = 'ben';
    insert into public.entity_types (key, name, primitive, repeatable) values ('country', 'Country', 'place', false), ('karting_track', 'Karting track', 'place', true);
    insert into public.entities (entity_type_id, canonical_name, slug, source, natural_key, lat, lng) values
      (1, 'United Kingdom', 'uk', 'iso3166', 'GB', 52, -1), (2, 'TeamSport Camberley', 'camberley', 'overture', 'a', 51.315, -0.75),
      (2, 'TeamSport Farnborough', 'farnborough', 'overture', 'b', 51.287, -0.767), (2, 'TeamSport Third', 'third', 'overture', 'c', 51.3, -0.76);
    insert into public.containment_edges (parent_id, child_id, kind) values (1, 2, 'geographic'), (1, 3, 'geographic'), (1, 4, 'geographic');
    insert into public.catalogues (key, name, entity_type_id, size_class) values ('karting', 'Karting', 2, 'large');
    insert into public.lists (catalogue_id, name, slug, kind, is_official, visibility, owner_id) values
      (1, 'Karting tracks', 'karting', 'manual', true, 'public', null), (null, 'My tracks', 'mine', 'manual', false, 'private', '${ANNA}'),
      (1, 'Best tracks', 'best', 'manual', true, 'public', null);
    insert into public.list_members (list_id, entity_id) values (1, 2), (1, 3), (1, 4), (2, 2);
    insert into public.logs (user_id, entity_id, status) values ('${ANNA}', 2, 'logged');
    select public.rebuild_containment_closure();
    select public.refresh_entities('{1,2,3,4}');`);
});

after(async () => {
  if (!serverUrl) return;
  await db.end();
  await withServer(`drop database if exists ${DB_NAME}`);
});

async function as<T>(uid: string, sql: string, values: unknown[] = []): Promise<T> {
  await db.query("begin");
  try {
    await db.query("select set_config('test.uid', $1, true)", [uid]);
    await db.query("set local role authenticated");
    const { r } = (await db.query(sql, values)).rows[0];
    await db.query("commit");
    return r as T;
  } catch (e) {
    await db.query("rollback");
    throw e;
  }
}
const one = async <T,>(sql: string, values: unknown[] = []) => (await db.query(sql, values)).rows[0]?.r as T;
const on = (list: number) => one<number[]>("select coalesce(array_agg(entity_id::int order by entity_id), '{}') r from public.list_members where list_id = $1 and not excluded", [list]);
const status = (id: number) => one<string>("select status::text r from public.entities where id = $1", [id]);
const size = (list: number) => one<number>("select members::int r from public.list_sizes where list_id = $1", [list]);
const pair = (a: number, b: number) => one<string>("select public.note_double($1::bigint, $2::bigint)::text r", [a, b]);
const state = (id: string) => one<string>("select state r from public.double_pairs where id = $1", [id]);
const remove = (id: number, who = BEN) => as<string>(who, "select public.admin_remove_thing($1)::text as r", [id]);
const undo = (edit: string) => as(BEN, "select public.admin_undo($1) as r", [edit]);
const undoAll = (edits: string[]) => as(BEN, "select public.admin_undo_many($1) as r", [edits]);
const settle = (c: object) => as<{ edits: string[]; failed: { error: string }[] }>(BEN, "select public.admin_settle_doubles($1) as r",
  [JSON.stringify([{ into: null, from: [], pairs: [], reports: [], remove: [], closed: [], reply: "", ...c }])]);
const found = async (q: string) => (await as<{ id: string }[]>(BEN, "select public.admin_find($1) as r", [q])).map((x) => Number(x.id));

test("only the back-end removes, and nothing with other things inside it", options, async () => {
  await assert.rejects(remove(CAMBERLEY, ANNA));
  await assert.rejects(as(BEN, "select public.remove_thing($1) as r", [CAMBERLEY]), /permission denied/);
  await assert.rejects(remove(ENGLAND), /can not be removed/);
});

test("a removed thing goes off our lists and out of search, a log and somebody's own list keep it, and undo brings it back", options, async () => {
  const p = await pair(CAMBERLEY, FARNBOROUGH);
  const edit = await remove(CAMBERLEY);
  assert.equal(await status(CAMBERLEY), "retired");
  assert.deepEqual(await on(OURS), [FARNBOROUGH, THIRD]);
  assert.equal(await size(OURS), 2);
  assert.deepEqual(await on(ANNAS), [CAMBERLEY]);
  assert.equal(await one("select count(*)::int r from public.logs where entity_id = 2"), 1);
  assert.deepEqual(await found("camberley"), []);
  assert.equal(await one("select count(*)::int r from public.search_candidates('camberley')"), 0);
  assert.equal(await state(p), "kept");
  const page = await as<{ status: string; removed_by: string }>(BEN, "select public.admin_entity($1) as r", [CAMBERLEY]);
  assert.deepEqual([page.status, page.removed_by], ["retired", edit]);
  await assert.rejects(remove(CAMBERLEY), /gone already/);
  await assert.rejects(as(BEN, "select public.admin_merge($1, $2) as r", [CAMBERLEY, FARNBOROUGH]), /removed already/);

  await undo(edit);
  assert.equal(await status(CAMBERLEY), "active");
  assert.deepEqual(await on(OURS), [CAMBERLEY, FARNBOROUGH, THIRD]);
  assert.equal(await size(OURS), 3);
  assert.equal(await state(p), "open");
  assert.deepEqual(await found("camberley"), [CAMBERLEY]);
});

test("an import or a new list of ours doesn't bring it back", options, async () => {
  const edit = await remove(CAMBERLEY);
  await db.query("insert into public.list_members (list_id, entity_id) values ($1, $2), ($1, $3)", [NEXT, CAMBERLEY, THIRD]);
  assert.deepEqual(await on(NEXT), [THIRD]);
  await db.query("update public.list_members set excluded = false where list_id = $1 and entity_id = $2", [OURS, CAMBERLEY]);
  assert.deepEqual(await on(OURS), [FARNBOROUGH, THIRD]);
  await undo(edit);
  assert.deepEqual(await on(OURS), [CAMBERLEY, FARNBOROUGH, THIRD]);
});

test("in the table of doubles one goes and the other stays, or one is closed and both stay", options, async () => {
  const p = await pair(CAMBERLEY, FARNBOROUGH);
  const gone = await settle({ pairs: [p], remove: [CAMBERLEY] });
  assert.deepEqual([gone.edits.length, gone.failed], [1, []]);
  assert.deepEqual([await status(CAMBERLEY), await status(FARNBOROUGH), await state(p)], ["retired", "active", "kept"]);
  await undoAll(gone.edits);
  assert.deepEqual([await status(CAMBERLEY), await state(p)], ["active", "open"]);

  const shut = await settle({ pairs: [p], closed: [CAMBERLEY] });
  const closed = () => one<string | null>("select attributes ->> 'closed' r from public.entities where id = 2");
  assert.deepEqual([shut.edits.length, await closed(), await state(p)], [2, "yes", "kept"]);
  assert.deepEqual(await on(OURS), [CAMBERLEY, FARNBOROUGH, THIRD]);
  assert.equal(await one("select overrides ? 'a.closed' r from public.entities where id = 2"), true);
  await undoAll(shut.edits);
  assert.deepEqual([await closed(), await state(p)], [null, "open"]);
});

test("of three, one goes and the other two are merged", options, async () => {
  const pairs = [await pair(CAMBERLEY, FARNBOROUGH), await pair(CAMBERLEY, THIRD), await pair(FARNBOROUGH, THIRD)];
  const r = await settle({ pairs, remove: [CAMBERLEY], into: FARNBOROUGH, from: [THIRD] });
  assert.deepEqual(r.failed, []);
  assert.deepEqual([await status(CAMBERLEY), await status(THIRD), await status(FARNBOROUGH)], ["retired", "merged", "active"]);
  assert.deepEqual(await Promise.all(pairs.map(state)), ["kept", "kept", "merged"]);
  assert.deepEqual(await on(OURS), [FARNBOROUGH]);
  await undoAll(r.edits);
  assert.deepEqual(await on(OURS), [CAMBERLEY, FARNBOROUGH, THIRD]);
  assert.deepEqual(await Promise.all(pairs.map(state)), ["open", "open", "open"]);
});

test("the back-end counts a list without reading its things, and without what waits for an answer", options, async () => {
  await db.query(`reset role;
    insert into public.entities (entity_type_id, canonical_name, slug, source, natural_key) values (2, 'Nowhere Karting', 'nowhere', 'test', 'n1'), (2, 'Waiting Karting', 'waiting', 'test', 'n2');
    insert into public.list_members (list_id, entity_id) select ${NEXT}, id from public.entities where source = 'test';
    insert into public.list_waiting (list_id, entity_id, user_id, how, key) select ${NEXT}, id, '${ANNA}', 'map', gen_random_uuid() from public.entities where natural_key = 'n2'`);
  const before = (await db.query(`select count(*)::int as n from public.list_members where list_id = ${NEXT} and not excluded`)).rows[0].n;
  const { rows } = await as<{ rows: { id: string; things: number; no_place: number }[] }>(BEN, "select public.admin_lists() as r");
  assert.deepEqual(rows.filter((l) => l.id === String(NEXT)).map((l) => [l.things, l.no_place]), [[before - 1, 1]]);
});

test("a list that is live stands under To review only while something on it is still open", options, async () => {
  await db.query(`reset role;
    insert into public.list_drafts (key, kind, status, name, source, groups, about) values ('d', 'new', 'live', 'Tracks', 'test', '[{"key":"odd"}]', '{"category":{"key":"karting_track"}}');
    insert into public.list_draft_things (draft_id, source, key, name, grp, done) select d.id, 'test', x.k, x.k, x.g, x.g is null from public.list_drafts d, (values ('a', null), ('b', 'odd')) x(k, g)`);
  const waits = async () => (await as<{ on: number; open: number }[]>(BEN, "select public.admin_drafts() as r")).map((d) => [d.on, d.open]);
  assert.deepEqual(await waits(), [[1, 1]]);
  await db.query(`reset role; update public.list_drafts set answers = '{"groups":{"odd":"off"}}'`);
  assert.deepEqual(await waits(), []);
});
