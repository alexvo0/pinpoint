import assert from "node:assert/strict";
import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import { after, before, beforeEach, test } from "node:test";
import { Client } from "pg";
import type { Health } from "../../src/lib/health-text.ts";

// The page Health and the searches that found nothing: what is written down, what is counted, and who may see it.
// Needs a server with PostGIS where a throwaway database may be created. Never point it at Supabase.
const serverUrl = process.env.TEST_DATABASE_URL;
const options = { skip: serverUrl ? false : "TEST_DATABASE_URL is not set" };
const DB_NAME = "health_test";
const root = path.join(import.meta.dirname, "../..");
const [ADMIN, SANNE, NOOR] = [1, 2, 3].map((n) => `00000000-0000-0000-0000-00000000000${n}`);
let db: Client;

async function withServer(sql: string): Promise<void> {
  const server = new Client({ connectionString: serverUrl });
  await server.connect();
  await server.query(sql);
  await server.end();
}
/** Asks as somebody in the app does: signed in as this person, or not at all. */
async function as<T>(who: string | null, sql: string, params: unknown[] = []): Promise<T> {
  await db.query("select set_config('request.jwt.claim.sub', $1, false)", [who ?? ""]);
  await db.query(`set role ${who ? "authenticated" : "anon"}`);
  try { return Object.values((await db.query(sql, params)).rows[0])[0] as T; } finally { await db.query("reset role"); }
}
const health = () => as<Health>(ADMIN, "select admin_health()");

before(async () => {
  if (!serverUrl) return;
  await withServer(`drop database if exists ${DB_NAME}`);
  await withServer(`create database ${DB_NAME}`);
  const url = new URL(serverUrl);
  url.pathname = `/${DB_NAME}`;
  db = new Client({ connectionString: url.toString() });
  await db.connect();
  await db.query(await readFile(path.join(root, "scripts/import/test/setup.sql"), "utf8"));
  await db.query(`grant usage on schema public, auth, extensions to anon, authenticated;
    alter default privileges in schema public grant all on tables to anon, authenticated;
    alter default privileges in schema public grant execute on functions to anon, authenticated;`);
  const migrations = path.join(root, "supabase/migrations");
  for (const file of (await readdir(migrations)).sort()) {
    await db.query((await readFile(path.join(migrations, file), "utf8")).replace(/^create extension .*\bhttp\b.*$/m, ""));
  }
  await db.query("insert into auth.users (id, email) select unnest($1::uuid[]), 'x@example.com'", [[ADMIN, SANNE, NOOR]]);
  await db.query("update profiles set role = 'admin' where id = $1", [ADMIN]);
});
after(async () => {
  if (!serverUrl) return;
  await db.end();
  await withServer(`drop database if exists ${DB_NAME}`);
});
beforeEach(async () => {
  if (serverUrl) await db.query("truncate health_slips, health_pace, health_counts, health_days, missed_searches; delete from storage.objects; update health_gaps set stale = true");
});

test("only the back-end sees it", options, async () => {
  for (const f of ["admin_health()", "admin_health_off()", "admin_missed()", "admin_pace()", "admin_lacking('whs', 'year')"]) {
    await assert.rejects(as(SANNE, `select ${f}`), /Not allowed/);
    await assert.rejects(as(null, `select ${f}`), /permission denied/);
  }
  for (const f of ["health_now(true)", "health_round()", "health_calls()", "count_health_gaps()"]) await assert.rejects(as(SANNE, `select ${f}`), /permission denied/);
  for (const t of ["health_slips", "health_pace", "health_counts", "health_days", "health_gaps", "missed_searches", "missed_secret"]) {
    await assert.rejects(as(SANNE, `select count(*) from ${t}`), /permission denied/);
  }
});

test("slow and failed answers are written down, quick ones and nonsense aren't", options, async () => {
  await as(null, "select note_slip('search_things', 1500)");
  await as(SANNE, "select note_slip('my_list_page', 3000, 'time')");
  await as(null, "select note_slip('my_list_page', 200)");
  await as(null, "select note_slip('my_list_page', 200, 'whatever')");
  await as(null, "select note_slip('page:/l/[slug]', 0, 'broke')");
  const h = await health();
  assert.equal(h.failed, 1, "a page that broke on that answer isn't a second error");
  assert.deepEqual(h.failures.map((f) => [f.area, f.why]), [["list", "time"]]);
  assert.equal(h.slow, 2);
  assert.equal(h.states.errors, "look");
  assert.equal(await as<number>(ADMIN, "select admin_health_off()"), 2, "errors, and no copy");
});

test("several notes come in together, and nonsense among them does no harm", options, async () => {
  const slow = async () => Number((await db.query("select count(*) n from health_slips")).rows[0].n), before = await slow();
  const send = (notes: unknown) => as(null, `select note_slips('${JSON.stringify(notes)}')`);
  await send([{ what: "search_things", ms: 1500, why: null }, { what: "my_list_page", ms: 2000, why: null }, { what: "lists", ms: 20, why: null }, { what: "lists", ms: "long" }, { ms: 4000 }, 7]);
  assert.equal(await slow(), before + 2);
  await send({ what: "search_things", ms: 1500 });
  await send(Array.from({ length: 80 }, () => ({ what: "lists", ms: 1200, why: null })));
  assert.equal(await slow(), before + 52, "at most fifty at once");
  await db.query("delete from health_slips where ms = 1200 or ms = 2000");
});

