import assert from "node:assert/strict";
import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import { after, before, beforeEach, test } from "node:test";
import { Client } from "pg";

// Needs a server with PostGIS where a throwaway database may be created. Never point it at Supabase.
const serverUrl = process.env.TEST_DATABASE_URL;
const options = { skip: serverUrl ? false : "TEST_DATABASE_URL is not set" };
const DB_NAME = "own_lists_test";
const ADMIN = "00000000-0000-0000-0000-000000000001";
const SANNE = "00000000-0000-0000-0000-000000000002";
const TOM = "00000000-0000-0000-0000-000000000003";
const root = path.join(import.meta.dirname, "../..");
let db: Client;

async function withServer(sql: string) {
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
  // Supabase gives these roles everything by default, so the migrations have to take it back.
  await db.query(`
    grant usage on schema public, auth, extensions to anon, authenticated;
    alter default privileges in schema public grant all on tables to anon, authenticated;
    alter default privileges in schema public grant all on sequences to anon, authenticated;
    alter default privileges in schema public grant execute on functions to anon, authenticated;`);
  const migrations = path.join(root, "supabase/migrations");
  for (const file of (await readdir(migrations)).sort()) {
    await db.query((await readFile(path.join(migrations, file), "utf8")).replace(/^create extension .*\bhttp\b.*$/m, ""));
  }
});
after(async () => {
  if (!serverUrl) return;
  await db.end();
  await withServer(`drop database ${DB_NAME}`);
});

// Things: 1 France, 2 Italy, 3 Mont Ventoux (France), 4 Stelvio (Italy), 5 Jaws. Pinpoint's own list 1 holds both countries.
beforeEach(async () => {
  if (!serverUrl) return;
  await db.query(`
    truncate public.entity_types, public.catalogues, public.entities, public.lists, public.suggestions, public.catalogue_edits, auth.users restart identity cascade;
    insert into public.entity_types (key, name, primitive) values ('country', 'Country', 'place'), ('climb', 'Climb', 'place'), ('film', 'Film', 'work'), ('other', 'Something else', 'work');
    insert into public.catalogues (key, name, entity_type_id, size_class) values ('countries', 'countries', 1, 'finite');
    insert into public.lists (catalogue_id, name, slug, kind, is_official) values (1, 'Countries', 'countries', 'manual', true);
    insert into public.entities (entity_type_id, canonical_name, slug, source, natural_key) values
      (1, 'France', 'france', 'iso3166', 'FR'), (1, 'Italy', 'italy', 'iso3166', 'IT'),
      (2, 'Mont Ventoux', 'mont-ventoux', 'x', '1'), (2, 'Stelvio', 'stelvio', 'x', '2'), (3, 'Jaws', 'jaws', 'x', '3');
    insert into public.containment_edges values (3, 1, 'geographic'), (4, 2, 'geographic');
    insert into public.list_members (list_id, entity_id) values (1, 1), (1, 2);
    insert into auth.users (id, email) values ('${ADMIN}', 'admin@example.com'), ('${SANNE}', 'sanne@example.com'), ('${TOM}', 'tom@example.com');
    update public.profiles set role = 'admin' where id = '${ADMIN}';
    select public.rebuild_containment_closure();
    select public.refresh_list_member_places();`);
});

/** Runs one statement the way the app does: as a signed-in person, or as nobody. */
async function as<T = Record<string, unknown>>(who: string | null, sql: string, params: unknown[] = []): Promise<T[]> {
  await db.query("begin");
  try {
    await db.query(`set local role ${who ? "authenticated" : "anon"}`);
    await db.query("select set_config('request.jwt.claim.sub', $1, true)", [who ?? ""]);
    const { rows } = await db.query(sql, params);
    await db.query("reset role");
    await db.query("commit");
    return rows as T[];
  } catch (error) {
    await db.query("rollback");
    throw error;
  }
}
const call = async <T = unknown,>(who: string | null, fn: string, ...params: unknown[]) => (await as<{ r: T }>(who, `select public.${fn} as r`, params))[0].r;
const json = JSON.stringify;
type Made = { id: string; slug: string };
const make = (name: string, items: object[], open = false, category = "climb", who = SANNE) =>
  call<Made>(who, "my_new_list($1, $2, $3, $4)", name, category, json(items), open);
