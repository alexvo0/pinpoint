import assert from "node:assert/strict";
import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import { after, before, test } from "node:test";
import { Client } from "pg";
import { bringBack, readCopy } from "./bring-back.mts";
import { writeCopy } from "./copy.mts";
import { bringPhotosBack, copiedLately, findCopy, nightly, openCopy } from "./nightly.mts";
import type { Store } from "./store.mts";
import { COPIED, LEFT_OUT } from "./tables.mts";

// Copying what people added and putting it back after something went wrong, with made-up people.
// Needs a server with PostGIS where a throwaway database may be created. Never point it at Supabase.
const serverUrl = process.env.TEST_DATABASE_URL;
const options = { skip: serverUrl ? false : "TEST_DATABASE_URL is not set" };
const DB_NAME = "backup_test";
const root = path.join(import.meta.dirname, "../..");
const ANNA = "00000000-0000-0000-0000-00000000000a", BEN = "00000000-0000-0000-0000-00000000000b";
let db: Client;
const lines: string[] = [];

async function withServer(sql: string): Promise<void> {
  const server = new Client({ connectionString: serverUrl });
  await server.connect();
  await server.query(sql);
  await server.end();
}

async function* from(copy: string[]) { yield* copy; }
const theCopy = () => readCopy(from(lines));
const n = async (sql: string) => Number((await db.query(`select count(*) n from ${sql}`)).rows[0].n);

/** Everything that is copied plus what is worked out from it, to compare before and after. */
async function everything(): Promise<Record<string, string[]>> {
  const all: Record<string, string[]> = {};
  for (const name of [...COPIED.map((t) => t.name), "public.log_links", "public.list_sizes", "public.list_types", "public.list_member_places", "public.list_place_counts", "public.containment_closure"])
    all[name] = (await db.query(`select t::text as r from ${name} t order by 1`)).rows.map((r) => r.r);
  return all;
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
  await db.query(`create table auth.identities (id uuid primary key, user_id uuid not null references auth.users on delete cascade, provider text);
    alter table auth.users add encrypted_password varchar, add recovery_token varchar;`);
  const migrations = path.join(root, "supabase/migrations");
  for (const file of (await readdir(migrations)).sort()) {
    await db.query((await readFile(path.join(migrations, file), "utf8")).replace(/^create extension .*\bhttp\b.*$/m, ""));
  }
  await db.query(`
    truncate public.entity_types, public.catalogues, public.entities, public.lists restart identity cascade;
    insert into auth.users (id, email, encrypted_password, recovery_token) values ('${ANNA}', 'anna@example.com', 'secret-one', 'secret-two'), ('${BEN}', 'ben@example.com', '', '');
    insert into auth.identities values ('${ANNA}', '${ANNA}', 'google');
    insert into public.profiles (id, username, display_name) values ('${ANNA}', 'anna', 'Anna'), ('${BEN}', 'ben', 'Ben') on conflict (id) do update set username = excluded.username;
    insert into public.entity_types (key, name, primitive) values ('country', 'Country', 'place'), ('stadium', 'Stadium', 'place'), ('artist', 'Artist', 'person');
    insert into public.catalogues (key, name, entity_type_id, size_class) values ('c', 'c', 2, 'finite');
    insert into public.lists (catalogue_id, name, slug, kind, is_official, visibility, owner_id) values
      (1, 'Stadiums', 'stadiums', 'manual', true, 'public', null), (1, 'Anna''s own', 'annas-own', 'manual', false, 'private', '${ANNA}');
    insert into public.entities (entity_type_id, canonical_name, slug, source, natural_key, created_by) values
      (1, 'Italy', 'italy', 'iso3166', 'IT', null), (2, 'San Siro', 'san-siro', 'x', '1', null), (2, 'San Paolo', 'san-paolo', 'x', '2', null),
      (3, 'A band', 'a-band', 'x', '3', null), (2, 'Pitch "behind"\tthe school\nin Milan', 'pitch', 'person', 'p1', '${ANNA}');
    insert into public.containment_edges (parent_id, child_id, kind) values (1, 2, 'geographic'), (1, 3, 'geographic'), (1, 5, 'geographic');
    insert into public.list_members (list_id, entity_id, note) values (1, 2, null), (1, 3, null), (2, 2, 'The best'), (2, 5, null);
    select public.rebuild_containment_closure();
    select public.refresh_list_member_places();
    insert into public.logs (id, user_id, entity_id, status, note, rating, visibility, occurred_on, fields) values
      (9007199254740993, '${ANNA}', 2, 'logged', E'Rain, "cold"\nand é 🎉', 9, 'private', '2024-05-01', '{}'),
      (2, '${ANNA}', 4, 'logged', null, null, 'public', null, '{"venue": {"id": "3", "name": "San Paolo"}}'),
      (3, '${BEN}', 3, 'logged', 'Ben was here', null, 'public', null, '{}'), (4, '${BEN}', 5, 'wishlisted', null, null, 'public', null, '{}');
    insert into public.log_companions (log_id, companion_name) values (9007199254740993, 'Mum');
    insert into public.log_photos (log_id, storage_path, width, height) values (9007199254740993, '${ANNA}/1.jpg', 10, 10);
    insert into public.list_follows (user_id, list_id) values ('${ANNA}', 1), ('${BEN}', 1);
    insert into public.list_part_choices (user_id, list_id, part_id, shown) values ('${ANNA}', 1, 1, true);
    insert into public.list_tick_exceptions (user_id, list_id, entity_id) values ('${ANNA}', 1, 3);`);
  await writeCopy(db, (line) => { lines.push(line); });
});

