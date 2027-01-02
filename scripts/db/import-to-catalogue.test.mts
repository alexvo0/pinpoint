import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import { after, before, beforeEach, test } from "node:test";
import { Client } from "pg";

// A file straight into a list of ours: it counts for who brings it, new names wait in the back-end, and Undo takes all of it back.
// Needs a server with PostGIS where a throwaway database may be created. Never point it at Supabase.
const serverUrl = process.env.TEST_DATABASE_URL;
const options = { skip: serverUrl ? false : "TEST_DATABASE_URL is not set" };
const DB_NAME = "import_catalogue_test", OURS = "20270113100000_import_to_catalogue.sql";
const SAM = "00000000-0000-0000-0000-000000000001", NOOR = "00000000-0000-0000-0000-000000000002", BOSS = "00000000-0000-0000-0000-000000000003";
const root = path.join(import.meta.dirname, "../..");
// Ids in the order they are inserted below.
const HAMILTON = 1, CABARET = 2, LION = 3, HAMLET = 4, GOLF = 6, MUSICALS = 1, PLAYS = 2, CARS = 3, HERITAGE = 4;

let db: Client, best: unknown;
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
  for (const file of (await readdir(migrations)).sort()) {
    // Musicals as it stands today, so this shows what becomes of it: two on it from the start, one put on it by the back-end since.
    if (file === OURS) await db.query(`
      insert into public.entity_types (key, name, primitive) values ('musical', 'Musical', 'work') on conflict do nothing;
      insert into public.catalogues (key, name, entity_type_id, size_class) select 'musicals', 'Musicals', id, 'finite' from public.entity_types where key = 'musical';
      insert into public.lists (name, slug, kind, is_official, catalogue_id, show_total) select 'Musicals', 'musicals', 'manual', true, id, false from public.catalogues where key = 'musicals';
      insert into public.entities (entity_type_id, canonical_name, slug, source, natural_key) select id, n, n, 'curated', n from public.entity_types, unnest(array['one', 'two', 'three']) n where key = 'musical';
      insert into public.list_members (list_id, entity_id) select l.id, e.id from public.lists l, public.entities e where l.slug = 'musicals' and e.source = 'curated';
      insert into public.list_drafts (key, kind, status, name, source, list_id) select 'musicals', 'update', 'live', 'Musicals', 'x', id from public.lists where slug = 'musicals';
      insert into public.list_draft_things (draft_id, source, key, name, entity_id) select d.id, 'curated', 'three', 'three', e.id from public.list_drafts d, public.entities e where e.canonical_name = 'three';`);
    await db.query((await readFile(path.join(migrations, file), "utf8")).replace(/^create extension .*\bhttp\b.*$/m, ""));
    if (file === OURS) best = (await db.query(`select (select jsonb_agg(e.canonical_name order by e.id) from public.list_members m join public.entities e on e.id = m.entity_id where m.list_id = b.id) as things,
      m.yours_first, (select count(*)::int from public.list_members where list_id = m.id) as kept, (select members from public.list_sizes where list_id = b.id) as size
      from public.lists b, public.lists m where b.slug = 'best-known-musicals' and m.slug = 'musicals'`)).rows[0];
  }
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
    truncate public.entity_types, public.catalogues, public.entities, public.lists, auth.users, public.catalogue_edits restart identity cascade;
    insert into public.entity_types (key, name, primitive, repeatable, ways, shown_under_id) values ('musical', 'Musical', 'work', true, null, null), ('play', 'Play', 'work', true, null, 1), ('car', 'Car', 'product', true, '{driven,spotted}', null),
      ('whs', 'World Heritage Site', 'place', false, null, null), ('film', 'Film', 'work', true, null, null), ('other', 'Other', 'work', true, null, null);
    insert into public.entities (entity_type_id, canonical_name, slug, source, natural_key) values
      (1, 'Hamilton', 'hamilton', 'curated', 'a'), (1, 'Cabaret', 'cabaret', 'curated', 'b'), (1, 'The Lion King', 'lion', 'curated', 'c'), (2, 'Hamlet', 'hamlet', 'wikidata', 'Q41567'),
      (4, 'Stonehenge', 'stone', 'unesco', '1'), (3, 'Golf', 'golf', 'curated', 'd');
    insert into public.catalogues (key, name, entity_type_id, size_class) values ('musicals', 'Musicals', 1, 'finite'), ('plays', 'Plays', 2, 'finite'), ('cars', 'Cars', 3, 'large'), ('whs', 'World Heritage', 4, 'large');
    insert into public.lists (name, slug, kind, is_official, catalogue_id, yours_first) values ('Musicals', 'musicals', 'manual', true, 1, true), ('Plays', 'plays', 'manual', true, 2, true), ('Cars', 'cars', 'manual', true, 3, true), ('World Heritage', 'whs', 'manual', true, 4, false);
    insert into public.list_members (list_id, entity_id) values (1, 1), (1, 2), (1, 3), (2, 4), (3, 6), (4, 5);
    select public.rebuild_containment_closure();
    insert into auth.users (id, email) values ('${SAM}', 's@x'), ('${NOOR}', 'n@x'), ('${BOSS}', 'b@x');
    update public.profiles set role = 'admin' where id = '${BOSS}';`);
});

const as = async (user: string) => { await db.query("reset role"); await db.query("select set_config('test.uid', $1, false)", [user]); await db.query(`set role ${user ? "authenticated" : "anon"}`); };
const one = async <T,>(sql: string, args: unknown[] = []): Promise<T> => (await db.query(sql, args)).rows[0]?.x as T;
const free = async <T,>(sql: string, args: unknown[] = []): Promise<T> => { await db.query("reset role"); return one<T>(sql, args); };
const bring = (key: string, list: number, items: unknown[], way: string | null = null, also: number[] = []) =>
  one<{ n: number; new: number }>("select my_import($1, $2, $3, $4, $5) as x", [key, list, JSON.stringify(items), way, also]);
const seen = { status: "logged", on: "2026-11-08", precision: "day", rating: 8 };
const onList = async (user: string, list = MUSICALS) => { await as(user); return one<string[]>("select coalesce(jsonb_agg(e.canonical_name order by e.canonical_name), '[]') as x from list_members m join entities e on e.id = m.entity_id where m.list_id = $1", [list]); };
type Name = { list_id: string; name: string; type: string; people: number; things: string[]; looked: boolean; found: unknown; same: { id: string; name: string; sure: boolean }[] };
const names = async () => { await as(BOSS); return one<Name[]>("select admin_new_names() as x"); };
const settle = async (rows: unknown[]) => { await as(BOSS); return one<{ edits: string[]; failed: { error: string }[] }>("select admin_settle_names($1) as x", [JSON.stringify(rows)]); };
const undo = async (edits: string[]) => { await as(BOSS); for (const e of [...edits].reverse()) await db.query("select admin_undo($1)", [e]); };
const logs = async (user: string) => free<{ name: string; status: string; on: string | null; rating: number | null; fields: object; note: string | null }[]>(
  "select coalesce(jsonb_agg(jsonb_build_object('name', e.canonical_name, 'status', l.status, 'on', l.occurred_on, 'rating', l.rating, 'fields', l.fields, 'note', l.note) order by e.canonical_name, l.occurred_on), '[]') as x from logs l join entities e on e.id = l.entity_id where l.user_id = $1", [user]);

test("Musicals becomes a catalogue, and what stood on it a list of its own", options, () => {
  assert.deepEqual(best, { things: ["one", "two"], yours_first: true, kept: 3, size: 2 });
});

test("which of our lists hold these things, and which take new names", options, async () => {
  await as(SAM);
  const got = await one<{ name: string; n: number; takes?: boolean }[]>("select my_import_lists($1, $2) as x", [[HAMILTON, CABARET, HAMLET], ["musical", "play", "whs"]]);
  assert.deepEqual(got.map((l) => [l.name, l.n, !!l.takes]), [["Musicals", 2, true], ["Plays", 1, true], ["World Heritage", 0, false]]);
});

test("a file counts at once for who brings it, and for nobody else", options, async () => {
  await as(SAM);
  const key = randomUUID();
  assert.deepEqual(await bring(key, MUSICALS, [{ id: "1", logs: [seen] }, { name: "Waitress", logs: [seen] }, { id: String(HAMLET), logs: [{ status: "logged" }] }, { id: String(LION) }], null, [PLAYS]), { n: 4, new: 1 });
  assert.deepEqual(await onList(SAM), ["Cabaret", "Hamilton", "The Lion King", "Waitress"]);
  assert.deepEqual(await onList(NOOR), ["Cabaret", "Hamilton", "The Lion King"]);
  assert.equal(await free("select members as x from list_sizes where list_id = 1"), 3);
  assert.deepEqual((await logs(SAM)).map((l) => [l.name, l.status, l.on, l.rating]), [["Hamilton", "logged", "2026-11-08", 8], ["Hamlet", "logged", null, null], ["The Lion King", "wishlisted", null, null], ["Waitress", "logged", "2026-11-08", 8]]);
  assert.deepEqual(await free("select jsonb_agg(list_id order by list_id) as x from list_follows where user_id = $1", [SAM]), [1, 2]);
  // The same file once more changes nothing.
  await as(SAM);
  assert.deepEqual(await bring(randomUUID(), MUSICALS, [{ id: "1", logs: [seen] }, { name: "waitress", logs: [seen] }]), { n: 2, new: 0 });
  assert.equal((await logs(SAM)).length, 4);
});

test("a title that nobody knows waits until a second person has it", options, async () => {
  await db.query("insert into catalogues (key, name, entity_type_id, size_class) values ('films', 'Films', 5, 'large'); insert into lists (name, slug, kind, is_official, catalogue_id, yours_first) values ('Films', 'films', 'manual', true, 5, true)");
  const id = await free<number>("select id as x from lists where slug = 'films'");
  await as(SAM); await bring(randomUUID(), id, [{ name: "Our Holiday", logs: [seen] }, { name: "Grandma's Attic", logs: [seen] }]);
  assert.deepEqual(await names(), []);
  await as(NOOR); await bring(randomUUID(), id, [{ name: "Our holiday", logs: [seen] }]);
  assert.deepEqual((await names()).map((n) => [n.name.toLowerCase(), n.people]), [["our holiday", 2]]);
  // A musical is looked at with the first person, as before.
  await as(SAM); await bring(randomUUID(), MUSICALS, [{ name: "Waitress", logs: [seen] }]);
  assert.deepEqual((await names()).map((n) => n.people).sort(), [1, 2]);
});

test("a log without a date gets that of the file and keeps the seat", options, async () => {
  await db.query("insert into logs (user_id, entity_id, status, rating, fields) values ($1, 2, 'logged', 6, '{\"stand\": \"Stalls\"}')", [SAM]);
  await as(SAM);
  await bring(randomUUID(), MUSICALS, [{ id: "2", note: "With the band", logs: [{ ...seen, rating: 7, fields: { venue: { name: "Kit Kat Club" } } }] }]);
  assert.deepEqual(await logs(SAM), [{ name: "Cabaret", status: "logged", on: "2026-11-08", rating: 7, fields: { stand: "Stalls", venue: { name: "Kit Kat Club" } }, note: "With the band" }]);
});

test("a year and a day in it are one visit, and two visits stay two", options, async () => {
  const row = (on: string, precision = "day", more: object = {}) => ({ status: "logged", on, precision, ...more });
  const days = async () => free<string[]>("select coalesce(jsonb_agg(occurred_on || ' ' || occurred_precision order by occurred_on, occurred_precision), '[]') as x from logs where user_id = $1", [SAM]);
  const from = async (had: ReturnType<typeof row>[], file: ReturnType<typeof row>[]) => {
    await db.query("reset role"); await db.query("delete from logs");
    for (const h of had) await db.query("insert into logs (user_id, entity_id, status, occurred_on, occurred_precision, rating, fields) values ($1, 2, 'logged', $2, $3, 6, $4)", [SAM, h.on, h.precision, (h as { fields?: object }).fields ?? {}]);
    await as(SAM); await bring(randomUUID(), MUSICALS, [{ id: "2", logs: file }]);
    const once = await days();
    await as(SAM); await bring(randomUUID(), MUSICALS, [{ id: "2", logs: file }]);
    assert.deepEqual(await days(), once, "the same file again changes nothing");
    return once;
  };
  const year = row("2013-01-01", "year"), month = row("2013-05-01", "month"), may = row("2013-05-12"), nov = row("2013-11-03");
  assert.deepEqual(await from([year], [may]), ["2013-05-12 day"]);
  assert.deepEqual(await from([may], [year]), ["2013-05-12 day"]);
  assert.deepEqual(await from([may], [month]), ["2013-05-12 day"]);
  assert.deepEqual(await from([year], [month]), ["2013-05-01 month"]);
  assert.deepEqual(await from([nov], [month]), ["2013-05-01 month", "2013-11-03 day"]);
  assert.deepEqual(await from([year], [row("2014-05-12")]), ["2013-01-01 year", "2014-05-12 day"]);
  // Two in one year.
  assert.deepEqual(await from([year], [may, nov]), ["2013-05-12 day", "2013-11-03 day"].sort());
  assert.deepEqual(await from([may, nov], [year]), ["2013-05-12 day", "2013-11-03 day"]);
  assert.deepEqual(await from([may], [nov]), ["2013-05-12 day", "2013-11-03 day"]);
  assert.deepEqual(await from([], [may, year]), ["2013-01-01 year", "2013-05-12 day"]);
  assert.deepEqual(await from([may], [may, year]), ["2013-01-01 year", "2013-05-12 day"]);
  // Another theatre is another evening.
  assert.deepEqual(await from([row("2013-01-01", "year", { fields: { venue: { name: "Carré" } } })], [row("2013-05-12", "day", { fields: { venue: { name: "Kit Kat Club" } } })]), ["2013-01-01 year", "2013-05-12 day"]);
  assert.deepEqual(await from([row("2013-01-01", "year", { fields: { venue: { name: "Carré" } } })], [row("2013-05-12", "day", { fields: { venue: { name: "Carre" } } })]), ["2013-05-12 day"]);
});

test("typed on a list of their own before: it counts on ours, once, and Undo takes only that back", options, async () => {
  await as(SAM);
  await db.query("select my_new_list('Theatre', 'musical', $1::jsonb, false, '{}', '{}'::jsonb)", [JSON.stringify([{ name: "Waitress", logs: [seen] }, { name: "Six", logs: [seen] }])]);
  const id = async (n: string) => free<string>("select id::text as x from entities where canonical_name = $1 and status <> 'merged'", [n]);
  const waitress = await id("Waitress"), was = await logs(SAM), key = randomUUID();
  await as(SAM);
  assert.deepEqual(await bring(key, MUSICALS, [{ id: waitress, name: "Waitress", logs: [seen] }]), { n: 1, new: 1 });
  assert.deepEqual(await logs(SAM), was);
  assert.ok((await onList(SAM)).includes("Waitress"));
  assert.ok(!(await onList(NOOR)).includes("Waitress"));
  assert.deepEqual((await names()).map((n) => n.name), ["Waitress"]);
  await as(SAM);
  await db.query("select my_undo_import($1)", [key]);
  assert.deepEqual(await logs(SAM), was);
  assert.ok(!(await onList(SAM)).includes("Waitress"));
  assert.equal(await free("select count(*)::int as x from list_members m join lists l on l.id = m.list_id where l.owner_id = $1 and not m.excluded", [SAM]), 2);
  // Ours in the meantime: what they typed becomes that one, with its log.
  await db.query("insert into entities (entity_type_id, canonical_name, slug, source, natural_key) values (1, 'Six', 'six', 'curated', 'six')");
  const six = await free<string>("select id::text as x from entities where natural_key = 'six'");
  await as(SAM);
  await bring(randomUUID(), MUSICALS, [{ id: six, name: "SIX", logs: [seen] }]);
  assert.deepEqual(await logs(SAM), was);
  assert.equal(await free("select count(*)::int as x from logs where user_id = $1 and entity_id = $2", [SAM, six]), 1);
});

test("Undo puts everything back as it was", options, async () => {
  await db.query("insert into logs (user_id, entity_id, status, rating, fields, created_at, updated_at) values ($1, 2, 'logged', 6, '{\"stand\": \"Stalls\"}', '2026-01-01', '2026-01-01'), ($1, 3, 'wishlisted', null, '{}', '2026-01-01', '2026-01-01')", [SAM]);
  const was = await logs(SAM), key = randomUUID();
  await as(SAM);
  await bring(key, MUSICALS, [{ id: "2", logs: [{ ...seen, with: ["Mum"] }] }, { id: "3", logs: [seen] }]);
  // A long file comes in parts.
  await bring(key, MUSICALS, [{ name: "Waitress", logs: [seen] }, { id: "1", logs: [seen] }], null, [PLAYS]);
  assert.equal((await logs(SAM)).length, 4);
  await as(NOOR);
  await assert.rejects(db.query("select my_undo_import($1)", [key]), /can't be undone/);
  await as(SAM);
  await db.query("select my_undo_import($1)", [key]);
  assert.deepEqual(await logs(SAM), was);
  assert.equal(await free("select count(*)::int as x from log_companions"), 0);
  assert.equal(await free("select count(*)::int as x from entities where canonical_name = 'Waitress'"), 0);
  assert.equal(await free("select count(*)::int as x from list_follows where user_id = $1", [SAM]), 0);
  await as(SAM);
  await assert.rejects(db.query("select my_undo_import($1)", [key]), /can't be undone/);
});

test("what somebody changed after the import stays with Undo", options, async () => {
  await as(SAM);
  const key = randomUUID();
  await bring(key, MUSICALS, [{ id: "1", logs: [seen] }, { name: "Waitress", logs: [seen] }]);
  await db.query("reset role; update logs set note = 'Mine', updated_at = now() + interval '1 second' from entities e where e.id = entity_id and e.canonical_name = 'Waitress'");
  await as(SAM);
  await db.query("select my_undo_import($1)", [key]);
  assert.deepEqual((await logs(SAM)).map((l) => l.name), ["Waitress"]);
  assert.ok((await onList(SAM)).includes("Waitress"));
});

test("cars that were spotted are no logs", options, async () => {
  await as(SAM);
  const key = randomUUID();
  await bring(key, CARS, [{ id: String(GOLF), logs: [seen] }], "spotted");
  assert.deepEqual(await logs(SAM), []);
  assert.deepEqual(await free("select jsonb_agg(jsonb_build_array(way, occurred_on)) as x from way_ticks"), [["spotted", "2026-11-08"]]);
  assert.equal(await free("select way as x from list_follows where user_id = $1", [SAM]), "spotted");
  await as(SAM);
  await assert.rejects(bring(randomUUID(), MUSICALS, [{ id: "1" }], "spotted"), /can't be tracked/);
  await db.query("select my_undo_import($1)", [key]);
  assert.equal(await free("select count(*)::int as x from way_ticks"), 0);
});

test("World Heritage takes no new names, and signed out nothing goes in", options, async () => {
  await as(SAM);
  await assert.rejects(bring(randomUUID(), HERITAGE, [{ name: "My garden", logs: [seen] }]), /takes nothing new/);
  await as("");
  await assert.rejects(bring(randomUUID(), MUSICALS, [{ id: "1" }]), /permission denied/);
  await as(SAM);
  await assert.rejects(db.query("select admin_new_names()"), /42501|not|only/i);
});

test("in the back-end: one row per name, also of two people, and an admin's own waits as well", options, async () => {
  await as(SAM); await bring(randomUUID(), MUSICALS, [{ name: "Waitress", logs: [seen] }, { name: "Lehman Trilogy", logs: [seen] }, { name: "The Lion Kings", logs: [seen] }]);
  await as(NOOR); await bring(randomUUID(), MUSICALS, [{ name: "waitress", logs: [seen] }]);
  await as(BOSS); await bring(randomUUID(), MUSICALS, [{ name: "Six", logs: [seen] }]);
  const rows = await names();
  assert.deepEqual(rows.map((r) => [r.name.toLowerCase(), r.people, r.looked]).sort(), [["lehman trilogy", 1, false], ["six", 1, false], ["the lion kings", 1, false], ["waitress", 2, false]]);
  assert.equal(rows.find((r) => r.name === "The Lion Kings")!.same[0]?.name, "The Lion King");
  // These are not on the map, so they aren't among the missing places.
  assert.deepEqual(await one("select admin_missing() as x"), []);
  await db.query("select admin_note_looks($1)", [JSON.stringify([{ type: "musical", name: "Waitress", found: { qid: "Q18153036", type: "musical", name: "Waitress", year: 2015 } }, { type: "musical", name: "Six", found: null }])]);
  const again = await names();
  assert.deepEqual(again.filter((r) => r.looked).map((r) => [r.name.toLowerCase(), !!r.found]).sort(), [["six", false], ["waitress", true]]);
});

test("Add: on the list for everybody by its real name, and undone it waits again", options, async () => {
  await as(SAM); await bring(randomUUID(), MUSICALS, [{ name: "The Bands Visit", logs: [seen] }]);
  await as(NOOR); await bring(randomUUID(), MUSICALS, [{ name: "The bands visit", logs: [seen] }]);
  const [row] = await names();
  const r = await settle([{ list: row.list_id, things: row.things, answer: "add", found: { qid: "Q7715044", type: "musical", name: "The Band\u2019s Visit", year: 2016 } }]);
  assert.deepEqual(r.failed, []);
  assert.ok((await onList("")).includes("The Band\u2019s Visit"));
  assert.equal(await free("select count(*)::int as x from log_reach g join entities e on e.id = g.entity_id where e.natural_key = 'Q7715044'"), 2);
  assert.deepEqual(await free("select attributes as x from entities where natural_key = 'Q7715044'"), { wikidata: "Q7715044", first_year: 2016 });
  // The next file with those words finds it.
  await as(NOOR);
  assert.equal((await one<{ exact: { name: string }[] }[]>("select my_match(array['the bands visit']) as x"))[0].exact[0].name, "The Band\u2019s Visit");
  assert.deepEqual(await names(), []);
  await undo(r.edits);
  assert.ok(!(await onList("")).includes("The Band\u2019s Visit"));
  assert.ok((await onList(SAM)).includes("The Band\u2019s Visit"));
  assert.equal((await names()).length, 1);
});

test("Same as ours: their log moves, the words are remembered, and undone it waits again", options, async () => {
  await as(SAM); await bring(randomUUID(), MUSICALS, [{ name: "Lion King London", logs: [seen] }]);
  const [row] = await names();
  const r = await settle([{ list: row.list_id, things: row.things, answer: "have", into: String(LION) }]);
  assert.deepEqual(r.failed, []);
  assert.deepEqual(await free("select jsonb_agg(entity_id) as x from log_reach where user_id = $1", [SAM]), [LION]);
  assert.deepEqual(await onList(SAM), ["Cabaret", "Hamilton", "The Lion King"]);
  await undo(r.edits);
  assert.equal((await names())[0].name, "Lion King London");
});

test("Put on another list: it changes kind, and who added it reads that once", options, async () => {
  await as(SAM); await bring(randomUUID(), MUSICALS, [{ name: "The Lehman Trilogy", logs: [seen] }]);
  const [row] = await names();
  const r = await settle([{ list: row.list_id, things: row.things, answer: "move", into: String(PLAYS) }]);
  assert.deepEqual(r.failed, []);
  assert.deepEqual(await onList("", PLAYS), ["Hamlet", "The Lehman Trilogy"]);
  assert.ok(!(await onList(SAM)).includes("The Lehman Trilogy"));
  assert.deepEqual(await free("select to_jsonb(q) - array['id', 'user_id', 'created_at', 'seen_at', 'n'] as x from notices q"), { kind: "moved", list_id: PLAYS, thing: "The Lehman Trilogy", reason: "It's a play, so it doesn't count for Musicals" });
  await undo(r.edits);
  assert.deepEqual(await onList("", PLAYS), ["Hamlet"]);
  assert.ok((await onList(SAM)).includes("The Lehman Trilogy"));
  assert.equal(await free("select count(*)::int as x from notices"), 0);
});

test("Leave it with them: off the list, in their diary, and one that fails doesn't stop the others", options, async () => {
  await as(SAM); await bring(randomUUID(), MUSICALS, [{ name: "Dinner show Rob", logs: [seen] }, { name: "To be or not", logs: [seen] }]);
  const rows = await names(), of = (n: string) => rows.find((x) => x.name === n)!;
  const r = await settle([{ list: "1", things: of("To be or not").things, answer: "add", found: { qid: "Q41567", type: "play", name: "Hamlet" } }, { list: "1", things: of("Dinner show Rob").things, answer: "leave" }]);
  assert.match(r.failed[0].error, /on here already/);
  assert.equal(r.edits.length, 1);
  assert.deepEqual((await logs(SAM)).map((l) => l.name), ["Dinner show Rob", "To be or not"]);
  assert.ok(!(await onList(SAM)).includes("Dinner show Rob"));
  assert.equal(await free("select kind as x from notices"), "left_off");
});
