import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import { after, before, beforeEach, test } from "node:test";
import { Client } from "pg";

// A place somebody adds to a list of ours: it counts for them, nobody else sees or counts it, until the back-end says yes.
// Needs a server with PostGIS where a throwaway database may be created. Never point it at Supabase.
const serverUrl = process.env.TEST_DATABASE_URL;
const options = { skip: serverUrl ? false : "TEST_DATABASE_URL is not set" };
const DB_NAME = "missing_places_test";
const SAM = "00000000-0000-0000-0000-000000000001", NOOR = "00000000-0000-0000-0000-000000000002", BOSS = "00000000-0000-0000-0000-000000000003";
const root = path.join(import.meta.dirname, "../..");
// Ids in the order they are inserted below.
const NL = 1, AMSTERDAM = 2, DAMRAK = 3;

let db: Client;
const withServer = async (sql: string) => { const server = new Client({ connectionString: serverUrl }); await server.connect(); await server.query(sql); await server.end(); };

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
  for (const file of (await readdir(migrations)).sort()) await db.query((await readFile(path.join(migrations, file), "utf8")).replace(/^create extension .*\bhttp\b.*$/m, ""));
  await db.query(`
    create or replace function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('test.uid', true), '')::uuid $$;
    grant usage on schema auth, public, extensions to anon, authenticated;
    grant select on all tables in schema public to anon, authenticated;
    grant select, insert, update, delete on public.logs, public.way_ticks to authenticated;`);
});
after(async () => { if (!serverUrl) return; await db.end(); await withServer(`drop database ${DB_NAME}`); });

beforeEach(async () => {
  if (!serverUrl) return;
  await db.query(`
    reset role; select set_config('test.uid', '', false);
    truncate public.entity_types, public.catalogues, public.entities, public.lists, auth.users, public.tick_explained restart identity cascade;
    insert into public.entity_types (key, name, primitive) values ('country', 'Country', 'place'), ('city', 'City', 'place'), ('mcdonalds', 'Chain restaurant', 'place'), ('other', 'Other', 'place');
    insert into public.entities (entity_type_id, canonical_name, slug, lat, lng, source, natural_key, attributes) values
      (1, 'Netherlands', 'nl', 52, 5, 'iso3166', 'NL', '{}'), (2, 'Amsterdam', 'amsterdam', 52.37, 4.89, 'wikidata', 'Q727', '{}'),
      (3, 'McDonald''s Amsterdam, Damrak 8', 'damrak', 52.3775, 4.8975, 'overture', 'a', '{"address": "Damrak 8", "city": "Amsterdam"}'),
      (3, 'McDonald''s Amsterdam, Kalverstraat 45', 'kalver', 52.3710, 4.8915, 'overture', 'b', '{"address": "Kalverstraat 45", "city": "Amsterdam"}');
    insert into public.catalogues (key, name, entity_type_id, size_class) values ('mcdonalds', 'McDonald''s', 3, 'large');
    insert into public.lists (name, slug, kind, is_official, catalogue_id, yours_first, takes_missing) values ('McDonald''s', 'mcdonalds', 'manual', true, 1, true, true);
    insert into public.list_members (list_id, entity_id) values (1, 3), (1, 4);
    insert into public.containment_edges (child_id, parent_id, kind) values (2, 1, 'geographic'), (3, 2, 'geographic'), (4, 2, 'geographic');
    select public.rebuild_containment_closure(); select public.refresh_list_member_places();
    insert into auth.users (id, email) values ('${SAM}', 's@x'), ('${NOOR}', 'n@x'), ('${BOSS}', 'b@x');
    update public.profiles set role = 'admin' where id = '${BOSS}';
    insert into public.list_follows (user_id, list_id, whole) values ('${SAM}', 1, true), ('${NOOR}', 1, true);`);
});