after(async () => {
  if (!serverUrl) return;
  await db.end();
  await withServer(`drop database if exists ${DB_NAME}`);
});

test("every table is in a copy or left out for a reason", options, async () => {
  const { rows } = await db.query("select relname from pg_class where relkind = 'r' and relnamespace = 'public'::regnamespace order by 1");
  const known = [...COPIED.map((t) => t.name).filter((t) => t.startsWith("public.")).map((t) => t.slice(7)), ...Object.values(LEFT_OUT).flat()].sort();
  assert.deepEqual(known, rows.map((r) => r.relname), "Put a new table in COPIED or LEFT_OUT in scripts/backup/tables.mts");
});

test("a copy holds no catalogue and nothing to sign in with", options, () => {
  const text = lines.join("\n");
  assert.ok(!text.includes("secret-"));
  assert.ok(text.includes("9007199254740993"));
  assert.equal(lines.filter((l) => l.startsWith("public.entities\t")).length, 1);
});

test("a copy that was cut off is refused", options, async () => {
  await assert.rejects(readCopy(from(lines.slice(0, -1))), /not complete/);
  await assert.rejects(readCopy(from([...lines.slice(0, 5), lines.at(-1)!])), /not complete/);
});

test("a photo of a thing from the back-end is copied and comes back, and those from the repository are not", options, async () => {
  const store = memoryStore(), path = "2/00000000-0000-4000-8000-000000000001", photo = `entity-images/${path}/1280.jpg`;
  await db.query("insert into public.entity_images (entity_id, kind, storage_path, sizes, format, source, by_hand) values (2, 'photo', $1, '{1280}', 'jpg', 'pinpoint', true)", [path]);
  await store.upload(photo, Buffer.from("the stadium"));
  await store.upload("entity-images/3/1280.webp", Buffer.from("from the repository"));
  assert.equal((await nightly(db, store, new Date("2025-06-01T02:23:00Z"))).photosCopied, 1);
  await store.remove([photo]);
  await db.query("delete from public.entity_images");
  await bringBack(db, await openCopy(store, await findCopy(db)), { apply: true });
  // The one of Anna's log has no file here.
  assert.deepEqual(await bringPhotosBack(db, store, true), { back: 1, lost: 1 });
  assert.equal(store.files.get(photo)?.toString(), "the stadium");
  await db.query("delete from public.entity_images; delete from storage.objects");
});

test("trying it changes nothing", options, async () => {
  await db.query("delete from public.logs where user_id = $1", [BEN]);
  const before = await everything();
  const tried = await bringBack(db, await theCopy());
  assert.equal(tried.find((r) => r.table === "public.logs")!.gone, 2);
  assert.deepEqual(await everything(), before);
  await bringBack(db, await theCopy(), { apply: true });
  assert.equal(await n("public.logs"), 4);
});

test("logs, follows and lists that are gone all come back as they were", options, async () => {
  const before = await everything();
  await db.query("delete from public.logs; delete from public.list_follows; delete from public.list_tick_exceptions; delete from public.lists where owner_id is not null; delete from public.entities where created_by is not null");
  await bringBack(db, await theCopy(), { apply: true });
  assert.deepEqual(await everything(), before);
});