const save = (id: string, fields: object, who = SANNE) => call<string>(who, "my_save_list($1, $2)", id, json(fields));
const add = (id: string, items: object[], who = SANNE) => call<number>(who, "my_list_add($1, $2)", id, json(items));
const names = async (who: string | null, list: string) => (await as<{ n: string }>(who, `
  select e.canonical_name as n from public.list_members m join public.entities e on e.id = m.entity_id
  where list_id = $1 and not excluded order by rank nulls last, ordinal`, [list])).map((r) => r.n);
const idOf = async (name: string) => (await db.query("select id from public.entities where canonical_name = $1", [name])).rows[0]?.id as string | undefined;
const status = async (name: string) => (await db.query("select status from public.entities where canonical_name = $1", [name])).rows[0]?.status;
const review = async (id: string) => (await db.query("select review_state from public.lists where id = $1", [id])).rows[0].review_state;
const log = (who: string, entity: string | number, st = "logged") =>
  as(who, "insert into public.logs (user_id, entity_id, status) values ($1, $2, $3)", [who, entity, st]);

/** What the quick refresh left must equal a full rebuild, and everybody's progress a full recount. */
async function assertFresh() {
  const read = async () => json([
    (await db.query("select ancestor_id, descendant_id, kind::text, depth from public.containment_closure order by 1, 2, 3")).rows,
    (await db.query("select list_id, entity_id, place_id from public.list_member_places order by 1, 2, 3")).rows,
    (await db.query("select list_id, place_id, members from public.list_place_counts order by 1, 2")).rows,
    (await db.query("select user_id, list_id, mode::text, logged_count, total_count from public.user_list_progress order by 1, 2, 3")).rows,
  ]);
  const quick = await read();
  await db.query("select public.rebuild_containment_closure()");
  await db.query("select public.refresh_list_member_places()");
  await db.query("select public.recompute_user_progress(id) from auth.users");
  assert.equal(quick, await read());
}

test("a new list is private, stands on Home, and what is new on it is only seen by its maker", options, async () => {
  const l = await make(" My climbs ", [{ id: "3" }, { name: "Keutenberg" }, { id: "3" }, { name: "Keutenberg " }]);
  assert.equal(l.slug, "my-climbs");
  assert.deepEqual(await names(SANNE, l.id), ["Mont Ventoux", "Keutenberg"]);
  for (const who of [TOM, ADMIN, null]) {
    assert.deepEqual(await names(who, l.id), []);
    assert.equal((await as(who, "select 1 from public.lists where id = $1", [l.id])).length, 0);
    assert.equal((await as(who, "select 1 from public.entities where canonical_name = 'Keutenberg'")).length, 0);
    assert.equal((await as(who, "select 1 from public.list_member_places where list_id = $1", [l.id])).length, 0);
  }
  assert.equal((await as(SANNE, "select 1 from public.list_follows where user_id = $1 and list_id = $2", [SANNE, l.id])).length, 1);
  assert.equal((await make("My climbs", [], false, "film", TOM)).slug, "my-climbs-2");
  await assertFresh();
});

test("the back-end does not show what is only for its maker", options, async () => {
  const l = await make("Secret", [{ name: "Keutenberg" }]);
  assert.equal((await call<{ total: number }>(ADMIN, "admin_lists()")).total, 1);
  assert.equal(await call(ADMIN, "admin_list($1)", l.id), null);
  assert.deepEqual(await call(ADMIN, "admin_find('keuten')"), []);
  assert.deepEqual(await call(ADMIN, "admin_match($1)", ["Keutenberg"]), [{ name: "Keutenberg", exact: null, like: null }]);
  assert.equal(await call(ADMIN, "admin_entity($1)", await idOf("Keutenberg")), null);
  await assert.rejects(call(ADMIN, "admin_review_list($1, true)", l.id), /took this list back/);
  assert.equal((await call<{ lists: unknown[] }>(ADMIN, "admin_queue()")).lists.length, 0);
});

