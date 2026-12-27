import assert from "node:assert/strict";
import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import { after, before, test } from "node:test";
import { Client } from "pg";

// Karting tracks the source has twice are merged, and no log gets lost on the way.
// Needs a server with PostGIS where a throwaway database may be created. Never point it at Supabase.
const serverUrl = process.env.TEST_DATABASE_URL;
const options = { skip: serverUrl ? false : "TEST_DATABASE_URL is not set" };
const DB_NAME = "karting_doubles_test";
const root = path.join(import.meta.dirname, "../..");
const FILE = "20261225090000_karting_double_entries.sql";
const USER = "00000000-0000-0000-0000-000000000001";
const OTHER = "00000000-0000-0000-0000-000000000002";
let db: Client;
let merge: string;
/** The keys of the first three sets of two in the migration. */
let sets: string[][];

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
  // It ran before 28 December 2026, when the database still kept progress per person.
  await db.query("create function public.recompute_touched(bigint[]) returns void language sql as ''");
  merge = await readFile(path.join(migrations, FILE), "utf8");
  sets = [...merge.matchAll(/\('\{([^,}]+,[^,}]+)\}'::text\[\]\)/g)].slice(0, 3).map((m) => m[1].split(","));
  await db.query(`insert into auth.users (id) values ('${USER}'), ('${OTHER}') on conflict do nothing`);
  for (const [first, second] of sets) {
    for (const key of [first, second]) {
      await db.query(
        `insert into public.entities (entity_type_id, canonical_name, slug, source, natural_key, attributes, lat, lng)
         select id, $1, $1, 'overture', $1, $2, 52, 5 from public.entity_types where key = 'karting_track'`,
        [key, key === second ? { setting: "Indoor" } : {}],
      );
      await db.query(
        `insert into public.list_members (list_id, entity_id)
         select l.id, e.id from public.lists l, public.entities e where l.slug = 'karting-tracks' and e.natural_key = $1`,
        [key],
      );
    }
  }
  // Set 2: the second entry was logged. Set 3: both were.
  for (const [user, key] of [[USER, sets[1][1]], [USER, sets[2][0]], [OTHER, sets[2][1]]]) {
    await db.query(
      "insert into public.logs (user_id, entity_id, status) select $1, id, 'logged' from public.entities where natural_key = $2",
      [user, key],
    );
  }
  await db.query(merge);
});

after(async () => {
  if (!serverUrl) return;
  await db.end();
  await withServer(`drop database ${DB_NAME}`);
});

const thing = async (key: string) => (await db.query(
  `select e.status, e.attributes,
          exists (select 1 from public.list_members m where m.entity_id = e.id) as listed,
          (select count(*)::int from public.logs l where l.entity_id = e.id) as logs
   from public.entities e where natural_key = $1`, [key])).rows[0];

test("one of two stays, with what the other knew", options, async () => {
  const [keep, gone] = sets[0];
  assert.deepEqual(await thing(keep), { status: "active", attributes: { setting: "Indoor" }, listed: true, logs: 0 });
  assert.deepEqual(await thing(gone), { status: "merged", attributes: { setting: "Indoor" }, listed: false, logs: 0 });
});

test("the one somebody logged stays, and the log with it", options, async () => {
  const [other, logged] = sets[1];
  assert.equal((await thing(logged)).logs, 1);
  assert.equal((await thing(logged)).status, "active");
  assert.equal((await thing(other)).status, "merged");
});

test("where both were logged, nothing changes", options, async () => {
  for (const key of sets[2]) {
    const t = await thing(key);
    assert.deepEqual([t.status, t.listed, t.logs], ["active", true, 1]);
  }
});

test("running it again does nothing", options, async () => {
  const count = async () => (await db.query("select count(*)::int as n from public.entity_merges")).rows[0].n;
  await db.query(merge);
  assert.equal(await count(), 2);
});
