import assert from "node:assert/strict";
import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import { after, before, beforeEach, test } from "node:test";
import { Client } from "pg";
import { check, handIn } from "../../import/hand-in.mts";
import { loadBundle, loadBundles } from "../../import/load.mts";
import { loadPictures, type Picture } from "../../import/pictures/load.mts";
import type { Bundle, EntityInput } from "../../import/types.mts";
import type { WaitingFile, WaitingThing } from "../../import/waiting/types.mts";

// Needs a server with PostGIS where a throwaway database may be created. Never point it at Supabase.
const serverUrl = process.env.TEST_DATABASE_URL;
const options = { skip: serverUrl ? false : "TEST_DATABASE_URL is not set" };
const DB_NAME = "back_end_test";
const ADMIN = "00000000-0000-0000-0000-000000000001";
const SANNE = "00000000-0000-0000-0000-000000000002";
const root = path.join(import.meta.dirname, "../../..");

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
  // As in the live database: working out how to run a long query fast takes longer than running it here.
  await withServer(`alter database ${DB_NAME} set jit = off`);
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

beforeEach(async () => {
  if (!serverUrl) return;
  await db.query(`
    truncate public.entity_types, public.catalogues, public.entities, public.lists, public.organisations, auth.users, public.containment_closure restart identity cascade;
    insert into public.entity_types (key, name, primitive) values ('country', 'Country', 'place'), ('climb', 'Climb', 'place'), ('film', 'Film', 'work');
    insert into public.catalogues (key, name, entity_type_id, size_class) values ('climbs', 'climbs', 2, 'finite'), ('countries', 'countries', 1, 'finite');
    insert into public.lists (catalogue_id, name, slug, kind, is_official) select id, name, key, 'manual', true from public.catalogues;
    insert into public.entities (entity_type_id, canonical_name, slug, source, natural_key) values
      (1, 'France', 'france', 'iso3166', 'FR'), (1, 'Italy', 'italy', 'iso3166', 'IT');
    insert into public.list_members (list_id, entity_id) values (2, 1), (2, 2);
    insert into auth.users (id, email) values ('${ADMIN}', 'admin@example.com'), ('${SANNE}', 'sanne@example.com');
    update public.profiles set role = 'admin' where id = '${ADMIN}';
    update public.profiles set username = 'sanne' where id = '${SANNE}';`);
  await load(climb("ventoux", "Mont Ventoux"), climb("huez", "Alpe d'Huez"));
});

const climb = (key: string, name: string, extra: Partial<EntityInput> = {}): EntityInput => ({
  qid: null, importKey: `climb/${key}`, name, lat: 45, lng: 6, aliases: [], attributes: { height_m: 1800 }, countries: ["FR"], ...extra,
});
const load = (...entities: EntityInput[]) => loadBundle(db, {
  catalogueKey: "climbs", entityTypeKey: "climb", builtAt: "", entities, review: [], expected: { min: 1, max: 9 },
} as Bundle, { apply: true, removeStale: false });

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
const admin = async (call: string, ...params: unknown[]) =>
  (await as<{ r: never }>(ADMIN, `select public.${call} as r`, params))[0].r as unknown;
const id = async (name: string) =>
  (await db.query<{ id: string }>("select id from public.entities where canonical_name = $1", [name])).rows[0]?.id;
const entity = async (name: string) => (await db.query("select * from public.entities where canonical_name = $1", [name])).rows[0];
const members = async (list: number | string) => (await db.query<{ n: string }>(
  "select e.canonical_name as n from public.list_members m join public.entities e on e.id = m.entity_id where list_id = $1 and not excluded order by rank nulls last, 1", [list])).rows.map((r) => r.n);
const save = async (name: string, fields: object) => admin("admin_save_entity($1, $2)", await id(name), JSON.stringify(fields));

/** What the quick refresh left must equal a full rebuild. */
async function assertFresh() {
  const read = async () => JSON.stringify([
    (await db.query("select ancestor_id, descendant_id, kind::text, depth from public.containment_closure order by 1, 2, 3")).rows,
    (await db.query("select list_id, entity_id, place_id from public.list_member_places order by 1, 2, 3")).rows,
    (await db.query("select list_id, place_id, members from public.list_place_counts order by 1, 2")).rows,
  ]);
  const quick = await read();
  await db.query("select public.rebuild_containment_closure()");
  await db.query("select public.refresh_list_member_places()");
  assert.equal(quick, await read());
}

test("only an admin gets in", options, async () => {
  const { rows } = await db.query<{ call: string }>(`
    select p.oid::regproc::text || '(' || coalesce((select string_agg('null::' || format_type(t, null), ', ') from unnest(p.proargtypes) t), '') || ')' as call
    from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname like 'admin\\_%'`);
  assert.ok(rows.length >= 20);
  for (const { call } of rows) {
    await assert.rejects(as(SANNE, `select ${call}`), /Not allowed/, call);
    await assert.rejects(as(null, `select ${call}`), /permission denied/, call);
  }
  assert.deepEqual(await as(SANNE, "select public.is_admin() as r"), [{ r: false }]);
  assert.deepEqual(await as(ADMIN, "select public.is_admin() as r"), [{ r: true }]);
});

test("nobody writes to the catalogue directly, not even an admin", options, async () => {
  for (const who of [ADMIN, SANNE, null]) {
    for (const sql of [
      "update public.lists set review_state = 'approved'", "update public.entities set canonical_name = 'x'", "delete from public.list_members",
      "insert into public.organisations (name) values ('x')", "update public.profiles set role = 'admin'",
      `insert into public.suggestions (user_id, entity_id, kind, value, status) values ('${SANNE}', 3, 'name', 'x', 'accepted')`,
      "select * from public.catalogue_edits", "select public.write_entity_fields(3, '{}')", "select public.refresh_entities('{3}')",
      "select public.new_entity('x', 'climb', false)", "select public.note_edit('x', null, null, 'x', null, null)",
    ]) await assert.rejects(as(who, sql), /permission denied/, `${who} ${sql}`);
  }
});

test("a field changed by hand survives the next load, and the rest still follows the source", options, async () => {
  await save("Alpe d'Huez", { name: "Alpe d’Huez (Bourg-d'Oisans)", place: [45.055, 6.03], "a.height_m": 1850, countries: ["IT", "FR"], aliases: ["The 21 bends"] });
  await load(climb("ventoux", "Mont Ventoux"), climb("huez", "L'Alpe d'Huez", { lat: 46, attributes: { height_m: 1860, area: "Alps" }, aliases: ["Huez"] }));
  const e = await entity("Alpe d’Huez (Bourg-d'Oisans)");
  assert.deepEqual([e.lat, e.lng, e.attributes], [45.055, 6.03, { height_m: 1850, area: "Alps" }]);
  assert.deepEqual(e.overrides, { name: "L'Alpe d'Huez", place: [46, 6], "a.height_m": 1860, countries: ["FR"], aliases: [] });
  const [{ f }] = (await db.query("select public.entity_fields($1) as f", [e.id])).rows;
  assert.deepEqual([f.countries, f.aliases], [["FR", "IT"], ["The 21 bends"]]);
  // "Use source" takes the newest value and lets go of the field.
  await admin("admin_use_source($1, 'name')", e.id);
  const back = await entity("L'Alpe d'Huez");
  assert.equal(back.id, e.id);
  assert.ok(!("name" in back.overrides) && "place" in back.overrides);
  await assertFresh();
});

test("undo puts a field back, and refuses when something newer is on top", options, async () => {
  const first = await save("Mont Ventoux", { "a.height_m": 1909, "a.area": "Provence" });
  const second = await save("Mont Ventoux", { "a.height_m": 1910 });
  await assert.rejects(admin("admin_undo($1)", first), /Undo that first/);
  await admin("admin_undo($1)", second);
  await admin("admin_undo($1)", first);
  const e = await entity("Mont Ventoux");
  assert.deepEqual([e.attributes, e.overrides], [{ height_m: 1800 }, {}]);
  await assert.rejects(admin("admin_undo($1)", first), /already/);
  assert.equal(await save("Mont Ventoux", { "a.height_m": 1800 }), null);
});

test("a thing taken off a list stays off after a load, and undo brings it back", options, async () => {
  const edit = await admin("admin_list_remove(1, $1)", await id("Mont Ventoux"));
  await load(climb("ventoux", "Mont Ventoux"), climb("huez", "Alpe d'Huez"));
  assert.deepEqual(await members(1), ["Alpe d'Huez"]);
  await assertFresh();
  await admin("admin_undo($1)", edit);
  assert.deepEqual(await members(1), ["Alpe d'Huez", "Mont Ventoux"]);
  await assertFresh();
});

test("a draft list and its new things stay hidden until the list goes live", options, async () => {
  const list = await admin("admin_new_list('Steep', 'climb', $1)", JSON.stringify([{ id: await id("Mont Ventoux") }, { name: "Keutenberg" }])) as string;
  const seen = async (who: string | null) => (await as(who, `
    select (select count(*)::int from public.lists where id = ${list}) as lists, (select count(*)::int from public.list_members where list_id = ${list}) as members,
      (select count(*)::int from public.entities where canonical_name = 'Keutenberg') as things,
      (select count(*)::int from public.list_member_places where list_id = ${list}) as places`))[0];
  for (const who of [null, SANNE]) assert.deepEqual(await seen(who), { lists: 0, members: 0, things: 0, places: 0 });
  await assertFresh();
  await admin("admin_set_live($1, true)", list);
  assert.deepEqual(await seen(null), { lists: 1, members: 2, things: 1, places: 1 });
  // The importer still finds exactly one list per catalogue.
  await load(climb("ventoux", "Mont Ventoux"));
  const off = await admin("admin_set_live($1, false)", list);
  assert.equal((await seen(null) as { lists: number }).lists, 0);
  await admin("admin_undo($1)", off);
  assert.equal((await seen(null) as { lists: number }).lists, 1);
});

test("an imported list that is offline can still be loaded", options, async () => {
  await admin("admin_set_live(1, false)");
  await load(climb("ventoux", "Mont Ventoux"));
  assert.equal((await as(null, "select 1 from public.lists where id = 1")).length, 0);
});

