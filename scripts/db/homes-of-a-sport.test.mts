import assert from "node:assert/strict";
import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import { after, before, beforeEach, test } from "node:test";
import { Client } from "pg";

// Needs a server with PostGIS where a throwaway database may be created. Never point it at Supabase.
const serverUrl = process.env.TEST_DATABASE_URL;
const options = { skip: serverUrl ? false : "TEST_DATABASE_URL is not set" };
const DB_NAME = "homes_of_a_sport_test";
const ALEX = "00000000-0000-0000-0000-000000000001", SANNE = "00000000-0000-0000-0000-000000000002";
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

// Twickenham is a home of rugby. Trafford is a home of football that hosts rugby. Dome is on no list at all.
type Key = "football" | "rugby" | "concerts";
const lists = {} as Record<Key, string>;
let twickenham: string, trafford: string, dome: string, artist: string;
const one = async (sql: string, values: unknown[] = []) => Object.values((await db.query(sql, values)).rows[0] ?? {})[0] as string;
const thing = (kind: string, name: string) => one(`insert into entities (entity_type_id, canonical_name, slug, source, natural_key, lat, lng)
  select id, $2, lower($2), 'test', lower($2), 1, 1 from entity_types where key = $1 returning id`, [kind, name]);

beforeEach(async () => {
  if (!serverUrl) return;
  await db.query("reset role");
  await db.query("truncate public.catalogues, public.entities, public.lists, public.list_drafts, auth.users restart identity cascade");
  const stadium = await one(`insert into entity_types (key, name, primitive, repeatable) values ('stadium', 'Venue', 'place', true) on conflict (key) do update set name = excluded.name returning id`);
  await db.query("insert into entity_types (key, name, primitive, repeatable) values ('artist', 'Artist', 'person', true), ('football_stadium', 'Football', 'place', false), ('rugby', 'Rugby', 'place', false) on conflict (key) do nothing");
  for (const id of [ALEX, SANNE]) await db.query("insert into auth.users (id, email, raw_user_meta_data) values ($1, $2, '{}')", [id, `${id.slice(-1)}@example.com`]);
  await db.query("update profiles set role = 'admin' where id = $1", [ALEX]);
  twickenham = await thing("stadium", "Twickenham"); trafford = await thing("stadium", "Trafford"); dome = await thing("stadium", "Trafford Dome"); artist = await thing("artist", "Oasis");
  for (const [key, category, on] of [["football", "football_stadium", [trafford]], ["rugby", "rugby", [twickenham, trafford]], ["concerts", "artist", [twickenham]]] as [Key, string, string[]][]) {
    const c = await one("insert into catalogues (key, name, entity_type_id, size_class) values ($1, $1, $2, 'large') returning id", [key, stadium]);
    lists[key] = await one(`insert into lists (catalogue_id, name, slug, kind, visibility, is_official, category_id) select $1, $2, $2, 'manual', 'public', true, id from entity_types where key = $3 returning id`, [c, key, category]);
    await db.query("insert into list_members (list_id, entity_id) select $1, unnest($2::bigint[])", [lists[key], on]);
  }
  await db.query("update lists set takes_hosts = true");
  await db.query("select refresh_entities(array(select id from entities))");
});
const as = async (user: string | null) => {
  await db.query("reset role");
  await db.query("select set_config('request.jwt.claim.sub', $1, false)", [user ?? ""]);
  await db.query(`set role ${user ? "authenticated" : "anon"}`);
};
const log = (id: string, fields: object = {}) => one("select my_save_log($1)", [JSON.stringify({ entity: id, status: "logged", visibility: "friends", another: true, fields })]);
const page = async (list: Key) => (await one("select my_list_page($1, null, 'all', 'az', null, 50, 0)", [lists[list]])) as unknown as { total: number; done: number; rows: { id: string | number; done: boolean }[] };
const names = async (list: Key) => (await page(list)).rows.map((r) => String(r.id)).sort();
const count = async (list: Key) => (await db.query("select done::int, total::int from my_lists_progress_in_parts($1)", [[lists[list]]])).rows[0] as { done: number; total: number } | undefined;
const uses = async (id: string) => (await db.query("select uses from venue_uses($1)", [[id]])).rows[0]?.uses as string[] | undefined;
const aside = () => db.query("reset role").then(() => db.query("select make_hosts($1, $2)", [lists.rugby, [trafford]]));
const clean = async () => { await db.query("reset role"); return Number(await one("select count(*) from list_waiting")); };

test("a venue set aside is off the list for everybody and still offers the sport", options, async () => {
  await aside();
  await as(SANNE);
  assert.deepEqual(await names("rugby"), [twickenham]);
  assert.deepEqual(await count("rugby") ?? { total: 1 }, { done: 0, total: 1 });
  // The home comes first.
  assert.deepEqual(await uses(trafford), ["football_stadium", "rugby"]);
});

test("who saw rugby there has it on their own list, nobody else does, and it goes with the log", options, async () => {
  await aside();
  await as(SANNE);
  await log(trafford, { saw: ["rugby"] });
  assert.deepEqual(await names("rugby"), [twickenham, trafford].sort());
  assert.deepEqual(await count("rugby"), { done: 1, total: 2 });
  // Only rugby: it is nothing for football.
  assert.equal((await count("football"))?.done ?? 0, 0);
  await as(ALEX);
  assert.deepEqual(await names("rugby"), [twickenham]);
  assert.deepEqual(await uses(trafford), ["football_stadium", "rugby"]);
  assert.deepEqual(await one("select admin_missing()"), []);
  await as(null);
  assert.deepEqual(await names("rugby"), [twickenham]);
  await as(SANNE);
  await db.query("update logs set fields = '{\"saw\": [\"football_stadium\"]}'");
  assert.deepEqual(await names("rugby"), [twickenham]);
  assert.equal((await count("football"))?.done, 1);
  assert.equal(await clean(), 0);
  assert.equal(await one("select excluded and hosts from list_members where list_id = $1 and entity_id = $2", [lists.rugby, trafford]), true);
});