test("only the maker changes a list, and never by writing to the tables", options, async () => {
  const l = await make("Open", [{ id: "3" }, { name: "Keutenberg" }], true);
  const k = await idOf("Keutenberg");
  const calls: [string, unknown[]][] = [
    ["my_save_list($1, '{\"name\": \"x\"}')", [l.id]], ["my_list_add($1, '[{\"id\": \"4\"}]')", [l.id]], ["my_list_remove($1, 3)", [l.id]],
    ["my_list_move($1, 3, 1)", [l.id]], ["my_delete_list($1)", [l.id]], ["my_ask_check($1)", [l.id]]];
  for (const [fn, p] of calls) {
    for (const who of [TOM, ADMIN]) await assert.rejects(call(who, fn, ...p), /not a list of yours/, fn);
    await assert.rejects(call(null, fn, ...p), /permission denied/, fn);
    await assert.rejects(call(SANNE, fn.replace("$1", "1"), ), /not a list of yours/, `${fn} on Pinpoint's list`);
  }
  assert.equal(await call(TOM, "my_own_list($1)", l.id), null);
  await assert.rejects(call(TOM, "my_save_thing($1, '{\"name\": \"x\"}')", k), /Suggest an edit/);
  await assert.rejects(call(SANNE, "my_save_thing(3, '{\"name\": \"x\"}')"), /Suggest an edit/);
  for (const sql of [
    "update public.lists set review_state = 'approved'", "insert into public.list_members (list_id, entity_id) values (1, 3)", "update public.entities set canonical_name = 'x'",
    "select public.refresh_list(1)", "select public.settle_added('{1}')", "select public.send_back('{1}')", "select public.own_list(1)", "select public.write_list_details(1, '[]')", "select public.queue_when_followed(1)",
    "select public.put_on_own_list(l, '[]') from public.lists l", "select public.note_own_edit(l, 'x', null, null, null) from public.lists l",
  ]) await assert.rejects(as(SANNE, sql), /permission denied/, sql);
  await assert.rejects(call(SANNE, "admin_list_changes(1)"), /Not allowed/);
  await assert.rejects(save(l.id, { review_state: "approved" }), /Unknown field/);
  await assert.rejects(save(l.id, { visibility: "unlisted" }), /who sees it/);
});

test("somebody else's private thing cannot be put on a list, looked up or suggested on", options, async () => {
  await make("Secret", [{ name: "Keutenberg" }]);
  const k = await idOf("Keutenberg");
  await assert.rejects(make("Peek", [{ id: k }], true, "climb", TOM), /not there any more/);
  await assert.rejects(make("Peek", [{ id: "999" }], true, "climb", TOM), /not there any more/);
  assert.deepEqual(await call(TOM, "my_match($1)", ["Keutenberg"]), [{ name: "Keutenberg", exact: null, like: null }]);
  await assert.rejects(call(TOM, "suggest('name', $1, null, 'x', null, null)", k), /does not exist/);
  const [mine] = await call<{ exact: { id: string }[] }[]>(SANNE, "my_match($1)", ["keutenberg"]);
  assert.equal(mine.exact[0].id, String(k));
});

test("a public list is in search and can be asked a check for; its new things show there but not in search", options, async () => {
  const l = await make("Steep stuff", [{ id: "3" }, { name: "Keutenberg" }]);
  const find = async (who: string | null) => (await as<{ i: string }>(who, "select public.search_lists('steep') as i")).map((r) => String(r.i));
  assert.deepEqual([await find(SANNE), await find(TOM), await find(null)], [[l.id], [], []]);
  await save(l.id, { visibility: "public" });
  assert.deepEqual([await find(TOM), await find(null)], [[l.id], [l.id]]);
  assert.equal(await review(l.id), "none");
  await call(SANNE, "my_ask_check($1)", l.id);
  assert.equal(await review(l.id), "waiting");
  assert.deepEqual(await names(null, l.id), ["Mont Ventoux", "Keutenberg"]);
  assert.deepEqual(await call(TOM, "search_things('keutenberg')"), []);
  const page = await call<{ total: number; rows: { name: string }[] }>(null, "my_list_page($1)", l.id);
  assert.deepEqual([page.total, page.rows.length], [2, 2]);

  // Approving checks the new things too, and undo takes that back.
  const queue = await call<{ lists: { id: string }[] }>(ADMIN, "admin_queue()");
  assert.deepEqual(queue.lists.map((x) => x.id), [l.id]);
  const edit = await call(ADMIN, "admin_review_list($1, true)", l.id);
  assert.equal((await call<unknown[]>(TOM, "search_things('keutenberg')")).length, 1);
  await call(ADMIN, "admin_undo($1)", edit);
  assert.deepEqual([await status("Keutenberg"), await review(l.id)], ["unchecked", "waiting"]);
  await assertFresh();
});

