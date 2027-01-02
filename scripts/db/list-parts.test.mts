import assert from "node:assert/strict";
import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import { after, before, beforeEach, test } from "node:test";
import { Client } from "pg";

// The parts of a list (a continent, country or city): their counts, the lines below a list on Home, and search.
// Needs a server with PostGIS where a throwaway database may be created. Never point it at Supabase.
const serverUrl = process.env.TEST_DATABASE_URL;
const options = { skip: serverUrl ? false : "TEST_DATABASE_URL is not set" };
const DB_NAME = "list_parts_test";
const ALEX = "00000000-0000-0000-0000-000000000001", NOOR = "00000000-0000-0000-0000-000000000002";
const root = path.join(import.meta.dirname, "../..");
// Ids in the order they are inserted below: four places, then 30 branches (12 in Amsterdam, 3 elsewhere in the Netherlands, 15 in France).
const EUROPE = 1, NL = 2, FR = 3, AMS = 4, BRANCH = 5, FRENCH = BRANCH + 15;
const CHAIN = 1, SMALL = 2;
const MIGRATION = "20261223110000_parts_on_home.sql";

let db: Client;
let moved: { choices: unknown[]; whole: unknown[]; settings: unknown[] };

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
    if (file === MIGRATION) await chooseThePartsOfBefore();
    await db.query((await readFile(path.join(migrations, file), "utf8")).replace(/^create extension .*\bhttp\b.*$/m, ""));
  }
  await db.query(`
    create or replace function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('test.uid', true), '')::uuid $$;
    grant usage on schema auth, public, extensions to anon, authenticated;
    grant select, insert, update, delete on public.logs, public.list_follows to authenticated;
    grant select on public.logs, public.entity_merges, public.containment_closure, public.entities, public.entity_types,
      public.lists, public.list_members, public.list_member_places, public.user_list_settings, public.profiles, public.entity_aliases,
      public.list_browse_themes, public.list_themes, public.themes, public.entity_type_themes, public.catalogues to anon, authenticated;`);
  moved = {
    choices: (await db.query("select list_id::int, part_id::int, shown from public.list_part_choices")).rows,
    whole: (await db.query("select list_id::int from public.list_follows")).rows,
    settings: (await db.query("select part_id, progress_hidden from public.user_list_settings order by list_id")).rows,
  };
});

after(async () => {
  if (!serverUrl) return;
  await db.end();
  await withServer(`drop database ${DB_NAME}`);
});

/** What people had before: a chosen part that replaced the count of the list. Only the first is on a followed list. */
async function chooseThePartsOfBefore() {
  await db.query(`
    insert into public.entity_types (key, name, primitive) values ('continent', 'Continent', 'place') on conflict do nothing;
    insert into public.entities (id, entity_type_id, canonical_name, slug, source, natural_key)
      select 900, id, 'Europe', 'europe', 't', 'old' from public.entity_types where key = 'continent';
    insert into public.lists (id, name, slug, kind) values (900, 'Followed', 'followed', 'manual'), (901, 'Not followed', 'not-followed', 'manual');
    insert into auth.users (id, email) values ('${ALEX}', 'alex@example.com');
    insert into public.list_follows (user_id, list_id, position) values ('${ALEX}', 900, 3);
    insert into public.user_list_settings (user_id, list_id, part_id, progress_hidden) values ('${ALEX}', 900, 900, true), ('${ALEX}', 901, 900, false);`);
}