test("a draft can be undone or deleted, with the things made for it", options, async () => {
  const items = JSON.stringify([{ id: await id("Mont Ventoux") }, { name: "Keutenberg" }]);
  await admin("admin_new_list('Steep', 'climb', $1)", items);
  await admin("admin_undo($1)",
    (await db.query("select max(id) as m from public.catalogue_edits")).rows[0].m);
  const again = await admin("admin_new_list('Steep', 'climb', $1)", items);
  await admin("admin_delete_draft($1)", again);
  assert.equal(await id("Keutenberg"), undefined);
  assert.ok(await id("Mont Ventoux"));
  assert.equal((await db.query("select 1 from public.catalogues")).rowCount, 2);
  await assert.rejects(admin("admin_delete_draft(1)"), /Only a draft/);
  await assertFresh();
});

test("moving things sets an order that a load leaves alone", options, async () => {
  await admin("admin_list_add(1, $1)", JSON.stringify([{ name: "Cauberg" }, { name: "Koppenberg" }]));
  const move = (name: string, to: number) => id(name).then((e) => admin("admin_list_move(1, $1, $2)", e, to));
  const first = await move("Mont Ventoux", 1);
  assert.equal((await members(1))[0], "Mont Ventoux");
  await move("Mont Ventoux", 3);
  assert.equal((await members(1))[2], "Mont Ventoux");
  await move("Mont Ventoux", 4);
  assert.equal((await members(1))[3], "Mont Ventoux");
  await load(climb("ventoux", "Mont Ventoux", { rank: 1 }), climb("huez", "Alpe d'Huez", { rank: 2 }));
  assert.equal((await members(1))[3], "Mont Ventoux");
  await assert.rejects(admin("admin_undo($1)", first), /Undo that first/);
});

test("merging keeps logs and lists, and can be undone", options, async () => {
  await admin("admin_list_add(1, $1)", JSON.stringify([{ name: "Le Ventoux" }]));
  const [from, into] = [await id("Le Ventoux"), await id("Mont Ventoux")];
  await db.query("insert into public.logs (user_id, entity_id, status) values ($1, $2, 'logged')", [SANNE, from]);
  const edit = await admin("admin_merge($1, $2)", from, into);
  assert.deepEqual(await members(1), ["Alpe d'Huez", "Mont Ventoux"]);
  const done = async () => (await as(SANNE, "select done, total from public.my_lists_progress_in_parts(array[1::bigint])"))[0];
  assert.deepEqual(await done(), { done: 1, total: 2 });
  await assert.rejects(admin("admin_merge($1, $2)", into, from), /merged already/);
  await admin("admin_undo($1)", edit);
  assert.deepEqual(await members(1), ["Alpe d'Huez", "Le Ventoux", "Mont Ventoux"]);
  assert.deepEqual(await done(), { done: 1, total: 3 });
  await assertFresh();
  await assert.rejects(admin("admin_merge($1, 1)", into), /different categories/);
});

const pairs = async () => (await db.query("select state, kept_at is not null as kept from public.double_pairs order by id")).rows;
const settle = (cases: unknown[]) => admin("admin_settle_doubles($1)", JSON.stringify(cases)) as Promise<unknown> as Promise<{ edits: string[]; failed: { i: number; error: string }[] }>;
const table = () => admin("admin_doubles_queue()") as Promise<unknown> as Promise<{ pairs: { id: string; a: string; b: string; kept: string | null }[]; reports: { id: string; pair: string | null }[]; things: unknown[] }>;

test("a report is a row in the table of doubles, and merging answers it", options, async () => {
  await load(climb("ventoux", "Mont Ventoux"), climb("huez", "Alpe d'Huez"), climb("v2", "Le Ventoux", { attributes: { height_m: 1900, side: "Bédoin", closed: "yes" } }), climb("v3", "Ventoux"));
  const [a, b, c] = [await id("Mont Ventoux"), await id("Le Ventoux"), await id("Ventoux")];
  await db.query("truncate public.double_pairs cascade");
  await as(SANNE, "select public.suggest_double($1, $2, 'The same road')", [a, [b, c]]);
  await as(SANNE, "select public.suggest_double($1, $2, 'Again')", [b, [a]]);
  let t = await table();
  assert.deepEqual([t.pairs.length, t.reports.length, t.things.length], [2, 2, 3], "twice the same report is one");
  assert.deepEqual(((await admin("admin_queue()")) as unknown as { suggestions: unknown[] }).suggestions, [], "not in the row of suggestions too");

  // Two of the three are one; the third stays.
  const done = await settle([{ into: a, from: [b], pairs: t.pairs.map((p) => p.id), reports: t.reports.map((r) => r.id), reply: "Well spotted" }]);
  assert.deepEqual([done.edits.length, done.failed.length], [2, 0]);
  assert.deepEqual((await pairs()).map((p) => p.state), ["merged", "kept"]);
  const answers = async () => (await db.query("select status, reply from public.suggestions order by id")).rows;
  assert.deepEqual(await answers(), [{ status: "accepted", reply: "Well spotted" }, { status: "declined", reply: "Well spotted" }]);
  const facts = async () => (await db.query("select attributes from public.entities where id = $1", [a])).rows[0].attributes;
  assert.deepEqual(await facts(), { height_m: 1800, side: "Bédoin" }, "only what was missing, and never that it is closed");
  await assertFresh();

  await admin("admin_undo_many($1)", done.edits);
  assert.deepEqual(await pairs(), [{ state: "open", kept: false }, { state: "open", kept: false }]);
  assert.deepEqual(await answers(), [{ status: "open", reply: null }, { status: "open", reply: null }]);
  assert.deepEqual(await facts(), { height_m: 1800 });
  await assertFresh();
  t = await table();
  assert.equal(t.pairs.length, 2);
});

test("kept apart stays away until somebody reports it again", options, async () => {
  const [a, b] = [await id("Mont Ventoux"), await id("Alpe d'Huez")];
  await admin("admin_keep_apart($1, $2)", a, b);
  assert.deepEqual([(await table()).pairs.length, await pairs()], [0, [{ state: "kept", kept: true }]]);
  await as(SANNE, "select public.suggest_double($1, $2, null)", [b, [a]]);
  const { pairs: [again] } = await table();
  assert.ok(again.kept);
  await assert.rejects(as(SANNE, "select public.suggest_double($1, $2, null)", [b, [1]]), /different categories/);
  for (const fn of ["admin_doubles_queue()", "admin_settle_doubles('[]')", "admin_undo_many('{}')"]) await assert.rejects(as(SANNE, `select public.${fn}`), /./);
  for (const fn of ["merge_into(1, 2)", "note_double(1, 2)", "double_thing(1)"]) await assert.rejects(as(SANNE, `select public.${fn}`), /permission denied/);
  await assert.rejects(as(SANNE, "select * from public.double_pairs"), /permission denied/);
});

test("a report with only a name: the other one is found by hand, or there is none", options, async () => {
  const [a, b] = [await id("Mont Ventoux"), await id("Alpe d'Huez")];
  const ask = async (thing: string) => as(SANNE, "select public.suggest('double', $1, null, 'The windy one', null, null)", [thing]);
  await ask(a); await ask(b);
  const { reports } = await table();
  // The first can't be done: that must not hold up the second.
  const r = await settle([{ into: a, from: [a], other: a, pairs: [], reports: [reports[0].id] }, { into: null, from: [], pairs: [], reports: [reports[1].id] }]);
  assert.deepEqual([r.edits.length, r.failed.map((f) => f.i)], [1, [0]]);
  await settle([{ into: a, from: [b], other: b, pairs: [], reports: [reports[0].id] }]);
  assert.deepEqual((await db.query("select status from public.suggestions order by id")).rows.map((x) => x.status), ["accepted", "declined"]);
  assert.deepEqual((await pairs()).map((p) => p.state), ["merged"]);
});

test("what was merged into something goes along when that is merged too", options, async () => {
  await load(climb("ventoux", "Mont Ventoux"), climb("huez", "Alpe d'Huez"), climb("v2", "Le Ventoux"));
  const [a, b, c] = [await id("Mont Ventoux"), await id("Le Ventoux"), await id("Alpe d'Huez")];
  await admin("admin_merge($1, $2)", b, a);
  const second = await admin("admin_merge($1, $2)", a, c);
  const goes = async () => (await db.query("select public.resolve_entity($1) as r", [b])).rows[0].r;
  assert.equal(String(await goes()), String(c));
  await admin("admin_undo($1)", second);
  assert.equal(String(await goes()), String(a));
  await assertFresh();
});

test("changing a country moves the count of whoever logged it", options, async () => {
  await db.query("insert into public.logs (user_id, entity_id, status) values ($1, $2, 'logged')", [SANNE, await id("Mont Ventoux")]);
  const count = async () => (await as<{ done: number }>(SANNE, "select done from public.my_lists_progress_in_parts(array[2::bigint])"))[0].done;
  assert.equal(await count(), 1);
  await save("Mont Ventoux", { countries: ["FR", "IT"] });
  assert.equal(await count(), 2);
  await assertFresh();
});

test("a suggestion is private to its writer, and accepting it makes the edit", options, async () => {
  const huez = await id("Alpe d'Huez");
  const [{ s }] = await as<{ s: string }>(SANNE, "select public.suggest('fact', $1, null, '1850', ' Sign at the top ') as s", [huez]);
  assert.equal((await as(SANNE, "select * from public.suggestions")).length, 1);
  assert.equal((await as(ADMIN, "select * from public.suggestions")).length, 0);
  await assert.rejects(as(null, "select public.suggest('fact', 3, null, 'x', null)"), /permission denied/);
  const queue = await admin("admin_queue()") as { suggestions: { who: string; entity: { name: string } }[] };
  assert.deepEqual([queue.suggestions[0].who, queue.suggestions[0].entity.name], ["sanne", "Alpe d'Huez"]);
  // A bad edit leaves the suggestion open.
  await assert.rejects(admin("admin_decide($1, true, $2, null)", s, JSON.stringify({ op: "entity", id: huez, fields: { nope: 1 } })), /Unknown field/);
  await admin("admin_decide($1, true, $2, 'Thanks')", s, JSON.stringify({ op: "entity", id: huez, fields: { "a.height_m": 1850 } }));
  assert.equal((await entity("Alpe d'Huez")).attributes.height_m, 1850);
  assert.deepEqual(await as(SANNE, "select status, reply from public.suggestions"), [{ status: "accepted", reply: "Thanks" }]);
  await assert.rejects(admin("admin_decide($1, false, null, null)", s), /already/);
});

