import assert from "node:assert/strict";
import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import { after, before, test } from "node:test";
import { Client } from "pg";
import { putRight, rightCities, stepsToDo, type RightCity } from "../import/right-cities.mts";

// Needs a server with PostGIS where a throwaway database may be created. Never point it at Supabase.
const serverUrl = process.env.TEST_DATABASE_URL;
const options = { skip: serverUrl ? false : "TEST_DATABASE_URL is not set" };
const DB_NAME = "right_cities_test";
const ALEX = "00000000-0000-0000-0000-000000000001";
const root = path.join(import.meta.dirname, "../..");
let db: Client;

async function withServer(sql: string) {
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
  await db.query(`
    grant usage on schema public, auth, extensions to anon, authenticated;
    alter default privileges in schema public grant all on tables to anon, authenticated;
    alter default privileges in schema public grant all on sequences to anon, authenticated;
    alter default privileges in schema public grant execute on functions to anon, authenticated;`);
  const migrations = path.join(root, "supabase/migrations");
  for (const file of (await readdir(migrations)).sort()) {
    await db.query((await readFile(path.join(migrations, file), "utf8")).replace(/^create extension .*\bhttp\b.*$/m, ""));
  }
});
after(async () => {
  if (!serverUrl) return;
  await db.end();
  await withServer(`drop database ${DB_NAME}`);
});

const one = async (sql: string, values: unknown[] = []) => Object.values((await db.query(sql, values)).rows[0] ?? {})[0] as string;
const thing = (kind: string, name: string, key: string) => one(`insert into entities (entity_type_id, canonical_name, slug, source, natural_key, lat, lng)
  select id, $2, lower($2), 'wikidata', $3, 41, 29 from entity_types where key = $1 returning id`, [kind, name, key]);
const edges = async () => (await db.query(`select c.canonical_name || ' in ' || p.canonical_name as line from containment_edges e join entities c on c.id = e.child_id
  join entities p on p.id = e.parent_id order by 1`)).rows.map((row) => row.line);

test("districts go into their city with what is in them, and undo gives all of it back", options, async () => {
  await db.query("insert into auth.users (id, email, raw_user_meta_data) values ($1, 'a@example.com', '{}')", [ALEX]);
  await db.query("update profiles set role = 'admin' where id = $1", [ALEX]);
  await db.query("insert into entity_types (key, name, primitive, repeatable) values ('city', 'City', 'place', true), ('country', 'Country', 'place', true), ('mcdonalds', 'Restaurant', 'place', true) on conflict (key) do nothing");
  const turkey = await thing("country", "Turkey", "TR"), kadikoy = await thing("city", "Kadıköy", "Q1"), sisli = await thing("city", "Şişli", "Q2");
  const solna = await thing("city", "Solna Municipality", "Q3"), first = await thing("mcdonalds", "First", "m1"), second = await thing("mcdonalds", "Second", "m2");
  for (const [child, parent] of [[kadikoy, turkey], [sisli, turkey], [first, kadikoy], [first, turkey], [second, sisli]]) {
    await db.query("insert into containment_edges (child_id, parent_id, kind) values ($1, $2, 'geographic')", [child, parent]);
  }
  await db.query("select refresh_entities(array(select id from entities))");
  await db.query("insert into logs (user_id, entity_id, status) values ($1, $2, 'logged')", [ALEX, first]);
  const before = await edges();

  const cities: RightCity[] = [{ qid: "Q9", name: "Istanbul", lat: "41", lng: "29", olds: ["Q1", "Q2"] }, { qid: "Q3", name: "Solna", lat: "", lng: "", olds: [] }];
  const todo = await stepsToDo(db, cities);
  assert.deepEqual(todo.map((city) => city.name), ["Solna", "Istanbul"]);
  for (const city of todo) await db.query("select refresh_entities($1::bigint[])", [await putRight(db, city)]);
  assert.deepEqual(await edges(), ["First in Istanbul", "First in Turkey", "Istanbul in Turkey", "Kadıköy in Turkey", "Second in Istanbul", "Şişli in Turkey"].sort((a, b) => a.localeCompare(b)));
  assert.equal(await one("select count(*)::int from containment_closure c join entities e on e.id = c.ancestor_id where e.natural_key = 'Q9' and c.descendant_id = any($1)", [[first, second]]), 2);
  assert.equal(await one("select canonical_name from entities where id = $1", [solna]), "Solna");
  assert.deepEqual(await stepsToDo(db, cities), []);

  await db.query("select set_config('request.jwt.claim.sub', $1, false)", [ALEX]);
  for (const { id } of (await db.query("select id from catalogue_edits order by id desc")).rows) await db.query("select admin_undo($1)", [id]);
  assert.deepEqual((await edges()).filter((line) => line !== "Istanbul in Turkey"), before);
  assert.equal(await one("select canonical_name from entities where id = $1", [solna]), "Solna Municipality");
  // What was undone in the back-end stays undone.
  assert.deepEqual(await stepsToDo(db, cities), []);
});

test("the file names each place once", async () => {
  const cities = await rightCities();
  const olds = cities.flatMap((city) => city.olds);
  assert.equal(olds.length, 164);
  assert.equal(new Set([...olds, ...cities.map((city) => city.qid)]).size, olds.length + cities.length);
});