beforeEach(async () => {
  if (!serverUrl) return;
  await db.query(`
    reset role;
    truncate public.entity_types, public.catalogues, public.entities, public.lists, auth.users restart identity cascade;
    insert into public.entity_types (key, name, primitive) values
      ('continent', 'Continent', 'place'), ('country', 'Country', 'place'), ('city', 'City', 'place'), ('mcdonalds', 'Chain', 'place');
    insert into public.catalogues (key, name, entity_type_id, size_class) values ('c', 'c', 4, 'finite');
    insert into public.lists (catalogue_id, name, slug, kind, is_official) values (1, 'McDonald''s', 'mcdonalds', 'manual', true), (1, 'Small', 'small', 'manual', true);
    insert into public.entities (entity_type_id, canonical_name, slug, source, natural_key) values
      (1, 'Europe', 'europe', 't', 'eu'), (2, 'Netherlands', 'nl', 't', 'NL'), (2, 'France', 'fr', 't', 'FR'), (3, 'Amsterdam', 'ams', 't', 'Q727');
    insert into public.entity_aliases (entity_id, alias) values (${NL}, 'Holland');
    insert into public.entities (entity_type_id, canonical_name, slug, source, natural_key) select 4, 'Branch ' || n, 'b' || n, 't', 'b' || n from generate_series(1, 30) n;
    insert into public.containment_edges (parent_id, child_id, kind) values
      (${EUROPE}, ${NL}, 'geographic'), (${EUROPE}, ${FR}, 'geographic'), (${NL}, ${AMS}, 'geographic');
    insert into public.containment_edges (parent_id, child_id, kind)
      select case when n < 12 then ${AMS} when n < 15 then ${NL} else ${FR} end, ${BRANCH} + n, 'geographic' from generate_series(0, 29) n;
    insert into public.list_members (list_id, entity_id) select ${CHAIN}, ${BRANCH} + n from generate_series(0, 29) n;
    insert into public.list_members (list_id, entity_id) select ${SMALL}, ${BRANCH} + n from generate_series(10, 19) n;
    select public.rebuild_containment_closure();
    select public.refresh_list_member_places();
    -- Too short for parts by itself.
    update public.lists set follow_mode = 'both' where id = ${CHAIN};
    insert into auth.users (id, email) values ('${ALEX}', 'alex@example.com'), ('${NOOR}', 'noor@example.com');`);
});

const as = (id: string | null) => db.query(`reset role; select set_config('test.uid', '${id ?? ""}', false); set role ${id ? "authenticated" : "anon"}`);
const log = (entity: number) =>
  db.query("insert into public.logs (user_id, entity_id, status, visibility) values ($1, $2, 'logged', 'private')", [ALEX, entity]);
const choose = (list: number, part: number, shown: boolean, who = ALEX) =>
  db.query(`insert into public.list_part_choices (user_id, list_id, part_id, shown) values ($1, $2, $3, $4)
    on conflict (user_id, list_id, part_id) do update set shown = excluded.shown`, [who, list, part, shown]);
const lines = async (list = CHAIN) =>
  (await db.query("select name, done, total from public.my_list_lines($1)", [[list]])).rows.map((r) => [r.name, r.done, r.total]);
const parts = async (...pairs: [number, number][]) =>
  (await db.query("select part_id::int as part, done, total from public.my_parts_progress($1, $2) order by list_id, part_id",
    [pairs.map((p) => p[0]), pairs.map((p) => p[1])])).rows.map((r) => [r.part, r.done, r.total]);
const page = async (part: number | null) =>
  (await db.query("select public.my_list_page($1, $2) as p", [CHAIN, part])).rows[0].p as { done: number; total: number };
const find = async (q: string) => (await db.query("select name from public.search_list_parts($1)", [q])).rows.map((r) => r.name);

test("one letter finds no place by itself, and one or two letters fit where a word begins", options, async () => {
  await as(null);
  const long = await find("amsterdam");
  assert.ok(long.includes("Amsterdam"));
  assert.deepEqual(await find("am"), long);
  assert.deepEqual(await find("amsterdam a"), long);
  // In the middle of a word it doesn't count, and a letter alone would ask for thousands of places.
  assert.deepEqual(await find("ms"), []);
  assert.deepEqual(await find("amsterdam s"), []);
  assert.deepEqual(await find("a"), []);
});

test("a chosen part on a followed list becomes a line below it, and nothing else is lost", options, () => {
  assert.deepEqual(moved.choices, [{ list_id: 900, part_id: 900, shown: true }]);
  assert.deepEqual(moved.whole, [{ list_id: 900 }]);
  assert.deepEqual(moved.settings, [{ part_id: null, progress_hidden: true }, { part_id: null, progress_hidden: false }]);
});

