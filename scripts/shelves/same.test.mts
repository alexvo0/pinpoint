import assert from "node:assert/strict";
import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import { after, before, test } from "node:test";
import { gunzipSync } from "node:zlib";
import { Client } from "pg";
import { NO_NEWS, numbersIn, shelves } from "../../src/lib/shelf/ask.ts";
import type { Bundle } from "../import/types.mts";
import type { Bucket } from "../places/bucket.mts";
import { besideLoad, bringBack } from "./beside.mts";
import { add, away, back, check, make } from "./shelve.mts";

// A list that is mostly in files has to answer exactly as when all of it stood in the database: every question is asked
// before and after. Needs a server with PostGIS where a throwaway database may be created. Never point it at Supabase.
const serverUrl = process.env.TEST_DATABASE_URL, options = { skip: serverUrl ? false : "TEST_DATABASE_URL is not set" };
const DB_NAME = "shelves_test", SAM = "00000000-0000-0000-0000-000000000001", NOOR = "00000000-0000-0000-0000-000000000002", BASE = "http://database/rest/v1/";
const root = path.join(import.meta.dirname, "../..");
let db: Client;

const saved = new Map<string, Buffer>();
const memory: Bucket = {
  async ready() {}, async get(p) { return saved.get(p) ?? null; }, async put(p, b) { saved.set(p, b); }, async remove(ps) { for (const p of ps) saved.delete(p); },
  async list(folder) { return [...new Set([...saved.keys()].filter((p) => p.startsWith(`${folder}/`)).map((p) => p.slice(folder.length + 1).split("/")[0]))]; },
};
async function withServer(sql: string) { const server = new Client({ connectionString: serverUrl }); await server.connect(); await server.query(sql); await server.end(); }

/** The database as the app asks it, one question after the other. */
let turn: Promise<unknown> = Promise.resolve();
const send = ((input: string, init?: RequestInit) => {
  const answer = turn.then(async () => {
    const fn = /rpc\/(\w+)/.exec(input)?.[1], user = new Headers(init?.headers).get("authorization")?.slice(7) ?? "", a = init?.body ? JSON.parse(String(init.body)) as Record<string, unknown> : {}, names = Object.keys(a);
    if (!fn) return new Response("[]", { headers: { "content-type": "application/json" } });
    try {
      await db.query("select set_config('test.uid', $1, false)", [user]); await db.query(`set role ${user ? "authenticated" : "anon"}`);
      const { rows } = await db.query(`select to_jsonb(x) as v from (select public.${fn}(${names.map((n, i) => `${n} => $${i + 1}`).join(", ")}) as x) q`, names.map((n) => (a[n] && typeof a[n] === "object" && !Array.isArray(a[n]) ? JSON.stringify(a[n]) : a[n])));
      const { rows: [kind] } = await db.query("select proretset as many from pg_catalog.pg_proc where proname = $1 and pronamespace = 'public'::regnamespace", [fn]);
      return new Response(JSON.stringify(kind.many ? rows.map((r) => r.v) : rows[0]?.v ?? null), { headers: { "content-type": "application/json" } });
    } catch (e) { return new Response(JSON.stringify({ message: (e as Error).message }), { status: 400 }); } finally { await db.query("reset role; select set_config('test.uid', '', false)"); }
  });
  turn = answer.catch(() => {});
  return answer;
}) as typeof fetch;
const wrapped = () => shelves({ base: BASE, key: "anon", files: async <T,>(p: string) => JSON.parse(gunzipSync(saved.get(p)!).toString()) as T, failed: (e) => { throw e; } }).between(send);
const ask = async (by: typeof fetch, user: string, fn: string, args: object) => {
  const res = await by(`${BASE}rpc/${fn}`, { method: "POST", headers: user ? { authorization: `Bearer ${user}` } : {}, body: JSON.stringify(args) }), x = await res.json();
  assert.ok(res.ok, `${fn} ${JSON.stringify(args)}: ${JSON.stringify(x)}`);
  // The page asks list_basics() for these two.
  if (fn === "my_long_list_page") { const p = x as { ranked?: unknown; years?: unknown }; delete p.ranked; delete p.years; }
  // In no order on a map.
  if (fn === "my_list_points") {
    // Two at the very same spot are one dot, unless one of them is in a file.
    const p = x as { points: number[][]; done?: number };
    p.done = p.points.reduce((n, d) => n + d[2], 0);
    p.points = p.points.flatMap(([a, b, , n]) => Array.from({ length: n }, () => [a, b])).sort((c, d) => c[0] - d[0] || c[1] - d[1]);
  }
  if (fn === "list_map_view" && x) (x as [number, number, string][]).sort((p, q) => Number(p[2]) - Number(q[2]));
  return x as unknown;
};

