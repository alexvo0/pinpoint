import assert from "node:assert/strict";
import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import { after, before, beforeEach, test } from "node:test";
import { Client } from "pg";
import { tickPoints, type OwnPoint, type Points } from "../../src/lib/points.ts";

// Very long lists: the quick first page, the ticks on the shared map, and rebuilds that write only what changed.
// Needs a server with PostGIS where a throwaway database may be created. Never point it at Supabase.
const serverUrl = process.env.TEST_DATABASE_URL;
const options = { skip: serverUrl ? false : "TEST_DATABASE_URL is not set" };
const DB_NAME = "long_lists_test";
const SAM = "00000000-0000-0000-0000-000000000001", NOOR = "00000000-0000-0000-0000-000000000002";
const root = path.join(import.meta.dirname, "../..");
// Ids in the order they are inserted below.
const LIST = 1, NL = 1, FR = 2;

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
    grant select, insert, update, delete on public.logs to authenticated;
    grant select on public.logs, public.entity_merges, public.containment_closure, public.entities, public.entity_types,
      public.lists, public.list_members, public.user_list_settings, public.profiles, public.list_member_places, public.list_place_counts, public.list_sizes, public.list_tick_exceptions, public.list_types to anon, authenticated;`);
});

after(async () => {
  if (!serverUrl) return;
  await db.end();
  await withServer(`drop database ${DB_NAME}`);
});

beforeEach(async () => {
  if (!serverUrl) return;
  // Sixty restaurants and stadiums, two thirds of them in the Netherlands. Sam went to the Netherlands and to three of them, Noor nowhere.
  await db.query(`
    reset role; select set_config('test.uid', '', false);
    truncate public.entity_types, public.catalogues, public.entities, public.lists, auth.users, public.tick_explained restart identity cascade;
    insert into public.entity_types (key, name, primitive) values ('country', 'Country', 'place'), ('restaurant', 'Restaurant', 'place'), ('stadium', 'Stadium', 'place');
    insert into public.entities (entity_type_id, canonical_name, slug, lng, lat, source, natural_key)
      values (1, 'Netherlands', 'nl', 5, 52, 't', 'nl'), (1, 'France', 'fr', 2, 47, 't', 'fr');
    insert into public.entities (entity_type_id, canonical_name, slug, lng, lat, source, natural_key)
      select 2 + n % 2, 'Place ' || lpad((n * 37 % 61)::text, 2, '0'), 'p' || n, n % 10, 45 + n % 7, 't', n::text from generate_series(1, 60) n;
    insert into public.lists (name, slug, kind, is_official) values ('Long', 'long', 'manual', true);
    insert into public.list_members (list_id, entity_id) select 1, id from public.entities where id > 2;
    insert into public.containment_edges (child_id, parent_id, kind) select id, case when id % 3 = 0 then 2 else 1 end, 'geographic' from public.entities where id > 2;
    select public.rebuild_containment_closure(); select public.refresh_list_member_places();
    insert into auth.users (id, email) values ('${SAM}', 's@x'), ('${NOOR}', 'n@x');
    insert into public.logs (user_id, entity_id, status, rating) values ('${SAM}', 1, 'logged', null), ('${SAM}', 10, 'logged', 4), ('${SAM}', 11, 'logged', null), ('${SAM}', 12, 'logged', null), ('${SAM}', 20, 'wishlisted', null);
    insert into public.list_tick_exceptions (user_id, list_id, entity_id) values ('${SAM}', 1, 12);`);
});

const as = async (user: string) => { await db.query("select set_config('test.uid', $1, false)", [user]); await db.query(`set role ${user ? "authenticated" : "anon"}`); };
const one = async <T,>(sql: string, params: unknown[] = []) => (await db.query(sql, params)).rows[0].v as T;

test("the quick page is the same as the full one, for everybody, in every order, filter, search and part", options, async () => {
  for (const user of [SAM, NOOR, ""]) {
    await as(user);
    for (const part of [null, NL, FR]) for (const sort of ["logged", "az", "stars", "oldest", "near", "visited"]) for (const [limit, offset] of [[8, 0], [16, 16], [500, 0]])
      for (const [filter, words] of [["all", null], ["notyet", null], ["logged", null], ["through", null], ["later", null], ["all", "place 1"], ["all", "neth"], ["notyet", "1"], ["all", "12 place"], ["all", "netherlands place"], ["all", "1 france"], ["all", "100% _"]]) {
      type Page = Record<string, unknown>;
      const full = await one<Page>("select public.my_list_page($1, $2, $6, $3, $7, $4, $5, p_lat => 48.3, p_lng => 4.2) v", [LIST, part, sort, limit, offset, filter, words]);
      const quick = await one<Page>("select public.my_long_list_page($1, $2, $3, $4, $5, $6, $7, 48.3, 4.2) v", [LIST, part, sort, limit, offset, filter, words]);
      assert.deepEqual({ ...quick, ranked: 0, years: 0 }, { ...full, ranked: 0, years: 0 }, `${user} ${part} ${sort} ${limit} ${offset} ${filter} ${words}`);
    }
  }
});

test("the date visited goes by the day they were there, not by when they ticked it", options, async () => {
  // Ticked in the order 10, 11, 13, 14; been there in another. 11 has no date, 12 is unticked on this list, the rest is only in a country they went to.
  await db.query(`update public.logs set occurred_on = '2024-03-01', occurred_precision = 'day', created_at = now() - interval '4 days' where entity_id = 10;
    update public.logs set created_at = now() - interval '3 days' where entity_id = 11;
    update public.logs set occurred_on = '2026-01-01', occurred_precision = 'day' where entity_id = 12;
    insert into public.logs (user_id, entity_id, status, occurred_on, occurred_precision, created_at) values
      ('${SAM}', 13, 'logged', '2019-07-01', 'month', now() - interval '2 days'), ('${SAM}', 14, 'logged', '2025-01-01', 'year', now() - interval '1 day'), ('${SAM}', 13, 'logged', '2018-01-01', 'year', now())`);
  type Page = { dated: boolean; rows: { id: string; done: boolean }[] };
  for (const fn of ["my_list_page", "my_long_list_page"]) {
    await as(SAM);
    const { dated, rows } = await one<Page>(`select public.${fn}(1, p_sort => 'visited', p_limit => 500) v`);
    assert.deepEqual([dated, rows.length, rows.slice(0, 4).map((r) => r.id)], [true, 60, ["14", "10", "13", "11"]], fn);
    const open = rows.slice(4).map((r) => r.done);
    assert.deepEqual(open, [...open].sort((a, b) => Number(b) - Number(a)));
    await as(NOOR);
    assert.equal((await one<Page>(`select public.${fn}(1) v`)).dated, false, fn);
  }
});

test("every word counts, in any order, and the place may stand before or behind the name", options, async () => {
  await db.query(`update public.entities set canonical_name = 'Don Mueang International Airport' where id = 4;
    update public.entities set canonical_name = 'Kalverstraat 5' where id = 5;
    update public.entities set canonical_name = 'New Zealand' where id = 1;`);
  await as("");
  type Page = { matched: number; rows: { id: string }[] };
  // 4 and 5 are in what is called New Zealand here (id 1).
  for (const [words, ids] of [["don mueang airport", ["4"]], ["Airport Don", ["4"]], ["new zealand airport", ["4"]], ["airport international new zealand", ["4"]],
    ["kalverstraat new zealand", ["5"]], ["new zealand kalverstraat 5", ["5"]], ["kalverstraat france", []], ["don mueang station", []], ["kalver%", []]] as const)
    for (const fn of ["my_list_page", "my_long_list_page"]) {
      const page = await one<Page>(`select public.${fn}(1, p_q => $1) v`, [words]);
      assert.deepEqual([page.matched, page.rows.map((r) => r.id)], [ids.length, ids], `${fn} ${words}`);
    }
});

test("a town is found by its name and its other names, linked or only written down, and never a draft of somebody else", options, async () => {
  await db.query(`insert into public.entity_types (key, name, primitive) values ('city', 'City', 'place') on conflict (key) do nothing;
    insert into public.entities (entity_type_id, canonical_name, slug, source, natural_key) select id, 'Cologne', 'cologne', 't', 'cologne' from public.entity_types where key = 'city';
    insert into public.entity_aliases (entity_id, alias) select id, 'K\u00f6ln' from public.entities where natural_key = 'cologne';
    update public.entities set attributes = '{"city": "K\u00f6ln"}' where id in (4, 5);
    update public.entities set attributes = '{"town": "Cologne"}', canonical_name = 'Speedy' where id = 6;
    update public.entities set attributes = '{"city": "K\u00f6ln"}', status = 'draft' where id = 7;
    update public.entities set attributes = '{"address": "20 Nobel Road"}', canonical_name = 'Karthal' where id = 9;
    insert into public.containment_edges (child_id, parent_id, kind) select 8, id, 'geographic' from public.entities where natural_key = 'cologne';
    select public.rebuild_containment_closure(); select public.refresh_list_member_places();`);
  await as("");
  type Page = { matched: number; rows: { id: string }[] };
  for (const [words, ids] of [["Cologne", ["4", "5", "6", "8"]], ["k\u00f6ln", ["4", "5", "6", "8"]], ["colog", ["4", "5", "6", "8"]], ["speedy koln", ["6"]], ["cologne speedy", ["6"]], ["cologne nothing", []], ["nobel road", ["9"]], ["karthal nobel", ["9"]], ["20 nobel cologne", []]] as const)
    for (const fn of ["my_list_page", "my_long_list_page"]) {
      const page = await one<Page>(`select public.${fn}(1, p_q => $1, p_limit => 100) v`, [words]);
      assert.deepEqual([page.matched, page.rows.map((r) => r.id).sort()], [ids.length, ids], `${fn} ${words}`);
    }
  assert.deepEqual(await one("select coalesce(array_agg(id order by id), '{}') v from public.town_candidates(array[2, 3], 'koln') where not is_place"), ["4", "5", "6"]);
});

test("what the page of a list asks first is the same as reading the whole list", options, async () => {
  await db.query("update public.list_members set rank = 3 where entity_id = 5");
  await as("");
  const { total, ranked, years } = await one<Record<string, unknown>>("select public.my_list_page(1, null, 'all', 'az', null, 1, 0) v");
  assert.deepEqual(await one("select public.list_basics(1) v"), { total, ranked, years, placed: true, hosts: false });
  // And in one go, by the name in the address.
  const slug = await one<string>("select slug v from public.lists where id = 1");
  assert.deepEqual(await one("select public.list_start($1) v", [slug]), await one(`select jsonb_build_object('basics', public.list_basics(1), 'mode', public.list_follow_mode(1),
    'parts', (select coalesce(jsonb_agg(to_jsonb(p)), '[]') from public.list_parts(1) p)) v`));
  assert.equal(await one("select public.list_start('no-such-list') v"), null);
  await db.query("reset role; update public.entities set lat = null, lng = null where id > 25");
  assert.equal((await one<{ placed: boolean }>("select public.list_basics(1) v")).placed, false);
});

test("nearest first goes by the distance from the spot, and what has no place comes last", options, async () => {
  await db.query("update public.entities set lat = null, lng = null where id = 30");
  await as(SAM);
  type Page = { rows: { id: string; metres: number | null }[] };
  for (const fn of ["my_list_page(1, p_sort => 'near', p_limit => 500, p_lat => 52, p_lng => 5)", "my_long_list_page(1, p_sort => 'near', p_limit => 500, p_lat => 52, p_lng => 5)"]) {
    const { rows } = await one<Page>(`select public.${fn} v`);
    const far = rows.slice(0, -1).map((r) => r.metres!);
    assert.equal(rows.length, 60);
    assert.deepEqual(far, [...far].sort((a, b) => a - b));
    assert.deepEqual([rows.at(-1)!.id, rows.at(-1)!.metres], ["30", null]);
  }
  // No spot, a spot that can't be, or another order: nothing is measured, and it goes by name.
  const az = (await one<Page>("select public.my_list_page(1, p_limit => 500) v")).rows;
  assert.ok(az.every((r) => r.metres === null));
  for (const at of ["", ", p_lat => 120, p_lng => 5"])
    assert.deepEqual((await one<Page>(`select public.my_long_list_page(1, p_sort => 'near', p_limit => 500${at}) v`)).rows.map((r) => r.id), az.map((r) => r.id));
});

test("what is closed is not among the nearest, but is found by its name", options, async () => {
  const set = (id: number, at: object) => db.query("update public.entities set attributes = attributes || $2::jsonb where id = $1", [id, JSON.stringify(at)]);
  await set(21, { closed: "2020-03" }); await set(22, { closed: "yes" }); await set(23, { closed: "2020", reopens: "yes" });
  // Open: closes later, or opened again.
  await set(24, { closed: "2999" }); await set(25, { closed: "2020", reopens: "2021-01-01" });
  await as(SAM);
  type Page = { total: number; matched: number; rows: { id: string }[] };
  const name = (await one<string>("select to_jsonb(canonical_name) v from public.entities where id = 21"));
  for (const fn of ["my_list_page", "my_long_list_page"]) for (const spot of [", p_lat => 52, p_lng => 5", ""]) {
    const page = await one<Page>(`select public.${fn}(1, p_sort => 'near', p_limit => 500${spot}) v`);
    const ids = page.rows.map((r) => r.id);
    // What is closed is out of the total too.
    assert.deepEqual([page.total, page.matched, ids.length], [57, 57, 57]);
    assert.ok(!["21", "22", "23"].some((id) => ids.includes(id)) && ids.includes("24") && ids.includes("25"));
    const found = await one<Page>(`select public.${fn}(1, p_sort => 'near', p_q => '${name.replaceAll("'", "''")}'${spot}) v`);
    assert.ok(found.rows.some((r) => r.id === "21"));
    assert.equal((await one<Page>(`select public.${fn}(1, p_sort => 'az', p_limit => 500) v`)).rows.length, 60);
  }
});