test("each part has its own count, next to the whole list and equal to the page it opens", options, async () => {
  await as(ALEX);
  await log(BRANCH); await log(BRANCH + 1); await log(BRANCH + 13); await log(FRENCH);
  assert.deepEqual(await parts([CHAIN, NL], [CHAIN, FR], [CHAIN, AMS]), [[NL, 3, 15], [FR, 1, 15], [AMS, 2, 12]]);
  const whole = (await db.query("select done, total from public.my_lists_progress_in_parts($1)", [[CHAIN]])).rows[0];
  assert.deepEqual([whole.done, whole.total], [4, 30]);
  for (const [part, done, total] of await parts([CHAIN, NL], [CHAIN, FR], [CHAIN, AMS])) {
    const p = await page(part);
    assert.deepEqual([p.done, p.total], [done, total]);
  }
});

test("something unticked on the list doesn't count in its parts either", options, async () => {
  await as(ALEX);
  await log(BRANCH); await log(BRANCH + 1);
  await db.query("insert into public.list_tick_exceptions (user_id, list_id, entity_id) values ($1, $2, $3)", [ALEX, CHAIN, BRANCH]);
  assert.deepEqual(await parts([CHAIN, NL], [CHAIN, AMS]), [[NL, 1, 15], [AMS, 1, 12]]);
  assert.equal((await page(NL)).done, 1);
});

test("Home picks the places with most ticks, and leaves out what says the same twice", options, async () => {
  await as(ALEX);
  assert.deepEqual(await lines(), []);
  await log(BRANCH);
  // Amsterdam, the Netherlands and Europe all have this one tick: only the smallest shows.
  assert.deepEqual(await lines(), [["Amsterdam", 1, 12]]);
  await log(BRANCH + 13); await log(BRANCH + 14); await log(FRENCH);
  assert.deepEqual(await lines(), [["Netherlands", 3, 15], ["Amsterdam", 1, 12], ["France", 1, 15]]);
  // Fewer than 10 things in each place on this list.
  assert.deepEqual(await lines(SMALL), []);
});

test("you can take a line off and add one without ticks; what you took off stays off", options, async () => {
  await as(ALEX);
  await log(BRANCH);
  await choose(CHAIN, AMS, false);
  assert.deepEqual(await lines(), []);
  await choose(CHAIN, FR, true); await choose(SMALL, NL, true);
  await log(BRANCH + 1);
  assert.deepEqual(await lines(), [["France", 0, 15]]);
  assert.deepEqual(await lines(SMALL), [["Netherlands", 0, 5]]);
  await choose(CHAIN, AMS, true);
  assert.deepEqual(await lines(), [["Amsterdam", 2, 12], ["France", 0, 15]]);
});

test("taking a line off brings in no other, and putting it back changes nothing else", options, async () => {
  await as(ALEX);
  await log(BRANCH); await log(BRANCH + 13); await log(FRENCH);
  const all = [["Netherlands", 2, 15], ["Amsterdam", 1, 12], ["France", 1, 15]];
  assert.deepEqual(await lines(), all);
  await choose(CHAIN, NL, false);
  assert.deepEqual(await lines(), all.slice(1));
  await choose(CHAIN, NL, true);
  assert.deepEqual(await lines(), all);
  await choose(CHAIN, NL, false); await choose(CHAIN, AMS, false); await choose(CHAIN, FR, false);
  assert.deepEqual(await lines(), []);
});

test("a line counts like the page it opens, unticked things left out", options, async () => {
  await as(ALEX);
  await log(BRANCH); await log(BRANCH + 1); await log(FRENCH);
  await db.query("insert into public.list_tick_exceptions (user_id, list_id, entity_id) values ($1, $2, $3)", [ALEX, CHAIN, BRANCH]);
  const [ams] = (await lines()).filter((l) => l[0] === "Amsterdam");
  const p = await page(AMS);
  assert.deepEqual(ams, ["Amsterdam", 1, 12]);
  assert.deepEqual([p.done, p.total], [1, 12]);
});

