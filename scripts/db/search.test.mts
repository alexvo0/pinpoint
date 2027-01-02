import assert from "node:assert/strict";
import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import { after, before, test } from "node:test";
import { Client } from "pg";

// Search as people in the app do it: with the row rule on entities, so not as the owner of the tables.
// Needs a server with PostGIS where a throwaway database may be created. Never point it at Supabase.
const serverUrl = process.env.TEST_DATABASE_URL;
const options = { skip: serverUrl ? false : "TEST_DATABASE_URL is not set" };
const DB_NAME = "search_test";
const root = path.join(import.meta.dirname, "../..");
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
      public.lists, public.list_members, public.user_list_settings, public.profiles, public.list_member_places to anon, authenticated;
    grant select on public.entity_aliases, public.list_tick_exceptions to anon, authenticated;
    truncate public.entity_types, public.catalogues, public.entities, public.lists restart identity cascade;
    insert into public.entity_types (key, name, primitive) values ('country', 'Country', 'place'), ('stadium', 'Stadium', 'place');
    insert into public.catalogues (key, name, entity_type_id, size_class) values ('c', 'c', 2, 'finite');
    insert into public.lists (catalogue_id, name, slug, kind, is_official) values (1, 'Stadiums', 'stadiums', 'manual', true);
    insert into public.entities (entity_type_id, canonical_name, slug, source, natural_key, status) values
      (1, 'Italy', 'italy', 'iso3166', 'IT', 'active'),
      (2, 'San Siro', 'san-siro', 'x', '1', 'active'),
      (2, 'San Paolo', 'san-paolo', 'x', '2', 'draft'),
      (2, '100% Arena', '100-arena', 'x', '3', 'active');
    insert into public.entity_aliases (entity_id, alias) values (2, 'Stadio Giuseppe Meazza'), (3, 'Meazza draft');
    insert into public.containment_edges (parent_id, child_id, kind) values (1, 2, 'geographic');
    insert into public.list_members (list_id, entity_id) values (1, 2), (1, 4);
    select public.rebuild_containment_closure();
    select public.refresh_list_member_places();
    set role anon;`);
});

after(async () => {
  if (!serverUrl) return;
  await db.query("reset role");
  await db.end();
  await withServer(`drop database ${DB_NAME}`);
});

const found = async (q: string) =>
  ((await db.query("select public.search_things($1) as r", [q])).rows[0].r as { name: string }[]).map((t) => t.name);

test("a name or another name finds a thing, and drafts stay hidden", options, async () => {
  assert.deepEqual(await found("san"), ["San Siro"]);
  assert.deepEqual(await found("meazza"), ["San Siro"]);
  assert.deepEqual(await found("siro san"), ["San Siro"]);
  assert.deepEqual((await db.query("select public.search_candidates('san') as id")).rows.map((r) => Number(r.id)), [2]);
});

test("one or two letters find the names in which a word starts with them, through the index", options, async () => {
  assert.deepEqual(await found("sa"), ["San Siro"]);
  assert.deepEqual(await found("si"), ["San Siro"]);
  assert.deepEqual(await found("s s"), ["San Siro"]);
  // By how another name begins (Stadio), never by letters in the middle of a word.
  assert.deepEqual(await found("st"), ["San Siro"]);
  assert.deepEqual(await found("an"), []);
});

test("a typing mistake finds what comes close, never a draft", options, async () => {
  const close = async (q: string, category: string | null = null) =>
    ((await db.query("select public.search_close($1, $2) as r", [q, category])).rows[0].r as { name: string }[]).map((t) => t.name);
  const lists = async (q: string) => (await db.query("select public.search_close_lists($1) as id", [q])).rows.map((r) => Number(r.id));
  assert.deepEqual(await found("san sirro"), []);
  assert.deepEqual(await close("san sirro"), ["San Siro"]);
  assert.deepEqual(await close("meaza"), ["San Siro"]);
  assert.deepEqual(await close("itly", "stadium"), []);
  assert.deepEqual(await close("xqzzw"), []);
  assert.deepEqual(await close("san"), []);
  assert.deepEqual(await lists("stadums"), [1]);
  assert.deepEqual(await lists("xqzzw"), []);
});

test("percent signs and underscores are plain characters", options, async () => {
  assert.deepEqual(await found("00%"), ["100% Arena"]);
  assert.deepEqual(await found("1%"), []);
  assert.deepEqual(await found("s_n"), []);
  assert.deepEqual(await found("a"), []);
});

test("a list is searched by the start of a place name", options, async () => {
  const onList = async (q: string) =>
    ((await db.query("select public.my_list_page(1, null, 'all', 'az', $1) as r", [q])).rows[0].r.rows as { name: string }[]).map((t) => t.name);
  assert.deepEqual(await onList("ital"), ["San Siro"]);
  assert.deepEqual(await onList("taly"), []);
});

test("an address finds what stands there, also a branch known by another name, in a list and through everything", options, async () => {
  await db.query("reset role");
  const { rows: [{ id: kind }] } = await db.query("insert into public.entity_types (key, name, primitive) values ('mcdonalds', 'McDonald''s', 'place') returning id");
  const add = async (name: string, attributes: object) => (await db.query("insert into public.entities (entity_type_id, canonical_name, slug, lat, lng, source, natural_key, attributes) values ($1, $2::text, public.slugify($2::text), 41.8, -87.6, 'overture', $2::text, $3) returning id::text", [kind, name, attributes])).rows[0].id as string;
  const named = await add("McDonald's Chicago, Washington Park", { brand: "McDonald's", known: "Washington Park", city: "Chicago", address: "70 E Garfield" });
  const plain = await add("McDonald's Chicago, 75 W Garfield", { brand: "McDonald's", city: "Chicago", address: "75 W Garfield" });
  await add("McDonald's Chicago, Far Side", { brand: "McDonald's", known: "Far Side", city: "Chicago", address: "170 E Garfield" });
  const find = async (q: string) => { await db.query("set role anon"); try { return ((await db.query("select public.search_things($1) as j", [q])).rows[0].j as { id: string }[]).map((x) => x.id); } finally { await db.query("reset role"); } };
  assert.deepEqual(await find("70 garfield chicago"), [named]);
  assert.deepEqual(await find("75 garfield chicago"), [plain]);
  // A number that stands in the name only is no house.
  assert.deepEqual(await find("70 washington park"), []);
  // People can't ask for the numbers themselves.
  await db.query("set role anon");
  await assert.rejects(db.query("select public.address_hits('70 garfield')"), /permission denied/); await db.query("reset role");
  await db.query(`insert into public.catalogues (key, name, entity_type_id, size_class) values ('adr', 'Adr', ${kind}, 'large')`);
  const { rows: [{ id: list }] } = await db.query("insert into public.lists (catalogue_id, name, slug, kind, is_official, visibility) select id, 'Adr', 'adr', 'manual', true, 'public' from public.catalogues where key = 'adr' returning id");
  await db.query("insert into public.list_members (list_id, entity_id) select $1, id from public.entities where entity_type_id = $2 on conflict do nothing", [list, kind]);
  for (const fn of ["my_list_page", "my_long_list_page"]) {
    const { rows: [{ j }] } = await db.query(`select public.${fn}(p_list_id => $1, p_q => '70 garfield chicago') as j`, [list]);
    assert.ok((j.rows as { id: string }[]).some((r) => r.id === named), fn);
  }
  await db.query("set role anon");
});
