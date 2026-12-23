import assert from "node:assert/strict";
import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import { after, before, test } from "node:test";
import { Client } from "pg";

// Parts of a list by a fact (indoor, outdoor): the counts, the page and the map take the same rows.
// Needs a server with PostGIS where a throwaway database may be created. Never point it at Supabase.
const serverUrl = process.env.TEST_DATABASE_URL;
const options = { skip: serverUrl ? false : "TEST_DATABASE_URL is not set" };
const DB_NAME = "facts_test";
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
    insert into public.entities (entity_type_id, canonical_name, slug, source, natural_key, attributes, lat, lng)
      select t.id, v.name, v.name, 'overture', v.name, v.a::jsonb, 52, 5 from public.entity_types t,
        (values ('a', '{"setting":"Indoor"}'), ('b', '{"setting":"outdoor"}'), ('c', '{}')) v(name, a) where t.key = 'karting_track';
    insert into public.list_members (list_id, entity_id)
      select l.id, e.id from public.lists l, public.entities e where l.slug = 'karting-tracks' and e.source = 'overture';`);
});

after(async () => {
  if (!serverUrl) return;
  await db.end();
  await withServer(`drop database ${DB_NAME}`);
});

const one = async (sql: string) => (await db.query(`select ${sql} as x from public.lists where slug = 'karting-tracks'`)).rows[0].x;

test("the parts say how many are known", options, async () => {
  const x = await one("public.list_facts(id)");
  assert.equal(x.total, 3);
  assert.equal(x.facts[0].known, 2);
  assert.deepEqual(x.facts[0].values.map((v: { value: string; members: number }) => [v.value, v.members]), [["indoor", 1], ["outdoor", 1]]);
});

test("the page, the points and the map show only that part", options, async () => {
  const page = await one("public.my_list_page(id, p_fact => 'setting:indoor')");
  assert.deepEqual([page.total, page.rows.map((r: { name: string }) => r.name)], [1, ["a"]]);
  assert.equal((await one("public.my_list_points(id, p_fact => 'setting:outdoor')")).count, 1);
  assert.equal((await one("public.my_list_map(id, p_fact => 'setting:indoor')")).points.length, 1);
  assert.equal((await one("public.my_list_page(id)")).total, 3);
});
