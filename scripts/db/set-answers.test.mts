import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import { after, before, beforeEach, test } from "node:test";
import { Client } from "pg";
import { oldAnswers, toOneAnswer } from "../import/same-answers.mts";

// What a detail can say: picked for a new thing, changed in the back-end, and one word per answer.
// Needs a server with PostGIS where a throwaway database may be created. Never point it at Supabase.
const serverUrl = process.env.TEST_DATABASE_URL;
const options = { skip: serverUrl ? false : "TEST_DATABASE_URL is not set" };
const DB_NAME = "set_answers_test";
const SAM = "00000000-0000-0000-0000-000000000001", NOOR = "00000000-0000-0000-0000-000000000002", BOSS = "00000000-0000-0000-0000-000000000003";
const root = path.join(import.meta.dirname, "../..");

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
    truncate public.entity_types, public.catalogues, public.entities, public.lists, auth.users restart identity cascade;
    insert into public.entity_types (key, name, primitive) values ('country', 'Country', 'place'), ('karting_track', 'Karting track', 'place'), ('museum', 'Museum', 'place');
    insert into public.detail_answers (entity_type_id, key, kind, answers, asked) values (2, 'setting', 'pick', '{Indoor,Outdoor,Both}', 1), (2, 'karts', 'pick', '{Electric,Petrol,Both}', 2), (2, 'length_km', 'number', null, 3), (3, 'museum_type', 'pick', '{Art,Military}', 1);
    insert into public.category_facts (entity_type_id, key, own_name, many) values (2, 'setting', '{} karting tracks', true), (3, 'museum_type', '{} museums', false);
    insert into public.entities (entity_type_id, canonical_name, slug, lat, lng, source, natural_key, attributes) values
      (1, 'Netherlands', 'nl', 52, 5, 'iso3166', 'NL', '{}'), (2, 'Old Track', 'old', 52.1, 4.9, 'overture', 'a', '{"setting": "Indoor"}'),
      (3, 'War Museum', 'war', 52.2, 4.9, 'wikidata', 'Q1', '{"museum_type": "War"}'), (3, 'Chocolate Museum', 'choc', 52.3, 4.9, 'wikidata', 'Q2', '{"museum_type": "Chocolate"}'), (3, 'Art', 'art', 52.4, 4.9, 'wikidata', 'Q3', '{"museum_type": "Art"}');
    insert into public.catalogues (key, name, entity_type_id, size_class) values ('karting', 'Karting', 2, 'large'), ('museums', 'Museums', 3, 'large');
    insert into public.lists (name, slug, kind, is_official, catalogue_id, yours_first, takes_missing) values ('Karting tracks', 'karting', 'manual', true, 1, true, true), ('Museums', 'museums', 'manual', true, 2, true, true);
    insert into public.list_members (list_id, entity_id) values (1, 2), (2, 3), (2, 4), (2, 5);
    insert into public.containment_edges (child_id, parent_id, kind) select x, 1, 'geographic' from generate_series(2, 5) x;
    select public.rebuild_containment_closure(); select public.refresh_list_member_places(); select public.refresh_types(array[2, 3, 4, 5]);
    insert into auth.users (id, email) values ('${SAM}', 's@x'), ('${NOOR}', 'n@x'), ('${BOSS}', 'b@x');
    update public.profiles set role = 'admin' where id = '${BOSS}';`);
});
const as = async (user: string) => { await db.query("reset role"); await db.query("select set_config('test.uid', $1, false)", [user]); await db.query(`set role ${user ? "authenticated" : "anon"}`); };
const one = async <T,>(sql: string, params: unknown[] = []) => (await db.query(sql, params)).rows[0]?.v as T;
const add = async (user: string) => { await as(user); return one<string>("select public.my_add_missing($1, 1, $2, 'address') v", [randomUUID(), JSON.stringify({ name: "Silverado", lat: 47.5, lng: 19.1, country: "NL" })]); };
const say = async (user: string, id: string, details: object) => { await as(user); await db.query("select public.my_thing_details($1, $2)", [id, JSON.stringify(details)]); };
const about = async (id: string | number) => { await db.query("reset role"); return one<Record<string, unknown>>("select attributes v from public.entities where id = $1", [id]); };

test("somebody says what their new track is, and only of their own", options, async () => {
  const id = await add(SAM);
  await say(SAM, id, { setting: "Both", karts: "electric", length_km: "1,2", capacity: "9" });
  assert.deepEqual(await about(id), { setting: ["Indoor", "Outdoor"], karts: "Electric", length_km: 1.2 });
  await say(SAM, id, { karts: "", length_km: "long" });
  assert.deepEqual(await about(id), { setting: ["Indoor", "Outdoor"], length_km: 1.2 });
  await say(NOOR, id, { setting: "Indoor" });
  await say(NOOR, "2", { karts: "Petrol" });
  await say(BOSS, "2", { karts: "Petrol" });
  assert.deepEqual(await about(id), { setting: ["Indoor", "Outdoor"], length_km: 1.2 });
  assert.deepEqual(await about(2), { setting: "Indoor" });
  await as("");
  await assert.rejects(db.query("select public.my_thing_details($1, '{}')", [id]), /permission denied/);
});

test("another answer goes to the back-end first", options, async () => {
  const id = await add(SAM);
  await say(SAM, id, { setting: "On a roof" });
  assert.equal((await about(id)).setting, undefined);
  assert.deepEqual((await db.query("select kind, field, value, entity_id from public.suggestions")).rows, [{ kind: "fact", field: "a.setting", value: "On a roof", entity_id: id }]);
});

test("a track that is both is in both parts", options, async () => {
  const id = await add(BOSS);
  await say(BOSS, id, { setting: "Both" });
  await as("");
  const facts = await one<{ facts: { key: string; known: number; values: { name: string; members: number }[] }[] }>("select public.list_facts(1) v");
  assert.deepEqual(facts.facts.map((f) => [f.key, f.known, f.values.map((v) => [v.name, v.members])]), [["setting", 2, [["Indoor", 2], ["Outdoor", 1]]]]);
  assert.equal((await one<{ matched: number }>("select public.my_list_page(1, p_fact => 'setting:outdoor') v")).matched, 1);
});

test("the answers are changed in the back-end, with undo, and never by others", options, async () => {
  const said = async () => { await as(""); return (await one<Record<string, { key: string; answers: string[] }[]>>("select public.set_answers() v")).karting_track.find((d) => d.key === "setting")?.answers; };
  const save = (answers: unknown) => db.query("select public.admin_save_category('karting_track', $1) v", [JSON.stringify({ answers })]);
  const rest = { karts: ["Electric", "Petrol", "Both"] };
  await as(SAM);
  await assert.rejects(save({ ...rest, setting: ["Indoor"] }));
  await as(BOSS);
  await assert.rejects(save({ ...rest, setting: ["Indoor", "indoor"] }), /once/);
  await as(BOSS);
  const edit = (await save({ ...rest, setting: ["Indoor", "Outdoor", "Covered"] })).rows[0].v;
  assert.deepEqual(await said(), ["Indoor", "Outdoor", "Covered"]);
  await as(BOSS);
  await db.query("select public.admin_undo($1)", [edit]);
  assert.deepEqual(await said(), ["Indoor", "Outdoor", "Both"]);
});

test("two words for one kind of museum become one, and the parts follow", options, async () => {
  const olds = await oldAnswers(db);
  assert.deepEqual(olds.map((o) => [o.id, o.was]), [["3", "War"], ["4", "Chocolate"]]);
  await toOneAnswer(db, olds);
  assert.deepEqual([await about(3), await about(4), await about(5)], [{ museum_type: "Military" }, {}, { museum_type: "Art" }]);
  assert.deepEqual(await oldAnswers(db), []);
  assert.deepEqual((await db.query("select t.name, n.members from public.list_place_counts n join public.category_types t on t.id = n.place_id order by 1")).rows.filter((r) => r.name !== "Indoor"), [{ name: "Art", members: 1 }, { name: "Military", members: 1 }]);
});