test("what is newer than the copy stays, and a changed row only goes back when asked", options, async () => {
  await db.query("insert into public.logs (user_id, entity_id, status, note) values ($1, 2, 'logged', 'Newer')", [BEN]);
  await db.query("update public.logs set note = null where id = 3");
  const [logs] = (await bringBack(db, await theCopy(), { apply: true })).filter((r) => r.table === "public.logs");
  assert.deepEqual([logs.gone, logs.differs], [0, 1]);
  assert.equal(await n("public.logs where note = 'Ben was here'"), 0);
  await bringBack(db, await theCopy(), { apply: true, changed: true });
  assert.equal(await n("public.logs where note in ('Ben was here', 'Newer')"), 2);
  await db.query("delete from public.logs where note = 'Newer'");
});

test("a newer want to go for the same thing is not in the way", options, async () => {
  await db.query("delete from public.logs where id = 4");
  await db.query("insert into public.logs (user_id, entity_id, status) values ($1, 5, 'wishlisted')", [BEN]);
  const [logs] = (await bringBack(db, await theCopy(), { apply: true })).filter((r) => r.table === "public.logs");
  assert.deepEqual([logs.gone, logs.leftOut], [0, 1]);
  await db.query("delete from public.logs where user_id = $1 and status = 'wishlisted'", [BEN]);
  await bringBack(db, await theCopy(), { apply: true });
});

test("only one person", options, async () => {
  await db.query("delete from public.logs");
  await bringBack(db, await theCopy(), { apply: true, username: "Anna" });
  assert.equal(await n("public.logs"), 2);
  assert.equal(await n(`public.logs where user_id = '${BEN}'`), 0);
  await bringBack(db, await theCopy(), { apply: true });
});

test("a deleted account stays deleted unless asked", options, async () => {
  const before = await everything();
  await db.query("delete from auth.users where id = $1", [BEN]);
  const left = (await bringBack(db, await theCopy(), { apply: true })).find((r) => r.table === "public.logs")!;
  assert.equal(left.leftOut, 2);
  assert.equal(await n("public.profiles"), 1);
  await bringBack(db, await theCopy(), { apply: true, accounts: true });
  assert.deepEqual(await everything(), before);
});

test("a log of a thing that is gone from the catalogue stays out, the rest comes back", options, async () => {
  await db.query("delete from public.logs; delete from public.entities where id = 4; delete from public.list_part_choices");
  const logs = (await bringBack(db, await theCopy(), { apply: true })).find((r) => r.table === "public.logs")!;
  assert.deepEqual([logs.gone, logs.leftOut], [3, 1]);
  assert.equal(await n("public.list_part_choices"), 1);
});

test("a followed part that is no place or type any more stays out", options, async () => {
  await db.query("delete from public.list_part_choices");
  const copy = await theCopy();
  copy.rows.set("public.list_part_choices", copy.rows.get("public.list_part_choices")!.map((r) => r.replace('"part_id":1,', '"part_id":999,')));
  const parts = (await bringBack(db, copy, { apply: true })).find((r) => r.table === "public.list_part_choices")!;
  assert.deepEqual([parts.gone, parts.leftOut], [0, 1]);
  await bringBack(db, await theCopy(), { apply: true });
});

/** Files in memory, with their names in the database as Supabase keeps them. */
function memoryStore(): Store & { files: Map<string, Buffer> } {
  const files = new Map<string, Buffer>();
  const split = (name: string) => [name.slice(0, name.indexOf("/")), name.slice(name.indexOf("/") + 1)];
  const put = async (name: string, body: Buffer) => {
    assert.ok(!files.has(name), "never writes over a file");
    files.set(name, body);
    await db.query("insert into storage.objects (bucket_id, name, metadata) values ($1, $2, jsonb_build_object('size', $3::int))", [...split(name), body.length]);
  };
  const get = (name: string) => files.get(name) ?? assert.fail("no such file");
  const drop = async (name: string) => {
    get(name);
    files.delete(name);
    await db.query("delete from storage.objects where bucket_id = $1 and name = $2", split(name));
  };
  return {
    files, upload: put, download: async (name) => get(name), copy: (from, to) => put(to, get(from)),
    move: async (from, to) => { await put(to, get(from)); await drop(from); },
    remove: async (names) => { for (const name of names) await drop(name); },
  };
}