test("several edits to one thing go together and are answered in one go", options, async () => {
  const huez = await id("Alpe d'Huez");
  const send = (edits: object[], note = "Sign at the top") => as<{ s: string }>(SANNE, "select public.suggest_many($1, $2, $3) as s", [huez, JSON.stringify(edits), note]);
  const three = [{ kind: "name", value: "L'Alpe d'Huez" }, { kind: "fact", field: "a.height_m", value: "1850" }, { kind: "fact", field: "a.area", value: "Isere" }];
  await assert.rejects(send([]), /too short/);
  await assert.rejects(send([three[1], three[1]]), /too short/);
  await assert.rejects(send([{ kind: "double", value: "x" }, three[0]]), /too short/);
  await assert.rejects(send([three[0], { kind: "fact", field: "source", value: "x" }]), /suggestions_field_check/);
  assert.equal((await as(SANNE, "select * from public.suggestions")).length, 0, "all or nothing");
  await assert.rejects(as(null, "select public.suggest_many(3, '[]', null)"), /permission denied/);
  const [{ s }] = await send(three);
  type Q = { suggestions: { id: string; set: string | null; note: string }[]; counts: { kind: string; n: number }[] };
  const q = await admin("admin_queue()") as unknown as Q;
  assert.deepEqual(q.suggestions.map((x) => [x.set, x.note]), [1, 2, 3].map(() => [String(s), "Sign at the top"]));
  assert.deepEqual(q.counts.map((c) => [c.kind, c.n]), [["set", 1]], "a set is one of what waits");

  const ids = q.suggestions.map((x) => x.id);
  await assert.rejects(as(SANNE, "select public.admin_decide_set($1, null, null, null)", [s]), /Not allowed/);
  const e = await admin("admin_decide_set($1, $2, $3, 'Thanks')", s, ids.slice(0, 2), JSON.stringify({ name: "L'Alpe d'Huez", "a.height_m": 1850 }));
  const state = async () => (await db.query("select status from public.suggestions order by id")).rows.map((x) => x.status);
  const thing = async () => (await db.query("select canonical_name as name, attributes ->> 'height_m' as high from public.entities where id = $1", [huez])).rows[0];
  assert.deepEqual(await state(), ["accepted", "accepted", "declined"]);
  assert.deepEqual(await thing(), { name: "L'Alpe d'Huez", high: "1850" });
  await assert.rejects(admin("admin_decide_set($1, null, null, null)", s), /already/);
  await admin("admin_undo($1)", e);
  await admin("admin_reopen($1)", ids[0]);
  assert.deepEqual(await state(), ["open", "open", "open"], "one undo brings all of it back");
  assert.equal((await thing()).name, "Alpe d'Huez");
  // One by itself is no set, and forty times is enough for a day, whatever was in them.
  await send(three.slice(0, 1));
  assert.equal(Number((await db.query("select count(*) n from public.suggestions where set_id is null")).rows[0].n), 1);
  for (let i = 0; i < 38; i++) await send(three);
  await assert.rejects(send(three), /a lot for one day/);
});

test("a suggestion can be about one detail, also an empty one", options, async () => {
  const huez = await id("Alpe d'Huez");
  const suggest = (kind: string, field: string | null) => as(SANNE, "select public.suggest($1, $2, null, 'Italy', null, $3)", [kind, huez, field]);
  await suggest("fact", "countries");
  await suggest("fact", "a.height_m");
  await suggest("fact", "a.area");
  await assert.rejects(suggest("fact", "source"), /suggestions_field_check/);
  await assert.rejects(suggest("name", "countries"), /suggestions_field_check/);
  await assert.rejects(as(null, "select public.suggest('fact', 3, null, 'x', null, 'photo')"), /permission denied/);
  const q = await admin("admin_queue()") as { suggestions: { field: string; entity: { parts: boolean; countries: object[] } }[]; counts: { field: string | null; n: number }[] };
  assert.deepEqual(q.suggestions.map((x) => x.field).sort(), ["a.area", "a.height_m", "countries"]);
  assert.deepEqual(q.suggestions[0].entity.countries, [{ code: "FR", name: "France" }]);
  assert.equal(q.suggestions[0].entity.parts, false);
  assert.deepEqual(q.counts.map((c) => [c.field, c.n]).sort(), [["countries", 1], [null, 2]].sort());
});

test("a thing with parts shows the country of its parts", options, async () => {
  const [parent, a, b] = [await id("Alpe d'Huez"), await id("Mont Ventoux"), await id("Italy")];
  const row = async () => {
    const r = (await as<{ r: { rows: { id: string; place: string | null; country: string | null }[] } }>(SANNE, "select public.my_list_page(1) as r"))[0].r.rows.find((x) => x.id === String(parent))!;
    const [{ t }] = await as<{ t: { place: string | null }[] }>(SANNE, "select public.my_list_things(1, array[$1::bigint]) as t", [parent]);
    const [{ f }] = await as<{ f: { id: string; country: string | null }[] }>(null, "select public.search_things('huez') as f");
    return [r.place, r.country, t[0].place, f.find((x) => x.id === String(parent))!.country];
  };
  await save("Alpe d'Huez", { countries: [] });
  assert.deepEqual(await row(), [null, null, null, null]);
  await db.query("insert into public.containment_edges (parent_id, child_id, kind) values ($1, $2, 'component')", [parent, a]);
  await db.query("select public.rebuild_containment_closure()");
  assert.deepEqual(await row(), ["France", "FR", "France", "FR"]);
  await db.query("insert into public.containment_edges (parent_id, child_id, kind) values ($1, $2, 'geographic')", [b, a]);
  await db.query("select public.rebuild_containment_closure()");
  assert.deepEqual(await row(), ["2 countries", null, "2 countries", null]);
  assert.deepEqual((await as<{ c: object }>(null, "select public.thing_countries($1) as c", [parent]))[0].c, [{ code: "FR", name: "France" }, { code: "IT", name: "Italy" }]);
});

test("nobody can flood the inbox or point at something hidden", options, async () => {
  const draft = await admin("admin_new_list('Steep', 'climb', '[]')");
  await assert.rejects(as(SANNE, "select public.suggest('text', null, $1, 'x', null)", [draft]), /does not exist/);
  await db.query("insert into public.suggestions (user_id, list_id, kind, value) select $1, 1, 'other', 'x' from generate_series(1, 40)", [SANNE]);
  await assert.rejects(as(SANNE, "select public.suggest('text', null, 1, 'x', null)"), /Try again tomorrow/);
});

test("the inbox counts everything, and many of one type do not hide the others", options, async () => {
  await db.query("insert into public.suggestions (user_id, list_id, kind, value) select $1, 1, 'text', 'x' from generate_series(1, 120)", [SANNE]);
  await db.query("insert into public.suggestions (user_id, entity_id, kind, value) values ($1, $2, 'fact', '1850')", [SANNE, await id("Alpe d'Huez")]);
  await db.query("update public.lists set owner_id = $1, review_state = 'waiting', reviewed_at = case when id = 1 then now() end where id in (1, 2)", [SANNE]);
  const q = await admin("admin_queue()") as { suggestions: { kind: string }[]; counts: { kind: string; n: number; thing: boolean }[]; lists: { id: string; again: boolean }[] };
  assert.equal(q.suggestions.filter((x) => x.kind === "text").length, 100);
  assert.equal(q.suggestions.filter((x) => x.kind === "fact").length, 1);
  assert.deepEqual(q.counts.sort((a, b) => a.n - b.n), [{ thing: true, kind: "fact", field: null, n: 1 }, { thing: false, kind: "text", field: null, n: 120 }]);
  assert.deepEqual(q.lists.map((l) => [l.id, l.again]), [["1", true], ["2", false]]);
});

test("pasted names find what is there, and point at what looks like it", options, async () => {
  const got = await admin("admin_match($1, 'climb')", ["mont ventoux", "Huez", "Keutenberg", " "]) as { name: string; exact: { name: string }[] | null; like: { name: string }[] | null }[];
  assert.deepEqual(got.map((g) => [g.name, g.exact?.[0].name ?? null, g.like?.[0].name ?? null]),
    [["mont ventoux", "Mont Ventoux", null], ["Huez", null, "Alpe d'Huez"], ["Keutenberg", null, null]]);
});

test("gold needs an organisation and a note, and only a list of someone else is reviewed", options, async () => {
  await assert.rejects(admin("admin_org_approval(1, true, 'mail')"), /which organisation/);
  const org = await admin("admin_save_organisation('Fietsbond', 'https://www.fietsbond.nl')");
  await admin("admin_save_list(1, $1)", JSON.stringify({ based_on_org_id: Number(org), name: "Climbs" }));
  await assert.rejects(admin("admin_org_approval(1, true, ' ')"), /who confirmed/);
  await admin("admin_org_approval(1, true, 'Mail from the chair')");
  await assert.rejects(admin("admin_review_list(1, true)"), /no approval/);
  await db.query("update public.lists set owner_id = $1, review_state = 'waiting' where id = 1", [SANNE]);
  await admin("admin_review_list(1, true)");
  assert.deepEqual(await as(null, "select name, review_state, org_approved_at is not null as gold from public.lists where id = 1"),
    [{ name: "Climbs", review_state: "approved", gold: true }]);
});

test("a change after approval needs a new check, but an admin's own edit only clears the organisation's", options, async () => {
  const [ventoux] = [await id("Mont Ventoux")];
  const reset = () => db.query("update public.lists set owner_id = $1, review_state = 'approved', org_approved_at = now() where id = 1", [SANNE]);
  const state = async () => (await db.query("select review_state as r, org_approved_at is not null as gold from public.lists where id = 1")).rows[0];
  // People cannot edit lists in the app yet, so this acts as Sanne without the role.
  const bySanne = async (sql: string) => {
    await reset();
    await db.query("select set_config('request.jwt.claim.sub', $1, false)", [SANNE]);
    try { await db.query(sql); } finally { await db.query("select set_config('request.jwt.claim.sub', '', false)"); }
    return state();
  };
  const back = { r: "waiting", gold: false };
  assert.deepEqual(await bySanne("update public.lists set name = 'Mine' where id = 1"), back);
  assert.deepEqual(await bySanne(`update public.list_members set excluded = true where list_id = 1 and entity_id = ${ventoux}`), back);
  assert.deepEqual(await bySanne("delete from public.list_members where list_id = 1 and excluded"), back);
  assert.deepEqual(await bySanne("insert into public.list_members (list_id, entity_id) values (1, 1)"), back);
  await reset();
  await admin("admin_save_list(1, $1)", JSON.stringify({ description: "Steep" }));
  assert.deepEqual(await state(), { r: "approved", gold: false });
  await reset();
  assert.deepEqual(await state(), { r: "approved", gold: true });
});

