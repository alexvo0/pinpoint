import assert from "node:assert/strict";
import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import { after, before, beforeEach, test } from "node:test";
import { Client } from "pg";

// Needs a server with PostGIS where a throwaway database may be created. Never point it at Supabase.
const serverUrl = process.env.TEST_DATABASE_URL;
const options = { skip: serverUrl ? false : "TEST_DATABASE_URL is not set" };
const DB_NAME = "what_you_saw_test";
const SANNE = "00000000-0000-0000-0000-000000000002";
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
  // Supabase gives these roles everything by default, so the migrations have to take it back.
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

// One ground, "Garden", is on Basketball, Ice hockey and Concert venues; "Trafford" on Football and Rugby; "Paradiso" only on Concerts.
type Key = "basketball" | "ice" | "concerts" | "football" | "rugby";
const lists = {} as Record<Key, string>;
let garden: string, trafford: string, paradiso: string, artist: string;
const one = async (sql: string, values: unknown[] = []) => Object.values((await db.query(sql, values)).rows[0] ?? {})[0] as string;
const thing = (kind: string, name: string) => one(`insert into entities (entity_type_id, canonical_name, slug, source, natural_key, lat, lng)
  select id, $2, lower($2), 'test', lower($2), 1, 1 from entity_types where key = $1 returning id`, [kind, name]);

beforeEach(async () => {
  if (!serverUrl) return;
  await db.query("reset role");
  await db.query("truncate public.catalogues, public.entities, public.lists, auth.users restart identity cascade");
  const stadium = await one(`insert into entity_types (key, name, primitive, repeatable) values ('stadium', 'Venue', 'place', true) on conflict (key) do update set name = excluded.name returning id`);
  [garden, trafford, paradiso, artist] = [await thing("stadium", "Garden"), await thing("stadium", "Trafford"), await thing("stadium", "Paradiso"), await thing("artist", "Coldplay")];
  const on: [Key, string, string[]][] = [["basketball", "basketball", [garden]], ["ice", "ice_hockey", [garden]], ["concerts", "artist", [garden, paradiso]], ["football", "football", [trafford]], ["rugby", "rugby", [trafford]]];
  for (const [key, category, things] of on) {
    const catalogue = await one("insert into catalogues (key, name, entity_type_id, size_class) values ($1, $1, $2, 'finite') returning id", [key, stadium]);
    lists[key] = await one(`insert into lists (catalogue_id, name, slug, kind, is_official, visibility, category_id)
      select $1, $2, $2, 'manual', true, 'public', id from entity_types where key = $3 returning id`, [catalogue, key, category]);
    await db.query("insert into list_members (list_id, entity_id) select $1, unnest($2::bigint[])", [lists[key], things]);
  }
  await db.query("select rebuild_containment_closure()");
  await db.query("select refresh_list_member_places()");
  await db.query("insert into auth.users (id, email) values ($1, 'sanne@example.com')", [SANNE]);
  await asSanne();
});

async function asSanne() {
  await db.query("select set_config('request.jwt.claim.sub', $1, false)", [SANNE]);
  await db.query("set role authenticated");
}
const tick = (id: string, on: boolean, saw: string | null = null) => one("select my_tick($1, $2, $3)", [id, on, saw]);
const save = async (entity: string, more: object) => (await one("select my_save_log($1)", [{ entity, status: "logged", visibility: "friends", ...more }])) as unknown as { id: string };
/** The lists on which something counts now. */
async function counted(): Promise<Key[]> {
  const { rows } = await db.query<{ list_id: string; done: number }>("select list_id::text, done from my_lists_progress_in_parts($1)", [Object.values(lists)]);
  return (Object.keys(lists) as Key[]).filter((k) => rows.some((r) => r.list_id === String(lists[k]) && r.done > 0));
}

test("a visit counts for everything until somebody says what they saw", options, async () => {
  await tick(garden, true);
  assert.deepEqual(await counted(), ["basketball", "ice", "concerts"]);
  const log = await save(garden, { fields: { saw: ["artist"] } });
  assert.deepEqual(await counted(), ["concerts"]);
  await save(garden, { log: log.id, fields: {} });
  assert.deepEqual(await counted(), ["basketball", "ice", "concerts"]);
  await save(garden, { log: log.id, fields: { saw: ["else"] } });
  assert.deepEqual(await counted(), []);
});