const as = async (user: string) => { await db.query("reset role"); await db.query("select set_config('test.uid', $1, false)", [user]); await db.query(`set role ${user ? "authenticated" : "anon"}`); };
const one = async <T,>(sql: string, params: unknown[] = []) => (await db.query(sql, params)).rows[0]?.v as T;
const MUNT = { name: "McDonald's Amsterdam, Muntplein 9", address: "Muntplein 9", city: "Amsterdam", country: "NL", lat: 52.3668, lng: 4.8931 };
const add = async (user: string, item: object = MUNT, key = randomUUID()) => {
  await as(user);
  const id = await one<string>("select public.my_add_missing($1, 1, $2, 'map') v", [key, JSON.stringify(item)]);
  await db.query("select public.my_send_log($1, $2)", [randomUUID(), id]);
  return Number(id);
};
type Page = { total: number; done: number; matched: number; rows: { id: string; place: string; done: boolean }[] };
const sees = async (user: string, words: string | null = null) => {
  await as(user);
  const pages = [];
  for (const fn of ["my_list_page", "my_long_list_page"]) pages.push(await one<Page>(`select public.${fn}(1, p_q => $1, p_limit => 500) v`, [words]));
  const [a, b] = pages.map((p) => p.rows.map((r) => r.id).sort());
  assert.deepEqual(a, b);
  return pages[0];
};
const progress = async (user: string) => { await as(user); return (await db.query("select done, total from public.my_followed_progress()")).rows[0]; };
const inPart = async (user: string, part: number) => { await as(user); return (await db.query("select done, members from (select * from public.my_parts_progress(array[1], array[$1::bigint])) p(list, part, done, members)", [part])).rows[0]; };
type Waiting = { id: string; people: number; city: string; things: string[]; near: { id: string; metres: number }[] };
const waiting = async () => { await as(BOSS); return one<Waiting[]>("select public.admin_missing() v"); };
const settle = async (things: number[], answer: string, into: number | null = null, why: string | null = null) => { await as(BOSS); return one<string>("select public.admin_settle_missing(1, $1, $2, $3, $4) v", [things, answer, into, why]); };

test("what somebody adds counts for them, on the list and in its places, and for nobody else", options, async () => {
  const key = randomUUID(), id = await add(SAM, MUNT, key);
  assert.equal(await add(SAM, MUNT, key), id, "sent twice it is there once");
  const mine = await sees(SAM, "muntplein");
  assert.deepEqual([mine.rows.length, mine.rows[0].place, mine.rows[0].done], [1, "Amsterdam", true]);
  assert.deepEqual(await progress(SAM), { done: 1, total: 3 });
  assert.deepEqual(await inPart(SAM, AMSTERDAM), { done: 1, members: 3 });
  assert.equal((await db.query("select * from public.my_ticked_points(1)")).rowCount, 1);
  for (const user of [NOOR, ""]) {
    assert.equal((await sees(user, "muntplein")).rows.length, 0);
    assert.equal((await sees(user)).rows.length, 2);
    assert.equal(await one("select count(*)::int v from public.entities where id = $1", [id]), 0);
  }
  assert.deepEqual(await progress(NOOR), { done: 0, total: 2 });
  assert.deepEqual(await inPart(NOOR, AMSTERDAM), { done: 0, members: 2 });
  // Also after everything is worked out again, as a load does.
  await db.query("reset role; select public.rebuild_containment_closure(); select public.refresh_list_member_places(); select public.refresh_list(1); select public.count_list_sizes(array[1])");
  assert.deepEqual(await inPart(SAM, NL), { done: 1, members: 3 });
  assert.deepEqual(await inPart(NOOR, NL), { done: 0, members: 2 });
  assert.equal(await one("select members v from public.list_sizes where list_id = 1"), 2);
});