test("nobody can fill the table", options, async () => {
  await db.query("insert into health_slips (area, ms) select 'rest', 1200 from generate_series(1, 300)");
  await as(null, "select note_slip('search_things', 1500)");
  assert.equal((await health()).slow, 300);
});

test("every name lands in a part of the app", options, async () => {
  const area = async (what: string) => (await db.query<{ a: string }>("select health_area($1) a", [what])).rows[0].a;
  for (const [what, a] of [["admin_queue", "admin"], ["page:/admin/lists", "admin"], ["search_list_parts", "search"], ["explore_lists", "explore"], ["my_home_themes", "home"], ["page:/", "home"],
    ["my_list_page", "list"], ["page:/l/[slug]/[part]", "list"], ["thing_list_reach", "thing"], ["page:/e/[id]/[slug]", "thing"], ["entity_types", "rest"]]) assert.equal(await area(what), a, what);
});

test("missing data is counted again only after something changed", options, async () => {
  await db.query(`insert into entity_types (key, name, primitive) values ('whs', 'World Heritage Site', 'place') on conflict do nothing;
    insert into entities (entity_type_id, canonical_name, slug, source, natural_key, status, lat, lng, attributes)
    select id, 'Site ' || n, 'site-' || n, 'test', n::text, 'active', 1, 1, case when n > 1 then '{"dateInscribed": 1990}' else '{}' end::jsonb from entity_types, generate_series(1, 4) n where key = 'whs'`);
  const year = (h: Health) => h.gaps.find((g) => g.type === "whs" && g.detail === "year");
  let h = await health();
  assert.deepEqual([year(h)?.missing, year(h)?.total, year(h)?.look, h.states.gaps], [1, 4, true, "look"]);
  const lacking = await as<{ total: number; rows: { name: string }[] }>(ADMIN, "select admin_lacking('whs', 'year')");
  assert.deepEqual([lacking.total, lacking.rows[0].name], [1, "Site 1"]);
  assert.equal(await as(ADMIN, "select admin_lacking('whs', 'a.secret')"), null);

  await db.query(`update entities set attributes = '{"dateInscribed": 1991}' where natural_key = '1' and source = 'test'`);
  assert.equal(year(await health())?.missing, 1, "nothing said that something changed");
  await db.query("insert into catalogue_edits (action, title) values ('edit', 'x')");
  await db.query("select health_round()");
  assert.equal((await db.query("select 1 from health_gaps where stale")).rowCount, 7, "the round never reads the catalogue");
  h = await health();
  assert.equal(year(h), undefined);
  assert.equal(h.states.gaps, "good");
});

test("a copy of last night is fine, an older one isn't", options, async () => {
  const copy = async (hours: number) => {
    await db.query("delete from storage.objects");
    await db.query(`insert into storage.objects (bucket_id, name, metadata) select 'backups', 'rows/' || to_char(now() at time zone 'UTC' - $1 * interval '1 hour', 'YYYY-MM-DD"T"HH24-MI-SS') || '.gz', '{"size": 26000}'`, [hours]);
    return health();
  };
  const h = await copy(10);
  assert.deepEqual([h.states.copy, h.copies, h.files], ["good", 1, 26000]);
  assert.ok(Math.abs(Date.parse(h.copy!) - (Date.now() - 10 * 3.6e6)) < 60_000);
  assert.equal((await copy(40)).states.copy, "look");
  assert.equal((await copy(80)).states.copy, "bad");
});

test("a search that found nothing shows once two people typed it, without who", options, async () => {
  await as(SANNE, "select note_missed('  Great  Wall ')");
  await as(SANNE, "select note_missed('great wall')");
  await as(null, "select 1");
  await assert.rejects(as(null, "select note_missed('great wall')"), /permission denied/);
  assert.deepEqual(await as(ADMIN, "select admin_missed()"), []);
  await as(NOOR, "select note_missed('great wall')");
  const [row] = await as<{ words: string; people: number }[]>(ADMIN, "select admin_missed()");
  assert.deepEqual([row.words, row.people], ["great wall", 2]);
  await db.query("delete from auth.users where id = $1", [NOOR]);
  assert.deepEqual(await as(ADMIN, "select admin_missed()"), [], "gone with the account");
});

test("times after a tap are kept as numbers per step, and nonsense isn't", options, async () => {
  const taps = [["list", 90, 480], ["list", 95, 900], ["list", 120, 4200], ["thing", 150, null], ["secret", 1, 2], ["list", "x", 5], ["home", -4, 99999999], ["tick", 240, 240], ["admin", 90, 700], 7];
  await as(null, `select note_pace('${JSON.stringify(taps)}')`);
  await as(SANNE, `select note_pace('{"list": 3}')`);
  const pace = await as<{ area: string }[]>(ADMIN, "select admin_pace()");
  assert.deepEqual(pace.sort((a, b) => a.area.localeCompare(b.area)), [
    { area: "admin", n: 1, shown: 100, ready: 750, most: 750 }, { area: "list", n: 3, shown: 100, ready: 1000, most: 5000 }, { area: "thing", n: 1, shown: 200, ready: null, most: null }, { area: "tick", n: 1, shown: 300, ready: 300, most: 300 }]);
  await db.query("update health_pace set n = 20000");
  await as(null, `select note_pace('[["home", 5, 5]]')`);
  assert.equal((await as<unknown[]>(ADMIN, "select admin_pace()")).length, 4, "it stops for the day");
});