test("the reading functions answer", options, async () => {
  assert.equal((await admin("admin_lists()") as { total: number }).total, 2);
  assert.equal((await admin("admin_list(1, 'vent')") as { rows: unknown[] }).rows.length, 1);
  assert.deepEqual((await admin("admin_entity($1)", await id("Mont Ventoux")) as { fields: { countries: string[] } }).fields.countries, ["FR"]);
  assert.equal((await admin("admin_find('huez')") as unknown[]).length, 1);
  await admin("admin_list_add(1, $1)", JSON.stringify([{ name: "Mont Ventoux" }]));
  await db.query("update public.entities set lat = 45.01, lng = 6 where source = 'pinpoint'");
  assert.equal((await admin("admin_doubles(1)") as unknown[]).length, 1);
  assert.equal((await admin("admin_history()") as unknown[]).length, 1);
});

test("a list has words it is found by, and undo takes them back", options, async () => {
  const { id } = (await db.query("select id from public.lists where is_official order by id limit 1")).rows[0] as { id: number };
  const words = async () => ((await admin("admin_list($1)", id)) as { words: string | null }).words;
  const before = await words();
  const edit = await admin("admin_save_list($1, $2)", id, JSON.stringify({ words: " oscars, academy awards " }));
  assert.equal(await words(), "oscars, academy awards");
  await admin("admin_undo($1)", edit);
  assert.equal(await words(), before);
});

test("a category changes its name, words, themes and log details, and undo puts them back", options, async () => {
  const get = async (key: string) => ((await admin("admin_categories()")) as { key: string; things: number; lists: number; fields: Record<string, unknown> }[]).find((c) => c.key === key)!;
  const before = (await get("climb")).fields;
  const first = await admin("admin_save_category('climb', $1)", JSON.stringify({
    name: "Hill", plural: "hills", icon: "Tree", hue: "nature", counted: "ridden", words: " hills, cycling ", logged: "Climbed", repeatable: true, themes: ["travel", "sports"],
    details: [{ key: "rating", place: "first" }, { key: "stand", place: "button", label: "Where", options: ["Left", "Right"] }],
  }));
  const now = await get("climb");
  assert.deepEqual([now.things, now.lists], [2, 1]);
  assert.deepEqual(now.fields, {
    name: "Hill", plural: "hills", icon: "Tree", hue: "nature", counted: "ridden", words: "hills, cycling", logged: "Climbed", wishlisted: "Want to go", repeatable: true, shown_under: null, heading: null, used_for: "both",
    themes: ["sports", "travel"], details: [
      { key: "rating", place: "first", label: null, options: null }, { key: "stand", place: "button", label: "Where", options: ["Left", "Right"] }], answers: {},
  });
  assert.equal(await admin("admin_save_category('climb', $1)", JSON.stringify(now.fields)), null, "the same again is no change");
  const second = await admin("admin_save_category('climb', $1)", JSON.stringify({ details: [] }));
  await assert.rejects(admin("admin_undo($1)", first), /Undo that first/);
  await admin("admin_undo($1)", second);
  await admin("admin_undo($1)", first);
  assert.deepEqual((await get("climb")).fields, before);
  await assert.rejects(admin("admin_save_category('climb', $1)", JSON.stringify({ name: "film" })), /name already/);
  await assert.rejects(admin("admin_save_category('climb', $1)", JSON.stringify({ details: [{ key: "made_up", place: "first" }] })), /Unknown log detail/);
  await assert.rejects(admin("admin_save_category('climb', $1)", JSON.stringify({ themes: ["made_up"] })), /Unknown theme/);
});

test("a new category works at once, and goes away again while nothing uses it", options, async () => {
  assert.equal(await admin("admin_new_category('Long hike', true)"), "long_hike");
  const made = (await db.query("select max(id) as m from public.catalogue_edits")).rows[0].m;
  assert.equal(await admin("admin_new_category('Long hike!', true)"), "long_hike_2", "the same key gets a number");
  const word = async (key: string) => (await db.query("select counted from public.entity_types where key = $1", [key])).rows[0].counted;
  assert.equal(await word("long_hike_2"), "visited", "a new place is visited until somebody picks another word");
  await admin("admin_save_category('long_hike_2', $1)", JSON.stringify({ counted: "walked" }));
  assert.equal(await word("long_hike_2"), "walked");
  await assert.rejects(admin("admin_new_category('long hike', true)"), /name already/);
  const list = await admin("admin_new_list('Hikes', 'long_hike', $1)", JSON.stringify([{ name: "Pieterpad" }]));
  await assert.rejects(admin("admin_undo($1)", made), /in use/);
  await admin("admin_delete_draft($1)", list);
  await admin("admin_undo($1)", made);
  assert.equal((await db.query("select 1 from public.entity_types where key = 'long_hike'")).rowCount, 0);
});

test("merging a category moves its things and lists, imports follow, and undo splits them again", options, async () => {
  const types = async () => (await db.query<{ k: string; n: number }>(
    "select t.key as k, count(*)::int as n from public.entities e join public.entity_types t on t.id = e.entity_type_id where t.key <> 'country' group by 1 order by 1")).rows;
  await admin("admin_new_category('Hike', true)");
  const edit = await admin("admin_merge_category('climb', 'hike')");
  await load(climb("ventoux", "Mont Ventoux"), climb("huez", "Alpe d'Huez"), climb("cauberg", "Cauberg"));
  assert.deepEqual(await types(), [{ k: "hike", n: 3 }]);
  await assert.rejects(admin("admin_new_list('X', 'climb', '[]')"), /Pick a category/);
  await admin("admin_undo($1)", edit);
  assert.deepEqual(await types(), [{ k: "climb", n: 2 }, { k: "hike", n: 1 }]);
  await assert.rejects(admin("admin_merge_category('country', 'hike')"), /relies on/);
  await assert.rejects(admin("admin_merge_category('hike', 'country')"), /relies on/);
  await assertFresh();
});

test("a list has a category of its own, which merging moves along and undo puts back", options, async () => {
  await db.query("insert into public.entity_types (key, name, primitive, used_for) values ('rugby', 'Rugby', 'place', 'lists'), ('sport', 'Sport', 'place', 'lists')");
  await admin("admin_save_category('rugby', $1)", JSON.stringify({ themes: ["sports"] }));
  const under = async () => ((await admin("admin_list(1)")) as { under: string | null }).under;
  const themes = async () => (await db.query("select t.key from public.list_browse_themes b join public.themes t on t.id = b.theme_id where list_id = 1 order by 1")).rows.map((r) => r.key);
  const edit = await admin("admin_save_list(1, $1)", JSON.stringify({ under: "rugby", yours_first: true }));
  assert.equal(await under(), "rugby");
  assert.deepEqual(await themes(), ["sports"], "the themes of its own category, not of its climbs");
  assert.equal(((await admin("admin_list(1)")) as { type: string }).type, "climb", "what is on it stays what it is");
  const merged = await admin("admin_merge_category('rugby', 'sport')");
  assert.equal(await under(), "sport");
  await admin("admin_undo($1)", merged);
  assert.equal(await under(), "rugby");
  await admin("admin_undo($1)", edit);
  assert.equal(await under(), null);
  await db.query("update public.entity_types set used_for = 'things' where key = 'film'");
  await assert.rejects(admin("admin_save_list(1, $1)", JSON.stringify({ under: "film" })));
  await admin("admin_save_category('climb', $1)", JSON.stringify({ heading: "Cycling" }));
  assert.equal((await db.query("select heading from public.entity_types where key = 'climb'")).rows[0].heading, "Cycling");
});

test("a catalogue is told apart, and a thing with several genres is in the part of each", options, async () => {
  await db.query(`insert into public.category_facts (entity_type_id, key, own_name, many) values (2, 'genres', '{} climbs', true)`);
  await db.query(`update public.entities set attributes = attributes || '{"genres": ["K-pop", "Rock"]}' where canonical_name = 'Mont Ventoux'`);
  await db.query(`update public.entities set attributes = attributes || '{"genres": ["Rock"]}' where canonical_name = 'Alpe d''Huez'`);
  const facts = (await db.query("select public.list_facts(1) as f")).rows[0].f.facts.find((f: { key: string }) => f.key === "genres");
  assert.equal(facts.known, 2, "things, not answers");
  assert.deepEqual(facts.values.map((v: { name: string; members: number }) => [v.name, v.members]), [["Rock", 2], ["K-pop", 1]]);
  const matches = async (fact: string) => (await db.query("select count(*)::int as n from public.entities where public.fact_matches(attributes, $1)", [fact])).rows[0].n;
  assert.deepEqual([await matches("genres:rock"), await matches("genres:k-pop"), await matches("genres:pop")], [2, 1, 0]);
  await db.query(`update public.entities set attributes = attributes || '{"genres": ["Rock"]}' where canonical_name = 'Mont Ventoux'`);
  assert.equal(await matches("genres:k-pop"), 0);
  const rows = async (f: string) => ((await admin("admin_lists(null, $1)", f)) as { rows: { name: string; yours_first: boolean }[] }).rows;
  assert.equal((await rows("catalogues")).length, 0);
  await admin("admin_save_list(1, $1)", JSON.stringify({ yours_first: true }));
  assert.deepEqual((await rows("catalogues")).map((l) => l.yours_first), [true]);
});