test("nobody else sees or changes your choices, and only real parts can be chosen", options, async () => {
  await as(ALEX);
  await choose(CHAIN, NL, true);
  await assert.rejects(choose(CHAIN, BRANCH, true), /row-level security/);
  await as(NOOR);
  assert.equal((await db.query("select 1 from public.list_part_choices")).rowCount, 0);
  assert.equal((await db.query("delete from public.list_part_choices")).rowCount, 0);
  await assert.rejects(choose(CHAIN, FR, true, ALEX), /row-level security/);
  await as(null);
  await assert.rejects(db.query("select 1 from public.list_part_choices"), /permission denied/);
  assert.deepEqual(await parts([CHAIN, NL]), [[NL, 0, 15]]);
});

test("the trail of a city names its country and continent; its country lists it", options, async () => {
  await as(ALEX);
  const trail = async (part: number) => Object.fromEntries((await db.query("select * from public.list_part_trail($1, $2)", [CHAIN, part])).rows
    .map((r) => [r.part_type, [r.name, r.members, r.code]]));
  assert.deepEqual(await trail(AMS), {
    city: ["Amsterdam", 12, null], country: ["Netherlands", 15, "NL"], continent: ["Europe", 30, null],
  });
  assert.deepEqual(await trail(BRANCH), {});
  assert.deepEqual((await db.query("select name, members from public.list_city_parts($1, $2)", [CHAIN, NL])).rows, [{ name: "Amsterdam", members: 12 }]);
  assert.equal((await db.query("select 1 from public.list_city_parts($1, $2)", [CHAIN, FR])).rowCount, 0);
});

test("search finds a part by place, by list and place, and by another name", options, async () => {
  await as(null);
  assert.deepEqual(await find("netherlands"), ["Netherlands"]);
  assert.deepEqual(await find("mcdonalds in the netherlands"), ["Netherlands"]);
  assert.deepEqual(await find("Amsterdam McDonald's"), ["Amsterdam"]);
  assert.deepEqual(await find("holland"), ["Netherlands"]);
  assert.deepEqual(await find("mcdonalds"), []);
  assert.deepEqual(await find("stadiums netherlands"), []);
  assert.deepEqual(await find("%"), []);
});

const homeLists = async () => (await db.query("select list_id::int as id, position as nr, on_home from public.list_follows order by position")).rows.map((r) => [r.id, r.nr, r.on_home]);
test("your order holds for every list you follow, and a list off Home comes back when you follow it again", options, async () => {
  await db.query(`insert into public.list_follows (user_id, list_id, position) values ('${NOOR}', ${CHAIN}, 7)`);
  await as(ALEX);
  const follow = (list: number, nr: number) => db.query("insert into public.list_follows (user_id, list_id, position) values ($1, $2, $3)", [ALEX, list, nr]);
  await follow(CHAIN, 0); await follow(SMALL, 0);
  await db.query("select public.my_home_order($1)", [[SMALL]]);
  assert.deepEqual(await homeLists(), [[SMALL, 0, true], [CHAIN, 1, true]]);
  await db.query("select public.my_home_order($1)", [[CHAIN, SMALL, 999]]);
  await db.query("update public.list_follows set on_home = false where list_id = $1", [CHAIN]);
  assert.deepEqual(await homeLists(), [[CHAIN, 0, false], [SMALL, 1, true]]);
  await db.query("delete from public.list_follows where list_id = $1", [CHAIN]);
  await follow(CHAIN, 2);
  assert.deepEqual(await homeLists(), [[SMALL, 1, true], [CHAIN, 2, true]]);
  // Somebody else's order stays as it was.
  await as(NOOR);
  assert.deepEqual(await homeLists(), [[CHAIN, 7, true]]);
});

