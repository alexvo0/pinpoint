import assert from "node:assert/strict";
import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import { after, before, test } from "node:test";
import { Client } from "pg";

// The answers to pick from when logging, what people type instead, and what the back-end does with that.
// Needs a server with PostGIS where a throwaway database may be created. Never point it at Supabase.
const serverUrl = process.env.TEST_DATABASE_URL;
const options = { skip: serverUrl ? false : "TEST_DATABASE_URL is not set" };
const DB_NAME = "choices_test";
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
    truncate public.entity_types, public.catalogues, public.entities, public.lists restart identity cascade;
    insert into auth.users (id, email) values ('${ANNA}', 'anna@example.com'), ('${BEN}', 'ben@example.com');
    insert into public.profiles (id, username, display_name) values ('${ANNA}', 'anna', 'Anna'), ('${BEN}', 'ben', 'Ben') on conflict (id) do nothing;
    update public.profiles set role = 'admin' where username = 'ben';
    insert into public.entity_types (key, name, primitive, repeatable) values ('musical', 'Musical', 'work', true), ('race_track', 'Race track', 'place', true);
    insert into public.entity_type_log_fields (entity_type_id, field_key, options_override) values (1, 'venue', null), (1, 'stand', '["Stalls"]'), (2, 'stand', null);
    insert into public.entities (entity_type_id, canonical_name, slug, source, natural_key, attributes) values
      (1, 'Cabaret', 'cabaret', 'x', '1', '{"venues": [{"name": "Playhouse Theatre", "city": "London", "wikidata": "Q1"}]}'),
      (1, 'Evita', 'evita', 'x', '2', '{"venues": [{"name": "Palace Theatre", "city": "New York"}, {"name": "Palace Theatre", "city": "London"}]}'),
      (2, 'Zandvoort', 'zandvoort', 'x', '3', '{}'), (2, 'Monza', 'monza', 'x', '4', '{}');
    insert into public.log_choices (field_key, entity_type_id, name, city, wikidata, weight) values
      ('venue', 1, 'Carré Theatre', 'Amsterdam', 'Q9', 900), ('venue', 1, 'Playhouse Theatre', 'London', 'Q1', 700);`);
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
    const { r } = (await db.query(sql, values)).rows[0];
    await db.query("commit");
    return r as T;
  } catch (e) {
    await db.query("rollback");
    throw e;
  }
}
const CABARET = 1, EVITA = 2, ZANDVOORT = 3, MONZA = 4;
type Choice = { id: string; field: string; name: string; city: string | null; everywhere: boolean };
type Answer = { entity: string; field: string; key: string; answer: string; people: number };
const log = (uid: string, entity: number, fields: Record<string, unknown>, visibility = "friends") =>
  as<{ id: string }>(uid, "select public.my_save_log($1) as r", [{ entity, status: "logged", visibility, fields, another: true }]);
const find = (entity: number, field: string, q: string) => as<{ name: string; city?: string }[]>(ANNA, "select public.find_log_choices($1, $2, $3) as r", [entity, field, q]);
const of = async (entity: number) => (await as<Choice[]>(ANNA, "select public.log_choices_of($1) as r", [entity])).map((c) => `${c.field}: ${c.name}`);
const waiting = async () => (await as<Answer[]>(BEN, "select public.admin_answers() as r")).map((a) => [Number(a.entity), a.field, a.answer, a.people]);
const add = (entity: number, field: string, name: string, city: string | null, scope: string, answer: string | null = null) =>
  as<string | null>(BEN, "select public.admin_add_choice($1, $2, $3, $4, $5, $6) as r", [entity, field, name, city, scope, answer]);
const undo = (edit: string | null) => as(BEN, "select public.admin_undo($1) as r", [edit]);

test("a search looks at every musical, each theatre once, in the city too", options, async () => {
  assert.deepEqual((await find(CABARET, "venue", "palace")).map((c) => c.city), ["London", "New York"]);
  assert.deepEqual((await find(CABARET, "venue", "london palace")).map((c) => c.city), ["London"]);
  assert.deepEqual((await find(EVITA, "venue", "carre")).map((c) => c.name), ["Carré Theatre"]);
  assert.equal((await find(EVITA, "venue", "playhouse")).length, 1);
  assert.deepEqual(await find(EVITA, "venue", "p"), []);
  assert.deepEqual(await find(EVITA, "venue", "100%_"), []);
  assert.deepEqual(await find(EVITA, "stand", "stalls"), []);
});

test("only answers nobody can pick yet wait, without private logs", options, async () => {
  await log(ANNA, CABARET, { venue: { name: "Playhouse Theatre", city: "London" }, stand: "stalls" });
  await log(ANNA, EVITA, { venue: { name: "Carre  theatre" } });
  await log(ANNA, CABARET, { venue: { name: "My secret cellar" } }, "private");
  assert.deepEqual(await waiting(), []);
  await log(ANNA, CABARET, { venue: { name: "Theater Zuidplein" } });
  await log(ANNA, CABARET, { venue: { name: "Theater Zuidplein" } });
  await log(BEN, CABARET, { venue: { name: "theater zuidplein" } });
  await log(ANNA, ZANDVOORT, { stand: "Tarzan" });
  assert.deepEqual((await waiting()).sort(), [[CABARET, "venue", "Theater Zuidplein", 2], [ZANDVOORT, "stand", "Tarzan", 1]]);
});

test("adding one settles it, and undo brings it back", options, async () => {
  const edit = await add(CABARET, "venue", "Theater Zuidplein", "Rotterdam", "thing", "theater zuidplein");
  assert.deepEqual(await of(CABARET), ["venue: Theater Zuidplein"]);
  assert.deepEqual(await of(EVITA), []);
  assert.deepEqual((await find(EVITA, "venue", "zuidplein")).map((c) => c.city), ["Rotterdam"]);
  assert.deepEqual((await waiting()).map((a) => a[1]), ["stand"]);
  await undo(edit);
  assert.deepEqual(await of(CABARET), []);
  assert.equal((await waiting()).length, 2);
});

test("a stand is only for its own track, unless it is added everywhere", options, async () => {
  const first = await add(ZANDVOORT, "stand", "Tarzan", null, "thing", "tarzan");
  assert.deepEqual([await of(ZANDVOORT), await of(MONZA)], [["stand: Tarzan"], []]);
  await log(ANNA, MONZA, { stand: "Tarzan" });
  assert.deepEqual((await waiting()).map((a) => a[0]).sort(), [CABARET, MONZA]);
  const all = await add(MONZA, "stand", "tarzan", null, "all", "tarzan");
  assert.deepEqual([await of(ZANDVOORT), await of(MONZA)], [["stand: Tarzan"], ["stand: Tarzan"]]);
  await assert.rejects(undo(first), /Something newer/);
  await undo(all);
  await undo(first);
  assert.deepEqual([await of(ZANDVOORT), await of(MONZA)], [[], []]);
});

test("a declined answer stays away, and one that is taken off comes back with undo", options, async () => {
  const no = await as<string>(BEN, "select public.admin_decline_answer($1, 'venue', 'theater zuidplein') as r", [CABARET]);
  assert.ok((await waiting()).every((a) => a[0] !== CABARET));
  await undo(no);
  assert.ok((await waiting()).some((a) => a[0] === CABARET));
  await add(EVITA, "venue", "Carré Theatre", "Amsterdam", "thing");
  const [c] = await as<Choice[]>(ANNA, "select public.log_choices_of($1) as r", [EVITA]);
  const off = await as<string>(BEN, "select public.admin_remove_choice($1, $2) as r", [EVITA, c.id]);
  assert.deepEqual(await of(EVITA), []);
  await undo(off);
  assert.deepEqual(await of(EVITA), ["venue: Carré Theatre"]);
});

test("only an admin decides, and nobody else reads what was typed", options, async () => {
  for (const sql of ["public.admin_answers()", "public.admin_add_choice(1, 'venue', 'X', null, 'thing')", "public.admin_decline_answer(1, 'venue', 'x')", "public.admin_remove_choice(1, 1)"]) {
    await assert.rejects(as(ANNA, `select ${sql} as r`), /Not allowed/);
  }
  await assert.rejects(as(ANNA, "select public.undo_choice(null) as r"), /permission denied/);
  await assert.rejects(as(ANNA, "insert into public.log_choices (field_key, entity_type_id, name) values ('venue', 1, 'X') returning id as r"), /permission denied/);
  await assert.rejects(add(CABARET, "note", "X", null, "thing"), /does not exist/);
});