test("a thing and an imported list change category, a list takes its own themes", options, async () => {
  const thing = await save("Mont Ventoux", { category: "film" });
  assert.deepEqual((await entity("Mont Ventoux")).overrides, {}, "an import never writes a category, so there is nothing to lock");
  await load(climb("ventoux", "Mont Ventoux"), climb("huez", "Alpe d'Huez"));
  const type = async () => (await db.query("select t.key from public.entities e join public.entity_types t on t.id = e.entity_type_id where e.canonical_name = 'Mont Ventoux'")).rows[0].key;
  assert.equal(await type(), "film");
  await admin("admin_undo($1)", thing);
  assert.equal(await type(), "climb");
  await assert.rejects(save("France", { category: "film" }), /keep their category/);
  await assert.rejects(save("Mont Ventoux", { category: "country" }), /keep their category/);

  const read = async () => [((await admin("admin_list(1)")) as { type: string }).type, await admin("admin_list_themes(1)")];
  await admin("admin_save_category('film', $1)", JSON.stringify({ themes: ["films"] }));
  const edit = await admin("admin_save_list(1, $1)", JSON.stringify({ category: "film", themes: ["sports", "cars"] }));
  assert.deepEqual(await read(), ["film", ["cars", "sports"]]);
  const browse = async () => (await db.query("select t.key from public.list_browse_themes b join public.themes t on t.id = b.theme_id where list_id = 1 order by 1")).rows.map((r) => r.key);
  assert.deepEqual(await browse(), ["cars", "sports"]);
  await load(climb("ventoux", "Mont Ventoux"), climb("huez", "Alpe d'Huez"));
  assert.deepEqual(await read(), ["film", ["cars", "sports"]], "a load leaves both alone");
  await admin("admin_save_list(1, $1)", JSON.stringify({ themes: null }));
  assert.deepEqual(await browse(), ["films"]);
  await admin("admin_undo($1)", (await db.query("select max(id) as m from public.catalogue_edits")).rows[0].m);
  await admin("admin_undo($1)", edit);
  assert.deepEqual(await read(), ["climb", null]);
});

test("the back-end says whether a list shows a total, and undo takes it back", options, async () => {
  const total = async () => ((await admin("admin_list(1)")) as { show_total: boolean | null }).show_total;
  assert.equal(await total(), null);
  const edit = await admin("admin_save_list(1, $1)", JSON.stringify({ show_total: false }));
  assert.equal(await total(), false);
  await admin("admin_undo($1)", edit);
  assert.equal(await total(), null);
});

// Lists of our own that wait in the back-end ---------------------------------------------------

const stage = (key: string, name: string, extra: Partial<WaitingThing> = {}): WaitingThing => ({
  source: "wikidata", key, qid: key, name, place: "Lyon, France", lat: 45.76, lng: 4.83, countries: ["FR"], city: "Q456", aliases: [], attributes: { wikidata: key }, score: 5, ...extra,
});
const stages = (things: WaitingThing[], extra: Partial<WaitingFile> = {}): WaitingFile => ({
  key: "theatres", name: "Theatres", source: "Wikidata", credit: { attribution: "Wikidata", licence: "CC0", sourceUrl: "https://www.wikidata.org" }, builtAt: "2026-12-24",
  score: "Wikipedia pages",
  check: { part_of: null, bigger: "none", famous: false, picked_by: null, picked_url: null, changes: "Every year", missing: false },
  category: { key: "theatre", primitive: "place", name: "Theatre", plural: "theatres", heading: "Theatre", icon: "MaskHappy", hue: "films", logged: "Been here", wishlisted: "Want to go", counted: "visited", repeatable: true, themes: ["culture"] },
  questions: [
    { key: "pages", kind: "score", label: "Wikipedia pages, at least", options: [2, 5], start: 2 },
    { key: "music", kind: "tag", label: "Which places", on: "Music venues too", off: "Theatres", start: "off", things: "music venues", such: "the Concertgebouw" },
  ],
  groups: [{ key: "else", label: "Mainly something else" }, { key: "ruin", label: "Ruins", start: "off" }],
  cities: [{ qid: "Q456", name: "Lyon", country: "FR", lat: 45.76, lng: 4.83 } as never],
  things, ...extra,
});
const all = [
  stage("Q1", "Opera"), stage("Q2", "Celestins", { lat: 45.7597, attributes: { wikidata: "Q2", closed: "2019" } }), stage("Q3", "Celestins", { score: 3, lat: 45.77 }),
  stage("Q4", "Palace", { group: "else" }), stage("Q5", "Old stones", { group: "ruin" }), stage("Q6", "Concert hall", { tags: ["music"] }), stage("Q7", "Small one", { score: 2 }),
];
type Seen = { status: string; on: number; open: number; pairs: { a: string; b: string; answer: string | null }[] };
const seen = async (draft: string) => (await admin("admin_draft($1)", draft)) as Seen;
const thing = async (draft: string, name: string) =>
  (await db.query("select * from public.list_draft_things where draft_id = $1 and name = $2 order by score desc limit 1", [draft, name])).rows[0];
/** What the page does: start, then a step at a time until it is ready. */
async function steps(draft: string, go: boolean) {
  await admin("admin_draft_start($1, $2)", draft, go);
  await goOn(draft);
}
async function goOn(draft: string) {
  for (let i = 0; i < 50; i++) if (((await admin("admin_draft_step($1, 3)", draft)) as { ready: boolean }).ready) return;
  assert.fail("never ready");
}
const theatres = async () => (await db.query("select * from public.lists where slug = 'theatres'")).rows[0];

test("a new list waits unseen, goes live with what was decided, and can be taken back", options, async () => {
  const { draft, pairs, kind } = (await handIn(db, stages(all)))!;
  assert.deepEqual([kind, pairs], ["new", 1]);
  assert.equal(await theatres(), undefined, "nothing in the catalogue yet");
  await assert.rejects(as(SANNE, "select * from public.list_draft_things"), /permission denied/);
  assert.deepEqual([(await seen(draft)).on, (await seen(draft)).open], [4, 1]);

  await admin("admin_draft_save($1, $2)", draft, JSON.stringify({ questions: { pages: 5 } }));
  assert.equal((await seen(draft)).on, 2);
  await admin("admin_draft_save($1, $2)", draft, JSON.stringify({ questions: { pages: 2, music: "on" }, name: "Theatres of the world" }));
  assert.equal((await seen(draft)).on, 5);
  await admin("admin_draft_answer($1, 'off')", (await thing(draft, "Small one")).id);
  await admin("admin_draft_answer($1, 'on')", (await thing(draft, "Old stones")).id);
  const [pair] = (await seen(draft)).pairs;
  await admin("admin_draft_pair($1, $2, 'one')", pair.a, pair.b);
  assert.deepEqual([(await seen(draft)).on, (await seen(draft)).open], [4, 1]);

  // Half way nobody sees it.
  await admin("admin_draft_start($1, true)", draft);
  await admin("admin_draft_step($1, 2)", draft);
  await assert.rejects(admin("admin_draft_answer($1, 'on')", (await thing(draft, "Palace")).id));
  assert.deepEqual(await as(null, "select 1 from public.entities where source = 'wikidata' and natural_key like 'Q_'"), []);
  assert.deepEqual(await as(null, "select 1 from public.lists where name = 'Theatres of the world'"), []);
  await goOn(draft);
  const [list] = await as<{ id: string; name: string }>(null, "select id, name from public.lists where name = 'Theatres of the world'");
  assert.deepEqual(await members(list.id), ["Celestins", "Concert hall", "Old stones", "Opera"]);
  assert.equal((await entity("Celestins")).attributes.closed, "2019");
  assert.deepEqual((await db.query("select t.key from public.entity_types t join public.entity_type_themes x on x.entity_type_id = t.id where t.key = 'theatre'")).rows, [{ key: "theatre" }]);
  assert.equal((await seen(draft)).status, "live");
  await assertFresh();

  // What was left open can still follow.
  await admin("admin_draft_answer($1, 'on')", (await thing(draft, "Palace")).id);
  await steps(draft, true);
  assert.equal((await members(list.id)).length, 5);
  assert.equal((await db.query("select count(*)::int as n from public.catalogue_edits where action = 'draft_live'")).rows[0].n, 1);

  // Undo is on its own page, and leaves what somebody logged.
  const edit = (await db.query("select id from public.catalogue_edits where action = 'draft_live'")).rows[0].id;
  await assert.rejects(admin("admin_undo($1)", edit), /on the page of the list/);
  await db.query("insert into public.logs (user_id, entity_id, status) values ($1, $2, 'logged')", [SANNE, await id("Opera")]);
  await steps(draft, false);
  assert.equal((await seen(draft)).status, "waiting");
  assert.deepEqual((await db.query("select canonical_name as n from public.entities where natural_key ~ '^Q\\d$' and source = 'wikidata'")).rows, [{ n: "Opera" }]);
  assert.deepEqual(await as(SANNE, "select 1 from public.lists where name = 'Theatres of the world'"), []);
  assert.equal((await as(SANNE, "select 1 from public.logs")).length, 1);
  await assertFresh();
  await steps(draft, true);
  assert.equal((await members((await db.query("select list_id from public.list_drafts")).rows[0].list_id)).length, 5, "and again, with the one that stayed");
  await assertFresh();
});

test("a list of many things goes live in a few steps, each of small parts", options, async () => {
  const many = Array.from({ length: 60 }, (_, i) => stage(`Q90${i}`, `Stage number ${i}`, { lat: 40 + i / 10, attributes: { wikidata: `Q90${i}` } }));
  const { draft } = (await handIn(db, stages(many, { key: "many", name: "Many stages" })))!;
  await admin("admin_draft_start($1, true)", draft);
  const step = async () => (await admin("admin_draft_step($1)", draft)) as { ready: boolean; done: number };
  assert.ok((await step()).done > 25, "goes on after the first part");
  let n = 1;
  while (!(await step()).ready) assert.ok(++n < 12, "never ready");
  const [list] = await as<{ id: string }>(null, "select id from public.lists where name = 'Many stages'");
  assert.equal((await members(list.id)).length, 60);
  // A step may take eight seconds on the live machine: the look-up of countries and World Heritage never reads all things.
  const place = (await db.query("select prosrc from pg_proc where oid = 'public.draft_place(public.list_drafts, integer)'::regprocedure")).rows[0].prosrc as string;
  assert.match(place, /cross join lateral/);
  await steps(draft, false);
  await assertFresh();
});

test("two of one name: kept apart for good, or left for the doubles", options, async () => {
  const { draft } = (await handIn(db, stages(all)))!;
  await steps(draft, true);
  const state = async () => (await db.query("select a_key, b_key, state from public.double_pairs")).rows;
  assert.deepEqual(await state(), [{ a_key: "Q2", b_key: "Q3", state: "open" }]);
  await steps(draft, false);
  const [pair] = (await seen(draft)).pairs;
  await admin("admin_draft_pair($1, $2, 'two')", pair.a, pair.b);
  await steps(draft, true);
  assert.deepEqual(await state(), [{ a_key: "Q2", b_key: "Q3", state: "kept" }]);
});

