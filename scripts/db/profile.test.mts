import assert from "node:assert/strict";
import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import { after, before, beforeEach, test } from "node:test";
import { Client } from "pg";

// Who sees what on a profile, the diary and the pins.
// Needs a server with PostGIS where a throwaway database may be created. Never point it at Supabase.
const serverUrl = process.env.TEST_DATABASE_URL;
const options = { skip: serverUrl ? false : "TEST_DATABASE_URL is not set" };
const DB_NAME = "profile_test";
const ALEX = "00000000-0000-0000-0000-000000000001", NOOR = "00000000-0000-0000-0000-000000000002";
const root = path.join(import.meta.dirname, "../..");
// Ids in the order they are inserted below.
const NL = 1, AMS = 2, ARENA = 3, PARIS = 4, BURGER = 5, EUROPE = 6;
const CITIES = 1, COUNTRIES = 2, STADIUMS = 3, SECRET = 4;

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
    grant select, insert, update, delete on public.logs, public.list_follows, public.user_list_settings to authenticated;
    grant select on public.logs, public.list_follows, public.user_list_settings, public.log_photos, public.log_companions to anon, authenticated;
    grant select on public.entity_merges, public.containment_closure, public.entities, public.entity_types,
      public.lists, public.list_members, public.list_member_places, public.profiles, public.list_tick_exceptions, public.list_browse_themes, public.themes, public.list_themes, public.entity_type_themes, public.entity_types, public.catalogues to anon, authenticated;`);
});

after(async () => {
  if (!serverUrl) return;
  await db.end();
  await withServer(`drop database ${DB_NAME}`);
});

beforeEach(async () => {
  if (!serverUrl) return;
  await db.query(`
    reset role;
    truncate public.entity_types, public.catalogues, public.entities, public.lists, auth.users restart identity cascade;
    insert into public.entity_types (key, name, primitive, shown_under_id) values
      ('country', 'Country', 'place', null), ('city', 'City', 'place', null), ('stadium', 'Stadium', 'place', null),
      ('restaurant', 'Restaurant', 'place', null), ('mcdonalds', 'McDonald''s', 'place', 4), ('continent', 'Continent', 'place', null);
    insert into public.catalogues (key, name, entity_type_id, size_class) values
      ('c', 'c', 2, 'finite'), ('n', 'n', 1, 'finite'), ('s', 's', 3, 'finite');
    insert into public.lists (catalogue_id, name, slug, kind, is_official, visibility) values
      (1, 'Cities', 'cities', 'manual', true, 'public'), (2, 'Countries', 'countries', 'manual', true, 'public'),
      (3, 'Stadiums', 'stadiums', 'manual', true, 'public'), (3, 'Secret', 'secret', 'manual', false, 'private');
    insert into public.entities (entity_type_id, canonical_name, slug, source, natural_key, attributes) values
      (1, 'Netherlands', 'nl', 't', '1', '{}'), (2, 'Amsterdam', 'ams', 't', '2', '{}'), (3, 'Arena', 'arena', 't', '3', '{}'),
      (2, 'Paris', 'paris', 't', '4', '{}'), (5, 'McDonald''s 12', 'mc', 't', '5', '{"address":"Damrak 8","city":"Amsterdam"}'),
      (6, 'Europe', 'europe', 't', '6', '{}');
    insert into public.containment_edges (parent_id, child_id, kind) values
      (${EUROPE}, ${NL}, 'geographic'), (${NL}, ${AMS}, 'geographic'), (${AMS}, ${ARENA}, 'geographic');
    insert into public.list_members (list_id, entity_id) values
      (${CITIES}, ${AMS}), (${CITIES}, ${PARIS}), (${COUNTRIES}, ${NL}), (${STADIUMS}, ${ARENA}), (${SECRET}, ${ARENA});
    select public.rebuild_containment_closure();
    select public.refresh_list_member_places();
    insert into auth.users (id, email, raw_user_meta_data) values
      ('${ALEX}', 'a@example.com', '{"name":"Alex"}'), ('${NOOR}', 'n@example.com', '{"name":"Noor"}');
    update public.profiles set username = lower(display_name);
    insert into public.list_follows (user_id, list_id, position)
      select '${ALEX}', x, x from unnest(array[${CITIES}, ${COUNTRIES}, ${STADIUMS}, ${SECRET}]) x;`);
});

const as = (id: string | null) => db.query(`reset role; select set_config('test.uid', '${id ?? ""}', false); set role ${id ? "authenticated" : "anon"}`);
const admin = async (sql: string, args: unknown[] = []) => { await db.query("reset role"); await db.query(sql, args); };
const log = (entity: number, extra: { visibility?: string; day?: string; prec?: string; status?: string } = {}) =>
  admin(`insert into public.logs (user_id, entity_id, status, visibility, occurred_on, occurred_precision) values ('${ALEX}', $1, $2, $3, $4, $5)`,
    [entity, extra.status ?? "logged", extra.visibility ?? "friends", extra.day ?? null, extra.prec ?? (extra.day ? "day" : "unknown")]);
type Row = { id: string; pin: number | null; part: string | null; done: number; total: number; yours: boolean };
type Page = { things: number; lists: number; open: boolean; rows: Row[] };
const profile = async (name = "alex") => (await db.query<{ p: Page | null }>("select public.profile_page($1) as p", [name])).rows[0].p;
type Logs = { things: number; matched: number; categories: { key: string; n: number }[]; years: { year: number | null; n: number }[]; rows: { entity: string; place: string | null; street: string | null }[] };
const diary = async (...a: unknown[]) =>
  (await db.query<{ p: Logs }>(`select public.my_logs_page(${a.map((_, i) => `$${i + 1}`).join(", ")}) as p`, a)).rows[0].p;
const pins = (...ids: number[]) => db.query("select public.set_my_pins($1)", [ids]);
const n = async (sql: string) => Number((await db.query<{ n: string }>(`select count(*) as n from ${sql}`)).rows[0].n);

test("a stranger sees counts and pinned lists only", options, async () => {
  await log(ARENA, { visibility: "public" });
  await log(PARIS);
  await as(ALEX); await pins(CITIES);
  await as(null);
  const p = (await profile("ALEX"))!;
  assert.equal(p.things, 2);
  assert.equal(p.lists, 3, "the private list is not counted");
  assert.deepEqual(p.rows.map((r) => [r.id, r.pin, r.done, r.total]), [[String(CITIES), 1, 2, 2]]);
  // And nothing more through the tables themselves.
  for (const who of [null, NOOR]) {
    await as(who);
    for (const t of ["public.logs", "public.list_follows", "public.user_list_settings"]) {
      assert.equal(await n(t), 0, t);
    }
  }
});

test("opening your lists shows them, without hidden and private ones", options, async () => {
  await log(ARENA, { visibility: "public" });
  await log(PARIS);
  await admin(`update public.profiles set show_lists = true where id = '${ALEX}'`);
  await admin(`insert into public.user_list_settings (user_id, list_id, progress_hidden, pin_position) values ('${ALEX}', ${STADIUMS}, true, 1)`);
  await admin(`insert into public.list_follows (user_id, list_id) values ('${NOOR}', ${CITIES})`);
  await as(NOOR);
  const p = (await profile())!;
  assert.deepEqual(p.rows.map((r) => [r.id, r.yours]), [[String(CITIES), true], [String(COUNTRIES), false]]);
  assert.equal(p.lists, 2);
  assert.equal(await n(`public.logs where user_id = '${ALEX}'`), 0, "lists and counts, never which: also not a log that says public");
});

test("private logs and unticked things don't count for others", options, async () => {
  await log(ARENA, { visibility: "private" });
  await log(PARIS);
  await admin(`update public.profiles set show_lists = true where id = '${ALEX}'`);
  await as(null);
  let p = (await profile())!;
  assert.equal(p.things, 1);
  assert.deepEqual(p.rows.map((r) => r.done), [1, 0, 0]);
  await log(AMS);
  await admin(`insert into public.list_tick_exceptions (user_id, list_id, entity_id) values ('${ALEX}', ${COUNTRIES}, ${NL})`);
  await as(null);
  p = (await profile())!;
  assert.deepEqual(p.rows.map((r) => r.done), [2, 0, 0], "the Netherlands was unticked on Countries");
});

test("a log on a draft doesn't count for others", options, async () => {
  await log(ARENA);
  await log(PARIS);
  await admin(`update public.profiles set show_lists = true where id = '${ALEX}'`);
  await admin(`update public.entities set status = 'draft' where id = ${ARENA}`);
  await as(NOOR);
  const p = (await profile())!;
  assert.equal(p.things, 1);
  assert.deepEqual(p.rows.map((r) => r.done), [1, 0, 0]);
});

test("counts agree with the person's own", options, async () => {
  await log(ARENA);
  await log(PARIS);
  await admin(`update public.profiles set show_lists = true where id = '${ALEX}'`);
  await as(ALEX);
  const own = (await db.query<{ list_id: string; done: number; total: number }>(
    "select * from public.my_lists_progress_in_parts($1) order by list_id", [[CITIES, COUNTRIES, STADIUMS]])).rows;
  await as(null);
  const p = (await profile())!;
  assert.deepEqual(p.rows.map((r) => [r.done, r.total]), own.map((r) => [r.done, r.total]));
});

test("a closed profile does not exist for others", options, async () => {
  await admin(`update public.profiles set profile_public = false where id = '${ALEX}'`);
  await as(NOOR);
  assert.equal(await profile(), null);
  assert.equal(await profile("nobody"), null);
});

test("pins: in order, only followed and visible lists, eight at most", options, async () => {
  await as(ALEX);
  await pins(STADIUMS, CITIES, STADIUMS);
  const now = async () => (await db.query<{ list_id: string; pin_position: number }>(
    "select list_id, pin_position from public.user_list_settings where pin_position is not null order by pin_position")).rows.map((r) => Number(r.list_id));
  assert.deepEqual(await now(), [STADIUMS, CITIES]);
  await pins(CITIES, COUNTRIES);
  assert.deepEqual(await now(), [CITIES, COUNTRIES]);
  await pins();
  assert.deepEqual(await now(), []);
  await db.query("delete from public.list_follows where list_id = $1", [CITIES]);
  await db.query("update public.user_list_settings set progress_hidden = true where list_id = $1", [COUNTRIES]);
  await pins(CITIES, COUNTRIES, STADIUMS);
  assert.deepEqual(await now(), [STADIUMS]);
  await assert.rejects(pins(1, 2, 3, 4, 5, 6, 7, 8, 9), /Eight/);
  await as(null);
  await assert.rejects(pins(CITIES), /permission denied/);
  await assert.rejects(diary(), /permission denied/);
});

test("the diary: newest first, by category and by name or place", options, async () => {
  await log(PARIS);
  await log(ARENA, { day: "2024-05-01" });
  await log(ARENA, { day: "2026-01-01", prec: "year" });
  await log(BURGER, { day: "2026-06-03", visibility: "private" });
  await admin(`insert into public.logs (user_id, entity_id, status) values ('${NOOR}', ${PARIS}, 'logged')`);
  await as(ALEX);
  const d = await diary();
  assert.equal(d.things, 3);
  assert.equal(d.matched, 4);
  assert.deepEqual(d.rows.map((r) => Number(r.entity)), [BURGER, ARENA, ARENA, PARIS]);
  assert.deepEqual(d.years, [{ year: 2026, n: 2 }, { year: 2024, n: 1 }, { year: null, n: 1 }]);
  assert.deepEqual(d.rows[0].street, "Damrak 8");
  assert.deepEqual(d.rows.map((r) => r.place), ["Amsterdam", "Amsterdam", "Amsterdam", null]);
  assert.ok(d.categories.some((c) => c.key === "restaurant" && c.n === 1), "McDonald's sits under Restaurants");
  assert.deepEqual((await diary("logged", "restaurant")).rows.map((r) => Number(r.entity)), [BURGER]);
  assert.equal((await diary("logged", null, "DAMRAK")).matched, 1);
  assert.equal((await diary("logged", null, "%")).matched, 0);
  assert.equal((await diary("logged", null, null, 2, 1)).rows.length, 2);
});

test("for later leaves out what you did since", options, async () => {
  await log(PARIS, { status: "wishlisted" });
  await log(ARENA, { status: "wishlisted" });
  await log(ARENA);
  await as(ALEX);
  const d = await diary("wishlisted");
  assert.deepEqual(d.rows.map((r) => Number(r.entity)), [PARIS]);
});

test("for later by country", options, async () => {
  await log(NL, { status: "wishlisted" });
  await log(ARENA, { status: "wishlisted" });
  await log(PARIS, { status: "wishlisted" });
  await as(ALEX);
  const d = await diary("wishlisted") as Logs & { countries: { code: string; name: string; n: number }[] };
  assert.deepEqual(d.countries, [{ code: "1", name: "Netherlands", n: 2 }], "a country is in itself; Paris has no country here");
  const nl = await diary("wishlisted", null, null, 100, 0, "1");
  assert.deepEqual(nl.rows.map((r) => Number(r.entity)).sort(), [NL, ARENA]);
  assert.equal(nl.things, 3, "the count of everything stays");
});

const friend = async (me: string, other: string, action = "add") => {
  await as(me);
  return (await db.query<{ s: string }>("select public.set_friend($1, $2) as s", [other, action])).rows[0].s;
};
const state = async (me: string, other: string) => { await as(me); return (await profile(other) as Page & { state: string } | null)?.state; };
const compare = async (tab = "them", slug = "cities", who = "alex") =>
  (await db.query<{ p: { total: number; them: number; both: number; me: number; rows: { id: string }[] } | null }>(
    "select public.compare_list($1, $2, $3) as p", [who, slug, tab])).rows[0].p;

test("friends: ask, yes, and stop", options, async () => {
  await log(ARENA);
  assert.equal(await friend(NOOR, "alex"), "asked");
  assert.equal(await state(ALEX, "noor"), "asks_you");
  assert.equal((await db.query("select public.my_friends() as f")).rows[0].f.asks.length, 1);
  await as(NOOR);
  assert.equal((await profile())!.open, false, "asking opens nothing");
  assert.equal(await compare(), null);
  assert.equal(await friend(ALEX, "noor"), "friends");
  await as(NOOR);
  const p = (await profile())! as Page & { friends: number };
  assert.equal(p.open, true);
  assert.equal(p.friends, 1);
  assert.equal(p.rows.length, 3, "all lists but the private one");
  // The tables stay closed, also to friends.
  assert.equal(await n(`public.logs where user_id = '${ALEX}'`), 0);
  assert.equal(await n(`public.list_follows where user_id = '${ALEX}'`), 0);
  await assert.rejects(n("public.friendships"), /permission denied/);
  assert.equal(await friend(NOOR, "alex", "remove"), "none");
  assert.equal((await profile())!.open, false);
  assert.equal(await state(ALEX, "noor"), "none");
});

test("friends: a no stays quiet and can't be asked around", options, async () => {
  await friend(NOOR, "alex");
  assert.equal(await friend(ALEX, "noor", "decline"), "none");
  assert.equal(await state(NOOR, "alex"), "asked");
  assert.equal(await friend(NOOR, "alex", "remove"), "asked");
  assert.equal(await friend(NOOR, "alex"), "asked");
  await as(ALEX);
  assert.equal((await db.query("select public.my_friends() as f")).rows[0].f.asks.length, 0);
  assert.equal(await friend(ALEX, "noor"), "friends", "a change of mind is a yes");
});

test("friends: not yourself, not a closed profile, not signed out", options, async () => {
  await assert.rejects(friend(ALEX, "alex"), /Nobody/);
  await admin(`update public.profiles set profile_public = false where id = '${ALEX}'`);
  await assert.rejects(friend(NOOR, "alex"), /Nobody/);
  assert.equal(await friend(ALEX, "noor"), "asked");
  assert.equal(await friend(NOOR, "alex"), "friends", "whoever was asked can say yes");
  assert.ok(await profile(), "a friend sees the closed page");
  await as(null);
  assert.equal(await profile(), null);
  for (const f of ["set_friend('alex', 'add')", "my_friends()", "compare_list('alex', 'cities')", "my_friends_lists()", `friend_state('${ALEX}', '${NOOR}')`, `ticked_things('${ALEX}', true)`]) {
    await assert.rejects(db.query(`select public.${f}`), /permission denied/, f);
  }
  await as(NOOR);
  await assert.rejects(db.query(`select public.ticked_things('${ALEX}', true)`), /permission denied/);
  await assert.rejects(db.query(`select public.friend_state('${ALEX}', '${NOOR}')`), /permission denied/);
});

test("comparing a list with a friend", options, async () => {
  await friend(NOOR, "alex"); await friend(ALEX, "noor");
  await log(ARENA);
  await log(PARIS, { visibility: "private" });
  await admin(`insert into public.logs (user_id, entity_id, status, visibility) values ('${NOOR}', ${PARIS}, 'logged', 'private')`);
  await as(NOOR);
  let c = (await compare())!;
  assert.deepEqual([c.total, c.them, c.both, c.me], [2, 1, 0, 1], "Alex's private Paris stays private; Noor's own private log counts for Noor");
  assert.deepEqual(c.rows.map((r) => Number(r.id)), [AMS]);
  assert.deepEqual((await compare("me"))!.rows.map((r) => Number(r.id)), [PARIS]);
  await admin(`insert into public.list_tick_exceptions (user_id, list_id, entity_id) values ('${ALEX}', ${CITIES}, ${AMS})`);
  await as(NOOR);
  c = (await compare())!;
  assert.equal(c.them, 0, "unticked on this list");
  assert.equal(await compare("them", "secret"), null, "a private list");
  await admin(`insert into public.user_list_settings (user_id, list_id, progress_hidden) values ('${ALEX}', ${CITIES}, true)`);
  await as(NOOR);
  assert.equal(await compare(), null, "a hidden list");
  const lists = (await db.query<{ list_id: string }>("select * from public.my_friends_lists() order by 1")).rows.map((r) => Number(r.list_id));
  assert.deepEqual(lists, [COUNTRIES, STADIUMS]);
  await as(ALEX);
  assert.equal(await compare("them", "cities", "noor"), null, "Noor doesn't follow it");
});

type Person = { username: string; rating: number | null };
const friendsOf = async (id: number) => (await db.query<{ v: Person[] }>("select public.thing_friends($1) v", [id])).rows[0].v.map((p) => [p.username, p.rating]);
const newest = async () => (await db.query<{ v: { id: string; more: number; rating: number | null }[] }>("select public.friends_newest() v")).rows[0].v.map((r) => [r.id, r.more, r.rating]);
const friends = () => admin(`insert into public.friendships (asker, asked, status) values ('${ALEX}', '${NOOR}', 'friends')`);

test("friends see who logged a thing or something in it, with the stars for the thing itself", options, async () => {
  await log(ARENA); await log(PARIS);
  await admin(`update public.logs set rating = 9 where entity_id = ${ARENA}`);
  await as(NOOR);
  assert.deepEqual([await friendsOf(ARENA), await newest()], [[], []], "a stranger sees nothing");
  await admin(`insert into public.friendships (asker, asked) values ('${ALEX}', '${NOOR}')`);
  await as(NOOR);
  assert.deepEqual(await friendsOf(ARENA), [], "asking is not being friends");
  await admin("update public.friendships set status = 'friends'");
  await as(NOOR);
  assert.deepEqual([await friendsOf(ARENA), await friendsOf(NL), await friendsOf(BURGER)], [[["alex", 9]], [["alex", null]], []]);
  assert.deepEqual(await newest(), [[String(ARENA), 1, 9]], "one card a day, best rated in front");
  await as(ALEX);
  assert.deepEqual([await friendsOf(ARENA), await newest()], [[], []], "never your own");
});

test("what friends did leaves out private logs, drafts, hidden lists and wishes", options, async () => {
  await friends();
  await log(ARENA); await log(PARIS, { visibility: "private" }); await log(BURGER, { status: "wishlisted" });
  await as(NOOR);
  assert.deepEqual([await friendsOf(PARIS), await friendsOf(BURGER), await newest()], [[], [], [[String(ARENA), 0, null]]]);
  await admin(`insert into public.list_tick_exceptions (user_id, list_id, entity_id) values ('${ALEX}', ${COUNTRIES}, ${NL})`);
  await as(NOOR);
  assert.deepEqual([await friendsOf(NL), await friendsOf(AMS)], [[], [["alex", null]]], "unticked by hand");
  await admin(`insert into public.user_list_settings (user_id, list_id, progress_hidden) values ('${ALEX}', ${STADIUMS}, true)`);
  await as(NOOR);
  assert.deepEqual([await friendsOf(ARENA), await friendsOf(AMS), await newest()], [[], [], []], "on a list they hide");
  await admin(`delete from public.user_list_settings; update public.entities set status = 'draft' where id = ${ARENA}`);
  await as(NOOR);
  assert.deepEqual([await friendsOf(ARENA), await newest()], [[], []], "a draft");
  await assert.rejects(db.query("select * from public.friends_logs()"), /permission denied/);
  await as(null);
  await assert.rejects(db.query("select public.thing_friends(1)"), /permission denied/);
  await assert.rejects(db.query("select public.friends_newest()"), /permission denied/);
});

const see = (what: string) => admin(`insert into public.profile_layouts (user_id, friends_see) values ('${ALEX}', $1) on conflict (user_id) do update set friends_see = $1`, [what]);
const friendsLists = async () => (await db.query<{ list_id: string }>("select * from public.my_friends_lists() order by 1")).rows.map((r) => Number(r.list_id));

test("friends see lists and ticks, lists and how many, or only pins", options, async () => {
  await friends();
  await log(ARENA); await log(PARIS);
  await as(ALEX); await pins(CITIES);
  const now = async () => { await as(NOOR); const p = (await profile()) as Page & { ticks: boolean }; return { open: p.open, ticks: p.ticks, rows: p.rows.map((r) => [Number(r.id), r.done]) }; };
  const all = [[CITIES, 2], [COUNTRIES, 1], [STADIUMS, 1]];
  assert.deepEqual(await now(), { open: true, ticks: true, rows: all }, "as it was for everybody who chose nothing");
  assert.ok(await compare());
  await see("counts");
  assert.deepEqual(await now(), { open: true, ticks: false, rows: all }, "how many, not which");
  assert.deepEqual([await compare(), await friendsOf(ARENA), await newest(), await friendsLists()], [null, [], [], [CITIES, COUNTRIES, STADIUMS]]);
  await see("pins");
  assert.deepEqual(await now(), { open: false, ticks: false, rows: [[CITIES, 2]] });
  assert.deepEqual([await compare(), await friendsOf(ARENA), await friendsLists()], [null, [], []]);
  await as(ALEX);
  const own = (await db.query<{ p: Page }>("select public.profile_page('alex', 'friends') as p")).rows[0].p;
  assert.deepEqual([own.open, own.rows.length], [false, 1], "your own page as a friend sees it");
  assert.deepEqual(await friendsOf(ARENA), [], "Noor did nothing");
  await as(NOOR);
  await assert.rejects(db.query("select public.friends_see($1)", [ALEX]), /permission denied/);
  await assert.rejects(db.query("select public.shown_things($1)", [ALEX]), /permission denied/);
  assert.equal(await n("public.profile_layouts"), 0, "nobody reads what somebody chose");
  // Everyone at least: friends get what is open to all.
  await admin(`update public.profiles set show_lists = true where id = '${ALEX}'`);
  assert.equal((await now()).open, true);
});

test("the map of a friend says which countries, so it goes along with the ticks", options, async () => {
  await friends(); await log(ARENA);
  await admin(`insert into public.profile_layouts (user_id, parts) values ('${ALEX}', '{pins,lists,map}')`);
  const been = async () => { await as(NOOR); return ((await profile()) as unknown as { been: { codes: string[] } | null }).been; };
  assert.ok(await been());
  await see("counts");
  assert.equal(await been(), null);
  await admin("update public.profile_layouts set map_for = 'public'");
  assert.ok(await been(), "somebody who shows it to everyone shows it to friends");
});

test("hidden wins: a tick on a hidden list shows and counts nowhere", options, async () => {
  await friends(); await log(ARENA); await log(PARIS);
  await admin(`insert into public.list_members (list_id, entity_id) values (${CITIES}, ${ARENA})`);
  await as(NOOR);
  assert.deepEqual([(await compare())!.them, (await profile())!.things], [3, 2]);
  await admin(`insert into public.user_list_settings (user_id, list_id, progress_hidden) values ('${ALEX}', ${STADIUMS}, true)`);
  await as(NOOR);
  const p = (await profile())!;
  assert.deepEqual((await compare())!.rows.map((r) => Number(r.id)), [PARIS], "not the Arena, and not Amsterdam because of it");
  assert.deepEqual([p.things, p.rows.map((r) => [Number(r.id), r.done])], [1, [[CITIES, 1], [COUNTRIES, 0]]]);
  await as(ALEX);
  assert.deepEqual((await db.query<{ done: number }>("select done from public.my_lists_progress_in_parts($1)", [[CITIES]])).rows.map((r) => r.done), [3], "for yourself nothing changes");
});

test("on this day: your own logs of earlier years, only with a whole date", options, async () => {
  await log(ARENA, { day: "2023-12-24" }); await log(PARIS, { day: "2025-12-24", visibility: "private" });
  await log(AMS, { day: "2024-12-24", prec: "month" }); await log(NL, { day: "2026-12-24" }); await log(BURGER, { day: "2024-12-23" });
  const day = async () => (await db.query<{ v: { entity: string; years: number; private: boolean }[] }>("select public.my_this_day('2026-12-24') v")).rows[0].v.map((r) => [r.entity, r.years, r.private]);
  await as(ALEX);
  assert.deepEqual(await day(), [[String(PARIS), 1, true], [String(ARENA), 3, false]]);
  await as(NOOR);
  assert.deepEqual(await day(), []);
});

test("on this day: never a McDonald's, a restaurant only when it was special, and not where you live", options, async () => {
  const day = async () => (await db.query<{ v: { entity: string }[] }>("select public.my_this_day('2026-12-24') v")).rows[0].v.map((r) => Number(r.entity));
  const both = async (on: number) => { await admin("delete from public.logs"); await log(on, { day: "2024-12-24" }); };
  const change = async (type: string, sql: string) => {
    await admin(`update public.entities set entity_type_id = (select id from public.entity_types where key = '${type}') where id = ${BURGER}`);
    await admin(sql); await as(ALEX);
  };
  await both(BURGER);
  try {
    await change("mcdonalds", "update public.logs set rating = 10");
    assert.deepEqual(await day(), [], "never, however good");
    await change("restaurant", "update public.logs set rating = 8.5, note = 'Nice'");
    assert.deepEqual(await day(), [], "a note is not enough");
    await change("restaurant", "update public.logs set rating = 9");
    assert.deepEqual(await day(), [BURGER]);
    await change("restaurant", "update public.logs set rating = null");
    assert.deepEqual(await day(), []);
    await change("restaurant", "insert into public.log_companions (log_id, companion_name) select id, 'Sam' from public.logs");
    assert.deepEqual(await day(), [BURGER]);
    await change("restaurant", "delete from public.log_companions");
    await change("restaurant", `insert into public.log_photos (log_id, storage_path) select id, user_id || '/a.jpg' from public.logs`);
    assert.deepEqual(await day(), [BURGER]);
  } finally { await change("mcdonalds", "select 1"); }
  await both(AMS);
  await as(ALEX);
  assert.deepEqual(await day(), [AMS]);
  await admin(`insert into public.profile_places (user_id, city_id, country_id) values ('${ALEX}', ${AMS}, ${NL}) on conflict (user_id) do update set city_id = ${AMS}`);
  await as(ALEX);
  assert.deepEqual(await day(), []);
  await admin("delete from public.profile_places");
});

test("a profile shows lists and pins in the order of its owner, and says nothing about a hidden or private one", options, async () => {
  await db.query("update public.profiles set show_lists = true where id = $1", [ALEX]);
  await db.query("delete from public.list_follows where user_id = $1", [ALEX]);
  await db.query("insert into public.list_follows (user_id, list_id, position) select $1, l, l from generate_series(1, 4) l", [ALEX]);
  await db.query(`insert into public.user_list_settings (user_id, list_id, progress_hidden) values ($1, ${COUNTRIES}, true)
    on conflict (user_id, list_id) do update set progress_hidden = true, pin_position = null`, [ALEX]);
  const look = async () => {
    const p = await profile() as unknown as { rows: { id: string }[]; pin_order: string[] };
    return [p.rows.map((r) => Number(r.id)), p.pin_order];
  };
  assert.deepEqual(await look(), [[CITIES, STADIUMS], []]);
  await db.query("insert into public.profile_layouts (user_id, lists, pins) values ($1, $2, $3)",
    [ALEX, [SECRET, STADIUMS, COUNTRIES], [`${COUNTRIES}`, `${STADIUMS}:far`, `${SECRET}`, `${CITIES}`]]);
  assert.deepEqual(await look(), [[STADIUMS, CITIES], [`${STADIUMS}:far`, `${CITIES}`]]);
});

test("only you read and change how your profile is arranged", options, async () => {
  await db.query("insert into public.profile_layouts (user_id, parts) values ($1, '{diary}')", [ALEX]);
  await db.query("select set_config('test.uid', $1, false)", [NOOR]);
  await db.query("set role authenticated");
  try {
    assert.equal((await db.query("select 1 from public.profile_layouts")).rowCount, 0);
    assert.equal((await db.query("update public.profile_layouts set parts = '{lists}'")).rowCount, 0);
    await assert.rejects(db.query("insert into public.profile_layouts (user_id) values ($1)", [ALEX]), /row-level security|duplicate/);
    await assert.rejects(db.query("insert into public.profile_layouts (user_id, parts) values ($1, '{other}')", [NOOR]), /check/);
  } finally { await db.query("reset role"); }
});

type Seen = Page & { username: string; state: string; parts: string[]; been: { codes: string[]; cities: number; slug: string } | null };
const seen = async (name = "alex", as: string | null = null) => (await db.query<{ p: Seen | null }>("select public.profile_page($1, $2) as p", [name, as])).rows[0].p;
const arrange = (set: string) => admin(`insert into public.profile_layouts (user_id) values ('${ALEX}') on conflict do nothing; update public.profile_layouts set ${set} where user_id = '${ALEX}'`);

test("the map is off until somebody puts it on, and only goes to who may see it, without private logs", options, async () => {
  await log(ARENA);
  await admin("insert into public.entities (entity_type_id, canonical_name, slug, source, natural_key, attributes) values (1, 'France', 'fr', 't', '7', '{}')");
  const fr = Number((await db.query("select id from public.entities where slug = 'fr'")).rows[0].id);
  await admin(`insert into public.list_members (list_id, entity_id) values (${COUNTRIES}, ${fr}); insert into public.containment_closure (ancestor_id, descendant_id, depth, kind) values (${fr}, ${fr}, 0, 'geographic') on conflict do nothing`);
  await log(fr, { visibility: "private" });
  await friends();
  await as(NOOR);
  assert.equal((await seen())!.been, null);
  await arrange("parts = '{pins,lists,map}'");
  await as(NOOR);
  assert.deepEqual((await seen())!.been, { codes: ["1"], cities: 1, slug: "countries" }, "friends, unless changed");
  await as(null);
  assert.equal((await seen())!.been, null);
  await arrange("map_for = 'public'");
  await as(null);
  assert.deepEqual((await seen())!.been!.codes, ["1"]);
  await arrange("map_for = 'private'");
  await as(NOOR);
  assert.equal((await seen())!.been, null);
  await as(ALEX);
  assert.deepEqual((await db.query("select public.my_been() as b")).rows[0].b, { codes: ["1", "7"], cities: 1, slug: "countries" }, "your own has everything");
  await as(null);
  await assert.rejects(db.query("select public.my_been()"), /permission denied/);
});

test("a part that is off is off for everybody", options, async () => {
  await log(ARENA);
  await as(ALEX); await pins(CITIES);
  await friends();
  await arrange("parts = '{pins,diary}'");
  await as(NOOR);
  let p = (await seen())!;
  assert.deepEqual([p.open, p.parts, p.rows.map((r) => r.id)], [false, ["pins"], [String(CITIES)]]);
  await arrange("parts = '{lists}'");
  await as(NOOR);
  p = (await seen())!;
  assert.deepEqual(p.rows.map((r) => r.pin), [null, null, null]);
  await as(null);
  assert.deepEqual((await seen())!.rows, []);
});

test("your own page as others see it, and an old username still leads there", options, async () => {
  await log(ARENA);
  await as(ALEX);
  assert.deepEqual([(await seen("alex", "public"))!.rows.length, (await seen("alex", "friends"))!.rows.length], [0, 3]);
  await friends();
  await as(NOOR);
  assert.equal((await seen("alex", "public"))!.state, "none", "less than they may see is fine");
  await as(null);
  assert.equal((await seen("alex", "friends"))!.state, "none", "more is not");
  await admin(`update public.profiles set username = 'alexander' where id = '${ALEX}'`);
  await as(null);
  assert.equal((await seen("Alex"))!.username, "alexander");
  await admin(`update public.profiles set username = 'alex' where id = '${NOOR}'`);
  await as(null);
  assert.equal((await seen("alex"))!.username, "alex", "who has the name now goes first");
  await assert.rejects(db.query("select public.person_called('alex')"), /permission denied/);
});

test("stats to pin: only lists you follow and show, with two ticks, never from your home city", options, async () => {
  await log(ARENA);
  await log(PARIS);
  await admin("update public.entities set lat = 52.37, lng = 4.9 where id = $1", [AMS]);
  await admin("update public.entities set lat = 48.86, lng = 2.35 where id = $1", [PARIS]);
  await admin(`insert into public.profile_places (user_id, city_id) values ('${ALEX}', ${AMS})`);
  type Idea = { id: string; raw: { done: number; far: { km: number; b: unknown } | null } };
  const ideas = async (...ids: number[]) => (await db.query<{ p: Idea[] }>("select public.my_stat_ideas($1) as p", [ids])).rows[0].p;
  await as(ALEX);
  const got = await ideas(STADIUMS, SECRET, CITIES, COUNTRIES);
  assert.deepEqual(got.map((x) => [x.id, x.raw.done]), [[String(CITIES), 2]]);
  assert.ok(got[0].raw.far!.b, "between two places, not from home");
  assert.deepEqual(await ideas(), []);
  await admin(`insert into public.user_list_settings (user_id, list_id, progress_hidden) values ('${ALEX}', ${CITIES}, true)`);
  await as(ALEX);
  assert.deepEqual(await ideas(CITIES), [], "a hidden list");
  await as(NOOR);
  assert.deepEqual(await ideas(CITIES), [], "a list you don't follow");
  await as(null);
  await assert.rejects(ideas(CITIES), /permission denied/);
});

test("a profile shows a total as its owner chose, else as the list does", options, async () => {
  await db.query(`update public.profiles set username = 'alex', profile_public = true, show_lists = true where id = '${ALEX}';
    insert into public.list_follows (user_id, list_id, position) values ('${ALEX}', ${CITIES}, 0), ('${ALEX}', ${STADIUMS}, 1) on conflict do nothing;
    update public.lists set show_total = false where id in (${CITIES}, ${STADIUMS});
    insert into public.user_list_settings (user_id, list_id, show_total) values ('${ALEX}', ${CITIES}, true);`);
  const rows = ((await profile()) as unknown as { rows: { name: string; show_total: boolean | null; made: boolean }[] }).rows;
  assert.deepEqual(rows.filter((r) => ["Cities", "Stadiums"].includes(r.name)).map((r) => [r.name, r.show_total, r.made]), [["Cities", true, false], ["Stadiums", false, false]]);
});

const KIM = "00000000-0000-0000-0000-00000000000a", LOU = "00000000-0000-0000-0000-00000000000b";
/** Two more people, both a friend of Noor, who is a friend of Alex. */
const crowd = () => admin(`insert into auth.users (id, email) values ('${KIM}', 'kim@example.com'), ('${LOU}', 'lou@example.com');
  update public.profiles set username = 'kimm', display_name = 'Kim de Boer' where id = '${KIM}';
  update public.profiles set username = 'lou', display_name = 'Lóu Baker', profile_public = false where id = '${LOU}';
  update public.profiles set display_name = 'Noor' where id = '${NOOR}';
  insert into public.friendships (asker, asked, status, answered_at, asker_seen_at) values ('${ALEX}', '${NOOR}', 'friends', now(), now()), ('${NOOR}', '${KIM}', 'friends', now(), now()), ('${LOU}', '${NOOR}', 'friends', now(), now());`);
const one = async <T,>(sql: string, args: unknown[] = []) => (await db.query<{ v: T }>(`select ${sql} as v`, args)).rows[0].v;
type Found = { username: string; state: string; common: number };

test("the bell: a request, a yes and what happened to a list, until they were seen", options, async () => {
  const count = async (who: string) => { await as(who); return one<number>("public.my_news_count()"); };
  type News = { at: string; asks: { username: string; fresh: boolean }[]; news: { kind: string; fresh: boolean; username?: string }[] };
  const news = async (who: string) => { await as(who); return one<News>("public.my_news()"); };
  assert.equal(await count(ALEX), 0);
  await friend(NOOR, "alex");
  assert.deepEqual([await count(ALEX), await count(NOOR)], [1, 0]);
  const first = await news(ALEX);
  assert.deepEqual(first.asks.map((a) => [a.username, a.fresh]), [["noor", true]]);
  await db.query("select public.my_news_seen($1)", [first.at]);
  assert.equal(await count(ALEX), 0);
  assert.deepEqual((await news(ALEX)).asks.map((a) => a.fresh), [false], "it stays there until it has an answer");
  await friend(ALEX, "noor");
  assert.equal(await count(NOOR), 1, "a yes is news for who asked");
  assert.deepEqual((await news(NOOR)).news.map((n) => [n.kind, n.username, n.fresh]), [["yes", "alex", true]]);
  // Something that came in after the page was read stays new.
  await admin(`insert into public.notices (user_id, list_id, kind, created_at) values ('${NOOR}', ${CITIES}, 'given', now() + interval '1 second'), ('${NOOR}', ${CITIES}, 'given', now() - interval '3 months')`);
  await admin("update public.notices set seen_at = now() where created_at < now() - interval '1 month'");
  const at = (await news(NOOR)).at;
  await db.query("select public.my_news_seen($1)", [at]);
  assert.equal(await count(NOOR), 1);
  assert.deepEqual((await news(NOOR)).news.map((n) => n.kind), ["given", "yes"], "older than a month is gone once seen");
});

test("the bell: a no stays quiet", options, async () => {
  await friend(NOOR, "alex"); await friend(ALEX, "noor", "decline");
  await as(NOOR);
  assert.equal(await one("public.my_news_count()"), 0);
  assert.deepEqual((await one<{ news: unknown[] }>("public.my_news()")).news, []);
});

test("finding people by name, only with an open profile", options, async () => {
  await crowd();
  await as(ALEX);
  const find = async (q: string) => (await one<Found[]>("public.my_find_people($1)", [q])).map((f) => [f.username, f.state, f.common]);
  assert.deepEqual(await find("kim"), [["kimm", "none", 1]]);
  assert.deepEqual(await find("BOER"), [["kimm", "none", 1]], "any word of the name");
  assert.deepEqual(await find("@kimm"), [["kimm", "none", 1]]);
  assert.deepEqual(await find("noor"), [["noor", "friends", 0]]);
  for (const q of ["k", "lou", "baker", "alex", "%%", "im", "__"]) assert.deepEqual(await find(q), [], q);
});

test("friends of friends: how many you share, and who only on a profile", options, async () => {
  await crowd();
  await as(ALEX);
  assert.deepEqual((await one<Found[]>("public.my_may_know()")).map((f) => [f.username, f.common]), [["kimm", 1]], "not the one with a closed profile");
  assert.equal((await one<{ common: number }>("public.profile_page('kimm')")).common, 1);
  assert.deepEqual((await one<Found[]>("public.my_common_friends('kimm')")).map((f) => f.username), ["noor"]);
  assert.deepEqual(await one("public.my_common_friends('lou')"), [], "closed to you");
  await friend(ALEX, "kimm");
  assert.deepEqual(await one("public.my_may_know()"), [], "asked already");
  await admin(`update public.profiles set profile_public = false where id = '${NOOR}'`);
  await as(ALEX);
  assert.equal((await one<{ common: number }>("public.profile_page('kimm')")).common, 0, "Noor closed their profile");
  assert.deepEqual(await one("public.my_common_friends('kimm')"), []);
});

test("an invitation: a request, also with a closed profile", options, async () => {
  await crowd();
  await as(LOU);
  const code = await one<string>("public.my_invite()");
  assert.equal(await one("public.my_invite()"), code, "one link per person");
  assert.equal((await one<{ mine: boolean }>("public.invited_by($1)", [code])).mine, true);
  await assert.rejects(one("public.my_take_invite($1)", [code]), /Nobody/, "not yourself");
  await as(null);
  const seen = await one<{ username: string; open: boolean; state: string }>("public.invited_by($1)", [code]);
  assert.deepEqual([seen.username, seen.open, seen.state], ["lou", false, "none"]);
  assert.equal(await one("public.invited_by('nothing')"), null);
  await as(ALEX);
  await assert.rejects(friend(ALEX, "lou"), /Nobody/);
  assert.equal(await one("public.my_take_invite($1)", [code]), "asked");
  assert.equal(await one("public.my_take_invite($1)", [code]), "asked", "twice is once");
  assert.equal(await friend(LOU, "alex"), "friends");
  // Both took the link of the other: that is a yes.
  await as(ALEX);
  const mine = await one<string>("public.my_invite()");
  await as(KIM);
  assert.equal(await one("public.my_take_invite($1)", [mine]), "asked");
  const kims = await one<string>("public.my_invite()");
  await as(ALEX);
  assert.equal(await one("public.my_take_invite($1)", [kims]), "friends");
});

test("the new functions are not for who is signed out, and nobody reads the links", options, async () => {
  await as(null);
  for (const f of ["my_news_count()", "my_news()", "my_news_seen(now())", "my_find_people('kim')", "my_may_know()", "my_common_friends('noor')", "my_invite()", "my_take_invite('x')", `friends_in_common('${ALEX}', '${NOOR}')`, `ask_friend('${ALEX}', '${NOOR}')`])
    await assert.rejects(db.query(`select public.${f}`), /permission denied/, f);
  await as(ALEX);
  await assert.rejects(db.query("select * from public.friend_links"), /permission denied/);
  for (const f of [`friends_in_common('${ALEX}', '${NOOR}')`, `ask_friend('${ALEX}', '${NOOR}')`]) await assert.rejects(db.query(`select public.${f}`), /permission denied/, f);
});

test("how themes show on Home", options, async () => {
  await as(ALEX);
  assert.equal((await one<{ layout: unknown }>("public.my_home_themes()")).layout, null);
  await db.query(`insert into public.home_layouts (user_id, themes, open) values ('${ALEX}', 'folded', '{travel}')`);
  assert.deepEqual((await one<{ layout: unknown }>("public.my_home_themes()")).layout, { themes: "folded", open: ["travel"] });
  await as(NOOR);
  assert.equal((await one<{ layout: unknown }>("public.my_home_themes()")).layout, null);
});
