import assert from "node:assert/strict";
import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import { after, before, beforeEach, test } from "node:test";
import { Client } from "pg";

// Needs a server with PostGIS where a throwaway database may be created. Never point it at Supabase.
const serverUrl = process.env.TEST_DATABASE_URL;
const options = { skip: serverUrl ? false : "TEST_DATABASE_URL is not set" };
const DB_NAME = "venues_test";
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

// Things: 1 Netherlands, 2 Amsterdam, 3 Johan Cruijff ArenA (once Amsterdam ArenA), 4 Paradiso (closed), 5 Lowlands, 6 Coldplay.
// Lists: 1 Countries, 2 Stadiums, 3 Artists.
beforeEach(async () => {
  if (!serverUrl) return;
  await db.query(`
    truncate public.catalogues, public.entities, public.lists, public.log_choices, public.log_answers_settled, auth.users restart identity cascade;
    insert into public.entity_types (key, name, primitive, repeatable) values ('country', 'Country', 'place', false), ('city', 'City', 'place', false),
      ('stadium', 'Stadium', 'place', true), ('festival', 'Festival', 'event', true), ('musical', 'Musical', 'work', true) on conflict (key) do nothing;
    insert into public.catalogues (key, name, entity_type_id, size_class) select k, k, id, 'finite' from public.entity_types t
      join (values (1, 'country'), (2, 'stadium'), (3, 'artist')) v(o, k) on v.k = t.key order by o;
    insert into public.lists (catalogue_id, name, slug, kind, is_official) values (1, 'Countries', 'countries', 'manual', true), (2, 'Stadiums', 'stadiums', 'manual', true), (3, 'Artists', 'artists', 'manual', true);
    insert into public.entities (entity_type_id, canonical_name, slug, source, natural_key, lat, lng, attributes)
      select t.id, v.name, v.key, case when v.type = 'country' then 'iso3166' else 'x' end, v.key, v.lat, v.lng, v.a::jsonb
      from (values (1, 'country', 'Netherlands', 'NL', null, null, '{}'), (2, 'city', 'Amsterdam', 'ams', 52.37, 4.9, '{}'),
        (3, 'stadium', 'Johan Cruijff ArenA', 'arena', 52.31, 4.94, '{}'), (4, 'stadium', 'Paradiso', 'paradiso', 52.36, 4.88, '{"closed": "2019"}'),
        (5, 'festival', 'Lowlands', 'lowlands', null, null, '{}'), (6, 'artist', 'Coldplay', 'coldplay', null, null, '{}')) v(o, type, name, key, lat, lng, a)
      join public.entity_types t on t.key = v.type order by v.o;
    insert into public.entity_aliases (entity_id, alias) values (3, 'Amsterdam ArenA');
    insert into public.containment_edges (child_id, parent_id, kind) values (2, 1, 'geographic'), (3, 2, 'geographic'), (4, 2, 'geographic'), (5, 1, 'geographic');
    insert into public.list_members (list_id, entity_id) values (1, 1), (2, 3), (2, 4), (3, 6);
    insert into auth.users (id, email) values ('${ADMIN}', 'admin@example.com'), ('${SANNE}', 'sanne@example.com'), ('${TOM}', 'tom@example.com');
    update public.profiles set role = 'admin' where id = '${ADMIN}';
    update public.profiles set username = 'sanne', profile_public = true, show_lists = true where id = '${SANNE}';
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
const log = async (who: string, entity: number | string, fields: object, more: object = {}) =>
  (await call<{ id: string }>(who, "my_save_log($1)", json({ entity, status: "logged", another: true, visibility: "friends", fields, ...more }))).id;
/** Everything that is ticked, by name. The counts of lists must say the same as what others see of somebody. */
async function ticked(who = SANNE) {
  const names = (await as<{ n: string }>(who, "select e.canonical_name as n from public.my_reached_entities() r join public.entities e on e.id = r.entity_id order by 1")).map((r) => r.n);
  const counted = (await as<{ id: number; done: number }>(who, "select list_id::int as id, done from public.my_lists_progress_in_parts(array(select id from public.lists)) where done > 0 order by 1")).map((r) => [r.id, r.done]);
  const own = (await db.query(`select m.list_id::int, count(*)::int as n from public.list_members m where m.entity_id in (select public.ticked_things($1, true)) group by 1 order by 1`, [who])).rows.map((r) => [r.list_id, r.n]);
  assert.deepEqual(counted, own);
  return names;
}
type Row = { name: string; done: boolean; logged: boolean; via: { name: string; n: number } | null; moments: { on?: string; venue?: string; acts?: string[] }[] | null };
const page = (who: string | null, list: number | string) => call<{ done: number; visits: number | null; rows: Row[] }>(who, "my_list_page($1)", list);
const row = async (list: number, name: string) => (await page(SANNE, list)).rows.find((r) => r.name === name)!;

test("a venue we have is ticked with its city and country, and says why", options, async () => {
  const id = await log(SANNE, 6, { venue: { name: "Johan Cruijff ArenA", city: "Amsterdam", id: "3" } });
  assert.deepEqual(await ticked(), ["Amsterdam", "Coldplay", "Johan Cruijff ArenA", "Netherlands"]);
  const arena = await row(2, "Johan Cruijff ArenA");
  assert.deepEqual([arena.done, arena.logged, arena.via], [true, false, { n: 1, name: "Coldplay" }]);
  assert.equal((await call<{ items: { name: string }[] }>(SANNE, "my_through(3)")).items[0].name, "Coldplay");
  assert.equal((await call<{ items: { name: string }[] }>(SANNE, "my_through(1)")).items[0].name, "Coldplay");
  assert.deepEqual((await call<{ via: { name: string } }[]>(SANNE, "my_list_things(2, '{3}')"))[0].via, { n: 1, name: "Coldplay" });
  // Another venue, and then only words.
  await call(SANNE, "my_save_log($1)", json({ log: id, entity: 6, status: "logged", visibility: "friends", fields: { venue: { name: "Paradiso", id: "4" } } }));
  assert.deepEqual(await ticked(), ["Amsterdam", "Coldplay", "Netherlands", "Paradiso"]);
  await call(SANNE, "my_save_log($1)", json({ log: id, entity: 6, status: "logged", visibility: "friends", fields: { venue: { name: "Our living room" } } }));
  assert.deepEqual(await ticked(), ["Coldplay"]);
});

test("the same artist twice in one venue counts once, and each concert is on the page", options, async () => {
  await log(SANNE, 6, { venue: { name: "Johan Cruijff ArenA", id: "3" } }, { on: "2023-07-15", precision: "day" });
  await log(SANNE, 6, { venue: { name: "Johan Cruijff ArenA", id: "3" } }, { on: "2024-06-01", precision: "month" });
  const stadiums = await page(SANNE, 2), artists = await page(SANNE, 3);
  assert.deepEqual([stadiums.done, stadiums.visits, artists.done, artists.visits], [1, 0, 1, 2]);
  assert.deepEqual(artists.rows[0].moments!.map((m) => [m.on, m.venue]), [["2024-06-01", "Johan Cruijff ArenA"], ["2023-07-15", "Johan Cruijff ArenA"]]);
  // Nobody else gets them.
  assert.equal((await page(TOM, 3)).rows[0].moments, null);
  assert.equal((await page(null, 3)).rows[0].moments, null);
  assert.equal((await as(TOM, "select * from public.log_links")).length, 0);
  assert.equal((await as(TOM, "select * from public.log_reach")).length, 0);
});

test("unticking the venue keeps the concert", options, async () => {
  await log(SANNE, 6, { venue: { name: "Johan Cruijff ArenA", id: "3" } });
  await db.query("insert into public.list_tick_exceptions (user_id, list_id, entity_id) values ($1, 2, 3)", [SANNE]);
  assert.deepEqual([(await page(SANNE, 2)).done, (await page(SANNE, 3)).done], [0, 1]);
});

test("at a festival the artists you saw are ticked, typed ones are only words", options, async () => {
  await log(SANNE, 5, { acts: [{ name: "Coldplay", id: "6" }, { name: "A band of friends" }] });
  assert.deepEqual(await ticked(), ["Coldplay", "Lowlands", "Netherlands"]);
  const coldplay = await row(3, "Coldplay");
  assert.deepEqual([coldplay.done, coldplay.logged, coldplay.via!.name], [true, false, "Lowlands"]);
});

test("a place we do not have ticks its city, when that is known", options, async () => {
  await log(SANNE, 6, { venue: { name: "A bar", city: "Amsterdam", in: "2" } });
  assert.deepEqual(await ticked(), ["Amsterdam", "Coldplay", "Netherlands"]);
});

test("answers follow a merge and its undoing", options, async () => {
  const id = (await db.query("insert into public.entities (entity_type_id, canonical_name, slug, source, natural_key) select entity_type_id, 'ArenA', 'arena-2', 'x', 'arena-2' from public.entities where id = 3 returning id")).rows[0].id;
  await db.query("select public.rebuild_containment_closure()");
  await log(SANNE, 6, { venue: { name: "ArenA", id } });
  await log(SANNE, 6, { venue: { name: "Johan Cruijff ArenA", id: "3" } });
  await db.query("insert into public.entity_merges (merged_id, surviving_id) values ($1, 3)", [id]);
  assert.deepEqual(await ticked(), ["Amsterdam", "Coldplay", "Johan Cruijff ArenA", "Netherlands"]);
});

test("nobody points at a draft of somebody else, or at nonsense", options, async () => {
  const id = (await db.query("insert into public.entities (entity_type_id, canonical_name, slug, source, status, created_by) select entity_type_id, 'Secret', 'secret', 'pinpoint', 'draft', $1 from public.entities where id = 3 returning id", [TOM])).rows[0].id;
  await log(SANNE, 6, { venue: { name: "Secret", id } });
  await log(SANNE, 6, { venue: "words", acts: "words" });
  await log(SANNE, 6, { venue: { name: "x", id: "1; drop" }, acts: [{ id: "999999" }, 5] });
  assert.equal((await db.query("select * from public.log_links")).rows.length, 0);
});

test("others see the count but never a private concert", options, async () => {
  const seen = async () => (await db.query("select e.canonical_name as n from public.ticked_things($1, false) t join public.entities e on e.id = t order by 1", [SANNE])).rows.map((r) => r.n);
  await log(SANNE, 6, { venue: { name: "Johan Cruijff ArenA", id: "3" } }, { visibility: "private" });
  assert.deepEqual(await seen(), []);
  await db.query("insert into public.list_follows (user_id, list_id, position) values ($1, 2, 0)", [SANNE]);
  const count = async () => (await call<{ rows: { done: number }[] }>(TOM, "profile_page('sanne')")).rows[0].done;
  assert.equal(await count(), 0);
  await log(SANNE, 6, { venue: { name: "Paradiso", id: "4" } });
  assert.equal(await count(), 1);
  assert.equal((await seen()).includes("Paradiso"), true);
});

test("a list of concerts is made with what you saw", options, async () => {
  const made = await call<{ id: string }>(SANNE, "my_new_list($1, 'artist', $2, false, $3)", "Concerts I went to", json([
    { name: "Jonas Brothers", logs: [{ status: "logged", visibility: "friends", on: "2024-06-01", precision: "month", with: ["Tom"], fields: { venue: { name: "Johan Cruijff ArenA", id: "3" } } },
      { status: "logged", visibility: "friends", on: "2025-01-01", precision: "year", fields: {} }] },
    { id: "6" }, { id: "5", logs: [{ status: "logged", visibility: "friends", fields: { acts: [{ name: "Coldplay", id: "6" }] } }] }]), json(["venue", "note"]));
  const p = await page(SANNE, made.id);
  assert.deepEqual([p.done, p.visits], [3, 3]);
  assert.deepEqual(p.rows.map((r) => [r.name, r.logged, r.moments?.length ?? 0]), [["Coldplay", false, 0], ["Jonas Brothers", true, 2], ["Lowlands", true, 1]]);
  assert.deepEqual((await db.query("select t.key from public.entities e join public.entity_types t on t.id = e.entity_type_id where e.canonical_name = 'Jonas Brothers'")).rows, [{ key: "artist" }]);
  assert.deepEqual((await call<{ details: string[] }>(SANNE, "my_own_list($1)", made.id)).details, ["note", "venue"]);
  assert.equal((await as(SANNE, "select from public.my_lists_progress_in_parts(array[2::bigint]) where done > 0")).length, 1);
  // The diary says where, and finds it by that.
  const diary = await call<{ rows: { name: string; place: string | null }[] }>(SANNE, "my_logs_page('logged', null, 'cruijff')");
  assert.deepEqual(diary.rows.map((r) => [r.name, r.place]), [["Jonas Brothers", "Johan Cruijff ArenA"]]);
});

test("a venue is found by an old name, also when it closed", options, async () => {
  type Hit = { id?: string; name: string; type?: string; city?: string; was?: string; closed?: string };
  await db.query("insert into public.log_choices (entity_type_id, field_key, name, city) select id, 'venue', 'Theater Amsterdam', 'Amsterdam' from public.entity_types where key = 'musical'");
  const old = await call<Hit[]>(SANNE, "search_venues('amsterdam arena')");
  assert.deepEqual(old.map((h) => [h.id, h.was, h.city]), [["3", "Amsterdam ArenA", "Amsterdam"]]);
  assert.deepEqual((await call<Hit[]>(SANNE, "search_venues('paradiso')"))[0].closed, "2019");
  assert.deepEqual((await call<Hit[]>(SANNE, "search_venues('amsterdam')")).map((h) => h.name).sort(), ["Amsterdam", "Johan Cruijff ArenA", "Theater Amsterdam"]);
  // A country is no venue.
  assert.deepEqual(await call<Hit[]>(SANNE, "search_venues('netherlands')"), []);
});

test("a typed venue reaches the back-end only when two people typed it", options, async () => {
  const answers = async () => (await call<{ answer: string; people: number }[]>(ADMIN, "admin_answers()")).map((a) => [a.answer, a.people]);
  await log(SANNE, 6, { venue: { name: "Sanne's garden" } });
  await log(SANNE, 6, { venue: { name: "De Oosterpoort" } });
  assert.deepEqual(await answers(), []);
  await log(TOM, 5, { venue: { name: "de oosterpoort" } });
  await log(TOM, 6, { venue: { name: "Johan Cruijff ArenA", id: "3" } });
  await log(SANNE, 6, { venue: { name: "Johan Cruijff ArenA", id: "3" } });
  assert.deepEqual((await answers()).map(([, n]) => n), [2]);
});

test("removing a log, or the account, takes everything along", options, async () => {
  const id = await log(SANNE, 6, { venue: { name: "Johan Cruijff ArenA", id: "3" } });
  await as(SANNE, "delete from public.logs where id = $1", [id]);
  assert.deepEqual(await ticked(), []);
  await log(SANNE, 6, { venue: { name: "Johan Cruijff ArenA", id: "3" } });
  await db.query("delete from auth.users where id = $1", [SANNE]);
  assert.equal((await db.query("select * from public.log_links")).rows.length, 0);
});

type Known = { id: string; name: string; type: string; typed: string };
/** Sanne types two artists and a festival act on a list of hers; then we get the artists ourselves. */
async function typedFirst() {
  const made = await call<{ id: string }>(SANNE, "my_new_list('Concerts', 'artist', $1, false)", json([
    { name: "beyonce", logs: [{ status: "logged", visibility: "friends", fields: { venue: { name: "Johan Cruijff ArenA", id: "3" } } }] },
    { name: "Blur" }, { id: "5" }]));
  await log(SANNE, 5, { acts: [{ name: "beyonce" }, { name: "My cousins" }] });
  const list = made.id;
  assert.deepEqual(await call<Known[]>(SANNE, "my_known($1)", list), []);
  await db.query(`insert into public.entities (entity_type_id, canonical_name, slug, source, natural_key)
    select id, n, lower(n), 'wikidata', n from public.entity_types, unnest(array['Beyoncé', 'Blur']) n where key = 'artist'`);
  await db.query("select public.rebuild_containment_closure()");
  const known = await call<Known[]>(SANNE, "my_known($1)", list);
  return { list, known, id: (n: string) => known.find((k) => k.name === n)!.id };
}

test("an artist somebody typed becomes ours once we have it, with their logs and lists", options, async () => {
  const { list, known, id } = await typedFirst();
  assert.deepEqual(known.map((k) => [k.name, k.typed]), [["Beyoncé", "beyonce"], ["Blur", "Blur"]]);
  assert.equal(await call(SANNE, "my_join_known($1, $2, '{}')", list, [id("Beyoncé")]), 2);
  const names = (await page(SANNE, list)).rows.map((r) => r.name).sort();
  assert.deepEqual(names, ["Beyoncé", "Blur", "Lowlands"]);
  const row = (await page(SANNE, list)).rows.find((r) => r.name === "Beyoncé")!;
  assert.equal(row.done, true);
  assert.equal(row.moments?.[0].venue, "Johan Cruijff ArenA");
  // The act at the festival is linked too, the cousins stay words.
  const acts = (await db.query("select fields -> 'acts' as a from public.logs where fields ? 'acts'")).rows[0].a;
  assert.deepEqual(acts, [{ name: "beyonce", id: id("Beyoncé") }, { name: "My cousins" }]);
  assert.deepEqual((await ticked()).filter((n) => ["Beyoncé", "beyonce", "Johan Cruijff ArenA"].includes(n)), ["Beyoncé", "Johan Cruijff ArenA"]);
  assert.deepEqual((await call<Known[]>(SANNE, "my_known($1)", list)).map((k) => k.name), ["Blur"]);
});

test("what is another one stays apart, and nobody else can look or join", options, async () => {
  const { list, id } = await typedFirst();
  assert.deepEqual(await call<Known[]>(TOM, "my_known($1)", list), []);
  await assert.rejects(call(TOM, "my_join_known($1, $2, '{}')", list, [id("Blur")]));
  assert.equal(await call(SANNE, "my_join_known($1, '{}', $2)", list, [id("Blur")]), 0);
  assert.deepEqual((await call<Known[]>(SANNE, "my_known($1)", list)).map((k) => k.name), ["Beyoncé"]);
  // Two of ours with one name: we can't tell which, so nothing is said. Something not on offer is ignored.
  await db.query("insert into public.entities (entity_type_id, canonical_name, slug, source, natural_key) select id, 'Beyoncé', 'b2', 'wikidata', 'b2' from public.entity_types where key = 'artist'");
  assert.deepEqual(await call<Known[]>(SANNE, "my_known($1)", list), []);
  assert.equal(await call(SANNE, "my_join_known($1, $2, '{}')", list, [6]), 0);
});

test("a name goes before somebody else's other name, and The Beatles are found without The", options, async () => {
  await db.query(`insert into public.entities (entity_type_id, canonical_name, slug, source, natural_key)
    select id, n, lower(n), 'wikidata', n from public.entity_types, unnest(array['Santana', 'Carlos Santana', 'The Beatles', 'P!nk', 'Pearl', 'The Pearl']) n where key = 'artist'`);
  await db.query("insert into public.entity_aliases (entity_id, alias) select id, case canonical_name when 'P!nk' then 'Pink' else 'Santana' end from public.entities where canonical_name in ('Carlos Santana', 'P!nk')");
  // Sanne typed them before we had them, so they are hers.
  await db.query(`insert into public.lists (catalogue_id, name, slug, kind, owner_id, visibility) values (3, 'Mine', 'mine', 'manual', '${SANNE}', 'private')`);
  await db.query(`insert into public.entities (entity_type_id, canonical_name, slug, source, natural_key, status, created_by)
    select id, n, n, 'pinpoint', 'own-' || n, 'draft', '${SANNE}' from public.entity_types, unnest(array['santana', 'beatles', 'pink', 'the pearl']) n where key = 'artist'`);
  await db.query("insert into public.list_members (list_id, entity_id) select (select id from public.lists where slug = 'mine'), id from public.entities where source = 'pinpoint'");
  const list = (await db.query("select id from public.lists where slug = 'mine'")).rows[0].id;
  assert.deepEqual((await call<Known[]>(SANNE, "my_known($1)", list)).map((k) => [k.typed, k.name]),
    [["pink", "P!nk"], ["santana", "Santana"], ["beatles", "The Beatles"], ["the pearl", "The Pearl"]]);
  // A kind of the same category counts too (a play typed as a musical), but its own kind goes first.
  await db.query(`insert into public.entity_types (key, name, primitive, shown_under_id) select 'orchestra', 'Orchestra', primitive, id from public.entity_types where key = 'artist'`);
  await db.query(`insert into public.entities (entity_type_id, canonical_name, slug, source, natural_key, status, created_by)
    select id, 'residentie', 'r', 'pinpoint', 'own-r', 'draft', '${SANNE}' from public.entity_types where key = 'artist'`);
  await db.query("insert into public.list_members (list_id, entity_id) select $1, id from public.entities where natural_key = 'own-r'", [list]);
  await db.query(`insert into public.entities (entity_type_id, canonical_name, slug, source, natural_key)
    select id, n, n, 'wikidata', 'o-' || n from public.entity_types, unnest(array['Residentie', 'Santana']) n where key = 'orchestra'`);
  const now = await call<Known[]>(SANNE, "my_known($1)", list);
  assert.deepEqual(now.filter((k) => ["residentie", "santana"].includes(k.typed)).map((k) => [k.typed, k.type]), [["residentie", "orchestra"], ["santana", "artist"]]);
});