test("a thing that moves to another category stays on the quick page", options, async () => {
  await db.query("insert into public.entity_types (key, name, primitive) values ('other', 'Other', 'place'); update public.entities set entity_type_id = 4 where id = 20");
  const page = await one<{ rows: unknown[] }>("select public.my_long_list_page(1, null, 'az', 500, 0) v");
  assert.equal(page.rows.length, 60);
});

test("own ticks on the shared points give the same map as asking for your own", options, async () => {
  await as("");
  const shared = await one<Points>("select public.my_list_points(1) v");
  // With room for only a few points the database puts them together.
  assert.equal((await one<Points>("select public.my_list_points(1, null, 5) v")).grouped, true);
  await as(SAM);
  const ticked = await one<OwnPoint[]>("select public.my_ticked_points(1) v");
  const own = await one<Points>("select public.my_list_points(1) v");
  const order = (p: Points) => p.points.map(String).sort();
  assert.equal(ticked.length, 2);
  assert.ok(ticked.every(([x, y, lng, lat, id]) => Math.abs((lng + 180) / 0.36 - x) < 0.02 && y > 0 && lat > 0 && /^\d+$/.test(id)));
  assert.deepEqual(order(tickPoints(shared, ticked)), order(own));
});

test("a rebuild writes only what changed, and repairs what is wrong", options, async () => {
  const state = () => one<string>(`select jsonb_build_array(
    (select jsonb_agg(to_jsonb(c) order by to_jsonb(c)::text) from public.containment_closure c),
    (select jsonb_agg(to_jsonb(p) order by to_jsonb(p)::text) from public.list_member_places p),
    (select jsonb_agg(to_jsonb(p) order by to_jsonb(p)::text) from public.list_place_counts p))::text v`);
  const rows = () => one<string>(`select (select string_agg(ctid::text || xmin::text, ',' order by ctid) from public.containment_closure)
    || (select string_agg(ctid::text || xmin::text, ',' order by ctid) from public.list_member_places) || (select string_agg(ctid::text || xmin::text, ',' order by ctid) from public.list_place_counts) v`);
  const rebuild = () => db.query("select public.rebuild_containment_closure(); select public.refresh_list_member_places()");
  const [right, untouched] = [await state(), await rows()];
  await rebuild();
  assert.equal(await rows(), untouched);
  await db.query(`delete from public.containment_closure where descendant_id = 10; delete from public.list_member_places where entity_id = 11;
    insert into public.list_member_places (list_id, entity_id, place_id) values (1, 12, 1) on conflict do nothing; update public.list_place_counts set members = 3`);
  await rebuild();
  assert.equal(await state(), right);
});

