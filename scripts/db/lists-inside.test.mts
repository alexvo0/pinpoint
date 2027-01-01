import assert from "node:assert/strict";
import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import { after, before, test } from "node:test";
import { Client } from "pg";

// Small lists inside bigger ones (Grand Slams in Tennis tournaments), and the badge of a short list after a tick.
// Needs a server with PostGIS where a throwaway database may be created. Never point it at Supabase.
const serverUrl = process.env.TEST_DATABASE_URL;
const options = { skip: serverUrl ? false : "TEST_DATABASE_URL is not set" };
const DB_NAME = "lists_inside_test";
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
    insert into public.profiles (id, username, display_name) values ('${ANNA}', 'anna', 'Anna'), ('${BEN}', 'ben', 'Ben') on conflict (id) do update set username = excluded.username, display_name = excluded.display_name;
    update public.profiles set role = 'admin' where username = 'ben';
    insert into public.entity_types (key, name, primitive, repeatable) values ('event', 'Event', 'event', true);
    insert into public.category_facts (entity_type_id, key, own_name) values (1, 'level', 'Tennis {}');
    insert into public.catalogues (key, name, entity_type_id, size_class) values ('tennis', 'Tennis', 1, 'large');
    insert into public.lists (catalogue_id, name, slug, kind, is_official, visibility, follow_mode, picked) values (1, 'Tennis tournaments', 'tennis-tournaments', 'manual', true, 'public', 'both', false);
    insert into public.entities (entity_type_id, canonical_name, slug, source, natural_key, attributes)
      select 1, 'T' || i, 't' || i, 'test', 't' || i, jsonb_build_object('level', case when i <= 4 then 'Grand Slam' else '250' end) from generate_series(1, 20) i;
    insert into public.list_members (list_id, entity_id) select 1, id from public.entities;
    select public.rebuild_containment_closure();
    select public.refresh_list_member_places();
    update public.category_types set follow_few = true where value = 'grand slam';
    insert into public.list_follows (user_id, list_id, whole) values ('${ANNA}', 1, false);
    insert into public.list_part_choices (user_id, list_id, part_id, shown) select '${ANNA}', 1, id, true from public.category_types where value = 'grand slam';
    insert into public.lists (catalogue_id, name, slug, kind, is_official, visibility) values (1, 'Cricket venues', 'cricket-venues', 'manual', true, 'public'), (1, 'Test cricket grounds', 'test-cricket-grounds', 'manual', true, 'public');
    insert into public.list_members (list_id, entity_id, hosts, excluded) select l.id, e.id, e.natural_key = 't11', e.natural_key = 't11' from public.lists l, public.entities e where l.slug = 'cricket-venues' and e.natural_key in ('t10', 't11');
    insert into public.list_members (list_id, entity_id) select l.id, e.id from public.lists l, public.entities e where l.slug = 'test-cricket-grounds' and e.natural_key in ('t10', 't11', 't12');`);
  // What the migration does with what is there, on this small catalogue.
  const sql = await readFile(path.join(migrations, "20270117120000_lists_inside_lists.sql"), "utf8");
  await db.query(sql.slice(sql.indexOf("-- ── What we have")));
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

const log = (key: string) => db.query("insert into public.logs (user_id, entity_id, status) select $1, id, 'logged' from public.entities where natural_key = $2", [ANNA, key]);
const badge = (key: string) => as<{ slug: string; done: number; total: number } | null>(ANNA, "select public.my_badge_of((select id from public.entities where natural_key = $1)) r", [key]);

test("a type becomes a list of its own, and who followed it follows that", options, async () => {
  const { rows } = await db.query("select l.famous, b.slug as big, (select members from public.list_sizes where list_id = l.id) as n, (select count(*)::int from public.list_follows where list_id = l.id) as f from public.lists l join public.lists b on b.id = l.part_of_id where l.slug = 'grand-slams'");
  assert.deepEqual(rows, [{ famous: true, big: "tennis-tournaments", n: 4, f: 1 }]);
  type Facts = { facts: { values: { value: string; list: string | null }[] }[] };
  const facts = await as<Facts>(ANNA, "select public.list_facts(1) r");
  assert.deepEqual(facts.facts[0].values.map((v) => [v.value, v.list]), [["250", null], ["grand slam", "grand-slams"]]);
  type Explore = { types: unknown[][]; lists: { slug: string; part_of?: number; famous?: boolean }[] };
  const all = await as<Explore>(ANNA, "select public.explore_lists() r");
  assert.deepEqual(all.types.map((t) => t[4]), ["level:250"]);
  assert.deepEqual(all.lists.filter((l) => l.part_of).map((l) => [l.slug, l.part_of, l.famous]), [["grand-slams", 1, true], ["test-cricket-grounds", 2, true]]);
});

test("the badge moves only for the first log of something on a short list", options, async () => {
  await log("t9");
  assert.equal(await badge("t9"), null);
  await log("t1");
  const first = await badge("t1");
  assert.deepEqual([first?.slug, first?.done, first?.total], ["grand-slams", 1, 4]);
  await log("t1");
  assert.equal(await badge("t1"), null);
});

test("the back-end puts a list inside another, one level deep", options, async () => {
  const save = (list: number, fields: object) => as(BEN, "select public.admin_save_list($1, $2) r", [list, JSON.stringify(fields)]);
  const slams = Number((await db.query("select id from public.lists where slug = 'grand-slams'")).rows[0].id);
  await assert.rejects(save(1, { part_of_id: slams }), /only be part of a catalogue/);
  await assert.rejects(save(slams, { part_of_id: slams }), /only be part of a catalogue/);
  await save(slams, { part_of_id: null, famous: false });
  await save(slams, { part_of_id: 1, famous: true });
  const row = (await db.query("select part_of_id::int as p, famous from public.lists where id = $1", [slams])).rows[0];
  assert.deepEqual(row, { p: 1, famous: true });
});

test("a thing says which series it is in, in words from the back-end", options, async () => {
  type Said = { lists: [number, string, number][]; things: Record<string, number[]> };
  const said = () => as<Said>(ANNA, "select public.said_on_things() r");
  const slams = Number((await db.query("select id from public.lists where slug = 'grand-slams'")).rows[0].id);
  const save = (fields: object) => as(BEN, "select public.admin_save_list($1, $2) r", [slams, JSON.stringify(fields)]);
  await save({ said_as: null });
  assert.deepEqual(await said(), { facts: {}, lists: [], things: {} });
  await save({ said_as: " Grand Slam ", short_name: "Slams" });
  const now = await said();
  assert.deepEqual(now.lists, [[slams, "Grand Slam", 4]]);
  assert.deepEqual([Object.keys(now.things).length, ...new Set(Object.values(now.things).flat())], [4, slams]);
  type Explore = { lists: { slug: string; said?: string; short?: string }[] };
  assert.deepEqual((await as<Explore>(ANNA, "select public.explore_lists() r")).lists.filter((l) => l.said).map((l) => [l.slug, l.said, l.short]), [["grand-slams", "Grand Slam", "Slams"]]);
  const { rows: [out] } = await db.query("update public.list_members set excluded = true where ctid = (select ctid from public.list_members where list_id = $1 limit 1) returning entity_id", [slams]);
  assert.equal((await said()).things[out.entity_id], undefined, "taken off the list");
  await db.query("update public.list_members set excluded = false where list_id = $1 and entity_id = $2", [slams, out.entity_id]);
});

test("what stands on a small list is on the bigger one, and a guest stays a guest", options, async () => {
  const { rows } = await db.query(`select e.natural_key k, m.excluded x from public.list_members m join public.lists l on l.id = m.list_id join public.entities e on e.id = m.entity_id where l.slug = 'cricket-venues' order by 1`);
  assert.deepEqual(rows, [{ k: "t10", x: false }, { k: "t11", x: true }, { k: "t12", x: false }]);
  const { rows: [small] } = await db.query(`select b.slug, l.famous from public.lists l join public.lists b on b.id = l.part_of_id where l.slug = 'test-cricket-grounds'`);
  assert.deepEqual(small, { slug: "cricket-venues", famous: true });
});
