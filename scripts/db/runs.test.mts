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
  category: { key: "event" }, under: "running", asks: ["finish_time"], tickWord: "finished", questions: [], groups: [], cities: [], things, ...extra,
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
  const small = (await handIn(db, file("majors", "World Marathon Majors", majors, { partOf: "runs", famous: true,
    check: { part_of: "runs", bigger: null, famous: true, picked_by: "Abbott World Marathon Majors", picked_url: "https://www.worldmarathonmajors.com/", changes: "When a marathon joins", missing: false, said_as: "World Marathon Major", short_name: "Marathon Majors" } })))!.draft;

  await assert.rejects(answer(ALEX, "admin_draft_start($1, true)", small), /Put "Runs" live first/);
  assert.equal(await list("world-marathon-majors"), undefined);
  await live(big);
  await live(small);
  const runs = await list("runs"), short = await list("world-marathon-majors");
  assert.deepEqual([runs.yours_first, runs.takes_missing, runs.part_of_id, runs.famous], [true, true, null, false]);
  assert.deepEqual([short.yours_first, short.takes_missing, short.part_of_id, short.famous], [false, false, runs.id, true]);
  assert.deepEqual([short.said_as, short.short_name, runs.said_as], ["World Marathon Major", "Marathon Majors", null]);
  assert.deepEqual([runs.tick_word, short.tick_word], ["finished", "finished"]);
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
  const said = await answer(SANNE, "my_add_missing($1, $2, $3, 'pin', false)", "00000000-0000-4000-8000-000000000003", runs.id, JSON.stringify({ name: "Night Run", lat: 53.2, lng: 6.5, distance: "10 km" }));
  assert.equal((await db.query("select attributes ->> 'distance' as d from entities where id = $1", [said])).rows[0].d, "10 km", "what they said");
  await assert.rejects(add(short.id, "Zwolle Marathon", "00000000-0000-4000-8000-000000000002"), /Nothing can be added/);
  const says = async (n: string) => (await db.query("select run_distance($1) as d", [n])).rows[0].d;
  for (const [name, d] of [["Halve van Haarlem", "Half marathon"], ["Semi-marathon de Lyon", "Half marathon"], ["Royal Parks 10K", "10 km"], ["Dam tot Dam 10 miles", "10 miles"], ["Marat\u00f3n de Lima", "Marathon"], ["Trail 50 km", "Ultramarathon"], ["Night Run", null]]) assert.equal(await says(name!), d, name!);
});

test("a tick on Runs is taking part, one on a list of events is watching, and each counts on its own list", options, async () => {
  const runs = await list("runs"), short = await list("world-marathon-majors");
  const london = (await db.query("select id from entities where canonical_name = 'London Marathon'")).rows[0].id, boston = (await db.query("select id from entities where canonical_name = 'Boston Marathon'")).rows[0].id;
  const season = (await db.query("insert into lists (catalogue_id, name, slug, kind, visibility) values ($1, 'The Season', 'the-season', 'manual', 'public') returning id", [runs.catalogue_id])).rows[0].id;
  const ascot = (await db.query("insert into entities (entity_type_id, canonical_name, slug, source, natural_key, status) select entity_type_id, 'Royal Ascot', 'royal-ascot', 'curated', 'event/ascot', 'active' from entities where id = $1 returning id", [london])).rows[0].id;
  await db.query("insert into list_members (list_id, entity_id) values ($1, $2), ($1, $3)", [season, london, ascot]);
  await db.query("select refresh_entities(array[$1::bigint, $2::bigint])", [london, ascot]);
  const done = async () => ((await answer(SANNE, "(select coalesce(jsonb_object_agg(p.list_id, p.done), '{}') from my_lists_progress_in_parts($1) p)", [season, runs.id, short.id])) as Record<string, number>);
  const counts = async () => { const d = await done(); return [season, runs.id, short.id].map((id) => Number(d[id] ?? 0)); };
  assert.deepEqual(await counts(), [0, 0, 0]);
  const uses = async (id: string) => (await as(SANNE, "select uses from venue_uses(array[$1::bigint])", [id]))[0]?.uses as string[];
  assert.deepEqual((await uses(london)).sort(), ["took_part", "watched"]);
  assert.deepEqual([await uses(boston), await uses(ascot)], [["took_part"], ["watched"]], "nothing to ask");

  const send = (key: number, id: string, log: object) => answer(SANNE, "my_send_log($1, $2, $3)", `00000000-0000-4000-8000-0000000001${key}`, id, JSON.stringify({ status: "logged", visibility: "friends", ...log }));
  await send(10, london, { fields: { saw: ["watched"] } });
  assert.deepEqual(await counts(), [1, 0, 0], "watched");
  await send(11, london, { another: true, fields: { saw: ["took_part"] } });
  assert.deepEqual(await counts(), [1, 1, 1], "and ran it another year");
  await answer(SANNE, "my_tick($1, false, 'watched')", london);
  assert.deepEqual(await counts(), [0, 1, 1], "only the watching goes");
  await answer(SANNE, "my_tick($1, false)", london);
  await answer(SANNE, "my_tick($1, true)", london);
  assert.deepEqual(await counts(), [0, 1, 1], "a tick from nowhere: took part");
  await send(12, ascot, { fields: { saw: ["watched"] } });
  assert.deepEqual((await db.query("select fields from logs where entity_id = $1", [ascot])).rows.map((r) => r.fields), [{}], "nobody has to say that they watched");
  assert.deepEqual(await counts(), [1, 1, 1]);
});