test("undo leaves things that were merged since", options, async () => {
  const { draft } = (await handIn(db, stages(all)))!;
  await steps(draft, true);
  await admin("admin_merge($1, $2)", await id("Small one"), await id("Opera"));
  await steps(draft, false);
  assert.deepEqual((await db.query("select canonical_name as n, status::text as s from public.entities where natural_key ~ '^Q\\d$' order by 1")).rows, [{ n: "Opera", s: "active" }, { n: "Small one", s: "merged" }]);
  await assertFresh();
});

test("a newer version keeps the answers; once live only what differs comes in", options, async () => {
  const first = (await handIn(db, stages(all)))!;
  await admin("admin_draft_answer($1, 'off')", (await thing(first.draft, "Small one")).id);
  assert.equal((await handIn(db, stages([...all, stage("Q8", "Odeon", { lat: 45.9 })])))!.draft, first.draft);
  assert.equal((await thing(first.draft, "Small one")).answer, "off");
  await steps(first.draft, true);
  assert.equal(await handIn(db, stages([...all, stage("Q8", "Odeon", { lat: 45.9 })])), null, "nothing changed, nothing to look at");

  await admin("admin_save_entity($1, $2)", await id("Opera"), JSON.stringify({ name: "Our opera" }));
  const next = [stage("Q1", "Opera de Lyon"), ...all.slice(1, 2), stage("Q3", "Celestins", { score: 3, lat: 45.8 }), ...all.slice(3), stage("Q9", "Brand new", { lat: 45.6 })];
  const { draft, kind } = (await handIn(db, stages(next)))!;
  assert.equal(kind, "update");
  const rows = (await db.query("select name, change, answer, own from public.list_draft_things where draft_id = $1 order by change, name", [draft])).rows;
  assert.deepEqual(rows.map((r) => [r.change, r.name, r.answer, r.own ?? false]), [
    ["changed", "Celestins", "on", false], ["changed", "Opera de Lyon", "off", true], ["gone", "Odeon", "on", false], ["new", "Brand new", "on", false]]);
  await admin("admin_draft_answer($1, 'off')", (await thing(draft, "Odeon")).id);
  await steps(draft, true);
  assert.equal((await entity("Our opera")).overrides.name, "Opera de Lyon");
  const list = (await theatres()).id;
  assert.deepEqual(await members(list), ["Brand new", "Celestins", "Celestins", "Our opera"]);
  assert.equal(await handIn(db, stages(next)), null);
  await assertFresh();
  await steps(draft, false);
  assert.deepEqual(await members(list), ["Celestins", "Celestins", "Odeon", "Our opera"]);
  assert.equal((await entity("Our opera")).overrides.name, "Opera");
  await assertFresh();
});

test("what the score kept off though its group said keep all comes with the next version", options, async () => {
  const groups = [{ key: "launch", label: "Less known, from here", start: "on" as const }, { key: "ruin", label: "Ruins", start: "off" as const }];
  const local = stage("Q7", "Small one", { score: 1, group: "launch" }), ruin = stage("Q5", "Old stones", { score: 1, group: "ruin" }), unknown = stage("Q8", "Unknown one", { score: 1 });
  const { draft } = (await handIn(db, stages([stage("Q1", "Opera"), local, ruin, unknown], { key: "stages", name: "Stages", groups })))!;
  await steps(draft, true);
  const next = [stage("Q1", "Opera"), local, ruin, unknown].map((t) => ({ ...t, group: undefined }));
  const later = (await handIn(db, stages(next, { key: "stages", name: "Stages", questions: [], groups: [] })))!;
  // Somebody chose against ruins and against the least known, never against this one.
  assert.deepEqual((await db.query("select name, change, answer from public.list_draft_things where draft_id = $1", [later.draft])).rows, [{ name: "Small one", change: "new", answer: "on" }]);
  await db.query("delete from public.list_drafts where id = $1", [later.draft]);
  await steps(draft, false);
  await db.query("delete from public.list_drafts where id = $1", [draft]);
});

test("an update sets guests aside, a new list starts without them, and undo puts them back", options, async () => {
  const about = { key: "rugby", name: "Rugby venues", under: "rugby", category: { key: "stadium", primitive: "place" as const, name: "Venue", plural: "venues", icon: "MaskHappy", hue: "films", logged: "Been here", wishlisted: "Want to go", counted: "visited", repeatable: true, themes: ["culture"] }, questions: [], groups: [], takesHosts: true };
  const home = stage("Q21", "Twickenham"), guest = stage("Q22", "Old Trafford", { lat: 45.9 }), later = stage("Q23", "San Siro", { lat: 45.6 });
  await db.query("insert into public.entity_types (key, name, primitive) values ('rugby', 'Rugby', 'place') on conflict (key) do nothing");
  assert.deepEqual(check(stages([{ ...guest, hosts: true }])), ["wikidata Q22: only on a list that takes hosts"]);
  // Live with both, before there were homes and guests.
  const first = (await handIn(db, stages([home, guest], about)))!;
  await steps(first.draft, true);
  const list = (await db.query("select id, takes_hosts from public.lists where slug = 'rugby-venues'")).rows[0];
  assert.equal(list.takes_hosts, true);
  assert.deepEqual(await members(list.id), ["Old Trafford", "Twickenham"]);
  const { draft } = (await handIn(db, stages([home, { ...guest, hosts: true }, { ...later, hosts: true }], about)))!;
  const rows = (await db.query("select name, change, answer, hosts from public.list_draft_things where draft_id = $1 order by change", [draft])).rows;
  assert.deepEqual(rows.map((r) => [r.change, r.name, r.answer, r.hosts]), [["aside", "Old Trafford", "on", true], ["new", "San Siro", "on", true]]);
  assert.equal(((await admin("admin_draft($1)", draft)) as { changes: { aside: number } }).changes.aside, 1);
  assert.equal(((await admin("admin_draft_things($1, 'aside')", draft)) as { total: number }).total, 1);
  await steps(draft, true);
  assert.deepEqual(await members(list.id), ["Twickenham"]);
  const hosts = async () => (await db.query("select e.canonical_name as n from public.list_members m join public.entities e on e.id = m.entity_id where m.list_id = $1 and m.hosts and m.excluded order by 1", [list.id])).rows.map((r) => r.n);
  assert.deepEqual(await hosts(), ["Old Trafford", "San Siro"]);
  assert.equal(await handIn(db, stages([home, { ...guest, hosts: true }, { ...later, hosts: true }], about)), null, "nothing changed, nothing to look at");
  await steps(draft, false);
  assert.deepEqual(await members(list.id), ["Old Trafford", "Twickenham"]);
  assert.deepEqual(await hosts(), []);
  // A guest gets a club of its own.
  await steps(draft, true);
  const next = (await handIn(db, stages([home, { ...guest, hosts: true }, later], about)))!;
  await steps(next.draft, true);
  assert.deepEqual(await members(list.id), ["San Siro", "Twickenham"]);
  await assertFresh();
});

test("a load of another list leaves the cities of a reviewed list alone", options, async () => {
  const { draft } = (await handIn(db, stages(all)))!;
  await steps(draft, true);
  const cities = async () => (await db.query("select x.child_id, x.parent_id from public.containment_edges x join public.entities e on e.id = x.child_id where e.natural_key ~ '^Q\\d$' order by 1, 2")).rows;
  const had = await cities();
  assert.ok(had.length > 0);
  await load(climb("ventoux", "Mont Ventoux"), climb("huez", "Alpe d'Huez"), climb("cauberg", "Cauberg"));
  assert.deepEqual(await cities(), had);
});

test("undo needs a list for a week, then it goes, and a next version still knows it", options, async () => {
  const { draft } = (await handIn(db, stages(all)))!;
  await admin("admin_draft_answer($1, 'off')", (await thing(draft, "Small one")).id);
  await steps(draft, true);
  const short = async () => (await db.query("select public.shorten_drafts() as n")).rows[0].n;
  assert.equal(await short(), 0, "not yet");
  await db.query("update public.catalogue_edits set created_at = now() - interval '8 days'");
  assert.equal(await short(), 1);
  assert.equal(await short(), 0, "once");
  assert.deepEqual([await thing(draft, "Opera"), (await thing(draft, "Palace")).place], [undefined, "Lyon, France"], "what is still open keeps all");
  const cities = async () => (await db.query("select x.child_id, x.parent_id from public.containment_edges x join public.entities e on e.id = x.child_id where e.natural_key ~ '^Q\\d$' order by 1, 2")).rows;
  const had = await cities();
  assert.ok(had.length > 0 && (await db.query("select 1 from public.came_by_hand")).rowCount);
  await load(climb("ventoux", "Mont Ventoux"), climb("huez", "Alpe d'Huez"), climb("cauberg", "Cauberg"));
  assert.deepEqual(await cities(), had, "a load leaves their city alone");
  assert.equal((await admin("admin_draft($1)", draft) as { fixed: boolean }).fixed, true);
  await assert.rejects(admin("admin_draft_start($1, false)", draft), /more than a week/);
  assert.equal(await handIn(db, stages(all)), null, "nothing changed, and what was left off stays off");
  await admin("admin_draft_answer($1, 'on')", (await thing(draft, "Palace")).id);
  await steps(draft, true);
  assert.equal((await members((await theatres()).id)).length, 4);
});

test("a catalogue takes whatever comes in of its kind", options, async () => {
  await db.query(`
    insert into public.catalogues (key, name, entity_type_id, size_class) values ('all_climbs', 'All climbs', 2, 'large');
    insert into public.lists (catalogue_id, name, slug, kind, is_official, takes_all) select id, name, key, 'manual', true, true from public.catalogues where key = 'all_climbs';
    insert into public.list_members (list_id, entity_id, rank, pinned) select 3, entity_id, row_number() over (order by entity_id desc), true from public.list_members where list_id = 1;
    select public.refresh_list(3)`);
  await load(climb("ventoux", "Mont Ventoux"), climb("huez", "Alpe d'Huez"), climb("izoard", "Izoard"));
  assert.deepEqual(await members(3), ["Alpe d'Huez", "Mont Ventoux", "Izoard"]);
  await assertFresh();
  // Something of somebody only joins once it was checked, and then with its places.
  await db.query(`insert into public.entities (entity_type_id, canonical_name, slug, source, natural_key, status, created_by) values (2, 'Our hill', 'our-hill', 'pinpoint', 'h', 'unchecked', $1)`, [SANNE]);
  await db.query("insert into public.containment_edges (child_id, parent_id, kind) select id, 1, 'geographic' from public.entities where natural_key = 'h'");
  await db.query("select public.refresh_entities(array(select id from public.entities where natural_key = 'h'))");
  assert.equal((await members(3)).length, 3);
  await db.query("update public.entities set status = 'active' where natural_key = 'h'");
  assert.equal((await members(3)).length, 4);
  await assertFresh();
  // Undoing a merge gives it back its own place in the order.
  const edit = await admin("admin_merge($1, $2)", await id("Alpe d'Huez"), await id("Izoard"));
  assert.equal((await members(3)).length, 3);
  await admin("admin_undo($1)", edit);
  assert.deepEqual(await members(3), ["Alpe d'Huez", "Mont Ventoux", "Izoard", "Our hill"]);
  await assertFresh();
  // A list that is taken back takes its things out of the catalogue too.
  const { draft } = (await handIn(db, stages(all, { category: { key: "climb" } as WaitingFile["category"] })))!;
  await steps(draft, true);
  assert.equal((await members(3)).length, 8);
  await steps(draft, false);
  assert.equal((await members(3)).length, 4);
  await assertFresh();
});