test("an empty list cannot go public or become empty while public", options, async () => {
  await assert.rejects(make("Nothing", [], true), /Add something first/);
  const l = await make("One", [{ id: "3" }], true);
  await assert.rejects(call(SANNE, "my_list_remove($1, 3)", l.id), /at least one thing/);
  await save(l.id, { visibility: "private" });
  await call(SANNE, "my_list_remove($1, 3)", l.id);
  assert.deepEqual(await names(SANNE, l.id), []);
  await assertFresh();
});

test("any change sends an approved list back, also the category, and a declined one too", options, async () => {
  const l = await make("Steep", [{ id: "3" }, { id: "4" }], true);
  const changes: [string, () => Promise<unknown>][] = [
    ["name", () => save(l.id, { name: `Steep ${Math.random()}` })], ["text", () => save(l.id, { description: String(Math.random()) })],
    ["category", () => save(l.id, { category: "film" })], ["other", () => save(l.id, { category: "other" })],
    ["themes", () => save(l.id, { themes: ["travel"] })], ["details", () => save(l.id, { details: ["rating"] })],
    ["add", () => add(l.id, [{ id: "5" }])], ["order", () => call(SANNE, "my_list_move($1, 4, 1)", l.id)], ["remove", () => call(SANNE, "my_list_remove($1, 5)", l.id)],
  ];
  for (const verdict of [true, false]) {
    for (const [what, change] of verdict ? changes : changes.slice(0, 1)) {
      await call(ADMIN, "admin_review_list($1, $2)", l.id, verdict);
      assert.equal(await review(l.id), verdict ? "approved" : "declined");
      await change();
      assert.equal(await review(l.id), verdict ? "waiting" : "none", what);
    }
  }
  // Saving the same again, or choosing how it opens, is no change to what was approved.
  await call(ADMIN, "admin_review_list($1, true)", l.id);
  await save(l.id, { category: "other", themes: ["travel"], default_order: "az" });
  assert.equal(await add(l.id, [{ id: "3" }]), 0);
  assert.equal(await review(l.id), "approved");
  await assertFresh();
});

test("the back-end sees only what changed since the last check, with what cancels out left away", options, async () => {
  const l = await make("Steep", [{ id: "3" }, { id: "4" }], true);
  await save(l.id, { description: "Before the check" });
  type Changes = { added: string[]; removed: string[]; fields: { key: string; was: unknown; now: unknown }[]; reordered: boolean; new: { name: string }[] };
  const changes = () => call<Changes>(ADMIN, "admin_list_changes($1)", l.id);
  assert.deepEqual(await changes(), { added: [], removed: [], fields: [], reordered: false, new: [] });
  await call(ADMIN, "admin_review_list($1, true)", l.id);
  await save(l.id, { name: "Steeper" });
  await save(l.id, { name: "Steepest", category: "film" });
  await save(l.id, { category: "climb" });
  await add(l.id, [{ id: "5" }, { name: "Keutenberg" }]);
  await call(SANNE, "my_list_remove($1, 5)", l.id);
  await call(SANNE, "my_list_remove($1, 4)", l.id);
  const now = await changes();
  assert.deepEqual([now.added, now.removed, now.fields, now.reordered], [["Keutenberg"], ["Stelvio"], [{ key: "name", was: "Steep", now: "Steepest" }], false]);
  assert.deepEqual(now.new.map((x) => x.name), ["Keutenberg"]);
  await call(ADMIN, "admin_review_list($1, true)", l.id);
  assert.deepEqual(await changes(), { added: [], removed: [], fields: [], reordered: false, new: [] });
});