test("a list that asks a finish time is taking part, whatever its category, and knows the sport of what is added", options, async () => {
  const race = (name: string, sport: string, extra = {}) => ({ ...run(name, ""), attributes: { sport, ...extra } });
  const open = { yoursFirst: true, takesMissing: true };
  await live((await handIn(db, file("triathlons", "Triathlons", [race("Ironman Kalmar", "triathlon", { distance: "Full distance" })], { ...open, under: "triathlon" })))!.draft);
  await live((await handIn(db, file("classic", "Swedish Classic", [race("Vasaloppet", "ski_resort"), race("Swim", "swimming")], { under: undefined, icon: "Trophy", themes: ["sports"],
    check: { part_of: null, bigger: "none", famous: false, picked_by: null, picked_url: null, changes: "Never", missing: false } })))!.draft);
  const tri = await list("triathlons"), classic = await list("swedish-classic");
  const about = (await db.query("select category from venue_lists() where list_id = any($1)", [[tri.id, classic.id]])).rows.map((r) => r.category);
  assert.deepEqual(about, ["took_part", "took_part"]);
  assert.equal(classic.icon, "Trophy");
  assert.equal((await db.query("select h.key from list_browse_themes b join themes h on h.id = b.theme_id where b.list_id = $1", [classic.id])).rows[0]?.key, "sports");
  const id = await answer(SANNE, "my_add_missing($1, $2, $3, 'pin', false)", "00000000-0000-4000-8000-000000000011", tri.id, JSON.stringify({ name: "Ironman 70.3 Zwolle", lat: 52.5, lng: 6.1 }));
  assert.deepEqual((await db.query("select attributes ->> 'sport' as s, attributes ->> 'distance' as d from entities where id = $1", [id])).rows[0], { s: "triathlon", d: "Middle distance" });
  const vasa = (await db.query("select id from entities where canonical_name = 'Vasaloppet'")).rows[0].id;
  await db.query("insert into logs (user_id, entity_id, status) values ($1, $2, 'logged')", [SANNE, vasa]);
  assert.deepEqual((await db.query("select fields -> 'saw' as saw from logs where entity_id = $1", [vasa])).rows[0].saw, ["took_part"]);
});

test("the best of one city belongs to that city, and a city we don't have is refused", options, async () => {
  await db.query("insert into entity_types (key, name, primitive) values ('city', 'City', 'place') on conflict do nothing; insert into entities (entity_type_id, canonical_name, slug, source, natural_key) select id, 'Paris', 'paris-test', 'wikidata', 'Q90' from entity_types where key = 'city' on conflict do nothing");
  const best = (key: string, city: string) => file(key, `Top runs in ${key}`, [run(`${key} Run`, "Marathon")], { check: { part_of: null, bigger: "none", city, famous: false, picked_by: null, picked_url: null, changes: "Once a year", missing: false } });
  await live((await handIn(db, best("paris", "Q90")))!.draft);
  const { rows } = await db.query("select c.natural_key, l.part_of_id from lists l join entities c on c.id = l.city_id where l.name = 'Top runs in paris'");
  assert.deepEqual(rows, [{ natural_key: "Q90", part_of_id: null }]);
  await assert.rejects(handIn(db, best("nowhere", "Q1")), /no city Q1/);
});
