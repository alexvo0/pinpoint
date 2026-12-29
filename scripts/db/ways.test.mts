import assert from "node:assert/strict";
import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import { after, before, beforeEach, test } from "node:test";
import { Client } from "pg";

// Driven or spotted, visited or driven: what a tick on a list means, and that everything which counts goes by it.
// Needs a server with PostGIS where a throwaway database may be created. Never point it at Supabase.
const serverUrl = process.env.TEST_DATABASE_URL;
const options = { skip: serverUrl ? false : "TEST_DATABASE_URL is not set" };
const DB_NAME = "ways_test";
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
    insert into public.profiles (id, username, display_name, profile_public, show_lists) values ('${ANNA}', 'anna', 'Anna', true, true), ('${BEN}', 'ben', 'Ben', true, true)
      on conflict (id) do update set username = excluded.username, profile_public = true, show_lists = true;
    insert into public.entity_types (key, name, primitive, ways) values ('car', 'Car', 'product', '{driven,spotted}'), ('race_track', 'Race track', 'place', '{visited,driven}');
    insert into public.category_facts (entity_type_id, key, own_name) values (1, 'make', '{} cars');
    insert into public.catalogues (key, name, entity_type_id, size_class) values ('cars', 'c', 1, 'finite'), ('tracks', 't', 2, 'finite');
    insert into public.lists (catalogue_id, name, slug, kind, is_official, visibility, follow_mode) values
      (1, 'Cars', 'cars', 'manual', true, 'public', 'both'), (2, 'Tracks', 'tracks', 'manual', true, 'public', 'whole');
    insert into public.entities (entity_type_id, canonical_name, slug, source, natural_key, attributes)
      select 1, 'Car ' || i, 'car-' || i, 'x', 'c' || i, jsonb_build_object('make', case when i <= 12 then 'Ferrari' else 'Fiat' end) from generate_series(1, 24) i;
    insert into public.entities (entity_type_id, canonical_name, slug, source, natural_key, lat, lng) select 2, 'Track ' || i, 'track-' || i, 'x', 't' || i, 50, i from generate_series(1, 3) i;
    insert into public.list_members (list_id, entity_id) select case when id <= 24 then 1 else 2 end, id from public.entities;
    select public.rebuild_containment_closure();
    select public.refresh_list_member_places();`);
});

after(async () => {
  if (!serverUrl) return;
  await db.end();
  await withServer(`drop database if exists ${DB_NAME}`);
});

/** Something a person does in the app. */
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

const CARS = 1, TRACKS = 2, SPA = 25;
const follow = async (list: number, way: string | null, parts: number[] = []) => {
  await as(ANNA, "select my_follow($1, $2, $3)", [list, !parts.length, parts]);
  await as(ANNA, "select my_set_way($1, $2)", [list, way]);
};
const tick = (thing: number, way: string | null, on = true) => as(ANNA, way ? "select my_tick_way($1, $3, $2)" : "select my_tick($1, $2) where $3::text is null", [thing, on, way]);
const page = async (list: number) => {
  const [{ p }] = await as<{ p: { done: number; through: number; rows: { id: string; done: boolean; logged: boolean }[] } }[]>(ANNA, "select my_list_page($1, null, 'all', 'az', null, 100) p", [list]);
  return { done: p.done, through: p.through, ticked: p.rows.filter((r) => r.logged).map((r) => Number(r.id)).sort((a, b) => a - b) };
};
/** Every other place that counts. */
const counts = async (list: number) => {
  const n = async (sql: string) => Number((await as<{ n: number | null }[]>(ANNA, sql, [list]))[0]?.n ?? 0);
  const [{ p }] = await as<{ p: { rows: { id: string; done: number; word: string | null }[] } }[]>(BEN, "select profile_page('anna') p");
  return {
    home: await n("select done n from my_followed_progress() where list_id = $1"), list: await n("select done n from my_lists_progress_in_parts(array[$1::bigint])"),
    facts: await n("select (my_list_facts($1) ->> 'done')::int n"), pop: await n(`select count(*) n from jsonb_array_elements(my_list_things($1, array(select id from entities))) x where (x ->> 'done')::boolean`),
    profile: p.rows.find((r) => r.id === String(list))?.done,
  };
};
const all = (n: number) => ({ home: n, list: n, facts: n, pop: n, profile: n });
beforeEach(async () => { if (serverUrl) await db.query("delete from public.way_ticks; delete from public.logs; delete from public.list_follows; delete from public.list_part_choices; delete from public.list_tick_exceptions; delete from public.sent_logs"); });

test("spotting a car counts on a list where you track spotted, and nowhere else", options, async () => {
  await follow(CARS, "spotted");
  await tick(1, null);
  await tick(2, "spotted");
  await tick(3, "spotted");
  assert.deepEqual(await page(CARS), { done: 3, through: 1, ticked: [2, 3] });
  assert.deepEqual(await counts(CARS), all(3));
  // Back to driven: only that one, and the spotted ones are kept.
  await as(ANNA, "select my_set_way($1, null)", [CARS]);
  assert.deepEqual(await page(CARS), { done: 1, through: 0, ticked: [1] });
  assert.deepEqual(await counts(CARS), all(1));
  assert.equal((await as<unknown[]>(ANNA, "select 1 from logs")).length, 1);
  await as(ANNA, "select my_set_way($1, 'spotted')", [CARS]);
  assert.equal((await page(CARS)).done, 3);
});

test("a part goes by the same way as its list", options, async () => {
  const [{ id }] = (await db.query("select id from category_types where value = 'ferrari'")).rows;
  await follow(CARS, "spotted", [id]);
  for (const c of [2, 3, 20]) await tick(c, "spotted");
  assert.equal((await as<{ done: number }[]>(ANNA, "select done from my_followed_progress()"))[0].done, 2);
  assert.equal((await as<{ done: number }[]>(ANNA, "select done from my_parts_progress(array[1::bigint], array[$1::bigint])", [id]))[0].done, 2);
  assert.equal((await as<{ done: number }[]>(ANNA, "select done from my_list_lines(array[1::bigint])"))[0].done, 2);
  assert.equal((await as<{ n: number }[]>(ANNA, "select n from my_type_ticks(1) where part_id = $1", [id]))[0].n, 2);
});

test("driving on a track is also a visit, being there is not driving", options, async () => {
  await follow(TRACKS, "driven");
  await tick(SPA + 1, null);
  await tick(SPA, "driven");
  assert.deepEqual(await page(TRACKS), { done: 1, through: 0, ticked: [SPA] });
  assert.deepEqual(await counts(TRACKS), all(1));
  assert.equal((await as<{ n: number }[]>(ANNA, "select jsonb_array_length(my_ticked_points(2)) n"))[0].n, 1);
  await as(ANNA, "select my_set_way(2, null)");
  assert.deepEqual(await counts(TRACKS), all(2));
});

test("unticking driven takes the visit along that came with it, and no other", options, async () => {
  await follow(TRACKS, "driven");
  await tick(SPA, "driven");
  await tick(SPA, "driven", false);
  assert.equal((await as<unknown[]>(ANNA, "select 1 from logs")).length, 0);
  await tick(SPA + 1, null);
  await tick(SPA + 1, "driven");
  await tick(SPA + 1, "driven", false);
  assert.equal((await as<unknown[]>(ANNA, "select 1 from logs")).length, 1);
});

test("a tick that waited is saved once, and can be taken back", options, async () => {
  await follow(CARS, "spotted");
  const key = "00000000-0000-4000-8000-000000000001";
  const send = () => as<{ r: { state: string } }[]>(ANNA, "select my_send_log($1, 2, null, null, 'spotted') r", [key]);
  assert.equal((await send())[0].r.state, "saved");
  assert.equal((await send())[0].r.state, "again");
  assert.equal((await page(CARS)).done, 1);
  assert.equal((await as<{ r: string }[]>(ANNA, "select my_take_back($1) r", [key]))[0].r, "taken_back");
  assert.equal((await page(CARS)).done, 0);
});

test("a car you drove can be left out of the spotted ones, until you spot it", options, async () => {
  await follow(CARS, "spotted");
  await tick(1, null);
  await as(ANNA, "insert into list_tick_exceptions (user_id, list_id, entity_id) values ($1, 1, 1)", [ANNA]);
  assert.equal((await page(CARS)).done, 0);
  await tick(1, "spotted");
  assert.deepEqual(await counts(CARS), all(1));
});

test("only what a category offers can be tracked, and nobody reads the ticks of somebody else", options, async () => {
  await follow(CARS, null);
  await assert.rejects(as(ANNA, "select my_set_way(1, 'driven')"), /can.t be tracked/);
  await tick(2, "spotted");
  assert.equal((await as<unknown[]>(BEN, "select 1 from way_ticks")).length, 0);
  await assert.rejects(as(BEN, "select way_things($1, 'spotted')", [ANNA]), /permission denied/);
});

test("the pop-up and the page without a connection know the way", options, async () => {
  await follow(CARS, "spotted");
  await tick(2, "spotted");
  const [{ r }] = await as<{ r: { mine: { id: string; way: string; logged: boolean }[] } }[]>(ANNA, "select my_log_things('car 2') r");
  assert.deepEqual(r.mine.filter((t) => t.id === "2" || t.id === "20").map((t) => [t.id, t.way, t.logged]).sort(), [["2", "spotted", true], ["20", "spotted", false]]);
  const [{ o }] = await as<{ o: { things: [string, string, string, number, null, null, null, string][] } }[]>(ANNA, "select my_offline_things() o");
  assert.deepEqual(o.things.filter((t) => t[0] === "2" || t[0] === "3").map((t) => [t[0], t[3], t[7]]), [["2", 2, "spotted"], ["3", 0, "spotted"]]);
});

test("spotted things go by the day they were seen", options, async () => {
  await follow(CARS, "spotted");
  for (const [car, on] of [[2, "2020-01-01"], [3, "2024-01-01"], [4, null]] as const) {
    await tick(car, "spotted");
    if (on) await as(ANNA, "select my_way_details($1, 'spotted', $2)", [car, { on, precision: "day" }]);
  }
  const [{ r }] = await as<{ r: { dated: boolean; rows: { id: string }[] } }[]>(ANNA, "select my_list_page(1, p_sort => 'visited') r");
  assert.deepEqual([r.dated, r.rows.slice(0, 3).map((x) => x.id)], [true, ["3", "2", "4"]]);
});

test("something spotted has a date, a note and photos, for its owner only", options, async () => {
  await follow(CARS, "spotted");
  type Tick = { thing: string; occurred_on: string | null; occurred_precision: string; note: string | null; photos: { path: string }[] } | null;
  const details = (who = ANNA) => as<{ r: Tick }[]>(who, "select my_way_tick(2, 'spotted') r").then((x) => x[0].r);
  const fill = (log: object) => as<{ r: boolean }[]>(ANNA, "select my_way_details(2, 'spotted', $1) r", [log]).then((x) => x[0].r);
  assert.equal(await details(), null);
  assert.equal(await fill({ on: "2026-12-26", precision: "day" }), false);
  await tick(2, "spotted");
  assert.equal(await fill({ on: "2026-05-01", precision: "month", note: "Red one" }), true);
  const photo = (who: string, path: string) => as(who, "insert into way_photos (user_id, entity_id, way, storage_path) values ($1, 2, 'spotted', $2)", [ANNA, path]);
  await photo(ANNA, `${ANNA}/spotted-2/1.webp`);
  const got = await details();
  assert.deepEqual([got?.thing, got?.occurred_on, got?.occurred_precision, got?.note, got?.photos.map((p) => p.path)], ["2", "2026-05-01", "month", "Red one", [`${ANNA}/spotted-2/1.webp`]]);
  // Nobody else, not in another folder, and not without the tick.
  assert.equal(await details(BEN), null);
  assert.equal((await as<unknown[]>(BEN, "select 1 from way_photos")).length, 0);
  await assert.rejects(photo(BEN, `${ANNA}/spotted-2/2.webp`), /row-level security/);
  await assert.rejects(photo(ANNA, `${BEN}/spotted-2/2.webp`), /violates check/);
  assert.equal(await as<{ n: number }[]>(ANNA, "select count(*)::int n from logs").then((x) => x[0].n), 0);
  await tick(2, "spotted", false);
  assert.equal((await db.query("select 1 from way_photos")).rowCount, 0);
  // Without a connection it all comes at once, and once.
  for (let i = 0; i < 2; i++) await as(ANNA, "select my_send_log('00000000-0000-4000-8000-0000000000aa', 2, $1, null, 'spotted')", [{ on: "2019-01-01", precision: "year", note: null }]);
  assert.deepEqual([(await details())?.occurred_on, (await details())?.occurred_precision], ["2019-01-01", "year"]);
});