test("a yes puts it on the list for everybody, joins what two people added, and can be undone", options, async () => {
  const a = await add(SAM), b = await add(NOOR, { ...MUNT, name: "McDonald's Amsterdam, Munt 9", lat: 52.3669 });
  assert.notEqual(a, b);
  const [w, ...rest] = await waiting();
  assert.deepEqual([rest.length, w.people, w.city, w.things, w.near[0].id], [0, 2, "Amsterdam", [String(a), String(b)], "4"]);
  const edit = await settle([a, b], "yes");
  for (const user of [SAM, NOOR]) assert.deepEqual(await progress(user), { done: 1, total: 3 });
  assert.equal((await sees("", "muntplein")).rows.length, 1);
  assert.equal((await waiting()).length, 0);
  await as(BOSS); await db.query("select public.admin_undo($1)", [edit]);
  assert.equal((await waiting()).length, 1);
  assert.equal((await sees("", "muntplein")).rows.length, 0);
  for (const user of [SAM, NOOR]) assert.equal((await progress(user)).done, 1);
});

test("a no takes it off their list with the reason, and leaves it in their diary", options, async () => {
  const id = await add(SAM);
  await assert.rejects(settle([id], "no"), /Say why/);
  const edit = await settle([id], "no", null, "It is a McCafé");
  assert.deepEqual(await progress(SAM), { done: 0, total: 2 });
  assert.equal(await one("select count(*)::int v from public.logs where entity_id = $1", [id]), 1);
  assert.equal(await one("select reason v from public.notices where kind = 'left_off'"), "It is a McCafé");
  await as(BOSS); await db.query("select public.admin_undo($1)", [edit]);
  assert.deepEqual(await progress(SAM), { done: 1, total: 3 });
  assert.equal(await one("select count(*)::int v from public.notices"), 0);
});

test("when we have it already, their log goes to that one", options, async () => {
  const id = await add(SAM);
  await settle([id], "have", DAMRAK);
  const page = await sees(SAM);
  assert.deepEqual([page.rows.length, page.rows.find((r) => r.done)?.id], [2, String(DAMRAK)]);
  assert.deepEqual(await progress(SAM), { done: 1, total: 2 });
});

test("what an admin adds is on the list for everybody at once", options, async () => {
  await add(BOSS);
  assert.equal((await sees("", "muntplein")).rows.length, 1);
  assert.equal(await one("select members v from public.list_sizes where list_id = 1"), 3);
  assert.equal((await waiting()).length, 0);
});

test("what was unticked again doesn't wait, and goes with the next one or with the account", options, async () => {
  const id = await add(SAM);
  await db.query("delete from public.logs");
  assert.equal((await waiting()).length, 0);
  await db.query("reset role; update public.list_waiting set created_at = now() - interval '2 days'");
  const next = await add(SAM, { ...MUNT, name: "McDonald's Amsterdam, Osdorpplein 1", lat: 52.36, lng: 4.8 });
  await db.query("reset role");
  assert.deepEqual((await db.query("select id::int from public.entities where id = any ($1)", [[id, next]])).rows, [{ id: next }]);
  await as(SAM); await db.query("select public.my_delete_account()"); await db.query("reset role");
  assert.equal(await one("select count(*)::int v from public.list_members"), 2);
  assert.equal(await one("select count(*)::int v from public.entities where source = 'pinpoint'"), 0);
});

test("a ski resort is a place of its own: never in the city of its neighbour, only in one that was named", options, async () => {
  await db.query("update public.entity_types set key = 'ski_resort' where id = 3");
  const cities = async (id: number) => { await db.query("reset role"); return one<number>("select count(*)::int v from public.containment_edges where child_id = $1 and parent_id = $2", [id, AMSTERDAM]); };
  const bare = { ...MUNT, city: undefined };
  assert.equal(await cities(await add(SAM, { ...bare, name: "Kirchberg in Tirol" })), 0);
  assert.equal(await cities(await add(SAM, { ...MUNT, name: "Westendorf", lat: 52.4 })), 1);
});

test("a village added to Cities counts for them, is in no other city, and a file of names makes none", options, async () => {
  await db.query("reset role; update public.catalogues set entity_type_id = 2 where id = 1");
  assert.equal(await one("select public.takes_new(1) v"), false);
  const id = await add(SAM, { name: "Kirchberg", country: "NL", lat: 52.3772, lng: 4.8976 });
  await db.query("reset role");
  assert.deepEqual((await db.query("select parent_id::int p from public.containment_edges where child_id = $1", [id])).rows, [{ p: NL }]);
  assert.deepEqual(await progress(SAM), { done: 1, total: 3 });
  assert.deepEqual(await progress(NOOR), { done: 0, total: 2 });
  await db.query("reset role; update public.catalogues set entity_type_id = 3 where id = 1");
  assert.equal(await one("select public.takes_new(1) v"), true);
});