test("a list of only facts says so, and a small type is followed when it may be", options, async () => {
  const facts = async () => (await db.query("select public.explore_lists() -> 'lists' as l")).rows[0].l.find((l: { id: number }) => l.id === 1).facts;
  assert.equal(await facts(), undefined);
  const edit = await admin("admin_save_list(1, $1)", JSON.stringify({ picked: false }));
  assert.equal(await facts(), true);
  assert.equal((await admin("admin_list(1)") as { picked: boolean }).picked, false);
  await admin("admin_undo($1)", edit);
  assert.equal(await facts(), undefined);

  await db.query(`insert into public.category_facts (entity_type_id, key, own_name) values (2, 'level', '{} climbs');
    update public.lists set follow_mode = 'both' where id = 1;
    update public.entities set attributes = attributes || '{"level": "Steep"}' where id = (select min(entity_id) from public.list_members where list_id = 1)`);
  await load(climb("ventoux", "Mont Ventoux"), climb("huez", "Alpe d'Huez"));
  const types = async () => (await db.query("select name from public.list_type_parts(1)")).rows.map((r) => r.name);
  assert.deepEqual(await types(), []);
  assert.equal((await db.query("update public.category_types set follow_few = true where key = 'level'")).rowCount, 1);
  assert.deepEqual(await types(), ["Steep"]);
});

test("a file with mistakes is refused before it reaches the database", () => {
  assert.deepEqual(check(stages(all)), []);
  const wrong = check(stages([stage("Q1", "A"), stage("Q1", "A"), stage("Q2", " "), stage("Q3", "C", { lat: null }), stage("Q4", "D", { group: "x" }), stage("Q5", "E", { tags: ["y"] })]));
  assert.equal(wrong.length, 5);
});

test("a photo from the back-end replaces, crops, goes and comes back, and an import leaves it alone", options, async () => {
  const ventoux = await id("Mont Ventoux"), file = (n: number) => `${ventoux}/00000000-0000-4000-8000-00000000000${n}`;
  const now = async () => (await db.query("select storage_path as path, kind, focus_y as y, by_hand, licence from public.entity_images where entity_id = $1", [ventoux])).rows[0];
  const put = (p: object | null) => admin("admin_save_photo($1, $2)", ventoux, p && JSON.stringify(p));
  const picture: Picture = { entity: { source: "curated", key: "climb/ventoux" }, kind: "outline", svgPath: "M0 0L1 1Z", svgViewbox: "0 0 1 1", source: "osm", sourceUrl: "https://example.org", licence: "ODbL" };
  assert.equal((await loadPictures(db, [picture], { apply: true })).drawings, 1);

  await assert.rejects(put({ path: "4/00000000-0000-4000-8000-000000000001", size: 1280 }), /did not arrive/);
  await assert.rejects(put({ path: file(1), size: 1280, y: 2 }), /outside the photo/);
  assert.equal(await put(null), null);
  const first = await put({ path: file(1), size: 1280, format: "jpg", x: 0.5, y: 0.25 });
  assert.deepEqual(await now(), { path: file(1), kind: "photo", y: 0.25, by_hand: true, licence: null });
  assert.deepEqual((await loadPictures(db, [picture], { apply: true })).byHand, ["curated climb/ventoux"]);
  assert.equal((await now()).path, file(1));

  assert.equal(await put({ x: 0.5, y: 0.25 }), null);
  const second = await put({ x: 0.5, y: 0.75 });
  await assert.rejects(admin("admin_undo($1)", first), /Undo that first/);
  // Off again: the drawing that was there before the photo comes back, and still no import touches it.
  const third = await put(null);
  assert.equal((await now()).kind, "outline");
  assert.equal((await loadPictures(db, [picture], { apply: true })).byHand.length, 1);
  await admin("admin_undo($1)", third);
  assert.equal((await now()).y, 0.75);
  await admin("admin_undo($1)", second);
  assert.equal((await now()).y, 0.25);
  // A merge takes the photo along, so that one goes first.
  const merge = await admin("admin_merge($1, $2)", ventoux, await id("Alpe d'Huez"));
  await assert.rejects(admin("admin_undo($1)", first), /Undo that first/);
  await admin("admin_undo($1)", merge);
  await admin("admin_undo($1)", first);
  assert.deepEqual([(await now()).kind, (await now()).by_hand], ["outline", false]);
  assert.equal((await loadPictures(db, [picture], { apply: true })).byHand.length, 0);
});

test("only the back-end uploads a photo of a thing, under a name of its own", options, async () => {
  await db.query("grant usage on schema storage to authenticated; grant insert on storage.objects to authenticated; alter table storage.objects enable row level security");
  const upload = (who: string, name: string) => as(who, "insert into storage.objects (bucket_id, name) values ('entity-images', $1)", [name]);
  const name = "3/00000000-0000-4000-8000-000000000001/1280.jpg";
  await upload(ADMIN, name);
  await assert.rejects(upload(SANNE, name), /row-level security/);
  await assert.rejects(upload(ADMIN, "3/1280.webp"), /row-level security/);
});

test("the city of a thing changes by hand, with undo, and links from a file leave it alone", options, async () => {
  await db.query(`insert into public.entity_types (key, name, primitive) values ('city', 'City', 'place');
    insert into public.entities (entity_type_id, canonical_name, slug, source, natural_key, lat, lng)
      select id, c, lower(c), 'wikidata', k, 45, 6 from public.entity_types, (values ('Lyon', 'Q456'), ('Nice', 'Q33959')) x(c, k) where key = 'city'`);
  const lyon = await id("Lyon"), nice = await id("Nice"), huez = await id("Alpe d'Huez");
  await db.query("select public.refresh_entities($1)", [[lyon, nice]]);
  const links = { links: [{ source: "curated", key: "climb/huez", qid: null, name: "Alpe d'Huez", cities: ["Q456"] }] } as unknown as Parameters<typeof loadBundles>[2]["cityLinks"];
  const link = () => loadBundles(db, [], { apply: true, cityLinks: links } as Parameters<typeof loadBundles>[2]);
  const cities = async () => (await db.query("select public.entity_cities($1) as c", [huez])).rows[0].c;
  await link();
  assert.deepEqual(await cities(), [lyon]);
  await assert.rejects(save("Alpe d'Huez", { cities: [await id("France")] }), /not a city/);
  const edit = await save("Alpe d'Huez", { place: [43.7, 7.2], cities: [nice] });
  assert.deepEqual([await cities(), (await entity("Alpe d'Huez")).overrides.cities], [[nice], [lyon]]);
  assert.deepEqual((await admin("admin_entity($1)", huez) as { cities: object }).cities, { [lyon]: "Lyon", [nice]: "Nice" });
  await assertFresh();
  await link();
  assert.deepEqual(await cities(), [nice]);
  await admin("admin_undo($1)", edit);
  assert.deepEqual([await cities(), (await entity("Alpe d'Huez")).overrides], [[lyon], {}]);
  await save("Alpe d'Huez", { cities: [] });
  await link();
  assert.deepEqual(await cities(), []);
  await assertFresh();
});

test("a new list says what it was checked on, and going live fills that in", options, async () => {
  const add = async (slug: string, name: string) => (await db.query<{ id: string }>("update public.lists set name = $2, visibility = 'public', is_official = true where slug = $1 returning id", [slug, name])).rows[0].id;
  const climbs = await add("climbs", "Climbs"), countries = await add("countries", "Countries");
  // Everything there is, nobody chose it. A pick of ours can't have parts.
  await db.query("update public.lists set picked = false where id = any($1::bigint[])", [[climbs, countries]]);
  const top = (await db.query<{ id: string }>("insert into public.lists (catalogue_id, name, slug, kind, is_official, visibility) select catalogue_id, 'Top climbs', 'top-climbs', 'manual', true, 'public' from public.lists where id = $1 returning id", [climbs])).rows[0].id;
  const good = stages(all).check!;
  await assert.rejects(handIn(db, stages(all, { check: undefined })), /not checked against the rules.*part_of or bigger, famous, picked_by, changes, missing/);
  await assert.rejects(handIn(db, stages(all, { check: { ...good, picked_by: "Somebody" } })), /picked_url/);

  const { draft } = (await handIn(db, stages(all, { check: { ...good, bigger: null, part_of: "climbs", famous: true, missing: true } })))!;
  type Check = { check: Record<string, unknown>; could_be_in: { id: string; name: string }[] };
  const now = async () => (await admin("admin_draft($1)", draft)) as Check;
  assert.deepEqual([(await now()).check.part_of, (await now()).could_be_in.map((l) => l.name)], [climbs, ["Climbs", "Countries"]]);
  await assert.rejects(admin("admin_draft_save($1, $2)", draft, JSON.stringify({ check: { part_of: "99999" } })), /only be part of a catalogue/);
  await assert.rejects(admin("admin_draft_save($1, $2)", draft, JSON.stringify({ check: { part_of: top } })), /only be part of a catalogue/);
  await assert.rejects(admin("admin_save_list($1, $2)", climbs, JSON.stringify({ part_of_id: Number(top) })), /only be part of a catalogue/);
  const choices = async () => ((await admin("admin_list($1)", climbs)) as Check).could_be_in.map((l) => l.name);
  assert.deepEqual(await choices(), ["Countries"]);
  // A list that is part of such a pick from before still says so.
  await db.query("update public.lists set part_of_id = $1 where id = $2", [top, climbs]);
  assert.deepEqual(await choices(), ["Countries", "Top climbs"]);
  await db.query("update public.lists set part_of_id = null where id = $1", [climbs]);
  await db.query("delete from public.lists where id = $1", [top]);
  await assert.rejects(admin("admin_draft_save($1, $2)", draft, JSON.stringify({ check: { picked_by: "x" } })), /Unknown answer/);
  await admin("admin_draft_save($1, $2)", draft, JSON.stringify({ check: { part_of: countries, bigger: null } }));
  // A newer version of the file keeps the answer.
  assert.equal((await handIn(db, stages(all, { check: { ...good, bigger: null, part_of: "climbs", famous: true, missing: true } })))!.draft, draft);
  await steps(draft, true);
  const list = await theatres();
  assert.deepEqual([list.part_of_id, list.famous, list.picked, list.takes_missing, list.bigger], [countries, true, false, true, null]);

  type Lone = { id: string; name: string; bigger: string | null }[];
  const lone = async () => (await admin("admin_no_catalogue()")) as Lone;
  // Countries has a list in it and Theatres is in one, so only Climbs is left.
  assert.deepEqual((await lone()).map((l) => [l.name, l.bigger]), [["Climbs", null]]);
  // Only a catalogue of the same category is offered, not just any with the same kind of things on it.
  type Match = { match: { name: string } | null }[];
  const match = async () => ((await admin("admin_no_catalogue()")) as Match)[0].match?.name ?? null;
  const other = (await db.query<{ id: string }>("insert into public.lists (catalogue_id, name, slug, kind, is_official, visibility, yours_first, category_id) select catalogue_id, 'All climbs', 'all-climbs', 'manual', true, 'public', true, (select id from public.entity_types where key = 'country') from public.lists where id = $1 returning id", [climbs])).rows[0].id;
  assert.equal(await match(), null);
  await db.query("update public.lists set category_id = null where id = $1", [other]);
  assert.equal(await match(), "All climbs");
  await admin("admin_save_list($1, $2)", climbs, JSON.stringify({ bigger: "Mountains" }));
  assert.equal((await lone())[0].bigger, "Mountains");
  await admin("admin_save_list($1, $2)", climbs, JSON.stringify({ part_of_id: Number(countries), bigger: null }));
  assert.deepEqual(await lone(), []);
  await assert.rejects(as(SANNE, "select public.admin_no_catalogue()"));
});