test("the order can be set, and stays without gaps", options, async () => {
  const l = await make("Order", [{ id: "3" }, { id: "4" }, { id: "5" }]);
  const move = (e: number, to: number | null) => call(SANNE, "my_list_move($1, $2, $3)", l.id, e, to);
  const ranks = async () => (await db.query("select entity_id::int as e, rank as r from public.list_members where list_id = $1 and not excluded order by rank, ordinal", [l.id])).rows.map((x) => [x.e, x.r]);
  await move(5, 1);
  assert.deepEqual(await ranks(), [[5, 1], [3, 2], [4, 3]]);
  await move(5, 99);
  assert.deepEqual(await ranks(), [[3, 1], [4, 2], [5, 3]]);
  await move(3, 2);
  assert.deepEqual(await ranks(), [[4, 1], [3, 2], [5, 3]]);
  await call(SANNE, "my_list_remove($1, 4)", l.id);
  await add(l.id, [{ id: "4" }, { id: "1" }]);
  assert.deepEqual(await ranks(), [[3, 1], [5, 2], [4, 3], [1, 4]]);
  await move(3, null);
  assert.deepEqual((await ranks()).map((x) => x[1]), [null, null, null, null]);
});

test("a country on a list counts through what is inside it, once, for everyone who may see the list", options, async () => {
  await log(SANNE, 3); await log(SANNE, 4); await log(TOM, 3);
  await db.query("select public.recompute_user_progress(id) from auth.users");
  const l = await make("Mixed", [{ id: "1" }, { id: "3" }, { id: "5" }]);
  const done = async () => (await db.query("select user_id, logged_count as n, total_count as t from public.user_list_progress where list_id = $1 order by 1", [l.id])).rows;
  assert.deepEqual(await done(), [{ user_id: SANNE, n: 2, t: 3 }]);
  await assertFresh();
  await save(l.id, { visibility: "public" });
  assert.deepEqual(await done(), [{ user_id: SANNE, n: 2, t: 3 }, { user_id: TOM, n: 2, t: 3 }]);
  await as(SANNE, "insert into public.list_tick_exceptions (user_id, list_id, entity_id) values ($1, $2, 1)", [SANNE, l.id]);
  await call(SANNE, "my_list_remove($1, 5)", l.id);
  assert.deepEqual(await done(), [{ user_id: SANNE, n: 1, t: 2 }, { user_id: TOM, n: 2, t: 2 }]);
  await assertFresh();
  await save(l.id, { visibility: "private" });
  assert.deepEqual((await done()).map((x) => x.user_id), [SANNE]);
  await assertFresh();
});

test("going back to private hides the list and its new things, except what somebody else logged", options, async () => {
  const l = await make("Steep", [{ name: "Keutenberg" }, { name: "Cauberg" }], true);
  await log(TOM, (await idOf("Cauberg"))!);
  assert.equal(await call(SANNE, "is_my_thing($1)", await idOf("Cauberg")), false);
  await save(l.id, { visibility: "private" });
  assert.deepEqual([await status("Keutenberg"), await status("Cauberg")], ["draft", "unchecked"]);
  assert.equal((await call<{ lists: unknown[] }>(ADMIN, "admin_queue()")).lists.length, 0);
  await call(SANNE, "my_delete_list($1)", l.id);
  assert.deepEqual([await idOf("Keutenberg"), await status("Cauberg")], [undefined, "unchecked"]);
  assert.equal((await db.query("select 1 from public.catalogues")).rowCount, 1);
  await assertFresh();
});

test("removing a list keeps your logs, also on things you added", options, async () => {
  const l = await make("Steep", [{ id: "3" }, { name: "Keutenberg" }]);
  await log(SANNE, 3); await log(SANNE, (await idOf("Keutenberg"))!);
  await call(SANNE, "my_delete_list($1)", l.id);
  assert.equal((await as(SANNE, "select 1 from public.logs l join public.entities e on e.id = l.entity_id")).length, 2);
});

