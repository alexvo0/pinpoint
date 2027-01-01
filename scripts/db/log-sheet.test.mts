import assert from "node:assert/strict";
import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import { after, before, test } from "node:test";
import { Client } from "pg";

// The pop-up behind the plus on Home: what is close by or found by name, split by the lists somebody follows.
// Needs a server with PostGIS where a throwaway database may be created. Never point it at Supabase.
const serverUrl = process.env.TEST_DATABASE_URL;
const options = { skip: serverUrl ? false : "TEST_DATABASE_URL is not set" };
const DB_NAME = "log_sheet_test";
const root = path.join(import.meta.dirname, "../..");
const ANNA = "00000000-0000-0000-0000-00000000000a";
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
    truncate public.entity_types, public.catalogues, public.entities, public.lists restart identity cascade;
    insert into auth.users (id, email) values ('${ANNA}', 'anna@example.com');
    insert into public.profiles (id, username, display_name) values ('${ANNA}', 'anna', 'Anna') on conflict (id) do update set username = excluded.username, display_name = excluded.display_name;
    insert into public.entity_types (key, name, primitive) values ('country', 'Country', 'place'), ('museum', 'Museum', 'place'), ('stadium', 'Stadium', 'place'), ('mcdonalds', 'McDonald''s', 'place');
    insert into public.catalogues (key, name, entity_type_id, size_class) values ('m', 'm', 2, 'finite'), ('s', 's', 3, 'finite');
    insert into public.lists (catalogue_id, name, slug, kind, is_official, visibility) values
      (1, 'Museums', 'museums', 'manual', true, 'public'), (2, 'Stadiums', 'stadiums', 'manual', true, 'public'), (1, 'Museum gems', 'museum-gems', 'manual', true, 'public');
    insert into public.entities (entity_type_id, canonical_name, slug, source, natural_key, lat, lng, attributes) values
      (1, 'Netherlands', 'netherlands', 'iso3166', 'NL', null, null, '{}'), (1, 'France', 'france', 'iso3166', 'FR', null, null, '{}'),
      (2, 'City Museum', 'city-museum', 'x', '1', 52.370, 4.890, '{}'), (2, 'Ship Museum', 'ship-museum', 'x', '2', 52.371, 4.915, '{}'),
      (2, 'Old Museum', 'old-museum', 'x', '3', 52.372, 4.891, '{"closed": "2019"}'), (2, 'Museum of Paris', 'museum-of-paris', 'x', '4', 48.86, 2.34, '{}'),
      (3, 'Arena', 'arena', 'x', '5', 52.314, 4.942, '{}'), (2, 'Museum Unlisted', 'museum-unlisted', 'x', '6', 52.3705, 4.8905, '{}'),
      (2, 'Museum by Anna', 'museum-by-anna', 'x', '7', 52.3701, 4.8901, '{}'),
      (4, 'McDonald''s Tulsa, Museum Road', 'mc-tulsa', 'x', '8', 36.1, -96, '{}');
    update public.entities set status = 'draft' where natural_key = '7';
    insert into public.containment_edges (parent_id, child_id, kind) select case when natural_key = '4' then 2 else 1 end, id, 'geographic' from public.entities where id > 2;
    insert into public.list_members (list_id, entity_id) values (1, 3), (1, 4), (1, 5), (1, 6), (2, 7), (3, 6), (1, 10);
    select public.rebuild_containment_closure();
    select public.refresh_list_member_places();
    insert into public.list_follows (user_id, list_id) values ('${ANNA}', 1);`);
});

after(async () => {
  if (!serverUrl) return;
  await db.end();
  await withServer(`drop database if exists ${DB_NAME}`);
});

type Thing = { name: string; asks: { field_key: string }[] | null; metres: number | null; done: boolean; logged: boolean; country: string | null; list: { slug: string } | null };
type Answer = { here: Thing | null; mine: Thing[]; others: Thing[]; lists: { slug: string }[]; close: boolean };
async function ask(q: string | null, at: [number, number] | null = [52.37, 4.89], who: string | null = ANNA): Promise<Answer> {
  await db.query("begin");
  try {
    await db.query("select set_config('test.uid', $1, true)", [who ?? ""]);
    await db.query(`set local role ${who ? "authenticated" : "anon"}`);
    return (await db.query("select public.my_log_things($1, $2, $3) as r", [q, at?.[0] ?? null, at?.[1] ?? null])).rows[0].r as Answer;
  } finally { await db.query("rollback"); }
}
const names = (some: Thing[]) => some.map((t) => t.name);

test("close by: your lists nearest first, the rest apart, without closed things, drafts and things on no list", options, async () => {
  const r = await ask(null);
  assert.deepEqual(names(r.mine), ["Ship Museum"]);
  assert.deepEqual(names(r.others), ["Arena"]);
  assert.equal(r.others[0].list?.slug, "stadiums");
  assert.equal(r.here?.name, "City Museum");
  assert.equal(r.here?.metres, 0);
  assert.equal(r.here?.country, "NL");
  assert.deepEqual(r.lists, []);
});

test("close by without a spot, or with an impossible one: nothing", options, async () => {
  for (const at of [null, [900, 4.89]] as const) assert.deepEqual(await ask(null, at as [number, number] | null), { here: null, mine: [], others: [], lists: [], close: false });
});

test("searching: your lists first, closed things too, lists you don't follow named", options, async () => {
  const r = await ask("museum", null);
  assert.deepEqual(names(r.mine).sort(), ["City Museum", "Museum of Paris", "Old Museum", "Ship Museum"]);
  assert.deepEqual(names(r.others), ["Museum Unlisted"]);
  assert.deepEqual(r.lists.map((l) => l.slug), ["museum-gems"]);
  assert.equal(r.close, false);
});

test("a branch in a street far away stays out, unless branches are all there is", options, async () => {
  assert.ok(!names((await ask("museum")).mine).includes("McDonald's Tulsa, Museum Road"));
  assert.deepEqual(names((await ask("tulsa museum")).mine), ["McDonald's Tulsa, Museum Road"]);
});

test("a typing mistake still finds it, and says it only comes close", options, async () => {
  const r = await ask("city musuem", null);
  assert.equal(r.close, true);
  assert.equal(r.mine[0].name, "City Museum");
});

test("following a part of a list: only what is in that part is yours", options, async () => {
  await db.query("update public.list_follows set whole = false");
  await db.query("insert into public.list_part_choices (user_id, list_id, part_id, shown) values ($1, 1, 2, true)", [ANNA]);
  const r = await ask("museum", null);
  assert.deepEqual(names(r.mine), ["Museum of Paris"]);
  assert.ok(names(r.others).includes("City Museum"));
  await db.query("delete from public.list_part_choices");
  await db.query("update public.list_follows set whole = true");
});

test("what you logged leaves the things close by, and is marked when you search it", options, async () => {
  await db.query("insert into public.logs (user_id, entity_id, status) values ($1, 3, 'logged')", [ANNA]);
  assert.deepEqual(names((await ask(null)).mine), ["Ship Museum"]);
  const found = (await ask("city museum")).mine[0];
  assert.equal(found.logged && found.done, true);
  await db.query("delete from public.logs");
});

test("where you are: something of your lists first, also when you logged it before, and nothing a few streets away", options, async () => {
  await db.query("insert into public.logs (user_id, entity_id, status) values ($1, 3, 'logged')", [ANNA]);
  const r = await ask(null);
  assert.equal(r.here?.name, "City Museum");
  assert.equal(r.here?.logged, true);
  assert.deepEqual(names(r.mine), ["Ship Museum"]);
  assert.equal((await ask(null, [52.374, 4.905])).here, null);
  // On none of their lists.
  assert.equal((await ask(null, [52.314, 4.942])).here?.name, "Arena");
  assert.equal((await ask("museum")).here, null);
  await db.query("delete from public.logs");
});

test("two of a chain close by are enough", options, async () => {
  await db.query("begin");
  await db.query(`insert into public.entities (id, entity_type_id, canonical_name, slug, source, natural_key, lat, lng) overriding system value
    select 100 + i, 4, 'McDonald''s ' || i, 'mc-' || i, 'x', 'mc' || i, 52.375 + i / 1000.0, 4.89 from generate_series(1, 4) i`);
  await db.query("insert into public.list_members (list_id, entity_id) select 1, 100 + i from generate_series(1, 4) i");
  await db.query("select set_config('test.uid', $1, true)", [ANNA]);
  await db.query("set local role authenticated");
  const r = (await db.query("select public.my_log_things(null, 52.37, 4.89) as r")).rows[0].r as Answer;
  await db.query("rollback");
  assert.deepEqual(names(r.mine).filter((n) => n.startsWith("Mc")), ["McDonald's 1", "McDonald's 2"]);
});

test("what a list asks comes along, only of lists you follow or made", options, async () => {
  await db.query("insert into public.list_log_fields (list_id, field_key) values (1, 'note'), (3, 'venue')");
  const r = await ask("museum", null);
  assert.deepEqual(r.mine.find((t) => t.name === "Museum of Paris")?.asks?.map((f) => f.field_key), ["note"]);
  assert.equal(r.others[0].asks, null);
  await db.query("delete from public.list_log_fields");
});

test("your lists, the one you last logged on first", options, async () => {
  const mine = async () => {
    await db.query("begin");
    try {
      await db.query("select set_config('test.uid', $1, true)", [ANNA]);
      await db.query("set local role authenticated");
      return (await db.query("select public.my_log_lists() as r")).rows[0].r as { name: string; last: string | null; parts: { name: string }[] | null }[];
    } finally { await db.query("rollback"); }
  };
  await db.query("insert into public.list_follows (user_id, list_id, position) values ($1, 2, 0)", [ANNA]);
  await db.query("update public.list_follows set position = 5 where list_id = 1");
  assert.deepEqual((await mine()).map((l) => [l.name, l.last]), [["Stadiums", null], ["Museums", null]]);
  await db.query("insert into public.logs (user_id, entity_id, status) values ($1, 3, 'logged')", [ANNA]);
  assert.deepEqual((await mine()).map((l) => [l.name, l.last]), [["Museums", "City Museum"], ["Stadiums", null]]);
  // Only a part: a log outside it says nothing about that part.
  await db.query("update public.list_follows set whole = false where list_id = 1");
  await db.query("insert into public.list_part_choices (user_id, list_id, part_id, shown) values ($1, 1, 2, true)", [ANNA]);
  const part = (await mine()).find((l) => l.name === "Museums");
  assert.equal(part?.last, null);
  assert.deepEqual(part?.parts?.map((p) => p.name), ["France"]);
  await db.query("delete from public.logs; delete from public.list_part_choices; delete from public.list_follows where list_id = 2; update public.list_follows set whole = true");
});

test("something we don't have: logged at once, only theirs, found again, and kept on a list or not", options, async () => {
  const BEN = "00000000-0000-0000-0000-00000000000b", KEY = (n: number) => `00000000-0000-4000-8000-00000000000${n}`;
  await db.query(`insert into auth.users (id, email) values ('${BEN}', 'ben@example.com');
    insert into public.profiles (id, username, display_name) values ('${BEN}', 'ben', 'Ben') on conflict (id) do update set username = excluded.username, display_name = excluded.display_name;
    insert into public.entity_types (key, name, primitive, repeatable) values ('other', 'Other', 'place', true) on conflict (key) do nothing`);
  const as = async <T,>(who: string, sql: string, values: unknown[] = []): Promise<T> => {
    await db.query("begin");
    try {
      await db.query("select set_config('test.uid', $1, true)", [who]);
      await db.query("set local role authenticated");
      const { rows } = await db.query(sql, values);
      await db.query("commit");
      return rows[0]?.r as T;
    } catch (e) { await db.query("rollback"); throw e; }
  };
  type Made = { entity: string; id?: string };
  const add = (key: string, item: object, who = ANNA) => as<Made>(who, "select public.my_log_own($1, $2) as r", [key, item]);
  const cafe = { name: "Caf\u00e9 de Jaren", lat: 52.3676, lng: 4.8953, country: "NL", city: "Amsterdam", overture: "0123456789", kind: "caf\u00e9" };
  const made = await add(KEY(1), cafe);
  assert.ok(made.id);
  // The answer got lost and it is sent again.
  assert.deepEqual(await add(KEY(1), cafe), made);
  // The same place once more: it is there, and logged. For somebody else it is a thing of their own.
  assert.deepEqual(await add(KEY(2), cafe), { entity: made.entity });
  assert.notEqual((await add(KEY(3), cafe, BEN)).entity, made.entity);
  const one = async (who: string) => (await ask("cafe jaren", null, who)).mine.map((t) => ({ ...t })) as unknown as { id: string; own: boolean; what: string; city: string; logged: boolean; country: string }[];
  assert.deepEqual((await one(ANNA)).map((t) => [t.id, t.own, t.what, t.city, t.logged, t.country]), [[made.entity, true, "caf\u00e9", "Amsterdam", true, "NL"]]);
  assert.equal((await one(BEN)).some((t) => t.id === made.entity), false);
  assert.equal(await as(BEN, "select count(*)::int as r from public.entities where id = $1", [made.entity]), 0);
  assert.equal(await as(BEN, "select count(*)::int as r from public.logs where entity_id = $1", [made.entity]), 0);
  // On a new list of their own, and the log stays when that list goes.
  const list = await as<{ id: string }>(ANNA, "select public.my_new_list('Caf\u00e9s I like', 'other', $1, false) as r", [JSON.stringify([{ id: made.entity }])]);
  assert.equal(await as(ANNA, "select (select x ->> 'on' from jsonb_array_elements(public.my_lists_for($1)) x where x ->> 'id' = $2) as r", [made.entity, list.id]), "true");
  await as(ANNA, "select public.my_delete_list($1) as r", [list.id]);
  assert.equal(await as(ANNA, "select count(*)::int as r from public.logs where entity_id = $1", [made.entity]), 1);
  // Only a name. Taken off again: out of search at once, and gone the next time after a day.
  const name = await add(KEY(4), { name: "Grandma's garden" });
  await db.query("delete from public.logs where id = $1", [name.id]);
  assert.deepEqual((await ask("grandma garden", null)).mine, []);
  await db.query("update public.entities set created_at = now() - interval '2 days' where id = $1", [name.entity]);
  await add(KEY(5), { name: "Somewhere" });
  assert.equal((await db.query("select 1 from public.entities where id = $1", [name.entity])).rowCount, 0);
  await assert.rejects(add(KEY(6), { name: "  " }), /1 to 200 letters/);
  await assert.rejects(add(KEY(6), { name: "x", lat: 100, lng: 0 }), /not on the map/);
  await db.query("delete from public.logs; delete from public.sent_logs; delete from public.entities where source = 'pinpoint'");
});

test("only for people who are signed in", options, async () => {
  await assert.rejects(ask("museum", null, null), /permission denied/);
});
