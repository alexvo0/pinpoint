import assert from "node:assert/strict";
import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import { after, before, test } from "node:test";
import { Client } from "pg";
import { popularOrder } from "../../src/lib/popular.ts";

// The well-known lists under Popular in Explore, and what stands above and below them.
// Needs a server with PostGIS where a throwaway database may be created. Never point it at Supabase.
const serverUrl = process.env.TEST_DATABASE_URL;
const options = { skip: serverUrl ? false : "TEST_DATABASE_URL is not set" };
const DB_NAME = "popular_test";
const root = path.join(import.meta.dirname, "../..");
const ANNA = "00000000-0000-0000-0000-00000000000a", BEN = "00000000-0000-0000-0000-00000000000b";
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
    create or replace function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('test.uid', true), '')::uuid $$;
    grant usage on schema auth, public, extensions to anon, authenticated;
    grant select on all tables in schema public to authenticated;
    truncate public.entity_types, public.catalogues, public.entities, public.lists, public.double_pairs restart identity cascade;
    insert into auth.users (id, email) values ('${ANNA}', 'anna@example.com'), ('${BEN}', 'ben@example.com');
    insert into public.profiles (id, username, display_name) values ('${ANNA}', 'anna', 'Anna'), ('${BEN}', 'ben', 'Ben') on conflict (id) do update set username = excluded.username, display_name = excluded.display_name;
    update public.profiles set role = 'admin' where username = 'ben';
    insert into public.entity_types (key, name, primitive, repeatable) values ('film', 'Film', 'work', false);
    insert into public.catalogues (key, name, entity_type_id, size_class) values ('films', 'Films', 1, 'large');
    insert into public.lists (catalogue_id, name, slug, kind, is_official, visibility, owner_id) values
      (1, 'One', 'one', 'manual', true, 'public', null), (1, 'Two', 'two', 'manual', true, 'public', null), (1, 'Three', 'three', 'manual', true, 'public', null),
      (1, 'Offline', 'offline', 'manual', true, 'private', null), (null, 'Of Anna', 'anna', 'manual', false, 'public', '${ANNA}');`);
});

after(async () => {
  if (!serverUrl) return;
  await db.end();
  await withServer(`drop database if exists ${DB_NAME}`);
});

async function as<T>(uid: string, sql: string, values: unknown[] = []): Promise<T> {
  await db.query("begin");
  try {
    await db.query("select set_config('test.uid', $1, true)", [uid]);
    await db.query("set local role authenticated");
    const { r } = (await db.query(sql, values)).rows[0];
    await db.query("commit");
    return r as T;
  } catch (e) {
    await db.query("rollback");
    throw e;
  }
}
const save = (ids: (number | null)[], who = BEN) => as<string | null>(who, "select public.admin_save_popular($1)::text as r", [ids]);
const undo = (edit: string) => as(BEN, "select public.admin_undo($1) as r", [edit]);
const order = async () => (await db.query("select id::int from public.lists where featured is not null order by featured")).rows.map((r) => r.id);

test("the back-end sets the order, and undo puts the old one back", options, async () => {
  const first = await save([3, 1]);
  assert.deepEqual(await order(), [3, 1]);
  assert.equal(await save([3, 1]), null);
  const second = await save([1, 2, 3]);
  await assert.rejects(undo(first!), /newer/);
  await undo(second!);
  assert.deepEqual(await order(), [3, 1]);
  const lists = (await db.query("select public.explore_lists() -> 'lists' as l")).rows[0].l as { id: number; featured?: number }[];
  assert.deepEqual(lists.filter((l) => l.featured).map((l) => [l.id, l.featured]).sort(), [[1, 2], [3, 1]]);
  const rows = await as<{ name: string; on: boolean }[]>(BEN, "select public.admin_popular() as r");
  assert.deepEqual(rows.map((r) => [r.name, r.on]), [["Three", true], ["One", true], ["Two", false]]);
});

test("only lists of ours that are live, once each, and only an admin", options, async () => {
  for (const ids of [[1, 1], [4], [5], [99], [null]]) await assert.rejects(save(ids), /lists of ours/);
  await assert.rejects(save([1], ANNA));
  await assert.rejects(as(ANNA, "select public.admin_popular() as r"));
  await assert.rejects(as(BEN, "select public.write_popular('{1}') as r"), /permission denied/);
  // One that went offline afterwards doesn't get in the way of a new order.
  await db.query("update public.lists set visibility = 'private' where id = 3");
  await save([1, 3]);
  assert.deepEqual(await order(), [1, 3]);
});

test("the lists of the first minutes: an order per theme, live at once, with undo", options, async () => {
  const saveStart = (theme: number, ids: (number | null)[], who = BEN) => as<string | null>(who, "select public.admin_save_start_lists($1, $2)::text as r", [theme, ids]);
  const start = async (theme: number) => (await db.query("select start_lists::int[] as s from public.themes where id = $1", [theme])).rows[0].s as number[];
  const [{ id: films }, { id: books }] = (await db.query("select id from public.themes where key in ('films', 'books') order by key desc")).rows as { id: number }[];
  await db.query("insert into public.entity_type_themes (entity_type_id, theme_id) values (1, $1) on conflict do nothing", [films]);
  await db.query("update public.lists set visibility = 'public' where id = 3");
  const first = await saveStart(films, [3, 1]), other = await saveStart(books, [2]);
  assert.equal(await saveStart(films, [3, 1]), null);
  const themes = await as<{ id: number; lists: { name: string; placed: boolean; category: string }[] }[]>(BEN, "select public.admin_start_lists() as r");
  assert.deepEqual(themes.find((t) => t.id === films)!.lists.map((l) => [l.name, l.placed, l.category]), [["Three", true, "film"], ["One", true, "film"], ["Two", false, "film"]]);
  const cached = (await db.query("select public.explore_lists() -> 'themes' as t")).rows[0].t as { id: number; start: number[] }[];
  assert.deepEqual(cached.find((t) => t.id === films)!.start, [3, 1]);
  const second = await saveStart(films, [2, 3, 1]);
  await assert.rejects(undo(first!), /newer/);
  // Another theme doesn't stand in the way.
  await undo(other!);
  await undo(second!);
  assert.deepEqual([await start(films), await start(books)], [[3, 1], []]);
  for (const ids of [[1, 1], [5], [99], [null]]) await assert.rejects(saveStart(films, ids), /lists of ours/);
  await assert.rejects(saveStart(0, [1]), /theme/);
  await assert.rejects(saveStart(films, [1], ANNA));
  await assert.rejects(as(ANNA, "select public.admin_start_lists() as r"));
});

test("ten followers go first, then the chosen ones, then one per theme in turn", () => {
  const row = (name: string, followers: number, featured: number | null, theme: number) => ({ name, followers, featured, theme });
  const rows = [row("many", 30, null, 1), row("ten", 10, 2, 1), row("nine", 9, null, 1), row("travel 2", 1, null, 1), row("second", 0, 2, 2), row("first", 0, 1, 1), row("food 1", 0, null, 2), row("food 2", 0, null, 2)];
  assert.deepEqual(popularOrder(rows).map((r) => r.name), ["many", "ten", "first", "second", "nine", "food 1", "travel 2", "food 2"]);
});
