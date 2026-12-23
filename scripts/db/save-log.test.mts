import assert from "node:assert/strict";
import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import { after, before, test } from "node:test";
import { Client } from "pg";

// Saving a log and ticking, as people in the app do it: all of it in one step, or nothing.
// Needs a server with PostGIS where a throwaway database may be created. Never point it at Supabase.
const serverUrl = process.env.TEST_DATABASE_URL;
const options = { skip: serverUrl ? false : "TEST_DATABASE_URL is not set" };
const DB_NAME = "save_log_test";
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
    grant select, insert, update, delete on public.logs, public.log_companions to authenticated;
    grant usage on all sequences in schema public to authenticated;
    grant select on all tables in schema public to authenticated;
    truncate public.entity_types, public.catalogues, public.entities, public.lists restart identity cascade;
    insert into auth.users (id, email) values ('${ANNA}', 'anna@example.com'), ('${BEN}', 'ben@example.com');
    insert into public.profiles (id, username, display_name) values ('${ANNA}', 'anna', 'Anna'), ('${BEN}', 'ben', 'Ben') on conflict (id) do nothing;
    insert into public.entity_types (key, name, primitive) values ('country', 'Country', 'place'), ('stadium', 'Stadium', 'place');
    update public.entity_types set repeatable = key = 'stadium';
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
    insert into public.list_follows (user_id, list_id) values ('${ANNA}', 1), ('${ANNA}', 2);`);
});

after(async () => {
  if (!serverUrl) return;
  await db.end();
  await withServer(`drop database if exists ${DB_NAME}`);
});

/** Something a person does in the app. */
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
type Saved = { id?: string; error?: string; moved?: { listId: string; name: string; done: number; total: number }[] };
const save = (entity: number, more: Record<string, unknown> = {}, uid = ANNA) =>
  as<Saved>(uid, "select public.my_save_log($1) as r", [{ entity, status: "logged", visibility: "friends", ...more }]);
const tick = (entity: number, on: boolean, uid = ANNA) => as<string>(uid, "select public.my_tick($1, $2) as r", [entity, on]);
const logs = async (entity: number, uid = ANNA) => (await db.query(
  `select l.status, l.occurred_on::text as "on", l.rating, l.note, l.fields,
    array(select c.companion_name from public.log_companions c where c.log_id = l.id order by c.id) as "with"
   from public.logs l where l.user_id = $1 and l.entity_id = $2 order by l.id`, [uid, entity])).rows;
const ITALY = 1, SPAIN = 2, SIRO = 3, PAOLO = 4, NOU = 5;

test("a save says which lists moved, finished ones first", options, async () => {
  const first = await save(SIRO, { on: "2024-01-01", precision: "year", rating: 8, note: "Loud", with: ["Ben", "Noor"] });
  assert.deepEqual(first.moved?.map((l) => [l.listId, l.done, l.total]), [["2", 1, 2], ["1", 1, 3]]);
  assert.deepEqual(await logs(SIRO), [{ status: "logged", on: "2024-01-01", rating: 8, note: "Loud", fields: {}, with: ["Ben", "Noor"] }]);
  assert.deepEqual((await save(SPAIN)).moved?.map((l) => [l.listId, l.done, l.total]), [["2", 2, 2]]);
});

test("a second visit is a log of its own, and a bare tick gets the details", options, async () => {
  assert.deepEqual((await save(SIRO, { on: "2025-06-01", precision: "month" })).moved, []);
  assert.equal((await logs(SIRO)).length, 2);
  assert.equal(await tick(PAOLO, true), "ok");
  await save(PAOLO, { rating: 6 });
  assert.deepEqual((await logs(PAOLO)).map((l) => l.rating), [6]);
});

test("another visit never fills in the bare tick before it", options, async () => {
  assert.equal(await tick(NOU, true, BEN), "ok");
  await save(NOU, { another: true, on: "2025-01-01", precision: "year" }, BEN);
  assert.deepEqual((await logs(NOU, BEN)).map((l) => l.on), [null, "2025-01-01"]);
  await save(ITALY, { another: true }, BEN);
  await save(ITALY, { another: true }, BEN);
  assert.equal((await logs(ITALY, BEN)).length, 1);
});

test("things you do once keep one log, and saving again wipes nothing", options, async () => {
  await save(ITALY, { on: "2010-01-01", precision: "year", note: "Rome", fields: { venue: "x" }, with: ["Ben"] });
  await save(ITALY, { rating: 9, fields: { series: "y" } });
  assert.deepEqual(await logs(ITALY), [{ status: "logged", on: "2010-01-01", rating: 9, note: "Rome", fields: { venue: "x", series: "y" }, with: ["Ben"] }]);
});

test("an edit writes every field as sent, and only your own log", options, async () => {
  const { id } = await save(ITALY);
  await save(ITALY, { log: id, rating: 4, with: ["Noor"] });
  assert.deepEqual(await logs(ITALY), [{ status: "logged", on: null, rating: 4, note: null, fields: {}, with: ["Noor"] }]);
  assert.deepEqual(await save(ITALY, { log: id, rating: 1 }, BEN), { error: "gone" });
  assert.deepEqual(await save(SPAIN, { log: id, rating: 1 }), { error: "gone" });
  assert.equal((await logs(ITALY))[0].rating, 4);
});

test("a wish becomes the visit, and a visit never becomes a wish", options, async () => {
  await save(NOU, { status: "wishlisted" });
  await save(NOU, { status: "wishlisted", note: "Soon" });
  assert.deepEqual((await logs(NOU)).map((l) => [l.status, l.note]), [["wishlisted", "Soon"]]);
  await save(NOU, { rating: 10 });
  assert.deepEqual((await logs(NOU)).map((l) => [l.status, l.rating]), [["logged", 10]]);
  assert.deepEqual(await save(NOU, { status: "wishlisted" }), { error: "logged" });
  assert.equal(await tick(PAOLO, true, BEN), "ok");
  await db.query("insert into public.logs (user_id, entity_id, status) values ($1, $2, 'wishlisted')", [BEN, PAOLO]);
  await save(PAOLO, { rating: 7 }, BEN);
  assert.deepEqual((await logs(PAOLO, BEN)).map((l) => [l.status, l.rating]), [["logged", 7]]);
});

test("a save that fails halfway leaves nothing behind", options, async () => {
  const before = await logs(SIRO);
  await assert.rejects(save(SIRO, { on: "2026-01-01", precision: "year", with: "not a row of names" }));
  assert.deepEqual(await logs(SIRO), before);
});

test("a tick is one bare log, and unticking leaves details alone", options, async () => {
  assert.equal(await tick(SIRO, true, BEN), "ok");
  assert.equal(await tick(SIRO, true, BEN), "ok");
  assert.equal((await logs(SIRO, BEN)).length, 1);
  assert.equal(await tick(SIRO, false, BEN), "ok");
  assert.deepEqual(await logs(SIRO, BEN), []);
  assert.equal(await tick(SIRO, false), "has-details");
  assert.equal((await logs(SIRO)).length, 2);
  await assert.rejects(tick(SIRO, true, ""), /Sign in first/);
  await db.query("set role anon");
  await assert.rejects(db.query("select public.my_tick(3, true)"), /permission denied/);
  await assert.rejects(db.query("select public.my_save_log('{}')"), /permission denied/);
  await db.query("reset role");
});

test("your rating: rated first, then logged without one, then the rest; the scale is somebody's own", options, async () => {
  await db.query("delete from public.logs");
  const order = async () => (await as<{ rows: { id: string }[] }>(BEN, "select public.my_list_page(1, p_sort => 'stars') as r")).rows.map((r) => Number(r.id));
  await tick(SIRO, true, BEN);
  assert.deepEqual(await order(), [SIRO, NOU, PAOLO]); // nothing rated: what was logged still comes first
  await save(PAOLO, { rating: 3 }, BEN);
  assert.deepEqual(await order(), [PAOLO, SIRO, NOU]);
  const scale = (uid: string, to: number) => as<number>(uid, `with u as (update public.profiles set rating_out_of = $1 where id = '${BEN}' returning 1) select count(*)::int as r from u`, [to]);
  assert.equal(await scale(BEN, 10), 1);
  assert.equal(await scale(ANNA, 5), 0);
  await assert.rejects(scale(BEN, 7));
});