test("only on lists that take them, only with a spot, and only for who is signed in", options, async () => {
  await assert.rejects(add(SAM, { name: "McDonald's" }), /where it is/);
  await assert.rejects(add(""), /permission denied|Sign in/);
  await db.query("reset role; update public.lists set takes_missing = false");
  await assert.rejects(add(SAM), /Nothing can be added/);
  await assert.rejects((async () => { await as(SAM); await db.query("select public.admin_missing()"); })());
});

test("which spots the list has something at, in one question", options, async () => {
  const has = async (user: string, metres = 150) => { await as(user); return one<number[]>("select public.list_has_close(1, array[52.3776, 10, 52.3668, 52.3711], array[4.8976, 10, 4.8931, 4.8916], $1) v", [metres]); };
  const near = async (user: string) => { await as(user); return (await db.query("select id::int, metres from public.list_close_by(1, 52.3668, 4.8931, 150)")).rows; };
  assert.deepEqual(await has(SAM), [1, 4]);
  assert.deepEqual(await has(""), [1, 4]);
  assert.deepEqual(await has(SAM, 1), []);
  // What Sam added and still waits is there for Sam only.
  const id = await add(SAM);
  assert.deepEqual(await has(SAM), [1, 3, 4]);
  assert.deepEqual(await has(NOOR), [1, 4]);
  assert.deepEqual(await near(SAM), [{ id, metres: 0 }]);
  assert.deepEqual(await near(NOOR), []);
  // A spot that is none.
  await as(SAM);
  assert.deepEqual(await one("select public.list_has_close(1, array[999], array[4.9]) v"), []);
});