test("what a list keeps to order and draw follows the thing, and is no change of the list", options, async () => {
  const off = "select count(*)::int v from public.list_members m join public.entities e on e.id = m.entity_id where (m.sort_key, m.year_num, m.lat, m.lng) is distinct from (e.sort_key, e.year_num, e.lat, e.lng)";
  await db.query("update public.lists set review_state = 'approved', owner_id = $1 where id = 1", [SAM]);
  await db.query("select set_config('test.uid', $1, false)", [SAM]);
  await db.query("update public.entities set canonical_name = 'The Aaa', lat = 1, lng = 2, attributes = '{\"year\": \"1999\"}' where id = 30; update public.entities set lat = null where id = 31");
  assert.equal(await one(off), 0);
  assert.equal(await one("select sort_key || ' ' || year_num v from public.list_members where entity_id = 30"), "aaa 1999");
  assert.equal(await one("select review_state v from public.lists where id = 1"), "approved");
  // A real change still sends it back.
  await db.query("update public.list_members set note = 'Go early' where entity_id = 30");
  assert.equal(await one("select review_state v from public.lists where id = 1"), "waiting");
});

test("somebody without an account can't ask for ticks", options, async () => {
  await as("");
  await assert.rejects(db.query("select public.my_ticked_points(1)"), /permission denied/);
  await assert.rejects(db.query("insert into public.list_types values (1, 1)"), /permission denied/);
});

test("the end of a range of names is worked out beforehand, or the index is no use to people in the app", options, async () => {
  await db.query("reset role");
  assert.deepEqual((await db.query(`select p.proname from pg_proc p where p.pronamespace = 'public'::regnamespace and not p.prosecdef
    and p.prosrc ~ 'name_key ~<~ *\\('`)).rows, []);
});
