import assert from "node:assert/strict";
import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import { after, before, test } from "node:test";
import { Client } from "pg";

// The ski area of a resort (Alex, 31 Dec 2026): it filters the list, a search finds the resorts by it, and nobody follows it.
// Needs a server with PostGIS where a throwaway database may be created. Never point it at Supabase.
const serverUrl = process.env.TEST_DATABASE_URL;
const options = { skip: serverUrl ? false : "TEST_DATABASE_URL is not set" };
const DB_NAME = "ski_areas_test", root = path.join(import.meta.dirname, "../..");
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
  // The kind comes from a load, so it is made before the migration that needs it.
  for (const file of (await readdir(migrations)).sort()) {
    if (file.endsWith("_ski_areas.sql")) await db.query("insert into public.entity_types (key, name, primitive) values ('ski_resort', 'Ski resort', 'place') on conflict (key) do nothing");
    await db.query((await readFile(path.join(migrations, file), "utf8")).replace(/^create extension .*\bhttp\b.*$/m, ""));
  }
  await db.query(`
    insert into public.catalogues (key, name, entity_type_id, size_class) select 'test-ski', 'Ski', id, 'finite' from public.entity_types where key = 'ski_resort';
    insert into public.lists (catalogue_id, name, slug, kind, is_official, visibility) select id, 'Ski resorts', 'ski-resorts-test', 'manual', true, 'public' from public.catalogues where key = 'test-ski';
    insert into public.entities (entity_type_id, canonical_name, slug, source, natural_key, attributes, status)
      select t.id, v.name, v.name, 'curated', v.name, case when v.areas is null then '{}' else jsonb_build_object('ski_areas', v.areas::jsonb) end, v.status::public.entity_status
      from public.entity_types t, (values ('Verbier', '["4 Vallées"]', 'active'), ('Nendaz', '["4 Vallées"]', 'active'), ('Courchevel', '["Les 3 Vallées"]', 'active'), ('Méribel', '["Les 3 Vallées"]', 'active'),
        ('Val Thorens', '["Les 3 Vallées"]', 'active'), ('Alta Badia', '["Dolomiti Superski", "Sellaronda"]', 'active'), ('Cortina', '["Dolomiti Superski"]', 'active'), ('Sölden', null, 'active'), ('Not yet', '["4 Vallées"]', 'draft')) v(name, areas, status)
      where t.key = 'ski_resort';
    insert into public.list_members (list_id, entity_id) select l.id, e.id from public.lists l, public.entities e where l.slug = 'ski-resorts-test' and e.source = 'curated' and e.status = 'active' and e.entity_type_id = (select id from public.entity_types where key = 'ski_resort');
    select public.rebuild_containment_closure();
    select public.refresh_list_member_places();
    grant usage on schema auth, public, extensions to anon, authenticated;
    grant select on all tables in schema public to anon, authenticated;
    set role anon;`);
});
after(async () => {
  if (!serverUrl) return;
  await db.query("reset role");
  await db.end();
  await withServer(`drop database ${DB_NAME}`);
});

const names = (rows: { name: string }[]) => rows.map((r) => r.name).sort();
const one = async <T,>(sql: string, args: unknown[] = []) => (await db.query(`select ${sql} as v`, args)).rows[0].v as T;
const found = async (q: string) => names(await one("public.search_things($1)", [q]));
const plus = async (q: string) => { await db.query("set role authenticated"); const r = await one<Record<"mine" | "others", { name: string }[]>>("public.my_log_things($1)", [q]); await db.query("set role anon"); return names([...r.mine, ...r.others]); };
const page = async (fn: string, q: string | null, fact: string | null) =>
  names((await one<{ rows: { name: string }[] }>(`public.${fn}((select id from public.lists where slug = 'ski-resorts-test'), null, p_filter => 'all', p_sort => 'az', p_q => $1${fact ? ", p_fact => $2" : ""})`, fact ? [q, fact] : [q])).rows);

test("a search finds the resorts of an area, also by what else it is called", options, async () => {
  for (const q of ["4 vallées", "4 vallees", "Four Valleys", "quatre vallees", "4 Vallées ski area"]) {
    assert.deepEqual(await found(q), ["Nendaz", "Verbier"], q);
    assert.deepEqual(await plus(q), ["Nendaz", "Verbier"], q);
    assert.deepEqual(await page("my_list_page", q, null), ["Nendaz", "Verbier"], q);
    assert.deepEqual(await page("my_long_list_page", q, null), ["Nendaz", "Verbier"], q);
  }
  assert.deepEqual(await found("the three valleys"), ["Courchevel", "Méribel", "Val Thorens"]);
  assert.deepEqual(await found("verbier 4 vallees"), ["Verbier"]);
  assert.deepEqual(await found("sella ronda"), ["Alta Badia"]);
});
test("a few letters or a word of every area find nothing more than names do", options, async () => {
  assert.deepEqual(await found("val"), ["Val Thorens"]);
  assert.deepEqual(await found("ski"), []);
  assert.deepEqual(await found("4"), []);
  assert.deepEqual(await found("verbier"), ["Verbier"]);
  assert.deepEqual(await found("4 vallees paris"), []);
});
test("an area filters the list and can't be followed", options, async () => {
  assert.deepEqual(await page("my_list_page", null, "ski_areas:4 vallées"), ["Nendaz", "Verbier"]);
  assert.deepEqual(await page("my_list_page", null, "ski_areas:dolomiti superski"), ["Alta Badia", "Cortina"]);
  const facts = await one<{ facts: { key: string; values: { name: string; members: number; own: string | null; called: string }[] }[] }>("public.list_facts((select id from public.lists where slug = 'ski-resorts-test'))");
  assert.equal(facts.facts[0].key, "ski_areas");
  assert.ok(facts.facts[0].values.every((v) => v.own === null && v.called === v.name));
});
test("a resort says its areas, the smallest first", options, async () => {
  const { facts } = await one<{ facts: Record<string, string[]> }>("public.said_on_things()");
  const id = (name: string) => one<string>("(select id::text from public.entities where source = 'curated' and canonical_name = $1)", [name]);
  assert.deepEqual(facts[await id("Alta Badia")], ["Sellaronda", "Dolomiti Superski"]);
  assert.deepEqual(facts[await id("Verbier")], ["4 Vallées"]);
  assert.equal(facts[await id("Sölden")], undefined);
});
test("an area with three resorts is a part that a search shows, with its other names", options, async () => {
  const { types } = await one<{ types: [number, number, string, string, string, number, boolean, string | null][] }>("public.explore_lists()");
  assert.deepEqual(types.filter((t) => t[4].startsWith("ski_areas")).map((t) => [t[2], t[3], t[5], t[6], t[7]]), [["Les 3 Vallées", "Les 3 Vallées", 3, false, "Three Valleys, Trois Vallées"]]);
});
