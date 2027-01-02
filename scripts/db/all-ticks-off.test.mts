import assert from "node:assert/strict";
import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import { after, before, beforeEach, test } from "node:test";
import { Client } from "pg";

// "Remove all my ticks" on a list: what goes, what stays, and that all of it comes back.
// Needs a server with PostGIS where a throwaway database may be created. Never point it at Supabase.
const serverUrl = process.env.TEST_DATABASE_URL;
const options = { skip: serverUrl ? false : "TEST_DATABASE_URL is not set" };
const DB_NAME = "all_ticks_off_test";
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
    grant select, insert, update, delete on public.logs, public.log_companions to authenticated;
    grant usage on all sequences in schema public to authenticated;
    grant select on all tables in schema public to authenticated;
    grant select, insert, update, delete on public.list_follows, public.list_part_choices, public.list_tick_exceptions, public.sent_logs to authenticated;
    truncate public.entity_types, public.catalogues, public.entities, public.lists restart identity cascade;
    insert into auth.users (id, email) values ('${ANNA}', 'anna@example.com'), ('${BEN}', 'ben@example.com');
    insert into public.entity_types (key, name, primitive, repeatable, ways) values ('country', 'Country', 'place', true, null), ('city', 'City', 'place', true, null), ('film', 'Film', 'work', false, null),
      ('car', 'Car', 'product', false, '{driven,spotted}'), ('race_track', 'Race track', 'place', true, '{visited,driven}'), ('stadium', 'Venue', 'place', true, null), ('artist', 'Artist', 'person', true, null);
    insert into public.entity_types (key, name, primitive, used_for) values ('football', 'Football', 'place', 'lists'), ('rugby', 'Rugby', 'place', 'lists') on conflict (key) do nothing;
    insert into public.catalogues (key, name, entity_type_id, size_class) select k, k, t.id, 'finite' from (values ('countries', 'country'), ('cities', 'city'), ('films', 'film'), ('best', 'film'), ('cars', 'car'), ('tracks', 'race_track'), ('football', 'stadium'), ('rugby', 'stadium')) v(k, y) join public.entity_types t on t.key = v.y;
    insert into public.lists (catalogue_id, name, slug, kind, is_official, visibility, category_id) select c.id, initcap(c.key), c.key, 'manual', true, 'public', (select t.id from public.entity_types t where t.key = c.key and t.used_for = 'lists') from public.catalogues c;
    insert into public.entities (entity_type_id, canonical_name, slug, source, natural_key) select t.id, x.n, lower(x.n), 'x', x.n from (values
      ('country', 'France'), ('country', 'Spain'), ('city', 'Paris'), ('city', 'Lyon'), ('city', 'Madrid'), ('film', 'Alien'), ('film', 'Brazil'), ('film', 'Casablanca'), ('car', 'Panda'), ('car', 'Uno'),
      ('race_track', 'Spa'), ('race_track', 'Monza'), ('stadium', 'Garden'), ('stadium', 'Trafford'), ('artist', 'Coldplay')) x(k, n) join public.entity_types t on t.key = x.k;
    insert into public.containment_edges (parent_id, child_id, kind) select p.id, c.id, 'geographic' from (values ('France', 'Paris'), ('France', 'Lyon'), ('Spain', 'Madrid')) x(p, c) join public.entities p on p.canonical_name = x.p join public.entities c on c.canonical_name = x.c;
    insert into public.list_members (list_id, entity_id) select l.id, e.id from public.lists l join public.catalogues c on c.id = l.catalogue_id join public.entities e on e.entity_type_id = c.entity_type_id where l.slug <> 'best' or e.canonical_name <> 'Brazil';
    select public.rebuild_containment_closure();
    select public.refresh_list_member_places();`);
  for (const r of (await db.query("select id, slug from lists")).rows) L[r.slug] = Number(r.id);
  for (const r of (await db.query("select id, canonical_name n from entities")).rows) E[r.n] = Number(r.id);
});
const L: Record<string, number> = {}, E: Record<string, number> = {};

after(async () => {
  if (!serverUrl) return;
  await db.end();
  await withServer(`drop database if exists ${DB_NAME}`);
});
beforeEach(async () => { if (serverUrl) await db.query("delete from public.removed_ticks; delete from public.way_ticks; delete from public.logs; delete from public.list_follows; delete from public.list_tick_exceptions"); });

async function as<T>(uid: string, sql: string, values: unknown[] = []): Promise<T> {
  await db.query("begin");
  try {
    await db.query("select set_config('test.uid', $1, true)", [uid]);
    await db.query("set local role authenticated");
    const { rows } = await db.query(sql, values);
    await db.query("commit");
    return rows as T;
  } catch (e) {
    await db.query("rollback");
    throw e;
  }
}
const KEY = "00000000-0000-4000-8000-000000000001";
const log = async (who: string, thing: string, more: { on?: string; rating?: number; note?: string; fields?: object; at?: string } = {}) => Number((await db.query(
  "insert into public.logs (user_id, entity_id, status, occurred_on, occurred_precision, rating, note, fields, created_at) values ($1, $2, 'logged', $3::date, case when $3::date is null then 'unknown' else 'day' end::date_precision, $4, $5, $6, coalesce($7::timestamptz, now())) returning id",
  [who, E[thing], more.on ?? null, more.rating ?? null, more.note ?? null, more.fields ?? {}, more.at ?? null])).rows[0].id);
type Look = { n: number; visits: number; rated: number; dated: number; noted: number; photos: number; stay: number; less: { name: string; n: number }[]; back: { id: string; n: number }[] };
const look = async (list: string, part: number | null = null, who = ANNA) => (await as<{ t: Look }[]>(who, "select my_list_ticks($1, $2) t", [L[list], part]))[0].t;
const off = async (list: string, part: number | null = null, who = ANNA, key = KEY) => (await as<{ n: number }[]>(who, "select my_list_ticks_off($1, $2, $3) n", [key, L[list], part]))[0].n;
const back = (who = ANNA) => as(who, "select my_list_ticks_back($1)", [KEY]);
const ticked = async (list: string) => (await as<{ p: { rows: { name: string; done: boolean }[] } }[]>(ANNA, "select my_list_page($1, null, 'all', 'az', null, 100) p", [L[list]]))[0].p.rows.filter((r) => r.done).map((r) => r.name).sort();
/** Everything a person has, to see that it is the same again. */
const everything = async () => {
  const out: Record<string, unknown> = {};
  for (const t of ["logs", "log_companions", "log_prices", "log_photos", "log_links", "way_ticks", "way_photos", "list_tick_exceptions"])
    out[t] = (await db.query(`select (to_jsonb(t) - 'updated_at')::text as r from public.${t} t order by 1`)).rows.map((r) => r.r);
  return out;
};

test("all films go with their details and off other lists too, and all of it comes back", options, async () => {
  const a = await log(ANNA, "Alien", { on: "2024-05-01", rating: 8.5, note: "Loud" });
  await log(ANNA, "Brazil"); await log(BEN, "Alien", { rating: 3 });
  await db.query("insert into public.log_companions (log_id, companion_name) values ($1, 'Tom'), ($1, 'Noor')", [a]);
  await db.query("insert into public.log_prices (log_id, amount, currency) values ($1, 12.5, 'EUR')", [a]);
  await db.query("insert into public.log_photos (log_id, storage_path) values ($1, $2)", [a, `${ANNA}/1.webp`]);
  await as(ANNA, "select my_follow($1, true, '{}')", [L.best]);
  const before = await everything();
  const { back: none, ...said } = await look("films");
  assert.deepEqual(said, { n: 2, visits: 2, rated: 1, dated: 1, noted: 1, photos: 1, stay: 0, less: [{ name: "Best", n: 1 }] });
  assert.deepEqual(none, []);
  assert.equal(await off("films"), 2);
  assert.deepEqual(await ticked("films"), []);
  assert.deepEqual(await ticked("best"), []);
  assert.equal((await db.query("select user_id from public.logs")).rows[0].user_id, BEN, "somebody else's stay");
  // The same tap sent twice, and somebody else with the key.
  assert.equal(await off("films"), 2);
  await assert.rejects(back(BEN), /can't be undone/);
  assert.deepEqual((await look("films")).back.map((b) => [b.id, b.n]), [[KEY, 2]]);
  await back();
  assert.deepEqual(await everything(), before);
  await assert.rejects(back(), /can't be undone/);
});

test("what another log ticks stays, and other lists only lose what nothing else ticks", options, async () => {
  for (const c of ["Paris", "Lyon", "Madrid", "France"]) await log(ANNA, c);
  await as(ANNA, "select my_follow($1, true, '{}')", [L.countries]);
  // Only the country has a log of its own; Paris ticks it as well.
  const c = await look("countries");
  assert.deepEqual([c.n, c.stay], [1, 2]);
  assert.deepEqual((await look("cities")).less, [{ name: "Countries", n: 1 }], "Spain, because France has a log of its own");
  // A part: only Madrid.
  assert.equal((await look("cities", E.Spain)).n, 1);
  assert.equal(await off("cities", E.Spain), 1);
  assert.deepEqual(await ticked("cities"), ["Lyon", "Paris"]);
  assert.deepEqual(await ticked("countries"), ["France"]);
});

test("on a list of venues only what was seen for that goes", options, async () => {
  const both = await log(ANNA, "Garden", { fields: { saw: ["football", "rugby"] } });
  await log(ANNA, "Trafford", { fields: { saw: ["football"] } });
  await log(ANNA, "Coldplay", { on: "2024-01-01", fields: { venue: { id: String(E.Trafford), name: "Trafford" } } });
  const before = await everything();
  assert.equal((await look("rugby")).n, 1);
  assert.equal(await off("rugby"), 1);
  assert.deepEqual(await ticked("rugby"), []);
  assert.deepEqual(await ticked("football"), ["Garden", "Trafford"]);
  assert.deepEqual((await db.query("select fields -> 'saw' s from public.logs where id = $1", [both])).rows[0].s, ["football"]);
  await back();
  assert.deepEqual(await everything(), before);
});

test("spotted and driven go, a car they drove stays", options, async () => {
  await as(ANNA, "select my_follow($1, true, '{}')", [L.cars]); await as(ANNA, "select my_set_way($1, 'spotted')", [L.cars]);
  await as(ANNA, "select my_follow($1, true, '{}')", [L.tracks]); await as(ANNA, "select my_set_way($1, 'driven')", [L.tracks]);
  await log(ANNA, "Panda"); await as(ANNA, "select my_tick_way($1, 'spotted', true)", [E.Uno]);
  await db.query("update public.way_ticks set note = 'Red', occurred_on = '2025-01-01', occurred_precision = 'day'");
  await db.query("insert into public.way_photos (user_id, entity_id, way, storage_path) values ($1, $2, 'spotted', $3)", [ANNA, E.Uno, `${ANNA}/2.webp`]);
  await as(ANNA, "select my_tick_way($1, 'driven', true)", [E.Spa]);
  await log(ANNA, "Monza", { rating: 7 }); await as(ANNA, "select my_tick_way($1, 'driven', true)", [E.Monza]);
  const before = await everything(), cars = await look("cars");
  assert.deepEqual([cars.n, cars.stay, cars.noted, cars.photos], [1, 1, 1, 1]);
  assert.equal(await off("cars"), 1);
  assert.deepEqual(await ticked("cars"), ["Panda"]);
  await back();
  assert.deepEqual(await everything(), before);
  // The visit that came with driving goes along, the one with stars is theirs.
  assert.equal(await off("tracks"), 2);
  assert.deepEqual((await db.query("select entity_id::int e from public.logs where entity_id = any ($1)", [[E.Spa, E.Monza]])).rows.map((r) => r.e), [E.Monza]);
  await back();
  assert.deepEqual(await everything(), before);
});

test("unticked on one list stays so, and what was ticked again since is not there twice", options, async () => {
  for (const f of ["Alien", "Brazil", "Casablanca"]) await log(ANNA, f, { rating: 6, at: "2025-01-01" });
  await db.query("insert into public.list_tick_exceptions (user_id, list_id, entity_id) values ($1, $2, $3)", [ANNA, L.best, E.Alien]);
  assert.equal((await look("best")).n, 1, "not the one they took off this list");
  await off("films");
  await as(ANNA, "select my_tick($1, true)", [E.Alien]);
  const since = await log(ANNA, "Brazil", { note: "Again" });
  await back();
  const logs = (await db.query("select g.id::int, g.entity_id::int e, g.rating from public.logs g join public.entities e on e.id = g.entity_id order by e.canonical_name")).rows;
  assert.deepEqual(logs.map((l) => [l.e, l.rating]), [[E.Alien, 6], [E.Brazil, null], [E.Casablanca, 6]]);
  assert.equal(logs[1].id, since, "what they wrote down since is kept");
  assert.deepEqual(await ticked("best"), ["Casablanca"]);
});

test("nothing of a private list of somebody else, and nobody signed out", options, async () => {
  await log(ANNA, "Alien");
  await db.query("update public.lists set visibility = 'private', owner_id = $1 where slug = 'best'", [BEN]);
  assert.equal((await look("best")).n, 0);
  assert.equal(await off("best"), 0);
  await db.query("update public.lists set visibility = 'public', owner_id = null where slug = 'best'");
  for (const f of ["sees_list(bigint)", "my_logs_on(bigint,bigint,text)", "my_list_ticks_off(uuid,bigint,bigint,text)", "my_list_ticks(bigint,bigint,text)", "my_list_ticks_back(uuid)"])
    assert.equal((await db.query("select has_function_privilege('anon', $1, 'execute') h", [`public.${f}`])).rows[0].h, false, f);
});