test("Home knows the themes of the lists you follow and what you chose yourself, and nobody else does", options, async () => {
  await db.query(`insert into public.entity_type_themes (entity_type_id, theme_id) select 4, id from public.themes where key in ('food', 'travel');
    insert into public.list_follows (user_id, list_id) values ('${ALEX}', ${CHAIN})`);
  const theme = Object.fromEntries((await db.query("select key, id from public.themes")).rows.map((r) => [r.key, r.id]));
  const mine = async () => (await db.query("select public.my_home_themes() as h")).rows[0].h as { themes: { key: string; shown: boolean | null }[]; lists: Record<string, number[]> };
  await as(ALEX);
  await db.query("insert into public.user_themes (user_id, theme_id, shown) values ($1, $2, false)", [ALEX, theme.travel]);
  const h = await mine();
  assert.deepEqual(h.lists[CHAIN].sort(), [theme.food, theme.travel].sort());
  assert.deepEqual(Object.keys(h.lists), [String(CHAIN)]);
  assert.deepEqual(h.themes.filter((t) => t.shown !== null).map((t) => [t.key, t.shown]), [["travel", false]]);
  await as(NOOR);
  assert.deepEqual([(await mine()).lists, (await mine()).themes.some((t) => t.shown !== null)], [{}, false]);
  assert.equal((await db.query("select 1 from public.user_themes")).rowCount, 0);
  await assert.rejects(db.query("insert into public.user_themes (user_id, theme_id, shown) values ($1, $2, true)", [ALEX, theme.food]), /row-level security/);
  await as(null);
  await assert.rejects(db.query("select 1 from public.user_themes"), /permission denied/);
  await assert.rejects(mine(), /permission denied/);
});

const mode = async (list = CHAIN) => (await db.query("select public.list_follow_mode($1) as m", [list])).rows[0].m;
const choices = async (part: number | null = null, q: string | null = null) =>
  (await db.query("select public.my_follow_choices($1, $2, 'fr', $3) as c", [CHAIN, part, q])).rows[0].c as
    { mode: string; total: number; followed: boolean; whole: boolean; parts: { id: string; name: string; on: boolean; near: boolean }[] };
const follow = (whole: boolean, ...some: number[]) => db.query("select public.my_follow($1, $2, $3)", [CHAIN, whole, some]);
const hold = async (part: number, on: boolean, position: number | null = null) =>
  (await db.query("select public.my_follow_part($1, $2, $3, $4) as r", [CHAIN, part, on, position])).rows[0].r as { position: number | null; whole: boolean };
const followed = async () => (await db.query("select list_id::int as id, done, total from public.my_followed_progress() order by 1")).rows.map((r) => [r.id, r.done, r.total]);

test("what can be followed goes by the length of a list, or by what the back-end set", options, async () => {
  assert.equal(await mode(), "both");
  assert.equal(await mode(SMALL), "whole");
  await db.query("update public.lists set follow_mode = null where id = $1", [CHAIN]);
  assert.equal(await mode(), "whole");
  // A very long one asks which part first, but a catalogue never does.
  await db.query("update public.list_sizes set members = 5000 where list_id = $1", [CHAIN]);
  assert.equal(await mode(), "part");
  await db.query("update public.lists set yours_first = true where id = $1", [CHAIN]);
  assert.equal(await mode(), "both");
  await db.query("update public.lists set yours_first = false where id = $1", [CHAIN]);
  await db.query("select public.refresh_list($1)", [CHAIN]);
  // A short catalogue or list of venues has its places too; a short pick goes as a whole.
  const { members } = (await db.query("update public.list_sizes s set members = (select count(*) from public.list_members m where m.list_id = s.list_id) where s.list_id = $1 returning members", [CHAIN])).rows[0];
  assert.ok(members <= 250);
  for (const what of ["yours_first", "takes_hosts"]) {
    await db.query(`update public.lists set ${what} = true where id = $1`, [CHAIN]);
    assert.equal(await mode(), "both", what);
    await db.query(`update public.lists set ${what} = false where id = $1`, [CHAIN]);
  }
  assert.equal(await mode(), "whole");
  await db.query("update public.lists set follow_mode = 'part', visibility = 'private' where id = $1", [CHAIN]);
  assert.equal(await mode(), "whole");
});

test("the choices start with the part on screen, then where you ticked most, and keep to the kinds of the list", options, async () => {
  await as(ALEX);
  await log(BRANCH); await log(BRANCH + 1);
  assert.deepEqual((await choices(FR)).parts.map((p) => [p.name, p.near]), [["France", true], ["Amsterdam", true], ["Netherlands", true]]);
  assert.deepEqual((await choices(null, "nether")).parts.map((p) => p.name), ["Netherlands"]);
  assert.deepEqual((await choices(null, "%")).parts, []);
  await db.query("reset role; update public.lists set follow_parts = '{country}' where id = 1");
  await as(ALEX);
  assert.deepEqual((await choices()).parts.map((p) => p.name).sort(), ["France", "Netherlands"]);
  await assert.rejects(follow(false, AMS), /followed on its own/);
});