test("a month of nights: rows and photos are copied, come back, and go after thirty days", options, async () => {
  const store = memoryStore();
  const night = (day: number) => nightly(db, store, new Date(Date.UTC(2026, 0, day, 2, 23)));
  const photo = `log-photos/${ANNA}/1.jpg`;
  await store.upload(photo, Buffer.from("a photo"));
  assert.deepEqual(await night(1).then((n) => [n.photosCopied, n.photosGone, n.removed]), [1, 0, 0]);
  assert.equal(await copiedLately(db, new Date("2026-01-01T09:11:00Z")), true);
  assert.equal(await copiedLately(db, new Date("2026-01-02T02:23:00Z")), false);
  assert.equal((await night(2)).photosCopied, 0);

  // Everything of Anna's log is deleted, file included. The night after, the copy of the photo is kept apart.
  await store.remove([photo]);
  await db.query("delete from public.logs where user_id = $1", [ANNA]);
  assert.equal((await night(3)).photosGone, 1);
  assert.deepEqual(await bringPhotosBack(db, store, true), { back: 0, lost: 0 });

  const name = await findCopy(db, "2026-01-02");
  await bringBack(db, await openCopy(store, name), { apply: true });
  assert.deepEqual(await bringPhotosBack(db, store, false), { back: 1, lost: 0 });
  assert.ok(!store.files.has(photo));
  await bringPhotosBack(db, store, true);
  assert.equal(store.files.get(photo)?.toString(), "a photo");

  assert.equal((await night(32)).removed, 2, "the first two nights are thirty days old or more");
  assert.equal((await night(34)).removed, 2, "the third night, and the photo that was gone by then");
  assert.equal(await findCopy(db), "rows/2026-02-03T02-23-00.gz");
  await assert.rejects(findCopy(db, "2026-01-01"), /no copy of that day/);
});

test("the photos of a list that was merged stay a month, and one without its copy stays longer", options, async () => {
  const store = memoryStore(), night = (day: number) => nightly(db, store, new Date(Date.UTC(2026, 0, day, 2, 23)));
  const photo = (n: number, small = "") => `${ANNA}/7/${small}00000000-0000-4000-8000-00000000000${n}.webp`;
  for (const n of [1, 2]) for (const small of ["", "small-"]) await store.upload(`list-photos/${photo(n, small)}`, Buffer.from("a photo"));
  await db.query(`insert into public.list_merges (id, user_id, list_id, into_list, lists, name, slug, open, gone, saved, photos, merged_at)
    values (gen_random_uuid(), $1, 999, (select min(id) from public.lists), '{}', 'Shows', 'shows', false, true, $2, $3, '2026-01-01T12:00:00Z')`,
  [ANNA, JSON.stringify({ rows: { list_photos: [1, 2].map((n) => ({ storage_path: photo(n) })) } }), JSON.stringify([{ path: photo(1), to: `${ANNA}/8/x.webp` }, { path: photo(2) }])]);
  await night(30);
  assert.ok(store.files.has(`list-photos/${photo(1)}`));
  await night(33);
  assert.deepEqual([photo(1), photo(1, "small-"), photo(2), photo(2, "small-")].map((p) => store.files.has(`list-photos/${p}`)), [false, false, true, true]);
  assert.equal((await db.query("select count(*)::int as n from public.list_merges where saved is null")).rows[0].n, 1);
});

test("the photos of ticks taken off a whole list stay a month, and one that came back stays", options, async () => {
  const store = memoryStore(), night = (day: number) => nightly(db, store, new Date(Date.UTC(2026, 0, day, 2, 23)));
  await db.query("delete from storage.objects");
  const at = (n: number) => `${ANNA}/off-${n}.webp`, theirs = "00000000-0000-0000-0000-0000000000ff/x.webp";
  for (const f of [at(1), at(2), theirs]) await store.upload(`log-photos/${f}`, Buffer.from("a photo"));
  const { rows: [l] } = await db.query("insert into public.logs (user_id, entity_id, status) select $1, min(id), 'logged' from public.entities returning id", [ANNA]);
  await db.query("insert into public.log_photos (log_id, storage_path) values ($1, $2)", [l.id, at(2)]);
  await db.query("insert into public.removed_ticks (id, user_id, things, saved, removed_at) values (gen_random_uuid(), $1, 1, $2, '2026-01-01T12:00:00Z')",
    [ANNA, JSON.stringify({ photos: [at(1), at(2), theirs].map((f) => ({ storage_path: f })), way_photos: [] })]);
  // What somebody took off one list that changes with the years goes after the same month.
  await db.query("insert into public.list_had (user_id, list_id, entity_id, at) select $1, (select min(id) from public.lists), min(id), '2026-01-01T12:00:00Z' from public.entities", [ANNA]);
  await night(30);
  assert.ok(store.files.has(`log-photos/${at(1)}`));
  await night(33);
  assert.deepEqual([at(1), at(2), theirs].map((f) => store.files.has(`log-photos/${f}`)), [false, true, true]);
  assert.equal((await db.query("select count(*)::int as n from public.removed_ticks")).rows[0].n, 0);
  assert.equal((await db.query("select count(*)::int as n from public.list_had")).rows[0].n, 0);
});
