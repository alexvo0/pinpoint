import assert from "node:assert/strict";
import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import { after, before, test } from "node:test";
import { Client } from "pg";
import { handIn } from "../import/hand-in.mts";
import type { WaitingFile, WaitingThing } from "../import/waiting/types.mts";

// Needs a server with PostGIS where a throwaway database may be created. Never point it at Supabase.
const serverUrl = process.env.TEST_DATABASE_URL;
const options = { skip: serverUrl ? false : "TEST_DATABASE_URL is not set" };
const DB_NAME = "runs_test";
const ALEX = "00000000-0000-0000-0000-000000000001", SANNE = "00000000-0000-0000-0000-000000000002";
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
  await db.query(`
    grant usage on schema public, auth, extensions to anon, authenticated;
    alter default privileges in schema public grant all on tables to anon, authenticated;
    alter default privileges in schema public grant all on sequences to anon, authenticated;
    alter default privileges in schema public grant execute on functions to anon, authenticated;`);
  const migrations = path.join(root, "supabase/migrations");
  for (const file of (await readdir(migrations)).sort()) {
    // Live has this kind since the first lists; the filter goes on it. London Marathon is on another list of ours already.
    if (file.endsWith("_runs.sql")) await db.query(`insert into entity_types (key, name, primitive, repeatable, used_for) values ('event', 'Event', 'event', true, 'things') on conflict do nothing;
      insert into entities (entity_type_id, canonical_name, slug, source, natural_key) select id, 'London Marathon', 'london-marathon', 'curated', 'event/london-marathon' from entity_types where key = 'event'`);
    await db.query((await readFile(path.join(migrations, file), "utf8")).replace(/^create extension .*\bhttp\b.*$/m, ""));
  }
});
after(async () => {
  if (!serverUrl) return;
  await db.end();
  await withServer(`drop database ${DB_NAME}`);
});

type Row = Record<string, unknown>;
async function as(who: string | null, sql: string, values: unknown[] = []): Promise<Row[]> {
  await db.query("begin");
  try {
    await db.query("select set_config('request.jwt.claim.sub', $1, true)", [who ?? ""]);
    await db.query(`set local role ${who ? "authenticated" : "anon"}`);
    const { rows } = await db.query(sql, values);
    await db.query("commit");
    return rows;
  } catch (error) { await db.query("rollback"); throw error; }
}
const answer = async (who: string | null, call: string, ...values: unknown[]) => (await as(who, `select ${call} as x`, values))[0].x as never;

const run = (name: string, distance: string, extra: Partial<WaitingThing> = {}): WaitingThing => ({
  source: "curated", key: `race/${name.toLowerCase().replaceAll(" ", "-")}`, qid: null, name, place: "Netherlands", lat: 52.37, lng: 4.89, countries: [], city: null, aliases: [],
  attributes: { distance, km: 42.2 }, score: 1, ...extra,
});
const file = (key: string, name: string, things: WaitingThing[], extra: Partial<WaitingFile>): WaitingFile => ({
  key, name, source: "Wikidata", credit: { attribution: "Wikidata", licence: "CC0", sourceUrl: "https://www.wikidata.org" }, builtAt: "2026-12-29",
  category: { key: "event" }, under: "running", asks: ["finish_time"], tickWord: "done", questions: [], groups: [], cities: [], things, ...extra,
});
const majors = [run("Boston Marathon", "Marathon"), run("London Marathon", "Marathon", { key: "event/london-marathon" })];
const all = [...majors, ...Array.from({ length: 12 }, (_, i) => run(`Town ${i} Half Marathon`, "Half marathon")), run("Long Way", "Ultramarathon")];
async function live(draft: string) {
  await answer(ALEX, "admin_draft_start($1, true)", draft);
  for (let i = 0; i < 20; i++) if ((await answer(ALEX, "admin_draft_step($1)", draft) as { ready: boolean }).ready) return;
  assert.fail("never ready");
}
const list = async (slug: string) => (await db.query("select * from lists where slug = $1", [slug])).rows[0];

