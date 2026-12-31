import assert from "node:assert/strict";
import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import { after, before, test } from "node:test";
import { Client } from "pg";

// Parts of a list by a fact (indoor, outdoor, the make of a car): the counts, the page and the map take the same rows, and
// somebody can follow only one of them.
// Needs a server with PostGIS where a throwaway database may be created. Never point it at Supabase.
const serverUrl = process.env.TEST_DATABASE_URL;
const options = { skip: serverUrl ? false : "TEST_DATABASE_URL is not set" };
const DB_NAME = "facts_test";
const root = path.join(import.meta.dirname, "../..");
const SAM = "00000000-0000-0000-0000-000000000001", NOOR = "00000000-0000-0000-0000-000000000002";
let db: Client, cars: number;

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
    insert into public.entities (entity_type_id, canonical_name, slug, source, natural_key, attributes, lat, lng)
      select t.id, v.name, v.name, 'overture', v.name, v.a::jsonb, 52, 5 from public.entity_types t,
        (values ('a', '{"setting":"Indoor"}'), ('b', '{"setting":"outdoor"}'), ('c', '{}')) v(name, a) where t.key = 'karting_track';
    insert into public.list_members (list_id, entity_id)
      select l.id, e.id from public.lists l, public.entities e where l.slug = 'karting-tracks' and e.source = 'overture';
    -- A longer list, long enough to follow a part of it: 12 Ferraris, 11 Fiats and 3 of others.
    insert into public.entity_types (key, name, primitive) values ('car', 'Car', 'product') on conflict (key) do nothing;
    insert into public.category_facts (entity_type_id, key, own_name) select id, 'make', '{} cars' from public.entity_types where key = 'car' on conflict do nothing;
    insert into public.catalogues (key, name, entity_type_id, size_class) select 'test-cars', 'Cars', id, 'finite' from public.entity_types where key = 'car';
    insert into public.lists (catalogue_id, name, slug, kind, is_official, visibility, follow_mode)
      select id, 'Cars', 'test-cars', 'manual', true, 'public', 'both' from public.catalogues where key = 'test-cars';
    insert into public.entities (entity_type_id, canonical_name, slug, source, natural_key, attributes)
      select t.id, 'Car ' || n, 'car-' || n, 'cars', 'c' || n, jsonb_build_object('make', case when n <= 12 then 'ferrari' when n <= 23 then 'Fiat' when n = 24 then 'Citroën' else 'Lada' end)
      from public.entity_types t, generate_series(1, 26) n where t.key = 'car';
    insert into public.list_members (list_id, entity_id) select l.id, e.id from public.lists l, public.entities e where l.slug = 'test-cars' and e.source = 'cars';
    select public.rebuild_containment_closure();
    select public.refresh_list_member_places();
    insert into auth.users (id, email) values ('${SAM}', 'sam@example.com'), ('${NOOR}', 'noor@example.com');
    update public.profiles set username = 'sam', profile_public = true, show_lists = true where id = '${SAM}';
    create or replace function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('test.uid', true), '')::uuid $$;
    grant usage on schema auth, public, extensions to anon, authenticated;
    grant select, insert, update, delete on public.logs, public.list_follows to authenticated;
    grant select on all tables in schema public to anon, authenticated;`);
  cars = Number((await db.query("select id from public.lists where slug = 'test-cars'")).rows[0].id);
});

after(async () => {
  if (!serverUrl) return;
  await db.end();
  await withServer(`drop database ${DB_NAME}`);
});

const one = async (sql: string) => (await db.query(`select ${sql} as x from public.lists where slug = 'karting-tracks'`)).rows[0].x;

test("the parts say how many are known", options, async () => {
  const x = await one("public.list_facts(id)");
  assert.equal(x.total, 3);
  assert.equal(x.facts[0].known, 2);
  assert.deepEqual(x.facts[0].values.map((v: { value: string; members: number }) => [v.value, v.members]), [["indoor", 1], ["outdoor", 1]]);
});

test("the page, the points and the map show only that part", options, async () => {
  const page = await one("public.my_list_page(id, p_fact => 'setting:indoor')");
  assert.deepEqual([page.total, page.rows.map((r: { name: string }) => r.name)], [1, ["a"]]);
  assert.equal((await one("public.my_list_points(id, p_fact => 'setting:outdoor')")).count, 1);
  assert.equal((await one("public.my_list_map(id, p_fact => 'setting:indoor')")).points.length, 1);
  assert.equal((await one("public.my_list_page(id)")).total, 3);
});

const as = (id: string | null) => db.query(`reset role; select set_config('test.uid', '${id ?? ""}', false); set role ${id ? "authenticated" : "anon"}`);
const rows = async (sql: string, args: unknown[] = []) => (await db.query(sql, args)).rows;
const type = async (fact: string) => Number((await rows("select id from public.part_names where fact = $1", [fact]))[0].id);
const tick = (n: number, who = SAM) => db.query("insert into public.logs (user_id, entity_id, status, visibility) select $1, id, 'logged', 'friends' from public.entities where natural_key = 'c' || $2::int", [who, n]);
const progress = async () => (await rows("select done, total from public.my_followed_progress() where list_id = $1", [cars])).map((r) => [r.done, r.total])[0];
const lines = async () => (await rows("select name, done, total, fact, own from public.my_followed_lines() where list_id = $1", [cars])).map((r) => [r.name, r.done, r.total, r.fact, r.own]);
const startOver = async () => { await db.query("reset role"); await db.query("delete from public.logs"); await db.query("delete from public.list_follows"); await db.query("delete from public.list_part_choices"); };

test("only the types with ten things can be followed, by a name of their own", options, async () => {
  await as(null);
  const found = await rows("select name, members, fact, own from public.list_type_parts($1) order by members desc", [cars]);
  assert.deepEqual(found.map((r) => Object.values(r)), [["Ferrari", 12, "make:ferrari", "Ferrari cars"], ["Fiat", 11, "make:fiat", "Fiat cars"]]);
  const x = (await rows("select public.list_facts($1) as x", [cars]))[0].x;
  assert.deepEqual(x.facts[0].values.map((v: { name: string; members: number; own: string | null }) => [v.name, v.members, v.own]),
    [["Ferrari", 12, "Ferrari cars"], ["Fiat", 11, "Fiat cars"], ["Lada", 2, null], ["Citroën", 1, null]]);
  assert.deepEqual((await rows("select public.types_to_pick() as x"))[0].x[cars].map((t: { name: string }) => t.name), ["Ferrari", "Fiat"]);
  // For search and Explore: the same names and addresses. A type with one or two things is no list.
  assert.deepEqual((await rows("select public.explore_lists() as x"))[0].x.types.filter((t: unknown[]) => String(t[0]) === String(cars)).map((t: unknown[]) => t.slice(2)),
    [["Ferrari", "Ferrari cars", "make:ferrari", 12, true, null], ["Fiat", "Fiat cars", "make:fiat", 11, true, null]]);
});

test("a type of a catalogue can be followed only while somebody can keep track of it", options, async () => {
  await db.query("reset role");
  const can = async () => (await rows("select name from public.list_type_parts($1) order by members desc", [cars])).map((r) => r.name);
  const explore = async () => (await rows("select public.explore_lists() as x"))[0].x.types.filter((t: unknown[]) => String(t[0]) === String(cars)).map((t: unknown[]) => t[6]);
  await db.query("update public.lists set yours_first = true where id = $1", [cars]);
  assert.deepEqual(await can(), ["Ferrari", "Fiat"]);
  const size = (n: number) => db.query("update public.list_place_counts set members = $2 where list_id = $1 and place_id = (select id from public.part_names where fact = 'make:ferrari')", [cars, n]);
  await db.query("update public.list_sizes set members = 500 where list_id = $1", [cars]);
  await size(101);
  assert.deepEqual([await can(), await explore()], [["Fiat"], [false, true]]);
  await size(12);
  // Most of them are known by name only: then no type is small enough.
  await db.query("insert into public.name_counts values ('car', 9000)");
  assert.deepEqual([await can(), await explore()], [[], [false, false]]);
  await db.query("delete from public.name_counts where kind = 'car'");
  await db.query("update public.lists set yours_first = false where id = $1", [cars]);
  await db.query("update public.list_sizes set members = 26 where list_id = $1", [cars]);
  assert.deepEqual(await can(), ["Ferrari", "Fiat"]);
});

test("following one type counts only that, and two count together with a line each", options, async () => {
  await startOver();
  const [ferrari, fiat, lada] = [await type("make:ferrari"), await type("make:fiat"), await type("make:lada")];
  await as(SAM);
  await tick(1); await tick(2); await tick(13); await tick(25);
  await db.query("select public.my_follow_part($1, $2, true)", [cars, ferrari]);
  assert.deepEqual(await progress(), [2, 12]);
  assert.deepEqual((await rows("select name, fact, own from public.my_chosen_parts()")).map((r) => Object.values(r)), [["Ferrari", "make:ferrari", "Ferrari cars"]]);
  await db.query("select public.my_follow_part($1, $2, true)", [cars, fiat]);
  assert.deepEqual(await progress(), [3, 23]);
  assert.deepEqual(await lines(), [["Ferrari", 2, 12, "make:ferrari", "Ferrari cars"], ["Fiat", 1, 11, "make:fiat", "Fiat cars"]]);
  // Too few of them: it stays out.
  await db.query("select public.my_follow_part($1, $2, true)", [cars, lada]);
  assert.deepEqual(await progress(), [3, 23]);
  const c = (await rows("select public.my_follow_choices($1) as c", [cars]))[0].c;
  assert.deepEqual(c.parts.map((p: { name: string; on: boolean; fact: string }) => [p.name, p.on, p.fact]), [["Ferrari", true, "make:ferrari"], ["Fiat", true, "make:fiat"]]);
  // Others see one name for one type.
  await db.query("select public.my_follow_part($1, $2, false)", [cars, fiat]);
  await as(null);
  const shown = (await rows("select public.profile_page('sam') as p"))[0].p.rows[0];
  assert.deepEqual([shown.own, shown.parts, shown.done, shown.total], ["Ferrari cars", ["Ferrari"], 2, 12]);
  // Everybody's Explore knows that one person follows the Ferraris, and not who.
  assert.deepEqual((await rows("select public.explore_lists() as x"))[0].x.followed.map((f: unknown[]) => f.slice(2)), [["Ferrari", null, "make:ferrari", "Ferrari cars", 12, 1]]);
});

test("below a list you follow whole, a type only comes when you put it there", options, async () => {
  await startOver();
  const ferrari = await type("make:ferrari");
  await as(SAM);
  await tick(1);
  await db.query("insert into public.list_follows (user_id, list_id, position) values ($1, $2, 0)", [SAM, cars]);
  assert.deepEqual(await lines(), []);
  await db.query("select public.my_follow_part($1, $2, true)", [cars, ferrari]);
  assert.deepEqual(await lines(), [["Ferrari", 1, 12, "make:ferrari", "Ferrari cars"]]);
  assert.deepEqual(await progress(), [1, 26]);
});

test("a corrected type moves the thing to the other count, and the tick stays", options, async () => {
  await startOver();
  const ferrari = await type("make:ferrari"), all = () => rows("select (select jsonb_agg(p order by p::text) from public.list_member_places p) a, (select jsonb_agg(p order by p::text) from public.list_place_counts p) b");
  await as(SAM); await tick(1);
  await db.query("select public.my_follow($1, false, $2)", [cars, [ferrari]]);
  await db.query("reset role");
  await db.query("update public.entities set attributes = attributes || '{\"make\": \"Alfa Romeo\"}' where natural_key = 'c1'");
  await as(SAM);
  assert.deepEqual(await progress(), [0, 11]);
  assert.equal((await rows("select 1 from public.logs")).length, 1);
  await db.query("reset role");
  assert.equal((await rows("select n.members from public.list_place_counts n join public.part_names p on p.id = n.place_id where p.fact = 'make:alfa romeo'"))[0].members, 1);
  // What the trigger did is what a full rebuild does, and what one list or one thing does.
  const kept = await all();
  for (const sql of ["select public.refresh_list_member_places()", `select public.refresh_list(${cars})`, "select public.refresh_entities(array(select id from public.entities where source = 'cars'))"]) {
    await db.query(sql);
    assert.deepEqual(await all(), kept, sql);
  }
  await db.query("update public.entities set attributes = attributes || '{\"make\": \"ferrari\"}' where natural_key = 'c1'");
  await as(SAM);
  assert.deepEqual(await progress(), [1, 12]);
});

test("the name of a new list finds a type we have, and only when every word fits", options, async () => {
  await as(NOOR);
  const named = async (n: string) => (await rows("select public.type_by_name($1) as x", [n]))[0].x?.name ?? null;
  assert.equal(await named("My Ferrari cars"), "Ferrari cars");
  assert.equal(await named("FIAT car"), "Fiat cars");
  for (const n of ["Ferrari", "Cars", "Ferrari cars in Rome", "Lada cars", ""]) assert.equal(await named(n), null, n);
  await db.query("reset role");
});

test("a place that goes takes its parts along", options, async () => {
  await db.query("reset role");
  const id = (await rows("insert into public.entities (entity_type_id, canonical_name, slug, source, natural_key) select id, 'X', 'x', 't', 'x' from public.entity_types where key = 'car' returning id"))[0].id;
  await db.query("insert into public.list_member_places (list_id, entity_id, place_id) select $1, id, $2 from public.entities where natural_key = 'c5'", [cars, id]);
  await db.query("insert into public.list_place_counts (list_id, place_id, members) values ($1, $2, 1)", [cars, id]);
  await db.query("insert into public.list_part_choices (user_id, list_id, part_id, shown) values ($1, $2, $3, true)", [SAM, cars, id]);
  await db.query("delete from public.entities where id = $1", [id]);
  for (const [t, c] of [["list_member_places", "place_id"], ["list_place_counts", "place_id"], ["list_part_choices", "part_id"]]) {
    assert.equal((await rows(`select 1 from public.${t} where ${c} = $1`, [id])).length, 0, t);
  }
});

test("a fact of one category shows on the lists of that category only", options, async () => {
  await db.query("reset role");
  await db.query(`insert into public.entity_types (key, name, primitive, used_for) values ('stadium', 'Venue', 'place', 'things') on conflict (key) do nothing;
    insert into public.category_facts (entity_type_id, key, own_name, many, category) select id, 'music', '{} clubs', true, 'clubbing' from public.entity_types where key = 'stadium' on conflict do nothing;
    insert into public.catalogues (key, name, entity_type_id, size_class) select 'test-venues', 'Venues', id, 'finite' from public.entity_types where key = 'stadium';
    insert into public.lists (catalogue_id, name, slug, kind, is_official, visibility, follow_mode, category_id)
      select c.id, v.name, v.name, 'manual', true, 'public', 'both', (select id from public.entity_types where key = v.category) from public.catalogues c, (values ('test-clubs', 'clubbing'), ('test-halls', null)) v(name, category) where c.key = 'test-venues';
    insert into public.entities (entity_type_id, canonical_name, slug, source, natural_key, attributes)
      select id, 'Club ' || n, 'club-' || n, 'clubs', 'k' || n, case when n <= 11 then '{"music":["House","Techno"]}' else '{}' end::jsonb from public.entity_types, generate_series(1, 14) n where key = 'stadium';
    insert into public.list_members (list_id, entity_id) select l.id, e.id from public.lists l, public.entities e where l.slug in ('test-clubs', 'test-halls') and e.source = 'clubs';
    select public.refresh_list(id) from public.lists where slug in ('test-clubs', 'test-halls');`);
  const facts = async (slug: string) => (await rows("select public.list_facts(id) as x from public.lists where slug = $1", [slug]))[0].x.facts;
  assert.deepEqual((await facts("test-clubs")).map((f: { key: string; known: number; values: { own: string }[] }) => [f.key, f.known, f.values.map((v) => v.own)]), [["music", 11, ["House clubs", "Techno clubs"]]]);
  assert.deepEqual(await facts("test-halls"), []);
});