test("a list of countries doesn't work out again what lies inside them", options, async () => {
  const country = (iso: string, name: string) => stage(null as never, name, { source: "iso3166", key: iso, countries: [], lat: null as never, lng: null as never, qid: null, city: null, attributes: {} } as never);
  const { draft } = (await handIn(db, stages([country("FR", "France"), country("IT", "Italy"), stage("Q1", "Opera")])))!;
  const inside = async () => (await db.query("select c.xmin::text, c.ctid::text, c.descendant_id from public.containment_closure c join public.entities e on e.id = c.descendant_id where e.natural_key like 'climb/%' order by 3, 2")).rows;
  const before = await inside();
  assert.ok(before.length);
  await steps(draft, true);
  assert.deepEqual(await inside(), before);
  const { rows: [{ id }] } = await db.query<{ id: string }>("select list_id as id from public.list_drafts where id = $1", [draft]);
  assert.equal((await members(id)).length, 3);
  await assertFresh();
  await admin("admin_list_remove($1, 1)", id);
  await admin("admin_list_add($1, $2)", id, JSON.stringify([{ id: "1" }]));
  assert.deepEqual(await inside(), before);
  await assertFresh();
  await steps(draft, false);
  assert.deepEqual(await inside(), before);
  await assertFresh();
});

test("a new list says what it is a category of", options, async () => {
  const c = stages(all).category, golf = { ...c, key: "golf_course", name: "Golf course", heading: undefined };
  await assert.rejects(handIn(db, stages(all, { category: golf })), /"Golf course" is a new kind without a category/);
  await assert.rejects(handIn(db, stages(all, { category: golf, under: "golf_course" })), /without a category/);
  await assert.rejects(handIn(db, stages(all, { category: { ...golf, shown_under: "golf" } })), /"golf" is no category/);
  await db.query("update public.entity_types set used_for = 'things' where key = 'climb'");
  await assert.rejects(handIn(db, stages(all, { category: { key: "climb" } })), /only what people tick/);
  await handIn(db, stages(all, { category: { ...golf, heading: "Golf" } }));
});

test("the category of a new list can be chosen while it waits", options, async () => {
  await db.query("insert into public.themes (key, name) values ('sports', 'Sports') on conflict do nothing");
  await db.query("update public.entity_types set heading = 'Cycling' where key = 'climb'");
  const c = stages(all).category, golf = { ...c, key: "golf_course", name: "Golf course", heading: "Golf courses" };
  type Now = { under: string | null; new_under: { name: string; theme: string; icon: string; hue: string } | null; new_category: object | null };
  const now = async (d: string) => (await admin("admin_draft($1)", d)) as Now;
  const save = (d: string, under: unknown) => admin("admin_draft_save($1, $2)", d, JSON.stringify({ under }));
  const type = async (key: string) => (await db.query("select heading, used_for, icon, hue, (select key from public.entity_types u where u.id = t.shown_under_id) as under, (select array_agg(h.key::text) from public.entity_type_themes x join public.themes h on h.id = x.theme_id where x.entity_type_id = t.id) as themes from public.entity_types t where key = $1", [key])).rows[0];
  const lists = async (d: string) => (await db.query("select g.key from public.list_drafts x join public.lists l on l.id = x.list_id left join public.entity_types g on g.id = l.category_id where x.id = $1", [d])).rows[0].key;

  // A new kind takes the new category itself.
  const { draft } = (await handIn(db, stages(all, { category: golf })))!;
  await assert.rejects(save(draft, { name: "", theme: "sports" }), /Give the category a name/);
  await assert.rejects(save(draft, { name: "Golf", theme: "nope" }), /Pick a theme/);
  await assert.rejects(save(draft, { name: "Golf", theme: "sports" }), /Pick an icon and a colour/);
  const look = { icon: "Golf", hue: "nature" };
  await assert.rejects(save(draft, { key: "nope" }), /Pick a category/);
  await assert.rejects(save(draft, { name: "country", theme: "sports", ...look }).then(() => save(draft, { key: "golf_course" })), /Pick a category/);
  await save(draft, { name: "cycling", theme: "sports" });
  assert.deepEqual([(await now(draft)).under, (await now(draft)).new_under], ["climb", null], "one we have already is that one");
  await save(draft, { name: "Golf", theme: "sports", ...look });
  assert.deepEqual((await now(draft)).new_under, { name: "Golf", theme: "sports", ...look });
  await steps(draft, true);
  assert.deepEqual(await type("golf_course"), { heading: "Golf", used_for: "both", ...look, under: null, themes: ["sports"] });
  assert.equal(await lists(draft), null);

  // A new kind under one we have.
  const second = (await handIn(db, stages([stage("Q11", "Hall")], { key: "halls", name: "Halls", category: { ...golf, key: "hall", name: "Hall" } })))!.draft;
  await save(second, { key: "climb" });
  await steps(second, true);
  assert.deepEqual([(await type("hall")).under, (await type("hall")).heading, await lists(second)], ["climb", null, null]);

  // A kind we have: only this list gets another category, also a new one.
  const third = (await handIn(db, stages([stage("Q12", "Peak")], { key: "peaks", name: "Peaks", category: { key: "climb" } })))!.draft;
  assert.equal((await now(third)).under, "climb");
  await save(third, { name: "Sailing", theme: "sports", icon: "Boat", hue: "travel" });
  await steps(third, true);
  assert.equal(await lists(third), "sailing");
  // A file can bring that category along.
  const diving = { name: "Diving", theme: "sports", icon: "Boat", hue: "travel" };
  const fourth = (await handIn(db, stages([stage("Q13", "Reef")], { key: "reefs", name: "Reefs", category: { key: "climb" }, newUnder: diving as never })))!.draft;
  assert.deepEqual((await now(fourth)).new_under, diving);
  assert.deepEqual(await type("sailing"), { heading: "Sailing", used_for: "lists", icon: "Boat", hue: "travel", under: null, themes: ["sports"] });
  assert.equal((await type("climb")).heading, "Cycling");
});

test("a waiting list can be removed and put back, and stays away when it comes in again", options, async () => {
  const file = () => stages([stage("Q21", "Pier")], { key: "piers", name: "Piers", category: { key: "climb" } });
  const { draft } = (await handIn(db, file()))!;
  const waits = async () => ((await admin("admin_drafts()")) as { id: string }[]).some((d) => d.id === String(draft));
  const removed = async () => ((await admin("admin_removed_drafts()")) as { id: string; name: string }[]).filter((d) => d.id === String(draft)).map((d) => d.name);
  assert.ok(await waits());
  await admin("admin_draft_remove($1, true)", draft);
  assert.deepEqual([await waits(), await removed()], [false, ["Piers"]]);
  await assert.rejects(admin("admin_draft_start($1, true)", draft), /Put it back first/);
  await assert.rejects(admin("admin_draft_save($1, $2)", draft, JSON.stringify({ name: "Jetties" })), /Put it back first/);

  const again = await handIn(db, file());
  assert.deepEqual([again?.draft, again?.removed, await waits()], [draft, true, false]);
  await assert.rejects(handIn(db, { ...file(), key: "piers_two" }), /was removed in the back-end/);

  await admin("admin_draft_remove($1, false)", draft);
  assert.deepEqual([await waits(), await removed()], [true, []]);
  await steps(draft, true);
  await assert.rejects(admin("admin_draft_remove($1, true)", draft), /Only a list that waits/);

  // An update that was removed says nothing about the next one.
  const update = (await handIn(db, stages([stage("Q21", "Pier"), stage("Q22", "Quay")], { key: "piers", name: "Piers", category: { key: "climb" } })))!;
  assert.equal(update.kind, "update");
  await admin("admin_draft_remove($1, true)", update.draft);
  const next = (await handIn(db, stages([stage("Q21", "Pier"), stage("Q22", "Quay")], { key: "piers", name: "Piers", category: { key: "climb" } })))!;
  assert.deepEqual([next.draft, next.things, next.removed], [update.draft, 1, undefined]);
  await admin("admin_draft_remove($1, true)", update.draft);
  // Undoing the list itself isn't held up by it.
  await steps(draft, false);
  assert.ok(await waits());
});
