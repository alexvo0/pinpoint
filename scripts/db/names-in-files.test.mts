import assert from "node:assert/strict";
import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import { after, before, test } from "node:test";
import { Client } from "pg";
import { markOf, type Name } from "../names/build.mts";
import { saveNames } from "../names/save.mts";
import type { Bucket } from "../places/bucket.mts";

// Needs a server with PostGIS where a throwaway database may be created. Never point it at Supabase.
const serverUrl = process.env.TEST_DATABASE_URL;
const options = { skip: serverUrl ? false : "TEST_DATABASE_URL is not set" };
const DB_NAME = "names_in_files_test";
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
const row = async (n: Name) => [n.qid, n.kind, n.name, n.by, n.year, markOf((await db.query("select secret from public.name_secret")).rows[0].secret, n)];
const TAKE = "select public.my_take_name($1::int, $2::smallint, $3, $4, $5::smallint, $6) as r";
const film: Name = { qid: 11, kind: 1, name: "Amélie \u2013 \u201cle film\u201d", by: "Jean-Pierre Jeunet", year: 2001, pages: 60 }, artist: Name = { qid: 12, kind: 5, name: "Nobody", by: "Dutch band", year: null, pages: 2 };

test("a name out of our file becomes a thing, once", options, async () => {
  const id = await as<string>(SANNE, TAKE, await row(film));
  assert.equal(await as(SANNE, TAKE, await row(film)), id);
  const { rows } = await db.query("select canonical_name, status, natural_key, attributes from public.entities where id = $1", [id]);
  assert.deepEqual(rows[0], { canonical_name: film.name, status: "active", natural_key: "Q11", attributes: { wikidata: "Q11", year: 2001, director: "Jean-Pierre Jeunet" } });
  const band = await as<string>(SANNE, TAKE, await row(artist));
  assert.deepEqual((await db.query("select attributes from public.entities where id = $1", [band])).rows[0].attributes, { wikidata: "Q12" });
});

test("a name that somebody made up or changed is refused, and so is a kind that is no category", options, async () => {
  const good = await row({ ...film, qid: 13 });
  await assert.rejects(as(SANNE, TAKE, good.with(2, "My own film")), /not there any more/);
  await assert.rejects(as(SANNE, TAKE, good.with(0, 14)), /not there any more/);
  await assert.rejects(as(SANNE, TAKE, good.with(5, null)), /not there any more/);
  await assert.rejects(as(SANNE, TAKE, await row({ ...film, qid: 13, kind: 4 })), /not there any more/);
  await assert.rejects(as(null, TAKE, good), /permission denied/);
  await assert.rejects(as(SANNE, "select secret as r from public.name_secret", []), /permission denied/);
  await assert.rejects(as(SANNE, "select public.name_mark(13, 1::smallint, 'x', null, null) as r", []), /permission denied/);
});

test("it goes on the catalogue of its kind once there is one", options, async () => {
  await db.query(`insert into public.catalogues (key, name, entity_type_id, size_class) select 'films', 'Films', id, 'large' from public.entity_types where key = 'film';
    insert into public.lists (catalogue_id, name, slug, kind, is_official, visibility, yours_first)
    select id, 'Films', 'films-test', 'manual', true, 'public', true from public.catalogues where key = 'films'`);
  const id = await as<string>(SANNE, TAKE, await row({ ...film, qid: 15 }));
  assert.equal((await db.query("select count(*)::int as n from public.list_members m join public.lists l on l.id = m.list_id where l.slug = 'films-test' and m.entity_id = $1", [id])).rows[0].n, 1);
});

test("an import puts the files away and writes how many there are, which everybody reads and nobody else changes", options, async () => {
  const files = new Map<string, Buffer>();
  const to: Bucket = {
    ready: async () => {}, get: async (p) => files.get(p) ?? null, put: async (p, body) => { files.set(p, body); },
    list: async (folder) => [...new Set([...files.keys()].filter((p) => p.startsWith(`${folder}/`)).map((p) => p.slice(folder.length + 1).split("/")[0]))],
    remove: async (paths) => { for (const p of paths) files.delete(p); },
  };
  await saveNames(db, "titles", [film, { ...film, qid: 16, name: "Zelig" }], to);
  assert.ok(files.has("titles/index.json") && files.size > 1);
  assert.equal(await as(null, "select jsonb_object_agg(kind, names) ->> 'film' as r from public.name_counts", []), "2");
  await assert.rejects(as(SANNE, "update public.name_counts set names = 0 returning 1 as r", []), /permission denied/);
});

test("a search hears which names are a thing of ours already, a prize winner too", options, async () => {
  const said = await as<{ ours: number[]; kinds: string[] }>(SANNE, "select public.names_ours($1) as r", [[2, 5, 11]]);
  assert.deepEqual(said.ours.sort((a, b) => a - b), [5, 11]);
  assert.ok(said.kinds.includes("film") && !said.kinds.includes("video_game"));
  assert.deepEqual((await as<{ ours: number[] }>(SANNE, "select public.names_ours($1) as r", [[]])).ours, []);
});
