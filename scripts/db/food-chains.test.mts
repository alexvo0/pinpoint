import assert from "node:assert/strict";
import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import { after, before, test } from "node:test";
import { Client } from "pg";

// Food chains (Alex, 31 Dec 2026): a chain is ticked once, and its country and what it serves are parts to follow, also in a long catalogue.
// Needs a server with PostGIS where a throwaway database may be created. Never point it at Supabase.
const serverUrl = process.env.TEST_DATABASE_URL;
const options = { skip: serverUrl ? false : "TEST_DATABASE_URL is not set" };
const DB_NAME = "food_chains_test", root = path.join(import.meta.dirname, "../..");
let db: Client;
/** Twelve American burgers, eleven Dutch coffees, and three that are too few to follow. */
const LIVE = `
  insert into public.entity_types (key, name, primitive) values ('food_chain', 'Food chain', 'product');
  insert into public.catalogues (key, name, entity_type_id, size_class) select 'test-chains', 'Food chains', id, 'finite' from public.entity_types where key = 'food_chain';
  insert into public.lists (catalogue_id, name, slug, kind, is_official, visibility, yours_first, follow_mode) select id, 'Food chains', 'food-chains', 'manual', true, 'public', true, 'both' from public.catalogues where key = 'test-chains';
  insert into public.entities (entity_type_id, canonical_name, slug, source, natural_key, attributes, status)
    select t.id, v.name, v.name, 'curated', v.name, jsonb_build_object('from', v.country, 'serves', v.serves::jsonb), 'active' from public.entity_types t, (
      select 'Burger ' || n as name, 'United States' as country, '["Burgers", "Chicken"]' as serves from generate_series(1, 12) n
      union all select 'Koffie ' || n, 'Netherlands', '["Coffee"]' from generate_series(1, 11) n union all select 'Pie ' || n, 'Iceland', '["Bakery"]' from generate_series(1, 3) n) v
    where t.key = 'food_chain';
  insert into public.list_members (list_id, entity_id) select l.id, e.id from public.lists l, public.entities e where l.slug = 'food-chains' and e.entity_type_id = (select id from public.entity_types where key = 'food_chain');`;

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
  // The chains can be live before this migration is: then it puts them in their parts itself.
  for (const file of (await readdir(migrations)).sort()) {
    if (file.endsWith("_food_chains.sql")) await db.query(LIVE);
    await db.query((await readFile(path.join(migrations, file), "utf8")).replace(/^create extension .*\bhttp\b.*$/m, ""));
  }
  await db.query("grant usage on schema auth, public, extensions to anon, authenticated; grant select on all tables in schema public to anon, authenticated; set role anon;");
});
after(async () => {
  if (!serverUrl) return;
  await db.query("reset role");
  await db.end();
  await withServer(`drop database ${DB_NAME}`);
});

const one = async <T,>(sql: string, args: unknown[] = []) => (await db.query(`select ${sql} as v`, args)).rows[0].v as T;
const LIST = "(select id from public.lists where slug = 'food-chains')";
type Facts = { facts: { key: string; values: { value: string; name: string; members: number; own: string | null }[] }[] };

test("a country and what a chain serves are parts, by names people use", options, async () => {
  const { facts } = await one<Facts>(`public.list_facts(${LIST})`);
  assert.deepEqual(facts.map((f) => [f.key, f.values.map((v) => [v.own, v.members])]), [
    ["from", [["American chains", 12], ["Dutch chains", 11], [null, 3]]],
    ["serves", [["Burger chains", 12], ["Chicken chains", 12], ["Coffee chains", 11], [null, 3]]],
  ]);
});

test("a part shows only its own chains, and ticking one counts for no country", options, async () => {
  const page = await one<{ total: number }>(`public.my_list_page(${LIST}, p_fact => 'from:netherlands')`);
  assert.equal(page.total, 11);
  assert.equal(await one<number>("(select count(*)::int from public.entity_locations l join public.entities e on e.id = l.entity_id where e.canonical_name like 'Burger%')"), 0);
});

test("what it says is picked, and both are asked of a missing chain", options, async () => {
  const all = await one<Record<string, { key: string; asked: boolean; answers: string[] | null }[]>>("public.set_answers()");
  assert.deepEqual(all.food_chain.filter((d) => d.asked).map((d) => d.key), ["from", "serves"]);
  assert.ok(all.food_chain[0].answers?.includes("Netherlands") && all.food_chain[1].answers?.includes("Bubble tea"));
});