const L = 1, QUESTIONS: [string, object][] = [];
for (const p_part of [null, 1, 3, 4]) {
  for (const p_sort of ["logged", "az", "near", "stars", "visited"]) for (const p_filter of ["all", "notyet", "logged"]) for (const p_offset of p_part ? [0] : [0, 7]) QUESTIONS.push(["my_long_list_page", { p_list_id: L, p_part, p_sort, p_filter, p_limit: 9, p_offset, p_lat: 52.1, p_lng: 4.9 }]);
  QUESTIONS.push(["my_list_points", { p_list_id: L, p_part, p_max: 4000 }], ["my_ticked_points", { p_list_id: L, p_part }], ["list_same_place", { p_list: L, p_part }], ["list_map_view", { p_list_id: L, p_part, p_west: 4, p_south: 51, p_east: 5, p_north: 53, p_most: 900 }]);
}
for (const p_q of ["kade", "zuid 1", "amsterdam", "amsterdam kade", "a", "nothing here", "zuid", "17 street", "24 street amsterdam", "7 street", "18 laan"]) QUESTIONS.push(["my_long_list_page", { p_list_id: L, p_q, p_sort: "az", p_limit: 20 }], ["my_long_list_page", { p_list_id: L, p_q, p_sort: "near", p_limit: 20, p_lat: 52.1, p_lng: 4.9 }], ["search_things", { p_q, p_limit: 8 }]);
QUESTIONS.push(["my_list_things", { p_list_id: L, p_ids: [10, 11, 12, 13] }], ["my_followed_progress", {}], ["my_home_numbers", {}], ["list_basics", { p_list: L }], ["thing_list_reach", { p_id: 20 }], ["thing_list_reach", { p_id: 11 }]);
const all = async (by: typeof fetch) => { const out: [string, unknown][] = []; for (const user of [SAM, NOOR, ""]) for (const [fn, args] of QUESTIONS) if (user || !/^my_(followed|home|ticked)/.test(fn)) out.push([`${user.at(-1) ?? "nobody"} ${fn} ${JSON.stringify(args)}`, await ask(by, user, fn, args)]); return out; };
const same = (now: [string, unknown][], then: [string, unknown][]) => { assert.equal(now.length, then.length); now.forEach(([what, x], i) => assert.deepEqual(x, then[i][1], what)); };

before(async () => {
  if (!serverUrl) return;
  await withServer(`drop database if exists ${DB_NAME}`); await withServer(`create database ${DB_NAME}`);
  const url = new URL(serverUrl); url.pathname = `/${DB_NAME}`;
  db = new Client({ connectionString: url.toString() });
  await db.connect();
  await db.query(await readFile(path.join(root, "scripts/import/test/setup.sql"), "utf8"));
  const migrations = path.join(root, "supabase/migrations");
  for (const file of (await readdir(migrations)).sort()) await db.query((await readFile(path.join(migrations, file), "utf8")).replace(/^create extension .*\bhttp\b.*$/m, ""));
  // Two countries, two cities and 200 places, that Sam went to three of.
  await db.query(`
    create or replace function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('test.uid', true), '')::uuid $$;
    grant usage on schema auth, public, extensions to anon, authenticated; grant select on all tables in schema public to anon, authenticated; grant insert, update, delete on public.logs to authenticated;
    truncate public.entity_types, public.catalogues, public.entities, public.lists, auth.users, public.tick_explained restart identity cascade;
    insert into public.entity_types (key, name, primitive) values ('country', 'Country', 'place'), ('city', 'City', 'place'), ('mcdonalds', 'Restaurant', 'place');
    insert into public.entities (entity_type_id, canonical_name, slug, lat, lng, source, natural_key) values (1, 'Netherlands', 'nl', 52, 5, 'iso3166', 'NL'), (1, 'France', 'fr', 47, 2, 'iso3166', 'FR'), (2, 'Amsterdam', 'amsterdam', 52.37, 4.9, 'wikidata', 'Q727'), (2, 'Paris', 'paris', 48.85, 2.35, 'wikidata', 'Q90');
    insert into public.entities (entity_type_id, canonical_name, slug, lat, lng, source, natural_key, attributes)
      select 3, x.name, public.slugify(x.name), case when n % 3 = 0 then 48.8 else 52.3 end + (n * 37 % 100) / 1000.0 + n / 100000.0, case when n % 3 = 0 then 2.3 else 4.8 end + (n * 53 % 100) / 1000.0 + n / 100000.0, 'overture', 'k' || n, jsonb_build_object('address', case when n % 6 = 0 then 'Laan ' else 'Street ' end || n) || case n % 5 when 0 then '{"brand": "Zuid"}'::jsonb when 1 then '{"brand": "Zuid", "known": "Kade"}' else '{}' end
      from generate_series(1, 200) n cross join lateral (select case n % 4 when 0 then 'Zuid ' when 1 then 'De Kade ' when 2 then 'Café Noord ' else 'O''Neill ' end || n as name) x;
    insert into public.containment_edges (child_id, parent_id, kind) values (3, 1, 'geographic'), (4, 2, 'geographic');
    insert into public.containment_edges (child_id, parent_id, kind) select id, case when (id - 4) % 3 = 0 then 2 else 1 end, 'geographic'::public.containment_kind from public.entities where id > 4 union all select id, case when (id - 4) % 3 = 0 then 4 else 3 end, 'geographic'::public.containment_kind from public.entities where id > 4 and id % 2 = 0;
    insert into public.catalogues (key, name, entity_type_id, size_class) values ('mc', 'Mc', 3, 'large');
    insert into public.lists (catalogue_id, name, slug, kind, is_official, visibility, yours_first) values (1, 'Long', 'long', 'manual', true, 'public', true);
    insert into public.list_members (list_id, entity_id) select 1, id from public.entities where id > 4 on conflict do nothing;
    select public.rebuild_containment_closure(); select public.refresh_list_member_places();
    insert into public.list_types (list_id, entity_type_id) values (1, 3) on conflict do nothing;
    insert into auth.users (id, email) values ('${SAM}', 's@x'), ('${NOOR}', 'n@x');
    insert into public.list_follows (user_id, list_id) values ('${SAM}', 1);
    insert into public.logs (user_id, entity_id, status, rating) values ('${SAM}', 11, 'logged', 8), ('${SAM}', 30, 'logged', null), ('${SAM}', 41, 'logged', 5);
    insert into public.name_secret (secret) select 'test' where not exists (select 1 from public.name_secret);`);
});
after(async () => { if (serverUrl) { await db.end(); await withServer(`drop database ${DB_NAME}`); } });

