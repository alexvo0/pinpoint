import assert from "node:assert/strict";
import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import { after, before, test } from "node:test";
import { Client } from "pg";

// Needs a server with PostGIS where a throwaway database may be created. Never point it at Supabase.
const serverUrl = process.env.TEST_DATABASE_URL;
const options = { skip: serverUrl ? false : "TEST_DATABASE_URL is not set" };
const DB_NAME = "known_titles_test";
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
  await db.query(`insert into public.entity_types (key, name, primitive, status_labels) values ('film', 'Film', 'work', '{"logged":"Seen","wishlisted":"Want to see"}'), ('book', 'Book', 'work', '{"logged":"Read","wishlisted":"Want to read"}') on conflict do nothing;
    insert into public.known_titles (qid, kind, name, maker, year, pages) values
    (1, 1, 'The Test', 'Ann Lee', 1999, 3), (2, 1, 'Testament', null, null, 9), (3, 2, 'A Test of Time', 'Bo Dee', 2001, 5), (4, 4, 'Test Drive', 'Studio', 1987, 40), (5, 1, 'Testing Oscar', 'Cy', 2008, 50);
    insert into public.entities (entity_type_id, canonical_name, slug, source, natural_key, attributes) select id, 'Testing Oscar', 'testing-oscar', 'curated', 'film/testing-oscar-2008', '{"wikidata": "Q5"}' from public.entity_types where key = 'film'`);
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
type Hit = { qid: number; name: string; type: string; about: string | null };
const search = (q: string, kind: string | null = null) => as<Hit[]>(SANNE, "select public.search_known_titles($1, $2) as r", [q, kind]);
const take = (qid: number, user: string | null = SANNE) => as<string>(user, "select public.my_take_title($1) as r", [qid]);

test("a title is found without its article, the same name first; a prize winner we have and a kind that is no category are not", options, async () => {
  assert.deepEqual((await search("test")).map((t) => t.name), ["The Test", "Testament", "A Test of Time"]);
  assert.deepEqual((await search("a test of", "book")).map((t) => [t.name, t.type, t.about]), [["A Test of Time", "book", "Bo Dee, 2001"]]);
  assert.deepEqual((await search("test", "book")).map((t) => t.qid), [3]);
  assert.deepEqual(await search("te"), []);
});

test("picking one makes one thing with what we know of it, and it is no name any more", options, async () => {
  const id = await take(1);
  assert.equal(await take(1), id);
  const made = (await db.query("select canonical_name, status, natural_key, attributes from public.entities where id = $1", [id])).rows[0];
  assert.deepEqual(made, { canonical_name: "The Test", status: "active", natural_key: "Q1", attributes: { wikidata: "Q1", year: 1999, director: "Ann Lee" } });
  assert.deepEqual((await search("test")).map((t) => t.qid), [2, 3]);
  assert.equal(await take(5), (await db.query("select id from public.entities where natural_key = 'film/testing-oscar-2008'")).rows[0].id);
});

test("only signed-in people pick, and only what is in the table", options, async () => {
  await assert.rejects(take(2, null), /permission denied/);
  await assert.rejects(take(999), /not there any more/);
  await assert.rejects(take(4), /not there any more/);
  await assert.rejects(as(SANNE, "select count(*) as r from public.known_titles", []), /permission denied/);
});

test("it goes on the catalogue of films once there is one", options, async () => {
  await db.query(`insert into public.catalogues (key, name, entity_type_id, size_class) select 'films', 'Films', id, 'large' from public.entity_types where key = 'film';
    insert into public.lists (catalogue_id, name, slug, kind, is_official, visibility, yours_first)
    select id, 'Films', 'films-test', 'manual', true, 'public', true from public.catalogues where key = 'films'`);
  const id = await take(2);
  assert.equal((await db.query("select count(*)::int as n from public.list_members m join public.lists l on l.id = m.list_id where l.slug = 'films-test' and m.entity_id = $1", [id])).rows[0].n, 1);
});

test("everybody reads how many names there are per kind, and only the imports count them", options, async () => {
  await db.query("select public.count_names()");
  assert.equal(await as(null, "select jsonb_object_agg(kind, names) ->> 'film' as r from public.name_counts", []), "3");
  await assert.rejects(as(SANNE, "select public.count_names() as r", []), /permission denied/);
  await assert.rejects(as(SANNE, "update public.name_counts set names = 0 returning 1 as r", []), /permission denied/);
});