test("a thing you added can be changed until somebody else uses it, and its country counts", options, async () => {
  const l = await make("Steep", [{ name: "Keutenberg" }]);
  const k = (await idOf("Keutenberg"))!;
  await log(SANNE, k);
  await call(SANNE, "my_save_thing($1, $2)", k, json({ name: "Passo dello Stelvio", countries: ["IT"] }));
  assert.deepEqual((await db.query("select logged_count from public.user_list_progress where user_id = $1 and list_id = 1", [SANNE])).rows, [{ logged_count: 1 }]);
  await assertFresh();
  const own = await call<{ rows: { mine: boolean; countries: string[] }[] }>(SANNE, "my_own_list($1)", l.id);
  assert.deepEqual([own.rows[0].mine, own.rows[0].countries], [true, ["IT"]]);
  await assert.rejects(call(SANNE, "my_save_thing($1, $2)", k, json({ category: "country" })), /Unknown field/);
  await save(l.id, { visibility: "public" });
  await call(ADMIN, "admin_review_list($1, true)", l.id);
  await assert.rejects(call(SANNE, "my_save_thing($1, '{\"name\": \"x\"}')", k), /Suggest an edit/);
});

test("nobody adds a country, and what you added moves along with the category", options, async () => {
  const type = async (n: string) => (await db.query("select t.key from public.entities e join public.entity_types t on t.id = e.entity_type_id where canonical_name = $1", [n])).rows[0].key;
  const l = await make("Lands", [{ id: "1" }, { name: "Atlantis" }], false, "country");
  assert.equal(await type("Atlantis"), "other");
  await save(l.id, { category: "climb" });
  assert.deepEqual([await type("Atlantis"), await type("France")], ["climb", "country"]);
  await assert.rejects(save(l.id, { category: "nope" }), /Pick a category/);
});

test("only 'Something else' has a theme of its own; the address follows the name while the list is private", options, async () => {
  const l = await make("Hikes", [{ name: "Pieterpad" }], false, "other");
  const themes = async () => (await db.query("select t.key from public.list_themes lt join public.themes t on t.id = lt.theme_id where list_id = $1 order by 1", [l.id])).rows.map((r) => r.key);
  await save(l.id, { themes: ["travel", "sports", "travel"] });
  assert.deepEqual(await themes(), ["sports", "travel"]);
  await save(l.id, { category: "climb" });
  assert.deepEqual(await themes(), []);
  assert.equal(await save(l.id, { name: "Long hikes" }), "long-hikes");
  await save(l.id, { visibility: "public" });
  assert.equal(await save(l.id, { name: "Longest hikes" }), "long-hikes");
});

test("names are found by other names and by what looks like them, in any category", options, async () => {
  await db.query("insert into public.entity_aliases (entity_id, alias) values (4, 'Stilfser Joch')");
  type M = { name: string; exact: { name: string; type: string; country: string | null }[] | null; like: { name: string }[] | null };
  const got = await call<M[]>(SANNE, "my_match($1)", ["stilfser joch", "JAWS", "Ventoux", "Keutenberg", " "]);
  assert.deepEqual(got.map((g) => [g.exact?.[0].name ?? null, g.like?.[0].name ?? null]), [["Stelvio", null], ["Jaws", null], [null, "Mont Ventoux"], [null, null]]);
  assert.deepEqual([got[0].exact![0].type, got[0].exact![0].country], ["climb", "IT"]);
  await assert.rejects(call(null, "my_match($1)", ["x"]), /permission denied/);
});

test("the maker is not one of the followers in Explore", options, async () => {
  const l = await make("Steep", [{ id: "3" }], true);
  const count = async () => (await as<{ followers: string }>(null, "select followers from public.list_follower_counts($1)", [[l.id]])).map((r) => Number(r.followers));
  assert.deepEqual(await count(), []);
  await as(TOM, "insert into public.list_follows (user_id, list_id) values ($1, $2)", [TOM, l.id]);
  assert.deepEqual(await count(), [1]);
});