test("following only parts counts those parts together, each thing once", options, async () => {
  await as(ALEX);
  await log(BRANCH); await log(BRANCH + 13); await log(FRENCH);
  await follow(false, AMS);
  assert.deepEqual(await followed(), [[CHAIN, 1, 12]]);
  // Only what you follow stands on Home: no place comes by itself.
  assert.deepEqual(await lines(), [["Amsterdam", 1, 12]]);
  await follow(false, AMS, NL);
  assert.deepEqual(await followed(), [[CHAIN, 2, 15]]);
  const c = await choices();
  assert.deepEqual([c.followed, c.whole, c.parts.filter((p) => p.on).length], [true, false, 2]);
  await follow(true);
  assert.deepEqual(await followed(), [[CHAIN, 3, 30]]);
  await follow(false);
  assert.deepEqual(await homeLists(), []);
});

test("holding a chip follows that part, and undoing puts it back in its place", options, async () => {
  await as(ALEX);
  await db.query("insert into public.list_follows (user_id, list_id, position) values ($1, $2, 0)", [ALEX, SMALL]);
  assert.deepEqual(await hold(FR, true, 5), { position: null, whole: false });
  await hold(NL, true);
  assert.deepEqual(await followed(), [[CHAIN, 0, 30], [SMALL, 0, 10]]);
  await hold(NL, false);
  assert.deepEqual(await hold(FR, false), { position: 5, whole: false });
  assert.deepEqual(await homeLists(), [[SMALL, 0, true]]);
  await hold(FR, true, 5);
  assert.deepEqual(await homeLists(), [[SMALL, 0, true], [CHAIN, 5, true]]);
  // On a list you follow whole it is a line below it, and the whole list stays followed.
  await follow(true);
  await hold(FR, false);
  assert.deepEqual([await homeLists(), await lines()], [[[SMALL, 0, true], [CHAIN, 5, true]], []]);
});

test("Home gets the counts and the lines in one answer, the same as asked apart", options, async () => {
  await as(ALEX);
  await log(BRANCH); await log(BRANCH + 13); await log(FRENCH);
  await follow(true);
  await db.query("insert into public.list_follows (user_id, list_id, position) values ($1, $2, 0)", [ALEX, SMALL]);
  const [{ h }] = (await db.query("select public.my_home_numbers() h")).rows;
  const apart = async (sql: string) => (await db.query(`select coalesce(jsonb_agg(to_jsonb(x)), '[]') a from (${sql}) x`)).rows[0].a;
  const sorted = (rows: { list_id: number; part_id?: number }[]) => [...rows].sort((a, b) => a.list_id - b.list_id || (a.part_id ?? 0) - (b.part_id ?? 0));
  assert.ok(h.counts.length === 2 && h.lines.length > 0);
  assert.deepEqual(sorted(h.counts), sorted(await apart("select * from public.my_followed_progress()")));
  assert.deepEqual(sorted(h.lines), sorted(await apart("select * from public.my_followed_lines()")));
});

test("a setting that changes takes away nothing somebody follows already", options, async () => {
  await as(ALEX);
  await follow(false, AMS);
  await db.query("reset role; update public.lists set follow_mode = 'whole' where id = 1");
  await as(ALEX);
  assert.deepEqual([await followed(), await lines()], [[[CHAIN, 0, 12]], [["Amsterdam", 0, 12]]]);
  await as(NOOR);
  await assert.rejects(hold(AMS, true), /followed on its own/);
  await as(null);
  await assert.rejects(follow(true), /permission denied/);
});