test("several visits count together, and a visit that goes takes its answer along", options, async () => {
  await save(garden, { fields: { saw: ["artist"] }, note: "Coldplay" });
  const game = await save(garden, { another: true, fields: { saw: ["basketball"] } });
  assert.deepEqual(await counted(), ["basketball", "concerts"]);
  await db.query("delete from logs where id = $1", [game.id]);
  assert.deepEqual(await counted(), ["concerts"]);
});

test("ticking on a list says what was seen there, and unticking takes only that away", options, async () => {
  await save(garden, { fields: { saw: ["artist"] }, note: "Coldplay" });
  await save(garden, { another: true, fields: { saw: ["basketball"] } });
  assert.deepEqual(await counted(), ["basketball", "concerts"]);
  await tick(garden, false, "basketball");
  assert.deepEqual(await counted(), ["concerts"]);
  assert.equal(await tick(garden, false, "artist"), "has-details");
  assert.deepEqual(await counted(), ["concerts"]);
});

test("a concert ticks its venue as a concert, not for sports", options, async () => {
  await save(artist, { fields: { venue: { name: "Garden", id: garden } } });
  assert.deepEqual(await counted(), ["concerts"]);
});

test("the rule follows the lists: on or off a list, its category, a merge", options, async () => {
  await save(trafford, { fields: { saw: ["football"] } });
  assert.deepEqual(await counted(), ["football"]);
  await db.query("reset role");
  await db.query("delete from list_members where list_id = $1", [lists.rugby]);
  await db.query("insert into list_members (list_id, entity_id) values ($1, $2)", [lists.rugby, trafford]);
  await asSanne();
  assert.deepEqual(await counted(), ["football"]);
  await db.query("reset role");
  await db.query("update lists set category_id = null where id = $1", [lists.rugby]);
  await asSanne();
  assert.deepEqual(await counted(), ["football", "rugby"]);
});

test("something unticked by hand stays off, whatever was seen", options, async () => {
  await save(garden, { fields: { saw: ["basketball"] } });
  await db.query("reset role");
  await db.query("insert into list_tick_exceptions (user_id, list_id, entity_id) values ($1, $2, $3) on conflict do nothing", [SANNE, lists.basketball, garden]);
  await db.query("select settle_saw($1, $2)", [SANNE, [garden]]);
  await asSanne();
  assert.deepEqual(await counted(), []);
});

test("what happens at a venue follows from the lists it is on, and nobody settles for somebody else", options, async () => {
  assert.deepEqual((await db.query("select entity_id::text id, uses from venue_uses($1)", [[garden, paradiso, artist]])).rows.sort((a, b) => a.id - b.id),
    [{ id: String(garden), uses: ["artist", "basketball", "ice_hockey"] }, { id: String(paradiso), uses: ["artist"] }]);
  await assert.rejects(db.query("select settle_saw($1, $2)", [SANNE, [garden]]), /permission denied/);
});

test("an opera or a play with a venue ticks it for theatre, not for the sport or concerts there", options, async () => {
  await db.query("reset role");
  const theatre = await one("insert into catalogues (key, name, entity_type_id, size_class) select 'theatres', 'Theatres', id, 'finite' from entity_types where key = 'stadium' returning id");
  await db.query("insert into entity_types (key, name, primitive, repeatable) values ('musical', 'Musical', 'work', true), ('play', 'Play', 'work', true), ('opera', 'Opera', 'work', true) on conflict (key) do nothing");
  const list = await one("insert into lists (catalogue_id, name, slug, kind, is_official, visibility, category_id) select $1, 'theatres', 'theatres', 'manual', true, 'public', id from entity_types where key = 'musical' returning id", [theatre]);
  await db.query("insert into list_members (list_id, entity_id) values ($1, $2)", [list, garden]);
  const works = [await thing("opera", "Carmen"), await thing("play", "Hamlet")];
  await asSanne();
  const done = async () => Number(await one("select coalesce(max(done), 0) from my_lists_progress_in_parts($1)", [[list]]));
  for (const work of works) {
    const log = await save(work, { fields: { venue: { name: "Garden", id: garden } } });
    assert.deepEqual([await done(), await counted()], [1, []]);
    await db.query("delete from logs where id = $1", [log.id]);
    assert.equal(await done(), 0);
  }
});