test("a list comes up for a check by its followers, most followed first, or when its maker asks", options, async () => {
  await db.query("insert into auth.users (id, email) select ('10000000-0000-0000-0000-0000000000' || lpad(i::text, 2, '0'))::uuid, i || '@example.com' from generate_series(1, 11) i");
  const follow = (list: string, from: number, to: number) => db.query(
    "insert into public.list_follows (user_id, list_id) select id, $1 from auth.users where id::text between $2 and $3",
    [list, ...[from, to].map((i) => `10000000-0000-0000-0000-0000000000${String(i).padStart(2, "0")}`)]);
  const l = await make("Popular", [{ id: "3" }], true), asked = await make("Asked", [{ id: "3" }], true), later = await make("Later", [{ id: "3" }]);
  await follow(l.id, 1, 9);
  assert.equal(await review(l.id), "none");
  await call(SANNE, "my_ask_check($1)", asked.id);
  await follow(l.id, 10, 10);
  const queue = (await call<{ lists: { id: string; followers: number }[] }>(ADMIN, "admin_queue()")).lists;
  assert.deepEqual(queue.map((x) => [x.id, x.followers]), [[l.id, 10], [asked.id, 0]]);
  await assert.rejects(call(SANNE, "my_ask_check($1)", later.id), /everyone can see/);
  // A declined list stays declined until it changes; Pinpoint's own lists never come up.
  await call(ADMIN, "admin_review_list($1, false)", l.id);
  await assert.rejects(call(SANNE, "my_ask_check($1)", l.id), /Change the list first/);
  await follow("1", 1, 11);
  assert.deepEqual([await review(l.id), await review("1")], ["declined", "none"]);
});

test("a maker adds log details, the back-end sees it and can undo it", options, async () => {
  const l = (await call<Made>(SANNE, "my_new_list('Films', 'film', '[{\"id\": \"5\"}]', true, '[\"note\", \"rating\", \"note\"]')"));
  const fields = async () => (await as(null, "select field_key, placement from public.list_log_fields where list_id = $1 order by position", [l.id]));
  assert.deepEqual(await fields(), [{ field_key: "rating", placement: "first" }, { field_key: "note", placement: "button" }]);
  await assert.rejects(save(l.id, { details: ["mode"] }), /Unknown log detail/);
  await call(SANNE, "my_ask_check($1)", l.id);
  await call(ADMIN, "admin_review_list($1, true)", l.id);
  await save(l.id, { details: ["companions"] });
  const { fields: changed } = await call<{ fields: unknown[] }>(ADMIN, "admin_list_changes($1)", l.id);
  assert.deepEqual(changed, [{ key: "details", was: ["note", "rating"], now: ["companions"] }]);
  const { rows: [last] } = await db.query("select max(id) as id from public.catalogue_edits where action = 'edit_list'");
  await call(ADMIN, "admin_undo($1)", last.id);
  assert.deepEqual((await fields()).length, 2);
  await save(l.id, { details: [] });
  assert.deepEqual(await fields(), []);
});

test("others can't see that somebody has a private list, or how far they are on it", options, async () => {
  const [{ v }] = await as<{ v: { id: string } }>(SANNE, "select public.my_new_list('Quiet climbs', 'climb', '[{\"id\": \"3\"}]', false) as v");
  await db.query("update public.profiles set profile_public = true where id = $1", [SANNE]);
  // Part of the profile page, which may not be there yet.
  if ((await db.query("select 1 from information_schema.columns where table_name = 'profiles' and column_name = 'show_lists'")).rowCount) {
    await db.query("update public.profiles set show_lists = true where id = $1", [SANNE]);
  }
  await db.query("insert into public.logs (user_id, entity_id, status, visibility) values ($1, 3, 'logged', 'public')", [SANNE]);
  await db.query("select public.recompute_user_progress($1)", [SANNE]);
  const seen = async (who: string | null) => [
    (await as(who, "select 1 from public.list_follows where list_id = $1", [v.id])).length,
    (await as(who, "select 1 from public.user_list_progress where list_id = $1", [v.id])).length];
  assert.deepEqual(await seen(SANNE), [1, 1]);
  assert.deepEqual(await seen(TOM), [0, 0]);
  assert.deepEqual(await seen(null), [0, 0]);
  await as(SANNE, "select public.my_save_list($1, '{\"visibility\": \"public\"}')", [v.id]);
  assert.deepEqual(await seen(TOM), [1, 1]);
});