process.env.HURRY = "yes";
test("every answer stays the same when a list moves into files, when somebody ticks one, and when it moves back", options, async () => {
  const were = await all(send);
  const { things } = await make(db, memory, "1");
  assert.equal(things, 197, "what Sam logged stays");
  same(await all(wrapped()), were);
  assert.equal(await away(db, memory, "1"), 197);
  assert.deepEqual(await check(db, memory, "1"), []);
  assert.equal((await db.query("select count(*)::int as n from public.entities where entity_type_id = 3")).rows[0].n, 3);
  const app = wrapped();
  same(await all(app), were);

  // Noor ticks one that is only in a file, three times at the same moment.
  await Promise.all([1, 2, 3].map(() => ask(app, NOOR, "my_tick", { p_entity: 20, p_on: true })));
  assert.deepEqual(await check(db, memory, "1"), []);
  const ticked = await all(app);
  assert.equal((ticked.find(([w]) => w.startsWith("2 my_long_list_page"))![1] as { done: number }).done, 1);

  // And all of it back: nothing says it was ever away.
  assert.equal(await back(db, memory, "1"), 196);
  assert.deepEqual(await check(db, memory, "1"), []);
  same(await all(send), ticked);
});

test("nobody can put something in the database with a row of their own", options, async () => {
  const res = await send(`${BASE}rpc/off_shelf`, { method: "POST", headers: { authorization: `Bearer ${NOOR}` }, body: JSON.stringify({ p_rows: ['{"id":9999,"list":1,"name":"Mine"}'], p_marks: ["x"] }) });
  assert.equal(res.status, 400);
});

test("a load leaves alone what is in the files and didn't change", options, async () => {
  await make(db, memory, "1"); await away(db, memory, "1");
  const { rows } = await db.query("select 1 from public.shelves where things > 190");
  assert.equal(rows.length, 1);
  const entities = Array.from({ length: 200 }, (_, i) => i + 1).map((n) => ({ qid: null, importKey: `k${n}`, name: `${["Zuid", "De Kade", "Café Noord", "O'Neill"][n % 4]} ${n}`, lat: 0, lng: 0, aliases: [], attributes: { address: `${n % 6 === 0 ? "Laan" : "Street"} ${n}`, ...(n % 5 === 0 ? { brand: "Zuid" } : n % 5 === 1 ? { brand: "Zuid", known: "Kade" } : {}) } as Record<string, unknown>, countries: [n % 3 === 0 ? "FR" : "NL"] }));
  for (const e of entities) { const n = Number(e.importKey.slice(1)); e.lat = Number(((n % 3 === 0 ? 48.8 : 52.3) + (n * 37 % 100) / 1000 + n / 100_000).toFixed(5)); e.lng = Number(((n % 3 === 0 ? 2.3 : 4.8) + (n * 53 % 100) / 1000 + n / 100_000).toFixed(5)); }
  const bundle = { catalogueKey: "mc", source: "overture", entities, review: [] } as unknown as Bundle;
  const untouched = await besideLoad(db, memory, [bundle], []);
  assert.deepEqual([untouched.lists[0].back.size, untouched.lists[0].patch.size, untouched.bundles[0].entities.length], [0, 0, 200 - untouched.lists[0].stay]);
  // One renamed, one moved, one gone.
  entities[100].name = "De Kade new"; entities[101].lat += 0.01; entities.splice(102, 1);
  const { lists: [b], bundles } = await besideLoad(db, memory, [bundle], []);
  assert.deepEqual([b.back.size, b.patch.size, bundles[0].entities.some((e) => e.importKey === "k102"), bundles[0].entities.some((e) => e.importKey === "k101")], [2, 1, true, false]);
  await make(db, memory, "1", b.patch);
  assert.deepEqual(await check(db, memory, "1"), []);
  const found = await ask(wrapped(), "", "my_long_list_page", { p_list_id: L, p_q: "kade new", p_limit: 5 }) as { rows: { id: string }[] };
  assert.deepEqual(found.rows.map((r) => r.id), ["105"]);
  // Handed in with another list: it has to be there to be found.
  assert.equal(await bringBack(db, [{ source: "overture", key: "k101" }], undefined, memory), 1);
  assert.deepEqual(await check(db, memory, "1"), []);
});