test("any venue can be added, also where we know of no rugby, and leaves nothing behind", options, async () => {
  await as(SANNE);
  const found = await one("select my_hosts_to_add($1, 'trafford')", [lists.rugby]) as unknown as { id: string }[];
  assert.deepEqual(found.map((f) => f.id), [dome]);
  await log(dome, { saw: ["rugby"] });
  assert.ok((await names("rugby")).includes(dome));
  assert.deepEqual(await one("select my_hosts_to_add($1, 'trafford')", [lists.rugby]), []);
  assert.deepEqual(await uses(dome), ["rugby"]);
  await as(ALEX);
  assert.equal(await uses(dome), undefined);
  await log(dome, { saw: ["rugby"] });
  await as(SANNE);
  await db.query("delete from logs");
  assert.ok(!(await names("rugby")).includes(dome));
  await as(ALEX);
  assert.ok((await names("rugby")).includes(dome));
  await db.query("delete from logs");
  assert.equal(await clean(), 0);
  assert.equal(Number(await one("select count(*) from list_members where entity_id = $1", [dome])), 0);
});

test("where we know of a match comes first", options, async () => {
  await aside();
  await as(SANNE);
  const found = await one("select my_hosts_to_add($1, 'trafford')", [lists.rugby]) as unknown as { id: string; hosts: boolean }[];
  assert.deepEqual(found.map((f) => [f.id, f.hosts]), [[trafford, true], [dome, false]]);
});

test("a concert that names a venue brings it to Concert venues", options, async () => {
  await as(SANNE);
  await log(artist, { venue: { name: "Trafford Dome", id: dome } });
  assert.ok((await names("concerts")).includes(dome));
  assert.ok(!(await names("rugby")).includes(dome));
});

test("nobody loses a count when a venue leaves the list", options, async () => {
  await as(SANNE);
  await log(trafford);
  assert.equal((await count("rugby"))?.done, 1);
  await aside();
  await as(SANNE);
  assert.deepEqual(await count("rugby"), { done: 1, total: 2 });
  await as(ALEX);
  assert.deepEqual(await names("rugby"), [twickenham]);
  await as(SANNE);
  await db.query("delete from logs");
  assert.deepEqual(await names("rugby"), [twickenham]);
  assert.equal(await clean(), 0);
});

test("who saw football there gets no rugby when it leaves", options, async () => {
  await as(SANNE);
  await log(trafford, { saw: ["football_stadium"] });
  await aside();
  await as(SANNE);
  assert.deepEqual(await names("rugby"), [twickenham]);
});

test("a guest that becomes a home is there for everybody, and a deleted account leaves nothing", options, async () => {
  await aside();
  await as(SANNE);
  await log(trafford, { saw: ["rugby"] });
  await log(dome, { saw: ["rugby"] });
  await as(ALEX);
  await db.query("select admin_list_add($1, $2)", [lists.rugby, JSON.stringify([{ id: trafford }])]);
  assert.deepEqual(await names("rugby"), [twickenham, trafford].sort());
  await as(SANNE);
  assert.equal((await count("rugby"))?.done, 2);
  await db.query("select my_delete_account()");
  await as(ALEX);
  assert.deepEqual(await names("rugby"), [twickenham, trafford].sort());
  assert.equal(await clean(), 0);
});

test("two venues become one: a guest stays a guest", options, async () => {
  await aside();
  await as(SANNE);
  await log(dome, { saw: ["rugby"] });
  await log(trafford, { saw: ["rugby"] });
  await as(ALEX);
  await db.query("select admin_merge($1, $2)", [trafford, dome]);
  assert.deepEqual(await names("rugby"), [twickenham]);
  await as(SANNE);
  assert.deepEqual(await names("rugby"), [twickenham, dome].sort());
});

test("a file brought into the rugby list puts a guest on theirs, and Undo takes it off", options, async () => {
  await db.query("select make_hosts($1, array[$2]::bigint[])", [lists.rugby, trafford]);
  const items = JSON.stringify([twickenham, trafford].map((id) => ({ id, logs: [{ on: "2024-03-02", precision: "day" }] })));
  const key = "00000000-0000-0000-0000-0000000000aa";
  await as(SANNE);
  await db.query("select my_import($1, $2, $3)", [key, lists.rugby, items]);
  await db.query("reset role");
  const theirs = "select count(*)::int from list_waiting where list_id = $1 and entity_id = $2 and user_id = $3 and how = 'host'";
  assert.equal(await one(theirs, [lists.rugby, trafford, SANNE]), 1);
  // A home needs no answer: it counts for all it is home of.
  assert.equal(await one("select fields ? 'saw' from logs where user_id = $1 and entity_id = $2", [SANNE, twickenham]), false);
  await as(SANNE);
  await db.query("select my_undo_import($1)", [key]);
  await db.query("reset role");
  assert.equal(await one("select count(*)::int from logs where user_id = $1", [SANNE]), 0);
  assert.equal(await one(theirs, [lists.rugby, trafford, SANNE]), 0);
  assert.equal(await one("select excluded and hosts from list_members where list_id = $1 and entity_id = $2", [lists.rugby, trafford]), true);
});
