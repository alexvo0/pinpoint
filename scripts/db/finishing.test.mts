import assert from "node:assert/strict";
import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import { after, before, test } from "node:test";
import { Client } from "pg";

// Finishing a list: the badge that stays when something is added, what closed, and lists with new ones every year.
// Needs a server with PostGIS where a throwaway database may be created. Never point it at Supabase.
const serverUrl = process.env.TEST_DATABASE_URL;
const options = { skip: serverUrl ? false : "TEST_DATABASE_URL is not set" };
const DB_NAME = "finishing_test";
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
    grant select on all tables in schema public to authenticated;
    truncate public.entity_types, public.catalogues, public.entities, public.lists, public.double_pairs restart identity cascade;
    insert into auth.users (id, email) values ('${ANNA}', 'anna@example.com'), ('${BEN}', 'ben@example.com');
    insert into public.profiles (id, username, display_name, show_lists) values ('${ANNA}', 'anna', 'Anna', true), ('${BEN}', 'ben', 'Ben', true) on conflict (id) do update set username = excluded.username, display_name = excluded.display_name, show_lists = true;
    insert into public.entity_types (key, name, primitive, repeatable) values ('museum', 'Museum', 'place', true), ('city', 'City', 'place', true);
    insert into public.catalogues (key, name, entity_type_id, size_class) values ('museums', 'Museums', 1, 'large');
    insert into public.lists (catalogue_id, name, slug, kind, is_official, visibility) values (1, 'Top museums', 'top', 'manual', true, 'public'), (1, 'Winners', 'winners', 'manual', true, 'public'), (1, 'Long', 'long', 'manual', true, 'public');
    update public.lists set yearly = true where slug = 'winners';
    insert into public.entities (entity_type_id, canonical_name, slug, source, natural_key, attributes)
      select 1, 'M' || lpad(i::text, 2, '0'), 'm' || i, 'test', 'm' || i, case when i <= 20 then jsonb_build_object('year', 2006 + i) else '{}' end || case when i in (3, 4) then '{"closed": "2020"}' else '{}' end::jsonb from generate_series(1, 40) i;
    insert into public.entities (entity_type_id, canonical_name, slug, source, natural_key) values (2, 'Delft', 'delft', 'test', 'delft');
    insert into public.containment_edges (parent_id, child_id, kind) select 41, id, 'geographic' from public.entities where id <= 12;
    insert into public.list_members (list_id, entity_id) select 1, id from public.entities where id <= 20;
    insert into public.list_members (list_id, entity_id) select 2, id from public.entities where id between 10 and 14;
    insert into public.list_members (list_id, entity_id) select 3, id from public.entities where id between 21 and 40;
    select public.rebuild_containment_closure();
    select public.refresh_list_member_places();
    insert into public.list_follows (user_id, list_id) values ('${ANNA}', 1), ('${ANNA}', 2);`);
});

after(async () => {
  if (!serverUrl) return;
  await db.end();
  await withServer(`drop database if exists ${DB_NAME}`);
});


/** Keeps what it writes, unlike a test that only asks. */
async function by<T>(uid: string, sql: string, values: unknown[] = []): Promise<T> {
  await db.query("begin");
  try {
    await db.query("select set_config('test.uid', $1, true)", [uid]);
    await db.query("set local role authenticated");
    const { rows } = await db.query(sql, values);
    await db.query("commit");
    return rows[0]?.r as T;
  } catch (e) {
    await db.query("rollback");
    throw e;
  }
}
type Done = { slug: string; again: boolean; year: number | null; total: number; from: number | null; to: number | null; partId: string | null };
const log = (uid: string, things: string, on = "2016-05-01") => db.query(`insert into public.logs (user_id, entity_id, status, occurred_on, occurred_precision, visibility) select $1, id, 'logged', $2, 'day', 'public' from public.entities where ${things}`, [uid, on]);
const finish = (uid: string, thing: number | null = null) => by<Done[]>(uid, "select public.my_finish($1) as r", [thing]);
const followed = async (uid: string, list: number) => {
  const r = await by<{ done: number; total: number; settled: boolean; holds: boolean; year: number | null }>(uid, "select to_jsonb(p) - 'list_id' as r from public.my_followed_progress() p where p.list_id = $1", [list]);
  return [r.done, r.total, r.settled, r.holds];
};
type Page = { total: number; done: number; shut: number; apart: boolean; rows: { id: string; shut: boolean | null }[] };
const page = (uid: string, sort = "az", part: number | null = null) => by<Page>(uid, "select public.my_list_page(1, $1, 'all', $2, null, 500) as r", [part, sort]);

test("what is closed doesn't count, and stands at the bottom", options, async () => {
  assert.deepEqual(await followed(ANNA, 1), [0, 18, false, false]);
  const p = await page(ANNA);
  assert.deepEqual([p.total, p.shut, p.apart, p.rows.length], [18, 2, true, 20]);
  assert.deepEqual(p.rows.slice(-3).map((r) => [r.id, !!r.shut]), [["20", false], ["3", true], ["4", true]]);
  assert.equal((await by<{ total: number }>(ANNA, "select to_jsonb(p) as r from public.my_parts_progress('{1}', '{41}') p")).total, 10);
  assert.equal((await page(ANNA, "az", 41)).total, 10);
  // Been there before it closed: then it counts, and nobody's number goes down.
  await log(ANNA, "id = 3");
  assert.deepEqual(await followed(ANNA, 1), [1, 19, false, false]);
  const q = await page(ANNA);
  assert.deepEqual([q.total, q.done, q.shut, q.rows.at(-1)?.id, q.rows[2].id], [19, 1, 1, "4", "3"]);
});

const add = (list: number, things: string) => db.query(`insert into public.list_members (list_id, entity_id) select $1, id from public.entities where ${things}`, [list]);
const badge = (uid: string, list: number) => by<{ holds: boolean; had: number; year: number | null; again: string[]; from: number; to: number } | null>(uid, "select public.my_list_badge($1) as r", [list]);

test("finishing is told once, with the years", options, async () => {
  await log(ANNA, "id between 5 and 20");
  const [w, ...others] = await finish(ANNA, 12);
  assert.deepEqual([w.slug, w.again, w.year, w.total, w.from, w.to, w.partId, others.length], ["winners", false, 2020, 5, 2016, 2016, null, 0]);
  assert.deepEqual(await finish(ANNA, 12), []);
  await log(ANNA, "id = 1", "2026-02-03");
  assert.deepEqual(await finish(ANNA, 1), []);
  await log(ANNA, "id = 2");
  assert.deepEqual((await finish(ANNA, 2)).map((f) => [f.slug, f.total, f.from, f.to]), [["top", 19, 2016, 2026]]);
  assert.deepEqual(await followed(ANNA, 1), [19, 19, true, false]);
});

test("the badge goes with an untick, comes back with the tick, and nobody is told again", options, async () => {
  await db.query("delete from public.logs where entity_id = 7");
  assert.deepEqual(await followed(ANNA, 1), [18, 19, true, false]);
  await log(ANNA, "id = 7");
  assert.deepEqual(await finish(ANNA, 7), []);
  assert.deepEqual(await followed(ANNA, 1), [19, 19, true, false]);
});

test("something new keeps the badge, and doing that too makes it complete again", options, async () => {
  await add(2, "id = 15");
  assert.deepEqual(await followed(ANNA, 2), [6, 6, false, false]);
  assert.deepEqual((await finish(ANNA)).map((f) => [f.slug, f.again, f.year]), [["winners", true, 2021]]);
  await add(2, "id = 21");
  assert.deepEqual(await followed(ANNA, 2), [6, 7, false, true]);
  assert.equal((await badge(ANNA, 2))?.holds, true);
  // Not when something they had is unticked as well.
  await db.query("delete from public.logs where entity_id = 11");
  assert.deepEqual(await followed(ANNA, 2), [5, 7, false, false]);
  await log(ANNA, "id = 11");
});

test("one that opens again is known as that", options, async () => {
  assert.deepEqual((await badge(ANNA, 1))?.again, []);
  await db.query("update public.entities set attributes = attributes || '{\"reopens\": \"2021-01-01\"}' where id = 4");
  assert.deepEqual(await followed(ANNA, 1), [19, 20, false, true]);
  assert.deepEqual((await badge(ANNA, 1))?.again, ["4"]);
  // A closing date still to come changes nothing yet, and what goes off the list is off here too.
  await db.query("update public.entities set attributes = attributes || '{\"closed\": \"2999-01\"}' where id = 1");
  assert.equal((await page(ANNA)).shut, 0);
  await db.query("update public.list_members set excluded = true where list_id = 1 and entity_id = 4");
  assert.deepEqual(await followed(ANNA, 1), [19, 19, true, false]);
  const { rows } = await db.query("select entity_id::int as id, always from public.list_closed where list_id = 1 order by 1");
  assert.deepEqual(rows, [{ id: 1, always: false }, { id: 3, always: true }]);
});

test("others see the badge too, but never by a private log", options, async () => {
  type Seen = { rows: { slug: string; done: number; total: number; holds: boolean; year: number | null }[] };
  const seen = async () => (await by<Seen>(BEN, "select public.profile_page('anna') as r")).rows.map((r) => [r.slug, r.done, r.total, r.holds, r.year]);
  assert.deepEqual(await seen(), [["top", 19, 19, true, null], ["winners", 6, 7, true, 2021]]);
  await db.query("update public.logs set visibility = 'private' where entity_id = 12");
  assert.deepEqual(await seen(), [["top", 18, 19, false, null], ["winners", 5, 7, false, 2021]]);
  await db.query("update public.logs set visibility = 'public' where entity_id = 12");
});

test("a catalogue and a list of things you did are never finished, a part you follow is", options, async () => {
  await log(BEN, "id between 1 and 40");
  await db.query(`insert into public.list_follows (user_id, list_id, whole) values ('${BEN}', 3, true), ('${BEN}', 1, false);
    insert into public.list_part_choices (user_id, list_id, part_id, shown) values ('${BEN}', 1, 41, true);
    update public.lists set yours_first = true where id = 3;
    select public.refresh_list_member_places()`);
  assert.deepEqual((await finish(BEN)).map((f) => [f.slug, f.partId, f.total]), [["top", "41", 11]]);
  assert.deepEqual(await followed(BEN, 1), [11, 11, true, false]);
  // Only the number beside the count: nothing to finish there, nor on its parts. A part of a catalogue goes the same way.
  await db.query(`delete from public.finished_lists where user_id = '${BEN}'; update public.lists set show_total = false where id = 1`);
  assert.deepEqual(await finish(BEN), []);
  await db.query("update public.lists set show_total = null, yours_first = true where id = 1");
  assert.deepEqual(await finish(BEN), []);
  await db.query("update public.lists set show_total = true where id = 1");
  assert.deepEqual((await finish(BEN)).map((f) => [f.slug, f.partId]), [["top", "41"]]);
  await db.query(`update public.lists set yours_first = false, owner_id = '${BEN}', is_official = false where id = 3`);
  assert.deepEqual(await finish(BEN), []);
  await db.query("update public.lists set show_total = true where id = 3");
  assert.deepEqual((await finish(BEN)).map((f) => f.slug), ["long"]);
});

test("nobody writes these tables, or reads those of somebody else", options, async () => {
  assert.equal(await by<number>(ANNA, "select count(*)::int as r from public.finished_lists where user_id <> auth.uid()"), 0);
  await assert.rejects(by(ANNA, "delete from public.finished_lists"), /permission denied/);
  await assert.rejects(by(ANNA, "delete from public.list_closed"), /permission denied/);
  await assert.rejects(by(ANNA, "select public.keep_list_closed('{1}', '{1}') as r"), /permission denied/);
});