test("a list of thousands goes straight into the files, without filling the database", options, async () => {
  const count = async () => (await db.query("select count(*)::int as n from public.entities")).rows[0].n as number;
  const app = wrapped(), page = async (args: object) => await ask(app, "", "my_long_list_page", { p_list_id: L, p_limit: 5, ...args }) as { total: number; rows: { id: string }[] };
  const were = await count(), had = await db.query("select members from public.list_sizes where list_id = 1"), paris = await db.query("select members from public.part_sizes where list_id = 1 and place_id = 4");
  const places = Array.from({ length: 30 }, (_, i) => ({ source: "overture", key: `new${i}`, name: `Starbucks Paris, Rue ${i}`, lat: 48.85 + i / 1000, lng: 2.35, country: "FR", city: "Q90", attributes: { address: `Rue ${i}`, city: "Paris" } }));
  assert.equal((await add(db, memory, "1", places)).added, 30);
  assert.deepEqual(await check(db, memory, "1"), []);
  assert.equal(await count(), were, "nothing more in the database");
  assert.equal((await db.query("select members from public.list_sizes where list_id = 1")).rows[0].members, had.rows[0].members + 30);
  assert.equal((await db.query("select members from public.part_sizes where list_id = 1 and place_id = 4")).rows[0].members, paris.rows[0].members + 30);
  // A second time nothing is new, and one that somebody ticks comes into the database as any other.
  assert.equal((await add(db, memory, "1", places)).added, 0);
  const { rows } = await page({ p_q: "starbucks 29", p_sort: "az" }) as { rows: { id: string }[] };
  assert.equal(rows.length, 1);
  await ask(app, SAM, "my_tick", { p_entity: Number(rows[0].id), p_on: true });
  assert.equal(await count(), were + 1);
  assert.deepEqual((await db.query("select p.canonical_name as n from public.containment_edges g join public.entities p on p.id = g.parent_id where g.child_id = $1 order by 1", [rows[0].id])).rows.map((r) => r.n), ["France", "Paris"]);
  assert.deepEqual(await check(db, memory, "1"), []);
  // One that somebody has in the database already isn't made again.
  assert.equal((await add(db, memory, "1", places)).added, 0);
  // A newer file gives one in the files another name, and leaves the one in the database as it is.
  assert.equal((await add(db, memory, "1", places.map((p) => ({ ...p, name: p.name.replace("Rue", "Quai") })))).added, 0);
  // A server notices new files after a moment; a new one at once.
  const fresh = wrapped(), found = async (q: string) => (await ask(fresh, "", "my_long_list_page", { p_list_id: L, p_limit: 5, p_q: q, p_sort: "az" }) as { rows: object[] }).rows.length;
  assert.equal(await found("quai 28"), 1);
  assert.equal(await found("quai 29"), 0);
  assert.deepEqual(await check(db, memory, "1"), []);
});

test("the numbers of things are found in a question, and those of lists aren't", () => {
  assert.deepEqual([...numbersIn("my_import", { p_list: 1, p_items: [{ id: "7", name: "9" }], p_also: [2] })], [7]);
  assert.deepEqual([...numbersIn("my_save_log", { p: { entity: 5, rating: 8 } })], [5]);
  assert.deepEqual([...numbersIn("my_copy_list", { p_id: 21 })], []);
  assert.deepEqual([...numbersIn("admin_entity", { p_id: 21 })], [21]);
  assert.ok(!NO_NEWS.has("my_tick"));
});