test("the catalogue of runs filters by distance, and the short lists stand inside it", options, async () => {
  await db.query("insert into auth.users (id, email) values ($1, 'a@example.com'), ($2, 's@example.com')", [ALEX, SANNE]);
  await db.query("update profiles set role = 'admin' where id = $1", [ALEX]);
  const big = (await handIn(db, file("runs", "Runs", all, { yoursFirst: true, takesMissing: true })))!.draft;
  const small = (await handIn(db, file("majors", "World Marathon Majors", majors, { partOf: "runs", famous: true })))!.draft;

  await assert.rejects(answer(ALEX, "admin_draft_start($1, true)", small), /Put "Runs" live first/);
  assert.equal(await list("world-marathon-majors"), undefined);
  await live(big);
  await live(small);
  const runs = await list("runs"), short = await list("world-marathon-majors");
  assert.deepEqual([runs.yours_first, runs.takes_missing, runs.part_of_id, runs.famous], [true, true, null, false]);
  assert.deepEqual([short.yours_first, short.takes_missing, short.part_of_id, short.famous], [false, false, runs.id, true]);
  assert.deepEqual([runs.tick_word, short.tick_word], ["done", "done"]);
  assert.equal((await db.query("select 1 from entities where canonical_name = 'London Marathon'")).rowCount, 1, "the one we had is used");
  assert.deepEqual((await db.query("select list_id from list_log_fields where field_key = 'finish_time' order by 1")).rows.map((r) => r.list_id), [runs.id, short.id]);

  const facts = ((await answer(null, "list_facts($1)", runs.id)) as { facts: { key: string; values: { name: string; members: number; own: string | null; called: string }[] }[] }).facts;
  assert.deepEqual(facts.map((f) => f.key), ["distance"]);
  assert.deepEqual(facts[0].values.map((v) => [v.name, v.members, v.own, v.called]), [["Half marathon", 12, null, "Half marathons"], ["Marathon", 2, null, "Marathons"], ["Ultramarathon", 1, null, "Ultramarathons"]], "a filter, nothing to follow");
  const page = (await answer(SANNE, "my_list_page(p_list_id => $1, p_part => null, p_filter => 'all', p_sort => 'az', p_q => null, p_limit => 50, p_offset => 0, p_fact => 'distance:marathon')", runs.id)) as { rows: { name: string }[] };
  assert.deepEqual(page.rows.map((r) => r.name), ["Boston Marathon", "London Marathon"]);
});

test("a run that is missing gets the distance its name says, and nothing can be added to the Majors", options, async () => {
  const runs = await list("runs"), short = await list("world-marathon-majors");
  const add = (to: string, name: string, key: string) => answer(SANNE, "my_add_missing($1, $2, $3, 'pin', false)", key, to, JSON.stringify({ name, lat: 52.5, lng: 6.1 }));
  const id = await add(runs.id, "Zwolle Half Marathon", "00000000-0000-4000-8000-000000000001");
  assert.equal((await db.query("select attributes ->> 'distance' as d from entities where id = $1", [id])).rows[0].d, "Half marathon");
  await assert.rejects(add(short.id, "Zwolle Marathon", "00000000-0000-4000-8000-000000000002"), /Nothing can be added/);
  const says = async (n: string) => (await db.query("select run_distance($1) as d", [n])).rows[0].d;
  for (const [name, d] of [["Halve van Haarlem", "Half marathon"], ["Semi-marathon de Lyon", "Half marathon"], ["Royal Parks 10K", "10 km"], ["Dam tot Dam 10 miles", "10 miles"], ["Marat\u00f3n de Lima", "Marathon"], ["Trail 50 km", "Ultramarathon"], ["Night Run", null]]) assert.equal(await says(name!), d, name!);
});
