import assert from "node:assert/strict";
import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import { after, before, test } from "node:test";
import { Client } from "pg";

// An airport or airline is grouped by its country, but a log of it never counts for that country.
// Needs a server with PostGIS where a throwaway database may be created. Never point it at Supabase.
const serverUrl = process.env.TEST_DATABASE_URL;
const options = { skip: serverUrl ? false : "TEST_DATABASE_URL is not set" };
const DB_NAME = "locations_test";
const USER = "00000000-0000-0000-0000-000000000001";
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
    insert into public.entity_types (key, name, primitive) values ('country', 'Country', 'place') on conflict do nothing;
    insert into auth.users (id) values ('${USER}');
    insert into public.entities (entity_type_id, canonical_name, slug, source, natural_key)
      select id, 'Netherlands', 'netherlands', 'iso3166', 'NL' from public.entity_types where key = 'country';
    insert into public.entities (entity_type_id, canonical_name, slug, source, natural_key)
      select id, 'Schiphol', 'schiphol', 'ourairports', 'EHAM' from public.entity_types where key = 'airport';
    insert into public.containment_edges (child_id, parent_id, kind)
      select a.id, c.id, 'geographic' from public.entities a, public.entities c where a.natural_key = 'EHAM' and c.natural_key = 'NL';
    insert into public.list_members (list_id, entity_id)
      select l.id, e.id from public.lists l, public.entities e where l.slug = 'airports' and e.natural_key = 'EHAM';
    select public.rebuild_containment_closure();
    select public.refresh_list_member_places();`);
});

after(async () => {
  if (!serverUrl) return;
  await db.end();
  await withServer(`drop database ${DB_NAME}`);
});

const rows = async (sql: string) => (await db.query(sql)).rows;

test("the country is its location, not an edge that counts", options, async () => {
  assert.equal((await rows("select from public.containment_edges")).length, 0);
  assert.equal((await rows("select from public.entity_locations")).length, 1);
});

test("the airport is still in its country's part of the list", options, async () => {
  const found = await rows(`select p.natural_key from public.list_member_places m join public.entities p on p.id = m.place_id`);
  assert.deepEqual(found, [{ natural_key: "NL" }]);
  const [{ c }] = await rows("select public.thing_countries(id) as c from public.entities where natural_key = 'EHAM'");
  assert.equal(c[0].code, "NL");
});

test("logging it does not reach the country", options, async () => {
  await db.query(`insert into public.logs (user_id, entity_id, status) select '${USER}', id, 'logged' from public.entities where natural_key = 'EHAM'`);
  await db.query(`select public.recompute_user_progress('${USER}')`);
  const reached = await rows(`
    select distinct e.natural_key from public.logs l
    join public.containment_closure cc on cc.descendant_id = l.entity_id
    join public.entities e on e.id = cc.ancestor_id`);
  assert.deepEqual(reached, [{ natural_key: "EHAM" }]);
});

test("the diary still says where it was", options, async () => {
  await db.query(`set request.jwt.claim.sub = '${USER}'`);
  const [{ p }] = await rows("select public.my_logs_page() as p");
  assert.equal(p.rows[0].place, "Netherlands");
});

test("a change of category moves the place along, both ways", options, async () => {
  const move = (key: string) => db.query(`
    update public.entities set entity_type_id = (select id from public.entity_types where key = '${key}') where natural_key = 'EHAM'`);
  const edges = async () => (await rows("select from public.containment_edges")).length;
  const kept = async () => (await rows("select from public.entity_locations")).length;
  const counted = async () => (await rows(`
    select from public.containment_closure cc join public.entities e on e.id = cc.ancestor_id
    where e.natural_key = 'NL' and cc.depth > 0`)).length;
  await move("transport");
  assert.deepEqual([await edges(), await kept(), await counted()], [1, 0, 1]);
  await move("airport");
  assert.deepEqual([await edges(), await kept(), await counted()], [0, 1, 0]);
});

test("an export and the parts to follow still know the country", options, async () => {
  const [{ x }] = await rows("select public.my_logs_export() as x");
  assert.deepEqual(x[0].countries, ["Netherlands"]);
  await db.query(`select public.my_follow_choices((select id from public.lists where slug = 'airports'))`);
});
