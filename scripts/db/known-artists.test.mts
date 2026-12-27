import assert from "node:assert/strict";
import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import { after, before, test } from "node:test";
import { Client } from "pg";

// Needs a server with PostGIS where a throwaway database may be created. Never point it at Supabase.
const serverUrl = process.env.TEST_DATABASE_URL;
const options = { skip: serverUrl ? false : "TEST_DATABASE_URL is not set" };
const DB_NAME = "known_artists_test";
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
  await db.query("grant usage on schema public, auth, extensions to anon, authenticated; alter default privileges in schema public grant all on tables to anon, authenticated; alter default privileges in schema public grant execute on functions to anon, authenticated;");
  const migrations = path.join(root, "supabase/migrations");
  for (const file of (await readdir(migrations)).sort()) {
    await db.query((await readFile(path.join(migrations, file), "utf8")).replace(/^create extension .*\bhttp\b.*$/m, ""));
  }
  await db.query(`insert into public.known_artists (qid, name, plain, about, pages) values
    (1, 'The Testers', public.plain_artist('The Testers'), 'Dutch band', 3), (2, 'Testa Rossa', public.plain_artist('Testa Rossa'), null, 9)`);
});
after(async () => {
  if (!serverUrl) return;
  await db.end();
  await withServer(`drop database ${DB_NAME}`);
});

async function as<T>(user: string | null, sql: string, args: unknown[]): Promise<T> {
  await db.query("begin");
  try {
    await db.query("select set_config('request.jwt.claim.sub', $1, true)", [user ?? ""]);
    await db.query(`set local role ${user ? "authenticated" : "anon"}`);
    const r = await db.query(sql, args);
    await db.query("commit");
    return r.rows[0].r as T;
  } catch (error) {
    await db.query("rollback");
    throw error;
  }
}
const search = (q: string) => as<{ qid: number; name: string }[]>(SANNE, "select public.search_known_artists($1) as r", [q]);
const take = (qid: number, user: string | null = SANNE) => as<string>(user, "select public.my_take_artist($1) as r", [qid]);

test("an artist we know by name is found, becomes one thing, and is then no name any more", options, async () => {
  assert.deepEqual((await search("test")).map((a) => a.name), ["Testa Rossa", "The Testers"]);
  assert.deepEqual((await search("the testers")).map((a) => a.qid), [1]);
  assert.deepEqual(await search("te"), []);
  const id = await take(1);
  assert.equal(await take(1), id);
  const made = (await db.query("select canonical_name, status, natural_key from public.entities where id = $1", [id])).rows[0];
  assert.deepEqual(made, { canonical_name: "The Testers", status: "active", natural_key: "Q1" });
  assert.deepEqual((await search("test")).map((a) => a.qid), [2]);
});

test("only signed-in people pick, and only what is in the table", options, async () => {
  await assert.rejects(take(2, null), /permission denied/);
  await assert.rejects(take(999), /not there any more/);
  await assert.rejects(as(SANNE, "select count(*) as r from public.known_artists", []), /permission denied/);
});

test("it goes on the catalogue of artists once there is one", options, async () => {
  await db.query(`insert into public.catalogues (key, name, entity_type_id, size_class) select 'artists', 'Artists', id, 'large' from public.entity_types where key = 'artist';
    insert into public.lists (catalogue_id, name, slug, kind, is_official, visibility, yours_first)
    select id, 'Concerts', 'concerts-test', 'manual', true, 'public', true from public.catalogues where key = 'artists'`);
  const id = await take(2);
  assert.equal((await db.query("select count(*)::int as n from public.list_members m join public.lists l on l.id = m.list_id where l.slug = 'concerts-test' and m.entity_id = $1", [id])).rows[0].n, 1);
});
