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
  ]);
  const quick = await read();
  await db.query("select public.rebuild_containment_closure()");
  await db.query("select public.refresh_list_member_places()");
  assert.equal(quick, await read());
}

/** What the app counts on a list for somebody: done and of how many. Nothing for a list they can't see. */
async function counted(who: string, list: string | number): Promise<[number, number] | null> {
  const [r] = await as<{ done: number; total: number }>(who, "select p.done, p.total from public.my_lists_progress_in_parts(array[$1::bigint]) p join public.lists l on l.id = p.list_id", [list]);
  return r ? [r.done, r.total] : null;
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
  const l = await make("Steep stuff", [{ id: "3" }, { name: "Keutenberg", lat: 50.84, lng: 5.86 }]);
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
  assert.deepEqual(await changes(), { added: [], removed: [], fields: [], notes: [], reordered: false, new: [] });
  await call(ADMIN, "admin_review_list($1, true)", l.id);
  await save(l.id, { name: "Steeper" });
  await save(l.id, { name: "Steepest", category: "film" });
  await save(l.id, { category: "climb" });
  await add(l.id, [{ id: "5" }, { name: "Keutenberg", lat: 50.84, lng: 5.86 }]);
  await call(SANNE, "my_list_remove($1, 5)", l.id);
  await call(SANNE, "my_list_remove($1, 4)", l.id);
  const now = await changes();
  assert.deepEqual([now.added, now.removed, now.fields, now.reordered], [["Keutenberg"], ["Stelvio"], [{ key: "name", was: "Steep", now: "Steepest" }], false]);
  assert.deepEqual(now.new.map((x) => x.name), ["Keutenberg"]);
  await call(ADMIN, "admin_review_list($1, true)", l.id);
  assert.deepEqual(await changes(), { added: [], removed: [], fields: [], notes: [], reordered: false, new: [] });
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
  const l = await make("Mixed", [{ id: "1" }, { id: "3" }, { id: "5" }]);
  const done = async () => [await counted(SANNE, l.id), await counted(TOM, l.id)];
  assert.deepEqual(await done(), [[2, 3], null]);
  await assertFresh();
  await save(l.id, { visibility: "public" });
  assert.deepEqual(await done(), [[2, 3], [2, 3]]);
  await as(SANNE, "insert into public.list_tick_exceptions (user_id, list_id, entity_id) values ($1, $2, 1)", [SANNE, l.id]);
  await call(SANNE, "my_list_remove($1, 5)", l.id);
  assert.deepEqual(await done(), [[1, 2], [2, 2]]);
  await assertFresh();
  await save(l.id, { visibility: "private" });
  assert.deepEqual(await done(), [[1, 2], null]);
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
  assert.deepEqual(await counted(SANNE, 1), [1, 2]);
  await assertFresh();
  const own = await call<{ rows: { mine: boolean; countries: string[] }[] }>(SANNE, "my_own_list($1)", l.id);
  assert.deepEqual([own.rows[0].mine, own.rows[0].countries], [true, ["IT"]]);
  await assert.rejects(call(SANNE, "my_save_thing($1, $2)", k, json({ category: "country" })), /Unknown field/);
  await save(l.id, { visibility: "public" });
  await call(ADMIN, "admin_review_list($1, true)", l.id);
  // It has no place on the map, so it is looked at apart.
  await call(ADMIN, "admin_settle_thing($1, true)", k);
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

test("a maker picks themes for any list; the address follows the name while the list is private", options, async () => {
  const l = await make("Hikes", [{ name: "Pieterpad" }], false, "other");
  const themes = async () => (await db.query("select t.key from public.list_themes lt join public.themes t on t.id = lt.theme_id where list_id = $1 order by 1", [l.id])).rows.map((r) => r.key);
  await save(l.id, { themes: ["travel", "sports", "travel"] });
  assert.deepEqual(await themes(), ["sports", "travel"]);
  await save(l.id, { category: "climb" });
  assert.deepEqual(await themes(), ["sports", "travel"]);
  await save(l.id, { themes: null });
  assert.deepEqual(await themes(), []);
  assert.equal(await save(l.id, { name: "Long hikes" }), "long-hikes");
  await save(l.id, { visibility: "public" });
  assert.equal(await save(l.id, { name: "Longest hikes" }), "long-hikes");
});

test("a list can be made with everything the edit page sets, in one go", options, async () => {
  const made = await call<Made>(SANNE, "my_new_list($1, $2, $3, true, $4, $5, true)", "Best climbs", "climb", json([{ id: "4" }, { id: "3" }]), json(["note"]),
    json({ description: " Mine ", themes: ["travel"], icon: "Star", hue: "food", name: "Not this one" }));
  const l = await call<Own & { description: string; themes: string[]; details: string[]; icon: string; public: boolean }>(SANNE, "my_own_list($1)", made.id);
  assert.deepEqual([l.name, l.description, l.themes, l.details, l.icon, l.public], ["Best climbs", "Mine", ["travel"], ["note"], "Star", true]);
  assert.deepEqual(l.rows.map((r) => [r.id, r.rank]), [["4", 1], ["3", 2]]);
  await assert.rejects(call(SANNE, "my_new_list($1, 'climb', '[]', false, null, $2)", "X", json({ themes: ["nope"] })), /Unknown theme/);
  await assertFresh();
});

test("names are found by other names and by what looks like them, in any category", options, async () => {
  await db.query("insert into public.entity_aliases (entity_id, alias) values (4, 'Stilfser Joch')");
  type M = { name: string; exact: { name: string; type: string; country: string | null }[] | null; like: { name: string }[] | null };
  const got = await call<M[]>(SANNE, "my_match($1)", ["stilfser joch", "JAWS", "Ventoux", "Keutenberg", " "]);
  assert.deepEqual(got.map((g) => [g.exact?.[0].name ?? null, g.like?.[0].name ?? null]), [["Stelvio", null], ["Jaws", null], [null, "Mont Ventoux"], [null, null]]);
  assert.deepEqual([got[0].exact![0].type, got[0].exact![0].country], ["climb", "IT"]);
  await assert.rejects(call(null, "my_match($1)", ["x"]), /permission denied/);
  // Found by another name, and a second one that only has "The" in front.
  await db.query(`insert into public.entities (entity_type_id, canonical_name, slug, source, natural_key) values (3, 'The Lion King', 'lk', 'x', 'lk'), (2, 'The Lion King', 'lk2', 'x', 'lk2');
    insert into public.entity_aliases (entity_id, alias) select id, 'Lion King' from public.entities where natural_key = 'lk'`);
  const [king] = await call<{ exact: { type: string }[]; like: { type: string }[] }[]>(SANNE, "my_match($1)", ["lion king"]);
  assert.deepEqual([king.exact.map((x) => x.type), king.like.map((x) => x.type)], [["film"], ["film", "climb"]]);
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
  const seen = async (who: string | null) => (await as(who, "select 1 from public.list_follows where list_id = $1", [v.id])).length;
  assert.deepEqual(await seen(SANNE), 1);
  assert.deepEqual(await seen(TOM), 0);
  assert.deepEqual(await seen(null), 0);
  await as(SANNE, "select public.my_save_list($1, '{\"visibility\": \"public\"}')", [v.id]);
  assert.deepEqual(await seen(TOM), 1);
});

// Round two ------------------------------------------------------------------------------------------
const makeOf = (who: string, name: string, ids: number[], open = true) => make(name, ids.map((id) => ({ id: String(id) })), open, "climb", who);
const follow = (who: string, list: string) => as(who, "insert into public.list_follows (user_id, list_id) values ($1, $2)", [who, list]);
/** People 10 and up, who all follow the list. */
async function crowd(n: number, list: string, from = 0) {
  for (let i = from; i < from + n; i++) {
    const id = `00000000-0000-0000-0000-0000000001${String(i).padStart(2, "0")}`;
    await db.query("insert into auth.users (id, email) values ($1, $2)", [id, `p${i}@example.com`]);
    await db.query("insert into public.list_follows (user_id, list_id) values ($1, $2)", [id, list]);
    await db.query("insert into public.logs (user_id, entity_id, status, visibility) values ($1, 3, 'logged', $2)", [id, i % 2 ? "private" : "friends"]);
  }
}
const notices = async (who: string) => (await as<{ kind: string; n: number }>(who, "select kind, n from public.notices order by id")).map((x) => `${x.kind} ${x.n}`);

test("followers keep a list that its maker removes or makes private, and nobody else sees it", options, async () => {
  for (const how of ["select public.my_delete_list($1)", "select public.my_save_list($1, '{\"visibility\": \"private\"}')"]) {
    const v = await makeOf(SANNE, "Best climbs", [3, 4]);
    await as(SANNE, "select public.my_list_add($1, '[{\"name\": \"Keutenberg\"}]')", [v.id]);
    await as(SANNE, "select public.my_list_note($1, 3, 'Bring a jacket')", [v.id]);
    await follow(TOM, v.id);
    await as(TOM, "insert into public.profile_layouts (user_id, lists, pins) values ($1, array[$2::bigint, 999], array['999', $2 || ':far', $2::text])", [TOM, v.id]);
    await as(SANNE, how, [v.id]);
    const kept = await as<{ id: string; name: string; owner_id: string | null }>(TOM, "select l.id, l.name, l.owner_id from public.list_follows f join public.lists l on l.id = f.list_id");
    assert.equal(kept.length, 1);
    assert.deepEqual([kept[0].name, kept[0].owner_id], ["Best climbs", null]);
    assert.notEqual(kept[0].id, v.id);
    // It keeps its place on the profile.
    assert.deepEqual(await as(TOM, "select lists, pins from public.profile_layouts"),
      [{ lists: [String(kept[0].id), "999"], pins: ["999", `${kept[0].id}:far`, String(kept[0].id)] }]);
    await db.query("delete from public.profile_layouts");
    const [{ p }] = await as<{ p: { total: number; rows: { name: string; note: string | null }[] } }>(TOM, "select public.my_list_page($1) as p", [kept[0].id]);
    assert.equal(p.total, 3);
    assert.deepEqual(p.rows.map((r) => [r.name, r.note]), [["Keutenberg", null], ["Mont Ventoux", "Bring a jacket"], ["Stelvio", null]]);
    assert.equal((await as(SANNE, "select 1 from public.lists where id = $1", [kept[0].id])).length, 0);
    assert.equal((await as(null, "select 1 from public.lists where id = $1", [kept[0].id])).length, 0);
    const [{ a }] = await as<{ a: { rows: { id: string }[] } }>(ADMIN, "select public.admin_lists() as a");
    assert.ok(!a.rows.some((r) => r.id === kept[0].id));
    await assertFresh();
    // The last one to go takes it along.
    await as(TOM, "delete from public.list_follows where list_id = $1", [kept[0].id]);
    assert.equal((await db.query("select 1 from public.lists where id = $1", [kept[0].id])).rowCount, 0);
  }
  // A list nobody follows leaves nothing behind.
  const own = await makeOf(SANNE, "Alone", [3]);
  const before = (await db.query("select count(*)::int as n from public.lists")).rows[0].n;
  await as(SANNE, "select public.my_delete_list($1)", [own.id]);
  assert.equal((await db.query("select count(*)::int as n from public.lists")).rows[0].n, before - 1);
});

test("your own version is a loose, private copy without the other maker's lines", options, async () => {
  const v = await makeOf(SANNE, "Best climbs", [3, 4]);
  await as(SANNE, "select public.my_list_note($1, 3, 'Bring a jacket')", [v.id]);
  await as(SANNE, "select public.my_save_list($1, '{\"icon\": \"Bicycle\", \"hue\": \"food\"}')", [v.id]);
  const [{ c }] = await as<{ c: { id: string } }>(TOM, "select public.my_copy_list($1) as c", [v.id]);
  const [{ o }] = await as<{ o: { public: boolean; icon: string; things: number; rows: { note: string | null }[] } }>(TOM, "select public.my_own_list($1) as o", [c.id]);
  assert.deepEqual([o.public, o.icon, o.things, o.rows.map((r) => r.note)], [false, "Bicycle", 2, [null, null]]);
  await assertFresh();
  await as(TOM, "select public.my_list_remove($1, 3)", [c.id]);
  assert.equal((await as<{ o: { things: number } }>(SANNE, "select public.my_own_list($1) as o", [v.id]))[0].o.things, 2);
  const secret = await makeOf(SANNE, "Secret", [3], false);
  await assert.rejects(as(TOM, "select public.my_copy_list($1)", [secret.id]), /does not exist/);
  await assert.rejects(as(null, "select public.my_copy_list($1)", [v.id]), /permission denied/);
});

test("the maker's lines show on the list, send an approved list back, and the back-end can undo one", options, async () => {
  const v = await makeOf(SANNE, "Best climbs", [3, 4]);
  await as(SANNE, "select public.my_list_note($1, 3, '  Bring   a jacket ')", [v.id]);
  await assert.rejects(as(TOM, "select public.my_list_note($1, 3, 'Hello')", [v.id]), /not a list of yours/);
  await assert.rejects(as(SANNE, "select public.my_list_note($1, 3, $2)", [v.id, "x".repeat(201)]), /under 200/);
  const changes = async () => (await as<{ c: { notes: unknown[] } }>(ADMIN, "select public.admin_list_changes($1) as c", [v.id]))[0].c.notes;
  assert.deepEqual(await changes(), [{ name: "Mont Ventoux", note: "Bring a jacket" }]);
  await as(ADMIN, "select public.admin_review_list($1, true)", [v.id]);
  assert.deepEqual(await changes(), []);
  await as(SANNE, "select public.my_list_note($1, 3, 'Go early')", [v.id]);
  assert.equal((await db.query("select review_state from public.lists where id = $1", [v.id])).rows[0].review_state, "waiting");
  assert.deepEqual(await changes(), [{ name: "Mont Ventoux", note: "Go early" }]);
  const edit = (await db.query("select max(id) as id from public.catalogue_edits where action = 'list_note'")).rows[0].id;
  await as(ADMIN, "select public.admin_undo($1)", [edit]);
  assert.equal((await db.query("select note from public.list_members where list_id = $1 and entity_id = 3", [v.id])).rows[0].note, "Bring a jacket");
});

test("an icon never sends a list back", options, async () => {
  const v = await makeOf(SANNE, "Best climbs", [3, 4]);
  await as(ADMIN, "select public.admin_review_list($1, true)", [v.id]);
  await as(SANNE, "select public.my_save_list($1, '{\"icon\": \"Bicycle\", \"hue\": \"food\"}')", [v.id]);
  assert.equal((await db.query("select review_state from public.lists where id = $1", [v.id])).rows[0].review_state, "approved");
  await assert.rejects(as(SANNE, "select public.my_save_list($1, '{\"icon\": \"<b>\"}')", [v.id]), /check constraint/);
});

test("a report reaches the back-end, taking a list down hides it from everyone but its maker, and can be undone", options, async () => {
  const v = await makeOf(SANNE, "Rude", [3]);
  await follow(TOM, v.id);
  await as(TOM, "select public.suggest('report', null, $1, 'It is rude', null, null)", [v.id]);
  await assert.rejects(as(SANNE, "select public.suggest('report', null, $1, 'Mine', null, null)", [v.id]), /somebody else made/);
  await assert.rejects(as(TOM, "select public.suggest('report', null, 1, 'Countries', null, null)"), /somebody else made/);
  assert.deepEqual(await notices(SANNE), []);
  const [{ q }] = await as<{ q: { suggestions: { id: string; kind: string }[] } }>(ADMIN, "select public.admin_queue() as q");
  assert.equal(q.suggestions[0].kind, "report");
  const [{ e }] = await as<{ e: string }>(ADMIN, "select public.admin_decide($1, true, $2, null) as e", [q.suggestions[0].id, json({ op: "take_down", id: v.id })]);
  assert.equal((await as(TOM, "select 1 from public.lists where id = $1", [v.id])).length, 0);
  assert.equal((await as(SANNE, "select 1 from public.lists where id = $1", [v.id])).length, 1);
  assert.deepEqual(await notices(SANNE), ["taken_down 1"]);
  await assert.rejects(as(SANNE, "select public.my_save_list($1, '{\"visibility\": \"public\"}')", [v.id]), /out of sight/);
  await assert.rejects(as(TOM, "select public.admin_take_down($1)", [v.id]), /./);
  await as(ADMIN, "select public.admin_undo($1)", [e]);
  assert.equal((await as(TOM, "select 1 from public.lists where id = $1", [v.id])).length, 1);
});

test("the maker hears about 10 followers once, about suggestions together, and about the check", options, async () => {
  const v = await makeOf(SANNE, "Best climbs", [3, 4]);
  await crowd(9, v.id);
  assert.deepEqual(await notices(SANNE), []);
  await follow(TOM, v.id);
  await as(TOM, "delete from public.list_follows where list_id = $1", [v.id]);
  await follow(TOM, v.id);
  assert.deepEqual(await notices(SANNE), ["followers 10"]);
  for (const x of ["Gavia", "Mortirolo"]) await as(TOM, "select public.suggest('missing', null, $1, $2, null, null)", [v.id, x]);
  await as(ADMIN, "select public.admin_review_list($1, true)", [v.id]);
  assert.deepEqual(await notices(SANNE), ["followers 10", "suggested 2", "approved 1"]);
  assert.deepEqual(await notices(TOM), []);
  await as(SANNE, "update public.notices set seen_at = now()");
  await assert.rejects(as(SANNE, "update public.notices set n = 1000"), /permission denied/);
  await assert.rejects(as(TOM, "insert into public.notices (user_id, list_id, kind) values ($1, $2, 'approved')", [TOM, v.id]), /permission denied/);
});

test("what followers did shows as totals from ten people, without private logs", options, async () => {
  const v = await makeOf(SANNE, "Best climbs", [3, 4]);
  const stats = async (who: string) => (await as<{ s: { followers: number; enough: boolean; rows: { name: string; n: number }[] } | null }>(who, "select public.my_list_stats($1) as s", [v.id]))[0].s;
  await crowd(9, v.id);
  assert.deepEqual([(await stats(SANNE))!.enough, (await stats(SANNE))!.rows], [false, []]);
  await crowd(1, v.id, 9);
  const s = (await stats(SANNE))!;
  assert.deepEqual([s.followers, s.enough, s.rows.map((r) => [r.name, r.n])], [10, true, [["Mont Ventoux", 5], ["Stelvio", 0]]]);
  assert.equal(await stats(TOM), null);
});

test("nearly the same things as a list of ours, or a part of one, are recognised", options, async () => {
  await db.query(`
    insert into public.catalogues (key, name, entity_type_id, size_class) values ('climbs', 'climbs', 2, 'finite');
    insert into public.lists (catalogue_id, name, slug, kind, is_official) values (2, 'Climbs', 'climbs', 'manual', true);
    insert into public.entities (entity_type_id, canonical_name, slug, source, natural_key) select 2, 'Climb ' || g, 'climb-' || g, 'x', 'c' || g from generate_series(1, 20) g;
    insert into public.containment_edges select id, case when natural_key::text in ('c1', 'c2', 'c3', 'c4', 'c5', 'c6') then 1 else 2 end, 'geographic' from public.entities where natural_key like 'c%' and source = 'x';
    insert into public.list_members (list_id, entity_id) select 2, id from public.entities where natural_key like 'c%' and source = 'x';
    select public.rebuild_containment_closure();
    select public.refresh_list_member_places();`);
  const ids = (await db.query("select id from public.entities where source = 'x' and natural_key like 'c%' order by id")).rows.map((r) => r.id as string);
  const same = async (list: string[]) => (await as<{ s: { name: string; part_name: string | null } | null }>(TOM, "select public.my_same_list($1) as s", [list]))[0].s;
  assert.deepEqual([(await same(ids.slice(0, 6)))?.name, (await same(ids.slice(0, 6)))?.part_name], ["Climbs", "France"]);
  assert.equal((await same(ids.slice(0, 5)))?.part_name, "France");
  assert.deepEqual([(await same(ids))?.name, (await same(ids))?.part_name], ["Climbs", null]);
  assert.equal(await same(ids.slice(0, 4)), null);
  assert.equal(await same(ids.slice(3, 12)), null);
});

test("your lists for a thing say where it is on; a list that was not approved leaves search but not its link", options, async () => {
  const v = await makeOf(SANNE, "Best climbs", [3]);
  await makeOf(SANNE, "Other climbs", [4]);
  await makeOf(TOM, "Of Tom", [3]);
  const [{ l }] = await as<{ l: { name: string; on: boolean }[] }>(SANNE, "select public.my_lists_for(3) as l");
  assert.deepEqual(l.map((x) => [x.name, x.on]), [["Other climbs", false], ["Best climbs", true]]);
  await as(ADMIN, "select public.admin_review_list($1, false)", [v.id]);
  assert.equal((await as(TOM, "select * from public.search_lists('best climbs')")).length, 0);
  assert.equal((await as(null, "select 1 from public.lists where id = $1", [v.id])).length, 1);
});

test("the maker reads and settles what others suggest, but never sees a report", options, async () => {
  const v = await makeOf(SANNE, "Best climbs", [3]);
  await as(TOM, "select public.suggest('missing', null, $1, 'Alpe d''Huez', null, null)", [v.id]);
  await as(TOM, "select public.suggest('report', null, $1, 'Rude', null, null)", [v.id]);
  const read = async (who: string) => (await as<{ s: { id: string; kind: string; value: string }[] }>(who, "select public.my_list_suggestions($1) as s", [v.id]))[0].s;
  assert.deepEqual((await read(SANNE)).map((x) => `${x.kind} ${x.value}`), ["missing Alpe d'Huez"]);
  assert.deepEqual(await read(TOM), []);
  const [{ id }] = await read(SANNE);
  await assert.rejects(as(TOM, "select public.my_settle_suggestion($1, true)", [id]), /already/);
  const report = (await db.query("select id from public.suggestions where kind = 'report' and list_id = $1", [v.id])).rows[0].id;
  await assert.rejects(as(SANNE, "select public.my_settle_suggestion($1, false)", [report]), /already/);
  await as(SANNE, "select public.my_settle_suggestion($1, true)", [id]);
  assert.deepEqual(await read(SANNE), []);
  assert.equal((await as<{ status: string }>(TOM, "select status from public.suggestions where kind = 'missing' and list_id = $1", [v.id]))[0].status, "accepted");
});

// Round three -----------------------------------------------------------------------------------------
type Own = { role: string; name: string; rows: { id: string; name: string; rank: number | null; off: boolean; by: string | null; mine: boolean; countries: string[] | null }[] };
type Shared = { name: string; mine: boolean; joined: boolean; page: { total: number; done: number; rows: { name: string; country: string | null; place: string | null }[] } } | null;
const sees = async (who: string | null, list: string) => (await as(who, "select 1 from public.lists where id = $1", [list])).length === 1;
const link = (list: string, kind: string, on = true) => call<string>(SANNE, "my_set_link($1, $2, $3)", list, kind, on);

test("a link shows a private list to anybody who has it, and to nobody else", options, async () => {
  const l = await make("Steep", [{ id: "3" }, { name: "Keutenberg" }]);
  const code = await link(l.id, "look");
  assert.equal(await link(l.id, "look"), code);
  const seen = await call<Shared>(null, "shared_list($1)", code);
  assert.deepEqual([seen!.name, seen!.page.rows.map((r) => r.name)], ["Steep", ["Keutenberg", "Mont Ventoux"]]);
  assert.equal(await sees(null, l.id), false);
  assert.equal(await sees(TOM, l.id), false);
  await assert.rejects(as(TOM, "select * from public.list_links"), /permission denied/);
  await assert.rejects(call(TOM, "my_set_link($1, 'look', true)", l.id), /not a list of yours/);
  await assert.rejects(call(null, "join_shared($1)", code), /permission denied/);
  assert.equal(await call(TOM, "my_list_links($1)", l.id), null);
  await link(l.id, "look", false);
  assert.equal(await call(null, "shared_list($1)", code), null);
  assert.notEqual(await link(l.id, "look"), code);
});

test("who follows through a link sees the list and counts on it, and leaves by unfollowing", options, async () => {
  const l = await make("Steep", [{ id: "3" }, { name: "Keutenberg" }]);
  await log(TOM, 3);
  assert.equal(await call(TOM, "join_shared($1)", await link(l.id, "look")), l.slug);
  assert.equal(await sees(TOM, l.id), true);
  assert.deepEqual((await names(TOM, l.id)).sort(), ["Keutenberg", "Mont Ventoux"]);
  assert.deepEqual(await counted(TOM, l.id), [1, 2]);
  await assertFresh();
  await assert.rejects(add(l.id, [{ id: "4" }], TOM), /not a list of yours/);
  assert.equal(await call(TOM, "my_own_list($1)", l.id), null);
  assert.deepEqual(await notices(SANNE), ["joined 1"]);
  await as(TOM, "delete from public.list_follows where list_id = $1", [l.id]);
  assert.equal(await sees(TOM, l.id), false);
  assert.equal((await as(TOM, "select 1 from public.entities where canonical_name = 'Keutenberg'")).length, 0);
});

const may = (list: string, person: string, change: boolean) => call(SANNE, "my_person_may($1, $2, $3)", list, person, change);
const befriend = async (a = SANNE, b = TOM) => {
  await call(a, "set_friend((select username from public.profiles where id = $1), 'add')", b);
  await call(b, "set_friend((select username from public.profiles where id = $1), 'add')", a);
};
const usernameOf = async (id: string) => (await db.query("select username from public.profiles where id = $1", [id])).rows[0].username as string;
const suggest = (list: string, kind: string, items: object[], who = TOM) => call<number>(who, "my_suggest_on($1, $2, $3)", list, kind, json(items));
type Idea = { id: string; kind: string; name: string; note: string | null; who: { name: string } | null };
const ideas = (who: string, list: string) => call<Idea[]>(who, "my_list_ideas($1)", list);
type Change = { id: string; action: string; n: number; name: string };
const changes = (who: string, list: string) => call<Change[]>(who, "my_list_changes($1)", list);

test("who joins starts by suggesting; who may change things changes what is on it, nothing else", options, async () => {
  const l = await make("Steep", [{ id: "3" }]);
  await call(TOM, "join_shared($1)", await link(l.id, "add"));
  assert.deepEqual(await notices(SANNE), ["joined 1"]);
  await assert.rejects(add(l.id, [{ id: "4" }], TOM), /not a list of yours/);
  await assert.rejects(call(TOM, "my_person_may($1, $2, true)", l.id, TOM), /not a list of yours/);
  await may(l.id, TOM, true);
  assert.equal(await add(l.id, [{ name: "Cauberg", country: "IT" }, { id: "4" }], TOM), 2);
  // The maker sees what was added, though it is hidden for everybody else.
  assert.deepEqual(await names(SANNE, l.id), ["Mont Ventoux", "Cauberg", "Stelvio"]);
  assert.equal((await as(ADMIN, "select 1 from public.entities where canonical_name = 'Cauberg'")).length, 0);
  const own = await call<Own>(SANNE, "my_own_list($1)", l.id), tom = await call<Own>(TOM, "my_own_list($1)", l.id);
  assert.deepEqual([own.role, tom.role], ["maker", "adder"]);
  assert.deepEqual(own.rows.map((r) => [r.off, r.by !== null]), [[true, false], [true, true], [true, true]]);
  assert.deepEqual(tom.rows.map((r) => [r.off, r.mine]), [[true, false], [true, true], [true, false]]);
  await assertFresh();
  await call(TOM, "my_list_note($1, 3, 'Go early')", l.id);
  await call(TOM, "my_list_move($1, 4, 1)", l.id);
  await call(TOM, "my_list_remove($1, 3)", l.id);
  assert.deepEqual(await names(SANNE, l.id), ["Stelvio", "Cauberg"]);
  await assert.rejects(save(l.id, { name: "Tom's" }, TOM), /not a list of yours/);
  await assert.rejects(call(TOM, "my_list_move($1, 4, null)", l.id), /not a list of yours/);
  await assert.rejects(call(TOM, "my_delete_list($1)", l.id), /not a list of yours/);
  await assert.rejects(as(TOM, "select * from public.list_changes"), /permission denied/);
  await may(l.id, TOM, false);
  await assert.rejects(call(TOM, "my_list_remove($1, 4)", l.id), /not a list of yours/);
  await call(SANNE, "my_remove_person($1, $2)", l.id, TOM);
  assert.equal(await sees(TOM, l.id), false);
  await assertFresh();
});

test("the maker puts back what others changed, and changes of their own are not kept", options, async () => {
  const l = await make("Steep", [{ id: "3", note: "Go early" }, { id: "4" }, { name: "Cauberg" }]);
  await call(TOM, "join_shared($1)", await link(l.id, "look"));
  await may(l.id, TOM, true);
  await call(SANNE, "my_list_move($1, 4, 1)", l.id);
  assert.deepEqual(await changes(SANNE, l.id), []);
  assert.deepEqual(await names(SANNE, l.id), ["Stelvio", "Mont Ventoux", "Cauberg"]);
  await call(TOM, "my_list_remove($1, 3)", l.id);
  await call(TOM, "my_list_move($1, $2, 1)", l.id, await idOf("Cauberg"));
  await call(TOM, "my_list_move($1, 4, 1)", l.id);
  await call(TOM, "my_list_move($1, 4, 2)", l.id);
  await add(l.id, [{ id: "5" }], TOM);
  await add(l.id, [{ name: "Keutenberg" }], TOM);
  await call(TOM, "my_list_note($1, 4, 'Cold')", l.id);
  const all = await changes(SANNE, l.id);
  assert.deepEqual(all.map((c) => [c.action, c.n, c.name]), [["note", 1, "Stelvio"], ["add", 2, "Jaws"], ["move", 1, "Stelvio"], ["off", 1, "Mont Ventoux"]]);
  assert.deepEqual(await changes(TOM, l.id), []);
  await assert.rejects(call(TOM, "my_put_back($1)", all[3].id), /not a list of yours/);
  for (const c of all) await call(SANNE, "my_put_back($1)", c.id);
  assert.deepEqual(await names(SANNE, l.id), ["Stelvio", "Mont Ventoux", "Cauberg"]);
  assert.deepEqual((await db.query("select e.canonical_name as n, rank, note from public.list_members m join public.entities e on e.id = m.entity_id where list_id = $1 and not excluded order by rank", [l.id])).rows,
    [{ n: "Stelvio", rank: 1, note: null }, { n: "Mont Ventoux", rank: 2, note: "Go early" }, { n: "Cauberg", rank: 3, note: null }]);
  assert.deepEqual(await changes(SANNE, l.id), []);
  await assertFresh();
});

test("an idea waits for the maker, who puts it on with one tap, and whoever had it hears about it", options, async () => {
  const l = await make("Steep", [{ id: "3" }, { id: "4" }]);
  await assert.rejects(suggest(l.id, "add", [{ id: "5" }]), /does not exist/);
  await call(TOM, "join_shared($1)", await link(l.id, "look"));
  await db.query("update public.notices set seen_at = now()");
  assert.equal(await suggest(l.id, "add", [{ id: "5" }, { name: "Cauberg", lat: 50.9, lng: 5.8, note: "Steep one" }, { id: "3" }]), 2);
  assert.equal(await suggest(l.id, "add", [{ id: "5" }, { name: "Cauberg" }]), 0);
  assert.equal(await suggest(l.id, "off", [{ id: "4" }]), 1);
  assert.equal(await suggest(l.id, "tip", [{ id: "3", note: "Go early" }]), 1);
  assert.equal(await suggest(l.id, "tip", [{ id: "3", note: "Go late" }]), 1);
  await assert.rejects(suggest(l.id, "off", [{ id: "5" }]), /not on this list/);
  await assert.rejects(suggest(l.id, "add", [{ id: "5" }], SANNE), /your own list/);
  assert.deepEqual((await notices(SANNE)).sort(), ["joined 1", "suggested 4"]);
  const got = await ideas(SANNE, l.id);
  assert.deepEqual(got.map((i) => [i.kind, i.name, i.note]), [["add", "Jaws", null], ["add", "Cauberg", "Steep one"], ["off", "Stelvio", null], ["tip", "Mont Ventoux", "Go late"]]);
  assert.ok(got[0].who);
  assert.equal((await ideas(TOM, l.id))[0].who, null);
  assert.deepEqual(await ideas(ADMIN, l.id), []);
  await assert.rejects(call(TOM, "my_settle_idea($1, true)", got[0].id), /not a list of yours/);
  await call(TOM, "my_drop_idea($1)", got[0].id);
  await assert.rejects(call(SANNE, "my_settle_idea($1, true)", got[0].id), /took this idea back/);
  await call(SANNE, "my_settle_idea($1, true)", got[1].id);
  await call(SANNE, "my_settle_idea($1, false)", got[2].id);
  await call(SANNE, "my_settle_idea($1, true)", got[3].id);
  await assert.rejects(call(SANNE, "my_settle_idea($1, true)", got[3].id), /already/);
  assert.deepEqual(await names(TOM, l.id), ["Mont Ventoux", "Stelvio", "Cauberg"]);
  assert.deepEqual((await db.query("select note from public.list_members where list_id = $1 and note is not null order by note", [l.id])).rows.map((r) => r.note), ["Go late", "Steep one"]);
  assert.deepEqual((await call<Own>(SANNE, "my_own_list($1)", l.id)).rows.map((r) => r.by !== null), [false, false, true]);
  assert.deepEqual((await notices(TOM)).sort(), ["not_used 1", "used 2"]);
  assert.equal((await call<{ suggestions: unknown[] }>(ADMIN, "admin_queue()")).suggestions.length, 0);
  await assertFresh();
});

test("a list for friends shows to friends only, also on the profile, and goes when they are no friends any more", options, async () => {
  const l = await make("Steep", [{ id: "3" }, { name: "Keutenberg" }]);
  await log(SANNE, 3); await log(SANNE, (await idOf("Keutenberg"))!);
  await save(l.id, { visibility: "friends" });
  assert.deepEqual([await sees(TOM, l.id), await sees(null, l.id)], [false, false]);
  await befriend();
  assert.deepEqual([await sees(TOM, l.id), await sees(ADMIN, l.id), await sees(null, l.id)], [true, false, false]);
  assert.deepEqual((await names(TOM, l.id)).sort(), ["Keutenberg", "Mont Ventoux"]);
  const page = (who: string) => usernameOf(SANNE).then((u) => call<{ rows: { name: string; done: number; total: number }[] }>(who, "profile_page($1)", u));
  assert.deepEqual((await page(TOM)).rows.map((r) => [r.name, r.done, r.total]), [["Steep", 2, 2]]);
  assert.equal((await page(ADMIN))?.rows?.length ?? 0, 0);
  assert.equal(json(await call(ADMIN, "explore_lists()")).includes("Steep"), false);
  assert.equal(await suggest(l.id, "add", [{ id: "4" }]), 1);
  await assert.rejects(add(l.id, [{ id: "4" }], TOM), /not a list of yours/);
  await follow(TOM, l.id);
  // Back to private: a friend keeps a copy without a maker. For everyone and then for friends: only strangers get one.
  await save(l.id, { visibility: "public" });
  await follow(ADMIN, l.id);
  await save(l.id, { visibility: "friends" });
  const copies = async (who: string) => (await as(who, "select 1 from public.list_follows f join public.lists x on x.id = f.list_id and x.left_at is not null where user_id = $1", [who])).length;
  assert.deepEqual([await copies(TOM), await copies(ADMIN)], [0, 1]);
  await call(SANNE, "set_friend($1, 'remove')", await usernameOf(TOM));
  assert.equal(await sees(TOM, l.id), false);
  assert.equal((await db.query("select 1 from public.list_follows where user_id = $1 and list_id = $2", [TOM, l.id])).rowCount, 0);
  await assertFresh();
});

test("a maker asks friends to help, and only friends", options, async () => {
  const l = await make("Steep", [{ id: "3" }]);
  const ask = async () => call<number>(SANNE, "my_ask_friends($1, $2)", l.id, [await usernameOf(TOM), await usernameOf(ADMIN)]);
  assert.equal(await ask(), 0);
  await befriend();
  assert.equal(await ask(), 1);
  assert.equal(await ask(), 0);
  assert.deepEqual(await notices(TOM), ["invited 1"]);
  assert.equal(await sees(TOM, l.id), true);
  assert.equal((await db.query("select 1 from public.list_follows where user_id = $1", [TOM])).rowCount, 0);
  await assert.rejects(call(TOM, "my_ask_friends($1, $2)", l.id, []), /not a list of yours/);
  await call(TOM, "set_friend($1, 'remove')", await usernameOf(SANNE));
  assert.equal(await sees(TOM, l.id), false);
});

test("invited people stay when a public list goes private, and keep a copy when it is removed", options, async () => {
  const l = await make("Steep", [{ id: "3" }, { id: "4" }], true);
  await call(TOM, "join_shared($1)", await link(l.id, "add"));
  await follow(ADMIN, l.id);
  await db.query("insert into public.list_part_choices (user_id, list_id, part_id, shown) select u, $1, 1, true from unnest($2::uuid[]) u", [l.id, [ADMIN, TOM]]);
  await save(l.id, { visibility: "private" });
  assert.deepEqual([await sees(TOM, l.id), await sees(ADMIN, l.id)], [true, false]);
  assert.equal((await as(ADMIN, "select 1 from public.list_follows f join public.lists l on l.id = f.list_id and l.left_at is not null where user_id = $1", [ADMIN])).length, 1);
  // The parts chosen for Home follow the list each of them sees now.
  assert.deepEqual((await db.query("select c.user_id, l.left_at is not null as copy from public.list_part_choices c join public.lists l on l.id = c.list_id where c.user_id = any($1::uuid[]) and c.part_id = 1 order by copy", [[ADMIN, TOM]])).rows,
    [{ user_id: TOM, copy: false }, { user_id: ADMIN, copy: true }]);
  await call(SANNE, "my_delete_list($1)", l.id);
  assert.equal((await as(TOM, "select 1 from public.list_follows f join public.lists l on l.id = f.list_id and l.left_at is not null where user_id = $1", [TOM])).length, 1);
  await assertFresh();
});

test("a list that was taken out of sight has no working links", options, async () => {
  const l = await make("Steep", [{ id: "3" }], true);
  const code = await link(l.id, "add");
  await call(TOM, "join_shared($1)", code);
  await call(ADMIN, "admin_take_down($1)", l.id);
  assert.equal(await call(null, "shared_list($1)", code), null);
  assert.equal(await sees(TOM, l.id), false);
  await assert.rejects(add(l.id, [{ id: "4" }], TOM), /not a list of yours/);
  await assert.rejects(call(ADMIN, "join_shared($1)", code), /does not work/);
});

test("new things can come with a place, a category and a line, and the same place is not made twice", options, async () => {
  const cafe = { name: "Cafe Central", type: "climb", lat: 48.21, lng: 16.365, country: "it", city: "Vienna", address: "Herrengasse 14", osm: "N123", note: "Go  early" };
  const l = await make("Coffee", [cafe, { ...cafe }, { name: "Cafe Central", lat: 41.9, lng: 12.5, country: "IT", city: "Rome" }], false, "other");
  const rows = (await db.query("select e.id, e.lat, e.attributes, t.key, m.note from public.list_members m join public.entities e on e.id = m.entity_id join public.entity_types t on t.id = e.entity_type_id where list_id = $1 order by ordinal", [l.id])).rows;
  assert.deepEqual(rows.map((r) => [r.lat, r.attributes.city, r.key, r.note]), [[48.21, "Vienna", "climb", "Go early"], [41.9, "Rome", "other", null]]);
  await assertFresh();
  const again = await make("More coffee", [cafe]);
  assert.equal((await db.query("select entity_id from public.list_members where list_id = $1", [again.id])).rows[0].entity_id, rows[0].id);
  // Another name behind the same id is another thing: nobody can put words in somebody else's place.
  await save(l.id, { visibility: "public" });
  const same = await make("Tom", [cafe], false, "climb", TOM), other = await make("Tom two", [{ ...cafe, name: "Rude words" }], false, "climb", TOM);
  const first = async (id: string) => (await db.query("select entity_id from public.list_members where list_id = $1", [id])).rows[0].entity_id;
  assert.equal(await first(same.id), rows[0].id);
  assert.notEqual(await first(other.id), rows[0].id);
  for (const bad of [{ lat: 91, lng: 0 }, { lat: 5 }, { osm: "x" }, { note: "x".repeat(201) }, { address: "x".repeat(201) }])
    await assert.rejects(add(l.id, [{ name: "Bad", ...bad }]), /not on the map|Unknown place|under 200|too long/);
  await assert.rejects(call(TOM, "my_save_thing($1, $2)", rows[0].id, json({ place: [1, 1] })), /Others use this/);
});

test("a place out of our files is one thing for everybody who adds it, and says what it is", options, async () => {
  const yoga = { name: "Svaha Yoga", lat: 52.369, lng: 4.891, country: "NL", city: "Amsterdam", address: "Begijnensteeg 1", overture: "6e31cfeb52", kind: "yoga studio" };
  const l = await make("Yoga", [yoga], true, "other"), first = async (id: string) => (await db.query("select entity_id from public.list_members where list_id = $1", [id])).rows[0].entity_id;
  const thing = (await db.query("select attributes from public.entities where id = $1", [await first(l.id)])).rows[0].attributes;
  assert.deepEqual([thing.overture, thing.kind], ["6e31cfeb52", "yoga studio"]);
  assert.equal((await call<{ rows: { kind: string }[] }>(SANNE, "my_own_list($1)", l.id)).rows[0].kind, "yoga studio");
  const same = await make("Tom", [yoga], false, "other", TOM), other = await make("Tom two", [{ ...yoga, name: "Rude words" }], false, "other", TOM);
  assert.equal(await first(same.id), await first(l.id));
  assert.notEqual(await first(other.id), await first(l.id));
  for (const bad of [{ overture: "x" }, { kind: "x".repeat(61) }]) await assert.rejects(add(l.id, [{ name: "Bad", ...bad }]), /Unknown place/);
});

test("your logs come out page by page, only yours, with what they are about", options, async () => {
  for (const e of [3, 4, 5]) await log(SANNE, e);
  await log(TOM, 3);
  await db.query("update public.logs set occurred_on = '2024-01-01', occurred_precision = 'year', rating = 9 where entity_id = 4");
  await db.query("insert into public.log_companions (log_id, companion_name) select id, 'Mum' from public.logs where entity_id = 4");
  type Out = { id: string; name: string; category: string; countries: string[] | null; day: string | null; prec: string; rating: number | null; with: string[] | null };
  const page = (after: string, n: number, who = SANNE) => call<Out[]>(who, "my_logs_export($1, $2)", after, n);
  const one = await page("0", 2);
  assert.deepEqual(one.map((l) => [l.name, l.category, l.countries]), [["Mont Ventoux", "Climb", ["France"]], ["Stelvio", "Climb", ["Italy"]]]);
  assert.deepEqual([one[1].day, one[1].prec, one[1].rating, one[1].with], ["2024-01-01", "year", 9, ["Mum"]]);
  assert.deepEqual((await page(one[1].id, 2)).map((l) => l.name), ["Jaws"]);
  assert.equal((await page("0", 1000, TOM)).length, 1);
  await assert.rejects(() => page("0", 2, null as unknown as string), /permission denied/);
});

test("an account goes with everything of it, and followers keep the lists", options, async () => {
  const open = await make("Sanne's climbs", [{ id: "3" }, { name: "Keutenberg" }], true);
  await make("Just mine", [{ name: "Back garden" }]);
  const toms = await make("Tom's list", [{ id: "4" }], false, "climb", TOM);
  await as(TOM, "insert into public.list_follows (user_id, list_id) values ($1, $2)", [TOM, open.id]);
  await log(SANNE, 3);
  await log(TOM, 3);
  await log(SANNE, (await idOf("Back garden"))!);
  // Something Sanne put on Tom's private list, and a visit of Tom's with Sanne.
  await db.query("insert into public.entities (entity_type_id, canonical_name, slug, source, status, created_by) values (2, 'Cauberg', 'cauberg', 'pinpoint', 'draft', $1)", [SANNE]);
  await db.query("insert into public.list_members (list_id, entity_id) values ($1, $2)", [toms.id, await idOf("Cauberg")]);
  await db.query("insert into public.log_companions (log_id, companion_user_id, companion_name) select id, $1, 'Sanne' from public.logs where user_id = $2", [SANNE, TOM]);
  await as(SANNE, "insert into public.list_follows (user_id, list_id) values ($1, 1) on conflict do nothing", [SANNE]);

  await as(SANNE, "select public.my_set_place(1)");
  assert.equal((await db.query("select 1 from public.profile_places where user_id = $1", [SANNE])).rowCount, 1);

  await assert.rejects(() => call(null, "my_delete_account()"), /permission denied/);
  await assert.rejects(() => call(ADMIN, "my_delete_account()"), /admin/);
  await call(SANNE, "my_delete_account()");

  // Every column in the database that names a person, so a new table can't be forgotten.
  const columns = (await db.query<{ t: string; c: string }>(`
    select f.conrelid::regclass::text as t, a.attname as c from pg_constraint f join pg_attribute a on a.attrelid = f.conrelid and a.attnum = f.conkey[1]
    where f.contype = 'f' and f.confrelid in ('auth.users'::regclass, 'public.profiles'::regclass)`)).rows;
  assert.ok(columns.length > 15);
  for (const { t, c } of [...columns, { t: "auth.users", c: "id" }]) {
    assert.equal((await db.query(`select 1 from ${t} where ${c} = $1`, [SANNE])).rowCount, 0, `${t}.${c}`);
  }
  assert.equal(await idOf("Back garden"), undefined, "nobody else had it");
  const copy = (await as<{ list_id: string }>(TOM, "select list_id from public.list_follows where list_id not in (1, $1)", [toms.id]))[0].list_id;
  assert.deepEqual(await names(TOM, copy), ["Mont Ventoux", "Keutenberg"]);
  assert.deepEqual((await names(TOM, toms.id)).sort(), ["Cauberg", "Stelvio"]);
  assert.equal(Number((await db.query("select count(*) as n from public.logs where user_id = $1", [TOM])).rows[0].n), 1);
});

test("a maker chooses whether counts show a total, and an approved list stays approved", options, async () => {
  const l = await make("Swims", [{ id: "3" }], true);
  const total = async () => (await call<{ show_total: boolean | null }>(SANNE, "my_own_list($1)", l.id)).show_total;
  assert.equal(await total(), null);
  await db.query("update public.lists set review_state = 'approved' where id = $1", [l.id]);
  await save(l.id, { show_total: false });
  assert.equal(await total(), false);
  await save(l.id, { show_total: true });
  assert.equal(await total(), true);
  await save(l.id, { show_total: null });
  assert.equal(await total(), null);
  assert.equal(await review(l.id), "approved");
  await assert.rejects(save(l.id, { show_total: false }, TOM));
});

test("a maker says which category a list stands under, and a copy keeps it", options, async () => {
  const l = await make("Stadiums for rugby", [{ id: "3" }], true);
  const under = async (id: string) => (await call<{ under: string | null }>(SANNE, "my_own_list($1)", id)).under;
  assert.equal(await under(l.id), null);
  await save(l.id, { under: "film" });
  assert.equal(await under(l.id), "film");
  await assert.rejects(save(l.id, { under: "nothing" }));
  const copy = await call<{ id: string }>(SANNE, "my_copy_list($1)", l.id);
  assert.equal(await under(copy.id), "film");
  await save(l.id, { under: null });
  assert.equal(await under(l.id), null);
});

const newList = (who: string, name: string, ids: string[]) => make(name, ids.map((id) => ({ id })), false, "climb", who);
type Look = { closed?: { id: string; name: string }[]; twice?: { id: string }[][]; new?: { id: string; name: string }[]; from?: { name: string } };
const look = (who: string, list: string) => call<Look>(who, "my_list_look($1)", list);
const looked = (list: string, kind: string, ids: string[], who = SANNE) => call(who, "my_looked($1, $2, $3)", list, kind, ids);

test("the maker sees what closed, what is on it twice and what is new on the list it was copied from, until they settle it", options, async () => {
  const l = await newList(SANNE, "Climbs", ["3", "4"]);
  assert.deepEqual(await look(SANNE, l.id), {});
  assert.deepEqual(await call(SANNE, "my_lists_to_look()"), []);
  await db.query("update public.entities set attributes = attributes || '{\"closed\": \"2019\"}' where id = 4");
  assert.deepEqual((await look(SANNE, l.id)).closed?.map((x) => x.name), ["Stelvio"]);
  assert.deepEqual(await look(TOM, l.id), {});
  assert.deepEqual(await call(SANNE, "my_lists_to_look()"), [l.id]);
  await assert.rejects(looked(l.id, "closed", ["4"], TOM), /not a list of yours/);
  await looked(l.id, "closed", ["4"]);
  assert.deepEqual(await look(SANNE, l.id), {});
  // Announced for later is open, so nothing to look at yet.
  await db.query("update public.entities set attributes = attributes || '{\"closed\": \"2999\"}' where id = 3");
  assert.deepEqual(await look(SANNE, l.id), {});
  // The same name twice; one with another year is something else.
  const double = async (year: string | null) => {
    const { rows } = await db.query("insert into public.entities (entity_type_id, canonical_name, slug, source, attributes) values (2, 'Stelvio', 'stelvio-' || gen_random_uuid(), 'x', $1) returning id::text", [json(year ? { year } : {})]);
    await call(SANNE, "my_list_put($1, $2)", l.id, json([{ id: rows[0].id }]));
    return rows[0].id as string;
  };
  const b = await double(null);
  assert.deepEqual((await look(SANNE, l.id)).twice?.map((p) => p.map((x) => x.id)), [["4", b]]);
  await looked(l.id, "twice", [b, "4"]);
  assert.deepEqual(await look(SANNE, l.id), {});

  // A copy of Pinpoint's own list: new there is new for you, once.
  const copy = await call<{ id: string }>(SANNE, "my_copy_list(1)");
  assert.deepEqual(await look(SANNE, copy.id), {});
  await db.query("insert into public.entities (entity_type_id, canonical_name, slug, source, natural_key) values (1, 'Spain', 'spain', 'iso3166', 'ES'), (1, 'Malta', 'malta', 'iso3166', 'MT')");
  await db.query("insert into public.list_members (list_id, entity_id) select 1, id from public.entities where slug in ('spain', 'malta')");
  const got = await look(SANNE, copy.id);
  assert.deepEqual([got.new?.map((x) => x.name), got.from?.name], [["Malta", "Spain"], "Countries"]);
  await looked(copy.id, "new", [got.new![0].id]);
  await call(SANNE, "my_list_put($1, $2)", copy.id, json([{ id: got.new![1].id }]));
  assert.deepEqual(await look(SANNE, copy.id), {});
  // Something you took off yourself doesn't come back as new.
  await call(SANNE, "my_list_remove($1, 1)", copy.id);
  assert.deepEqual(await look(SANNE, copy.id), {});
});

test("a list goes to somebody who helps: they become the maker, the old one leaves", options, async () => {
  const l = await newList(SANNE, "Climbs", ["3"]);
  await assert.rejects(call(SANNE, "my_give_list($1, $2)", l.id, TOM), /help/);
  const code = await call<string>(SANNE, "my_set_link($1, 'look', true)", l.id);
  await call(TOM, "join_shared($1)", code);
  await call(SANNE, "my_list_put($1, $2)", l.id, json([{ name: "Our hill" }]));
  await assert.rejects(call(TOM, "my_give_list($1, $2)", l.id, TOM), /not a list of yours/);
  const photo = `${SANNE}/${l.id}/11111111-1111-1111-1111-111111111111.webp`;
  await db.query("insert into storage.objects (bucket_id, name) values ('list-photos', $1)", [photo]);
  await call(SANNE, "my_list_photo($1, 3, $2, 800, 600)", l.id, photo);
  await call(SANNE, "my_give_list($1, $2)", l.id, TOM);
  const own = await call<{ role: string; things: number; rows: { name: string; photos: { id: string }[] }[] }>(TOM, "my_own_list($1)", l.id);
  assert.deepEqual([own.role, own.things], ["maker", 2]);
  assert.equal(await call(SANNE, "my_own_list($1)", l.id), null);
  assert.equal((await as(SANNE, "select 1 from public.list_follows where list_id = $1", [l.id])).length, 0);
  assert.equal((await as(TOM, "select 1 from public.list_follows where list_id = $1", [l.id])).length, 1);
  assert.deepEqual(await notices(TOM), ["given 1"]);
  // What only the old maker had stays readable for the new one.
  assert.equal((await as(TOM, "select 1 from public.entities where canonical_name = 'Our hill'")).length, 1);
  // The new maker may take the photo off, also its file, which is in the folder of the old one.
  await db.query("alter table storage.objects enable row level security; grant select, delete on storage.objects to authenticated; grant usage on schema storage to authenticated");
  assert.equal((await as(TOM, "delete from storage.objects where name = $1 returning name", [photo])).length, 0);
  await call(TOM, "my_list_photo_off($1)", own.rows.find((r) => r.photos.length)!.photos[0].id);
  assert.equal((await as(TOM, "delete from storage.objects where name = $1 returning name", [photo])).length, 1);
});

test("a no says why, and new things we doubt wait apart from their list", options, async () => {
  const l = await newList(SANNE, "Climbs", ["3"]);
  await call(SANNE, "my_list_put($1, $2)", l.id, json([{ name: "Nowhere hill", type: "climb" }, { name: "Cauberg", type: "climb", lat: 50.86, lng: 5.83 }, { name: "Stelvio", type: "climb", lat: 46.52, lng: 10.45 }]));
  await save(l.id, { visibility: "public" });
  const ask = () => db.query("update public.lists set review_state = 'waiting' where id = $1", [l.id]);
  await ask();
  await call(ADMIN, "admin_review_list($1, false, 'The name is not clear')", l.id);
  assert.equal((await call<{ reason: string }>(SANNE, "my_own_list($1)", l.id)).reason, "The name is not clear");
  assert.equal((await as<{ reason: string }>(SANNE, "select reason from public.notices where kind = 'declined'"))[0].reason, "The name is not clear");
  await ask();
  type Doubt = { id: string; name: string; doubts: { no_place: boolean; same: { name: string }[] } | null };
  const changes = await call<{ new: Doubt[] }>(ADMIN, "admin_list_changes($1)", l.id);
  assert.deepEqual(changes.new.map((x) => [x.name, x.doubts?.no_place ?? null, x.doubts?.same.length ?? null]), [["Cauberg", null, null], ["Nowhere hill", true, 0], ["Stelvio", false, 1]]);
  await call(ADMIN, "admin_review_list($1, true)", l.id);
  const queue = async () => (await call<{ things: Doubt[] }>(ADMIN, "admin_queue()")).things;
  const waits = await queue();
  assert.deepEqual(waits.map((x) => x.name).sort(), ["Nowhere hill", "Stelvio"]);
  const id = (n: string) => waits.find((x) => x.name === n)!.id;
  await assert.rejects(call(TOM, "admin_settle_thing($1, true)", id("Stelvio")), /admin|allowed|back-end/i);
  const edit = await call(ADMIN, "admin_settle_thing($1, true)", id("Stelvio"));
  assert.deepEqual((await queue()).map((x) => x.name), ["Nowhere hill"]);
  await call(ADMIN, "admin_undo($1)", edit);
  assert.equal((await queue()).length, 2);
  await call(ADMIN, "admin_merge($1, 4)", id("Stelvio"));
  await call(ADMIN, "admin_settle_thing($1, false)", id("Nowhere hill"));
  assert.deepEqual(await queue(), []);
});

test("addresses: what has no place yet, and many at once, only on things you made", options, async () => {
  const [{ made }] = await as<{ made: { id: string } }>(SANNE, `select public.my_new_list('Best bars', 'other', '[{"name": "Bar one"}, {"name": "Bar two"}, {"id": 3}]'::jsonb, false, '{}', '{}'::jsonb) as made`);
  const open = async (who: string | null) => (await as<{ r: { placed: number; things: { id: string; name: string }[] } | null }>(who, "select public.my_unplaced($1) as r", [made.id]))[0].r;
  const first = await open(SANNE);
  assert.deepEqual(first?.things.map((t) => t.name).sort(), ["Bar one", "Bar two"]);
  assert.equal(await open(TOM), null);
  await assert.rejects(open(null), /permission denied/);
  const put = (who: string, items: object[]) => as<{ n: number }>(who, "select public.my_place_things($1, $2) as n", [made.id, JSON.stringify(items)]);
  const one = { id: first!.things[0].id, lat: 45.76, lng: 4.83, address: "Rue 1", city: "Lyon", country: "fr" };
  await assert.rejects(put(TOM, [one]));
  await assert.rejects(put(SANNE, [{ ...one, id: "3" }]), /Others use/);
  await assert.rejects(put(SANNE, [{ ...one, lat: 145 }]), /not on the map/);
  assert.equal((await put(SANNE, [one]))[0].n, 1);
  assert.equal((await open(SANNE))?.things.length, 1);
  const { rows } = await db.query("select e.attributes ->> 'city' as city, public.thing_countries(e.id)::text as c, m.lat from public.entities e join public.list_members m on m.entity_id = e.id where e.id = $1", [one.id]);
  assert.equal(rows[0].city, "Lyon");
  assert.equal(rows[0].lat, 45.76);
});

test("made by you: every list with who sees it, its followers and what there is to answer, for its maker only", options, async () => {
  type Made = { id: string; name: string; sees: string; things: number; followers: number; fresh: number; home: boolean; ideas?: unknown[]; look?: { closed?: unknown[] } };
  const made = (who: string) => call<Made[]>(who, "my_made_lists()"), count = (who: string) => call<{ lists: number; todo: number }>(who, "my_made_count()");
  assert.deepEqual([await made(SANNE), await count(SANNE)], [[], { lists: 0, todo: 0 }]);
  const secret = await newList(SANNE, "Secret", ["3"]), l = await make("Steep", [{ id: "3" }, { id: "4" }]);
  await call(TOM, "join_shared($1)", await link(l.id, "look"));
  await suggest(l.id, "add", [{ id: "5" }]);
  await db.query("update public.entities set attributes = attributes || '{\"closed\": \"2019\"}' where id = 4");
  const got = await made(SANNE), steep = got.find((x) => x.id === l.id)!, mine = got.find((x) => x.id === secret.id)!;
  assert.deepEqual([steep.followers, steep.fresh, steep.things, steep.ideas?.length, steep.look?.closed?.length], [1, 1, 2, 1, 1]);
  assert.deepEqual([mine.sees, mine.followers, mine.things, mine.ideas, mine.look], ["private", 0, 1, undefined, undefined]);
  assert.deepEqual(await count(SANNE), { lists: 2, todo: 2 });
  // Helping with a list or following it doesn't make it yours, and nobody gets in without an account.
  assert.deepEqual([await made(TOM), await count(TOM)], [[], { lists: 0, todo: 0 }]);
  await assert.rejects(as(null, "select public.my_made_lists()"), /permission denied/);
});

test("names: your own drafts are said to be yours", options, async () => {
  await as(SANNE, `select public.my_new_list('Birds', 'other', '[{"name": "Kingfisher"}]'::jsonb, false, '{}', '{}'::jsonb)`);
  const [{ r }] = await as<{ r: { exact: { name: string; mine: boolean }[] | null }[] }>(SANNE, "select public.my_match(array['kingfisher', 'jaws']) as r");
  assert.deepEqual(r.map((n) => n.exact?.map((x) => x.mine)), [[true], [false]]);
  const [{ r: other }] = await as<{ r: { exact: unknown }[] }>(TOM, "select public.my_match(array['kingfisher']) as r");
  assert.equal(other[0].exact, null);
});

test("a spreadsheet: many logs at once, and the same lines again change nothing", options, async () => {
  await db.query("update public.entity_types set repeatable = true");
  const l = await make("Whiskies", [], false, "other");
  const on = (o: string | null, rating: number | null = null) => ({ status: "logged", on: o, precision: o ? "day" : "unknown", rating, note: null, mode: "default", visibility: "friends", fields: {}, with: [], price: null });
  const rows = [{ name: "Talisker 10", note: "Smoky", logs: [on("2026-02-03", 8), on("2025-01-01")] }, { name: "Oban 14", address: "Stafford St", logs: [on(null)] }, { name: "Springbank 10" }, { id: "3", logs: [on("2024-07-01", 9)] }];
  const bring = (who = SANNE) => call<{ n: number; ids: string[] }>(who, "my_bring_in($1, $2)", l.id, json(rows));
  const logs = async () => (await db.query("select e.canonical_name as n, l.occurred_on::text as d, l.rating as r from public.logs l join public.entities e on e.id = l.entity_id where l.user_id = $1 order by 1, 2", [SANNE])).rows.map((r) => [r.n, r.d, r.r]);
  // A wish becomes the visit, a bare tick gets the date.
  await log(SANNE, 3, "wishlisted");
  assert.equal((await bring()).n, 4);
  const all = [["Mont Ventoux", "2024-07-01", 9], ["Oban 14", null, null], ["Talisker 10", "2025-01-01", null], ["Talisker 10", "2026-02-03", 8]];
  assert.deepEqual(await logs(), all);
  assert.equal((await bring()).n, 0);
  assert.deepEqual(await logs(), all);
  assert.deepEqual(await names(SANNE, l.id), ["Talisker 10", "Oban 14", "Springbank 10", "Mont Ventoux"]);
  assert.equal((await db.query("select 1 from public.list_log_fields where list_id = $1 and field_key = 'rating'", [l.id])).rowCount, 1);
  assert.deepEqual((await call<{ things: object[] }>(SANNE, "my_unplaced($1)", l.id)).things.find((t) => (t as { name: string }).name === "Oban 14"), { id: await idOf("Oban 14"), name: "Oban 14", address: "Stafford St" });
  await assert.rejects(bring(TOM), /not a list/);
  // Somebody else's own thing can't be logged by its number.
  assert.equal(await call(TOM, "my_log_many($1)", json([{ entity: await idOf("Oban 14"), on: null, rating: 3 }])), 0);
  // What is there stays: a rating only fills an empty one.
  await call(SANNE, "my_log_many($1)", json([{ entity: 3, on: "2024-07-01", precision: "day", rating: 2 }, { entity: await idOf("Oban 14"), on: null, rating: 7 }]));
  assert.deepEqual((await logs()).slice(0, 2), [["Mont Ventoux", "2024-07-01", 9], ["Oban 14", null, 7]]);
  // The same file with its dates this time: the visit without one gets it.
  await call(SANNE, "my_log_many($1)", json([{ entity: await idOf("Oban 14"), on: "2026-05-01", precision: "day", rating: 7 }]));
  assert.deepEqual((await logs()).filter((x) => x[0] === "Oban 14"), [["Oban 14", "2026-05-01", 7]]);
  await assertFresh();
});

test("a new list out of a spreadsheet takes hundreds of logs along", options, async () => {
  const day = (i: number) => new Date(Date.UTC(2020, 0, 1 + i)).toISOString().slice(0, 10);
  const l = await make("Birds I saw", Array.from({ length: 300 }, (_, i) => ({ name: `Bird ${i}`, logs: [{ status: "logged", on: day(i), precision: "day", rating: null }] })), false, "other");
  assert.deepEqual(await counted(SANNE, l.id), [300, 300]);
  assert.equal((await db.query("select count(distinct occurred_on)::int as n from public.logs where user_id = $1", [SANNE])).rows[0].n, 300);
});

type Shown = { shown: boolean | null; people: { id: string; mine: boolean; done: number | null }[]; ticks: Record<string, string[]> } | null;
test("a list done together shows who ticked what, only to those on it and only of who wants that", options, async () => {
  const l = await make("Climbs we want", [{ id: "3" }, { id: "4" }, { name: "Keutenberg" }]);
  const own = (await idOf("Keutenberg"))!;
  const see = (who: string) => call<Shown>(who, "my_together($1, $2)", l.id, [3, 4, own]);
  await log(SANNE, 3);
  assert.equal(await see(SANNE), null);
  // Who was on it before keeps their ticks to themselves until they say otherwise.
  await call(ADMIN, "join_shared($1)", await link(l.id, "look"));
  await log(ADMIN, 4);
  await assert.rejects(call(TOM, "my_do_together($1, true)", l.id), /not a list of yours/);
  await call(SANNE, "my_do_together($1, true)", l.id);
  await call(TOM, "join_shared($1)", await link(l.id, "look"));
  await log(TOM, 3); await log(TOM, own);
  const seen = (await see(SANNE))!;
  assert.equal(seen.shown, true);
  assert.deepEqual(Object.fromEntries(seen.people.map((p) => [p.id, p.done])), { [SANNE]: null, [ADMIN]: null, [TOM]: 2 });
  assert.deepEqual(seen.ticks, { 3: [TOM], [own]: [TOM] });
  assert.deepEqual((await see(TOM))!.ticks, { 3: [SANNE] });
  assert.equal((await see(ADMIN))!.shown, null);
  // Everybody on it may change things at once.
  assert.deepEqual((await db.query("select bool_and(can_add) as a from public.list_people where list_id = $1", [l.id])).rows, [{ a: true }]);
  // A private log shows no face.
  await db.query("update public.logs set visibility = 'private' where user_id = $1 and entity_id = 3", [TOM]);
  assert.deepEqual((await see(SANNE))!.ticks, { [own]: [TOM] });
  await db.query("update public.user_list_settings set ticks_shown = false where user_id = $1 and list_id = $2", [TOM, l.id]);
  assert.deepEqual((await see(SANNE))!.ticks, {});
  // Off again: nobody sees anything of the others.
  await call(SANNE, "my_do_together($1, false)", l.id);
  assert.equal(await see(TOM), null);
});
test("a list two friends only follow says nothing about the other", options, async () => {
  const l = await make("Open climbs", [{ id: "3" }, { id: "4" }], true);
  await as(TOM, "insert into public.list_follows (user_id, list_id) values ($1, $2)", [TOM, l.id]);
  await log(TOM, 3);
  await call(SANNE, "my_do_together($1, true)", l.id);
  assert.deepEqual((await call<Shown>(SANNE, "my_together($1, $2)", l.id, [3]))!.people.map((p) => p.id), [SANNE]);
  assert.equal(await call(TOM, "my_together($1, $2)", l.id, [3]), null);
});
test("a spreadsheet brings the theatre and who came along; a second time it only fills what is empty", options, async () => {
  await db.query(`insert into public.entity_types (key, name, primitive, repeatable) values ('city', 'City', 'place', true), ('stadium', 'Venue', 'place', true);
    update public.entity_types set repeatable = true where key = 'other';
    insert into public.entities (id, entity_type_id, canonical_name, slug, source, natural_key) overriding system value
      select v.id, t.id, v.name, 'v' || v.id, 'x', 'v' || v.id from (values (91, 'city', 'London'), (92, 'city', 'New York'), (93, 'stadium', 'Victoria Palace Theatre'), (94, 'stadium', 'Lyric Theatre'), (95, 'stadium', 'Lyric Theatre'), (96, 'stadium', 'Sondheim Theatre')) v(id, kind, name) join public.entity_types t on t.key = v.kind;
    insert into public.containment_edges values (93, 91, 'geographic'), (94, 91, 'geographic'), (95, 92, 'geographic'), (96, 91, 'geographic');
    insert into public.entity_aliases (entity_id, alias) values (96, 'Queen''s Theatre');
    select public.rebuild_containment_closure();`);
  type Row = { name: string; found?: { id: string; city: string | null; also: string[] | null }[] };
  const found = async (rows: object[]) => (await call<Row[]>(SANNE, "my_match_venues($1)", json(rows))).map((r) => r.found?.map((f) => f.id) ?? []);
  assert.deepEqual(await found([{ name: "Victoria Palace Theathre", city: "London" }, { name: "Lyric Theatre", city: "London" }, { name: "Queens Theatre", city: "London" }, { name: "Lyric Theatre", city: "Paris" }, { name: "TheaterHangaar", city: "London" }]), [["93"], ["94"], ["96"], [], []]);
  assert.deepEqual((await found([{ name: "Lyric Theater" }]))[0].sort(), ["94", "95"]);
  await assert.rejects(call(null, "my_match_venues($1)", "[]"), /permission denied/);

  const l = await make("Shows", [], false, "other"), venue = { name: "Victoria Palace Theatre", city: "London", id: "93" };
  const on = (o: string, fields = {}, people: string[] = []) => ({ status: "logged", on: o, precision: "day", rating: null, note: null, mode: "default", visibility: "friends", fields, with: people, price: null });
  const bring = (logs: object[]) => call(SANNE, "my_bring_in($1, $2)", l.id, json([{ name: "Hamilton", logs }]));
  const logs = async () => (await db.query(`select l.occurred_on::text as d, l.fields -> 'venue' ->> 'name' as v, (select string_agg(c.companion_name, ' ' order by c.id) from public.log_companions c where c.log_id = l.id) as w
    from public.logs l where l.user_id = $1 order by 1`, [SANNE])).rows.map((r) => [r.d, r.v, r.w]);
  await bring([on("2021-10-13"), on("2023-07-07", { venue }, ["Bram", "Lena"])]);
  assert.deepEqual(await logs(), [["2021-10-13", null, null], ["2023-07-07", "Victoria Palace Theatre", "Bram Lena"]]);
  await bring([on("2021-10-13", { venue: { name: "TheaterHangaar" } }, ["Bram"]), on("2023-07-07", { venue: { name: "Else" } }, ["Tom"])]);
  assert.deepEqual(await logs(), [["2021-10-13", "TheaterHangaar", "Bram"], ["2023-07-07", "Victoria Palace Theatre", "Bram Lena"]]);
  assert.equal((await db.query("select 1 from public.log_links k join public.logs l on l.id = k.log_id where l.user_id = $1 and k.entity_id = 93", [SANNE])).rowCount, 1);
  assert.deepEqual((await db.query("select field_key from public.list_log_fields where list_id = $1 order by 1", [l.id])).rows.map((r) => r.field_key), ["companions", "venue"]);
});