test("a bird, a car or an artist is added by its name: no spot, no country, and it waits among the names", options, async () => {
  await db.query(`reset role;
    insert into public.entity_types (key, name, primitive) values ('animal', 'Animal', 'work');
    insert into public.category_facts (entity_type_id, key, own_name, many, follow_only) select id, 'animal_groups', '{}', true, '{birds,fish}' from public.entity_types where key = 'animal';
    insert into public.catalogues (key, name, entity_type_id, size_class) select 'birds', 'Birds', id, 'large' from public.entity_types where key = 'animal';
    insert into public.lists (name, slug, kind, is_official, catalogue_id, yours_first) select 'Birds', 'birds', 'manual', true, id, true from public.catalogues where key = 'birds';
    insert into public.entities (entity_type_id, canonical_name, slug, source, natural_key) select id, 'House sparrow', 'house-sparrow', 'wikidata', 'Q14683' from public.entity_types where key = 'animal';
    insert into public.list_members (list_id, entity_id) select l.id, e.id from public.lists l, public.entities e where l.slug = 'birds' and e.slug = 'house-sparrow';
    select public.count_list_sizes(array(select id from public.lists));`);
  const list = await one<number>("select id::int v from public.lists where slug = 'birds'");
  const bird = async (user: string, item: object, how = "source") => {
    await as(user);
    const id = await one<string>("select public.my_add_missing($1, $2, $3, $4, true) v", [randomUUID(), list, JSON.stringify(item), how]);
    await db.query("select public.my_send_log($1, $2)", [randomUUID(), id]);
    return Number(id);
  };
  const on = async (user: string) => { await as(user); return (await one<Page>("select public.my_list_page($1, p_filter => 'all', p_limit => 50) v", [list])).rows.length; };
  const finch = { name: "Ringed warbling finch", qid: "Q54819520", latin: "Microspingus torquatus", groups: ["Birds", "Made up"], country: "NL", lat: 52, lng: 5 };
  const id = await bird(SAM, finch);
  assert.equal(await bird(SAM, finch), id, "the second time it is the same one");
  assert.deepEqual([await on(SAM), await on(NOOR)], [2, 1]);
  await db.query("reset role");
  assert.deepEqual((await db.query("select lat, status::text, attributes from public.entities where id = $1", [id])).rows[0], { lat: null, status: "draft", attributes: { wikidata: "Q54819520", latin_name: "Microspingus torquatus", animal_groups: ["Birds"] } });
  assert.equal(await one("select count(*)::int v from public.containment_edges where child_id = $1", [id]), 0);
  // One we have is that one, and a name by hand has nothing beside it.
  assert.equal(await bird(NOOR, { name: "Sparrow", qid: "Q14683" }), await one("select id::int v from public.entities where slug = 'house-sparrow'"));
  const typed = await bird(NOOR, { name: "Blue swan" }, "name");
  await as(BOSS);
  assert.equal((await waiting()).length, 0);
  type Name = { list_id: string; name: string; things: string[]; looked: boolean; found: { qid: string; type: string } | null };
  const names = await one<Name[]>("select public.admin_new_names() v");
  assert.deepEqual(names.map((n) => [n.name, n.looked, n.found?.qid ?? null]).sort(), [["Blue swan", false, null], ["Ringed warbling finch", true, "Q54819520"]]);
  const known = names.find((n) => n.found)!;
  const said = await one<{ failed: unknown[] }>("select public.admin_settle_names($1) v", [JSON.stringify([
    { list: known.list_id, things: known.things, answer: "add", found: known.found }, { list: String(list), things: [String(typed)], answer: "leave" }])]);
  assert.deepEqual(said.failed, []);
  assert.deepEqual([await on(SAM), await on(NOOR), await on("")], [2, 2, 2]);
  await db.query("reset role");
  assert.deepEqual((await db.query("select source, natural_key from public.entities where id = $1", [id])).rows[0], { source: "wikidata", natural_key: "Q54819520" });
  // A car goes the same way. An event is somewhere, so it still needs its spot.
  for (const [sort, fine] of [["product", true], ["person", true], ["event", false]] as const) {
    await db.query("reset role"); await db.query(`update public.entity_types set primitive = '${sort}' where key = 'animal'`);
    if (fine) assert.ok(await bird(SAM, { name: `A new ${sort}` }, "name")); else await assert.rejects(bird(SAM, { name: "A race" }, "name"), /Nothing can be added/);
  }
  await db.query("reset role; update public.entity_types set primitive = 'work' where key = 'animal'; update public.lists set takes_missing = true, yours_first = false where slug = 'birds'");
  assert.ok(await bird(SAM, { name: "Owned" }, "name"), "a list that is no catalogue, when we say so");
  await db.query("reset role; update public.lists set takes_missing = false where slug = 'birds'");
  // Never on a list that somebody chose.
  await assert.rejects(bird(SAM, { name: "Another" }, "name"), /Nothing can be added/);
});

test("what somebody adds has the chain of that list", options, async () => {
  await db.query("reset role");
  await db.query(`insert into public.lists (name, slug, kind, is_official, catalogue_id, yours_first, takes_missing) values ('Starbucks', 'starbucks', 'manual', true, 1, true, true);
    select public.count_list_sizes(array(select id from public.lists));`);
  const list = await one<number>("select id::int v from public.lists where slug = 'starbucks'");
  await as(SAM);
  const add = async (l: number, name: string, lat: number) => one<string>("select public.my_add_missing($1, $2, $3, 'source', true) v", [randomUUID(), l, JSON.stringify({ name, lat, lng: 5.12, country: "NL" })]);
  const ids = [await add(list, "Starbucks Utrecht", 52.09), await add(1, "McDonald's Utrecht", 52.08)];
  await db.query("reset role");
  assert.deepEqual((await db.query("select attributes ->> 'brand' as b from public.entities where id = any ($1) order by array_position($1, id)", [ids])).rows.map((r) => r.b), ["Starbucks", "McDonald's"]);
});