test("a profile shows the parts somebody follows, and counts only those", options, async () => {
  await db.query(`update public.profiles set username = 'alex', profile_public = true, show_lists = true where id = '${ALEX}'`);
  await as(ALEX);
  await db.query("insert into public.logs (user_id, entity_id, status, visibility) select $1, x, 'logged', 'public' from unnest($2::bigint[]) x", [ALEX, [BRANCH, FRENCH]]);
  await follow(false, AMS);
  await as(NOOR);
  const p = (await db.query("select public.profile_page('alex') as p")).rows[0].p as Record<string, unknown>;
  const row = Object.values(p).flatMap((v) => (Array.isArray(v) ? v : [])).find((r) => r?.name === "McDonald's");
  assert.deepEqual([row.done, row.total, row.parts], [1, 12, ["Amsterdam"]]);
});

test("the pills of a list: what you follow, where you ticked most and where you are, else the biggest parts", options, async () => {
  await as(ALEX);
  const pills = async (city: number | null = null, list = CHAIN) =>
    (await db.query("select name from public.my_part_pills($1, $2)", [list, city])).rows.map((r) => r.name);
  // Europe holds the whole list, so it is no part.
  assert.deepEqual(await pills(), ["Netherlands", "France", "Amsterdam"]);
  assert.deepEqual(await pills(AMS), ["Amsterdam", "Netherlands"]);
  await log(FRENCH);
  assert.deepEqual(await pills(), ["France", "Netherlands"]);
  assert.deepEqual(await pills(AMS), ["France", "Amsterdam"]);
  await log(FRENCH + 1); await log(BRANCH + 13);
  await choose(CHAIN, AMS, true);
  assert.deepEqual(await pills(), ["Amsterdam", "France", "Netherlands"]);
  await as(null);
  assert.deepEqual(await pills(AMS), ["Amsterdam", "Netherlands"]);
});

test("a part is found by its name or another name, only on lists that have it", options, async () => {
  const find = async (q: string, list = CHAIN) =>
    (await db.query("select name, members, inside from public.list_find_parts($1, $2)", [list, q])).rows.map((r) => [r.name, r.members, r.inside]);
  assert.deepEqual(await find("amst"), [["Amsterdam", 12, "Netherlands"]]);
  assert.deepEqual(await find("FRANCE"), [["France", 15, null]]);
  assert.deepEqual(await find("a"), []);
  assert.deepEqual(await find("%%%"), []);
});

test("the parts search finds places by every word and other name, and never a draft", options, async () => {
  await as(null);
  assert.deepEqual(await find("holl"), ["Netherlands"]);
  assert.deepEqual(await find("mcdonald amsterdam"), ["Amsterdam"]);
  assert.deepEqual(await find("100% \\ _"), []);
  await db.query(`reset role; update public.entities set status = 'draft' where id = ${AMS}`);
  await as(null);
  assert.deepEqual((await db.query("select x::int as id from public.search_places('{amsterdam,holland}') x")).rows, [{ id: NL }]);
});

test("all lists for Explore come in one answer, without private ones", options, async () => {
  await db.query(`insert into public.lists (name, slug, kind, owner_id, visibility) values
      ('Mine', 'mine', 'manual', '${ALEX}', 'private'), ('For all', 'for-all', 'manual', '${ALEX}', 'public');
    insert into public.lists (name, slug, kind, is_official) select 'List ' || n, 'list-' || n, 'manual', true from generate_series(1, 1100) n;
    insert into public.list_follows (user_id, list_id) values ('${NOOR}', ${CHAIN});
    update public.lists set show_total = false where id = ${CHAIN}`);
  for (const who of [null, NOOR, ALEX]) {
    await as(who);
    const { lists } = (await db.query("select public.explore_lists() as x")).rows[0].x as { lists: Record<string, unknown>[] };
    assert.equal(lists.length, 1103);
    assert.ok(!lists.some((l) => l.slug === "mine"));
    assert.deepEqual(lists.at(-1), { id: lists.at(-1)!.id, name: "For all", slug: "for-all", owner: ALEX, flat: true });
    assert.deepEqual(lists.find((l) => l.slug === "mcdonalds"), { id: CHAIN, name: "McDonald's", slug: "mcdonalds", official: true, show_total: false, type: "mcdonalds", total: 30, followers: 1, flat: true, parts: "all" });
  }
});
