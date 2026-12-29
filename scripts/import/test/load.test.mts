import assert from "node:assert/strict";
import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import { after, afterEach, before, beforeEach, test } from "node:test";
import { Client } from "pg";
import { loadBundle, loadBundles } from "../load.mts";
import type { Bundle, EntityInput } from "../types.mts";
import { validateBundle } from "../validate.mts";

// Needs a server with PostGIS where a throwaway database may be created. Never point it at Supabase.
const serverUrl = process.env.TEST_DATABASE_URL;
const options = { skip: serverUrl ? false : "TEST_DATABASE_URL is not set" };
const DB_NAME = "import_test";
const ALEX = "00000000-0000-0000-0000-000000000001";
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
  const url = new URL(serverUrl);
  url.pathname = `/${DB_NAME}`;
  db = new Client({ connectionString: url.toString() });
  await db.connect();
  await db.query(await readFile(path.join(import.meta.dirname, "setup.sql"), "utf8"));
  const migrations = path.join(root, "supabase/migrations");
  for (const file of (await readdir(migrations)).sort()) {
    // The one-off data move used Supabase's http extension, which plain Postgres does not have.
    const sql = (await readFile(path.join(migrations, file), "utf8")).replace(/^create extension .*\bhttp\b.*$/m, "");
    await db.query(sql);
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
    truncate public.entity_types, public.catalogues, public.entities, public.lists, auth.users, public.containment_closure restart identity cascade;
    insert into public.entity_types (key, name, primitive) values
      ('country', 'Country', 'place'), ('whs', 'World Heritage site', 'place'), ('national_park', 'National park', 'place');
    insert into public.catalogues (key, name, entity_type_id, size_class)
      select k, k, 1, 'finite' from unnest(array['national_parks', 'unesco']) k;
    insert into public.lists (catalogue_id, name, slug, kind, is_official)
      select id, name, key, 'manual', true from public.catalogues;
    insert into public.entities (entity_type_id, canonical_name, slug, source, natural_key, attributes) values
      (1, 'Netherlands', 'netherlands', 'iso3166', 'NL', '{"wikidata":"Q55"}'),
      (2, 'Heritage Park', 'heritage-park', 'unesco', '28', '{"wikidata":"Q100"}');
    insert into public.list_members (list_id, entity_id) values (2, 2);
    insert into auth.users (id, email) values ('${ALEX}', 'alex@example.com');
    select public.rebuild_containment_closure(); select public.refresh_list_member_places();`);
});

const park = (qid: string, name: string, extra: Partial<EntityInput> = {}): EntityInput => ({
  qid, name, lat: 52, lng: 5, aliases: [], attributes: {}, countries: ["NL"], ...extra,
});
const bundleOf = (...entities: EntityInput[]): Bundle => ({
  catalogueKey: "national_parks", entityTypeKey: "national_park", builtAt: "", entities, review: [], expected: { min: 1, max: 9 },
});
const load = (bundle: Bundle, apply = true, removeStale = false) => loadBundle(db, bundle, { apply, removeStale });
/** What the app counts for Alex on a list. */
const counted = async (slug: string) => {
  await db.query("select set_config('request.jwt.claim.sub', $1, false)", [ALEX]);
  const { rows } = await db.query<{ done: number; total: number }>("select done, total from public.my_lists_progress_in_parts(array(select id from public.lists where slug = $1))", [slug]);
  await db.query("select set_config('request.jwt.claim.sub', '', false)");
  return rows[0];
};
const count = async (sql: string) => (await db.query<{ n: number }>(`select count(*)::int as n from ${sql}`)).rows[0].n;

test("a dry run leaves nothing behind", options, async () => {
  const report = await load(bundleOf(park("Q1", "Veluwe")), false);
  assert.equal(report.inserted, 1);
  assert.equal(await count("public.entities where source = 'wikidata'"), 0);
});

// A load works out only what it touched. That has to give the same as working out everything.
afterEach(async () => {
  if (!serverUrl) return;
  const state = async () => (await db.query<{ v: string }>(`select jsonb_build_array(
    (select jsonb_agg(to_jsonb(c) order by to_jsonb(c)::text) from public.containment_closure c),
    (select jsonb_agg(to_jsonb(p) order by to_jsonb(p)::text) from public.list_member_places p),
    (select jsonb_agg(to_jsonb(p) order by to_jsonb(p)::text) from public.list_place_counts p))::text v`)).rows[0].v;
  const kept = await state();
  await db.query("select public.rebuild_containment_closure(); select public.refresh_list_member_places()");
  assert.equal(kept, await state());
});

test("loading twice changes nothing the second time", options, async () => {
  const bundle = bundleOf(park("Q1", "Veluwe", { aliases: ["De Veluwe", "de veluwe"] }));
  await load(bundle);
  const again = await load(bundle);
  assert.deepEqual([again.inserted, again.updated, again.membersAdded, again.membersTotal], [0, 0, 0, 1]);
  assert.equal(await count("public.entity_aliases"), 1);
});

test("a renamed park keeps its id", options, async () => {
  await load(bundleOf(park("Q1", "Old name")));
  const report = await load(bundleOf(park("Q1", "New name")));
  assert.deepEqual([report.inserted, report.updated], [0, 1]);
  assert.equal(await count("public.entities where natural_key = 'Q1' and canonical_name = 'New name'"), 1);
});

test("a park that is a World Heritage site is one entity on both lists, with no edge added", options, async () => {
  const report = await load(bundleOf(park("Q100", "Heritage National Park")));
  assert.equal(report.inserted, 0);
  assert.equal(report.reused.length, 1);
  assert.equal(await count("public.list_members where entity_id = 2"), 2);
  assert.equal(await count("public.containment_edges"), 0);
  assert.equal(await count("public.check_whs_parent_only()"), 0);
  assert.equal(await count("public.entities where canonical_name = 'Heritage Park'"), 1);
});

test("a climb that carries a park's Wikidata id stays a separate entity", options, async () => {
  await db.query(`insert into public.entities (entity_type_id, canonical_name, slug, source, natural_key, attributes)
    values (2, 'Climb', 'climb', 'curated', 'climb-1', '{"wikidata":"Q7"}')`);
  const report = await load(bundleOf(park("Q7", "Mountain Park")));
  assert.deepEqual([report.inserted, report.reused], [1, []]);
});

test("a country on the list stays the one on it when another import brings the same thing", options, async () => {
  await load(bundleOf(park("Q55", "City state")));
  await db.query(`insert into public.entities (entity_type_id, canonical_name, slug, source, natural_key, attributes)
    values (2, 'City state', 'city-state', 'wikidata', 'Q55', '{"wikidata":"Q55"}')`);
  const report = await load(bundleOf(park("Q55", "City state")));
  assert.deepEqual([report.membersAdded, report.membersTotal, report.stale], [0, 1, []]);
});

test("something that is its own country gets no edge to itself", options, async () => {
  await load(bundleOf(park("Q55", "City state")));
  assert.equal(await count("public.containment_edges"), 0);
});

test("a place in a territory is linked to it, but a territory alone does not put anything on a list", options, async () => {
  await db.query(`
    insert into public.entity_types (key, name, primitive) values ('territory', 'Territory', 'place')
      on conflict (key) do nothing;
    insert into public.entities (entity_type_id, canonical_name, slug, source, natural_key)
      select id, 'Hong Kong', 'hong-kong', 'iso3166', 'HK' from public.entity_types where key = 'territory'`);
  const peak = park("Q1", "The Peak", { countries: ["HK"] });
  assert.equal((await load(bundleOf(peak))).skipped.length, 1);
  await load({ ...bundleOf(peak), keepWithoutCountry: true });
  assert.equal(
    await count("public.containment_edges ce join public.entities p on p.id = ce.parent_id where p.natural_key = 'HK'"),
    1,
  );
});

test("a merge into another source's entity is followed, and adds no location edges to it", options, async () => {
  await load(bundleOf(park("Q1", "Duplicate")));
  await db.query(`
    delete from public.containment_edges;
    insert into public.entity_merges (merged_id, surviving_id)
      select id, 2 from public.entities where natural_key = 'Q1'`);
  await load(bundleOf(park("Q1", "Duplicate")), true, true);
  assert.equal(await count("public.list_members where list_id = 1 and entity_id = 2"), 1);
  assert.equal(await count("public.list_members where list_id = 1"), 1);
  assert.equal(await count("public.containment_edges"), 0);
});

test("a country that the source no longer gives is taken off", options, async () => {
  await db.query(`insert into public.entities (entity_type_id, canonical_name, slug, source, natural_key) values (1, 'Bosnia', 'bosnia', 'iso3166', 'BA')`);
  await load(bundleOf(park("Q1", "Railway", { countries: ["NL", "BA"] })));
  assert.equal(await count("public.containment_edges"), 2);
  await load(bundleOf(park("Q1", "Railway")));
  assert.equal(await count("public.containment_edges"), 1);
});

test("things that may be the same go to the table of doubles, and an answer lasts", options, async () => {
  const pairs = async () => (await db.query("select a_key, b_key, state from public.double_pairs order by id")).rows;
  const both = bundleOf(park("Q1", "Veluwe"), park("Q2", "Veluwe"));
  assert.equal((await load(both)).doublesNoted, 1);
  assert.deepEqual(await pairs(), [{ a_key: "Q1", b_key: "Q2", state: "open" }]);
  await db.query("update public.double_pairs set state = 'kept', kept_at = now()");
  assert.equal((await load(both)).doublesNoted, 0);
  // Also when it moves: it was looked at already.
  assert.equal((await load(bundleOf(park("Q1", "Veluwe", { lat: 52.15 }), park("Q2", "Veluwe")))).doublesNoted, 0);
  assert.equal((await pairs())[0].state, "kept");
  // Something that moves beside another one is looked at.
  await load(bundleOf(park("Q3", "Biesbosch", { lat: 40 }), park("Q4", "Biesbosch")));
  assert.equal((await load(bundleOf(park("Q3", "Biesbosch"), park("Q4", "Biesbosch")))).doublesNoted, 1);
});

test("a pair noted before the thing was there gets it when it is loaded", options, async () => {
  await db.query("select public.note_double('wikidata', 'Q9', 'wikidata', 'Q1')");
  await load(bundleOf(park("Q1", "Veluwe"), park("Q9", "Far away", { lat: 10, lng: 10 })));
  const { rows } = await db.query("select a.natural_key as a, b.natural_key as b from public.double_pairs p join public.entities a on a.id = p.a_id join public.entities b on b.id = p.b_id");
  assert.deepEqual(rows, [{ a: "Q1", b: "Q9" }]);
});

test("one log on a park ticks the park list and its country", options, async () => {
  await load(bundleOf(park("Q1", "Veluwe")));
  await db.query("insert into public.logs (user_id, entity_id, status) select $1, id, 'logged' from public.entities where natural_key = 'Q1'", [ALEX]);
  await load(bundleOf(park("Q1", "Veluwe"), park("Q2", "Biesbosch", { lat: 51.7, lng: 4.8 })));
  assert.deepEqual(await counted("national_parks"), { done: 1, total: 2 });
  assert.equal(await count("public.list_member_places where list_id = 1 and place_id = 1"), 2);
});

test("a park that left the source stays listed unless removal is asked for", options, async () => {
  await load(bundleOf(park("Q1", "Veluwe"), park("Q2", "Gone")));
  const kept = await load(bundleOf(park("Q1", "Veluwe")));
  assert.deepEqual([kept.stale, kept.membersTotal], [["Gone [Q2]"], 2]);
  const removed = await load(bundleOf(park("Q1", "Veluwe")), true, true);
  assert.equal(removed.membersTotal, 1);
  assert.equal(await count("public.entities where natural_key = 'Q2'"), 1);
});

test("unknown countries are skipped and near-identical neighbours are reported", options, async () => {
  const report = await load(
    bundleOf(park("Q1", "Veluwe"), park("Q2", "Veluwe Park"), park("Q3", "Elsewhere", { countries: ["GL"] })),
  );
  assert.deepEqual(report.skipped, ["Elsewhere (GL)"]);
  assert.equal(report.possibleDuplicates.length, 1);
});

test("a hand-picked thing uses its own key, and its QID only finds countries and heritage sites", options, async () => {
  await load(bundleOf(park("Q7", "Mountain Park")));
  const climb = park("Q7", "Mountain Climb", { importKey: "climb/mountain" });
  const report = await load(bundleOf(climb));
  assert.deepEqual([report.inserted, report.reused], [1, []]);
  assert.equal(await count("public.entities where source = 'curated' and natural_key = 'climb/mountain'"), 1);
});

test("a World Heritage number reuses that site, and a missing site stops the load", options, async () => {
  const report = await load(bundleOf(park("Q8", "Wonder", { whsRef: "28" })));
  assert.deepEqual([report.inserted, report.reused.length], [0, 1]);
  assert.equal(await count("public.list_members where list_id = 1 and entity_id = 2"), 1);
  await assert.rejects(load(bundleOf(park("Q9", "Lost", { whsRef: "999" }))), /not in the database: Lost/);
});

test("ranks follow the source, and a list can keep things outside the known countries", options, async () => {
  const ranked = (first: number, second: number): Bundle => ({
    ...bundleOf(park("Q1", "A", { rank: first }), park("Q2", "B", { rank: second, countries: ["HK"] })),
    keepWithoutCountry: true,
  });
  const report = await load(ranked(1, 2));
  assert.deepEqual([report.withoutCountry, report.skipped, report.membersTotal], [["B (HK)"], [], 2]);
  await load(ranked(2, 1));
  const { rows } = await db.query("select e.canonical_name, lm.rank from public.list_members lm join public.entities e on e.id = lm.entity_id where lm.list_id = 1 order by lm.rank");
  assert.deepEqual(rows.map((r) => r.canonical_name), ["B", "A"]);
});

test("a track on two lists is one entity, whichever list is loaded first", options, async () => {
  const track = park("Q1", "Circuit");
  const unnumbered = park("Q2", "Airfield", { qid: null, importKey: "circuit/airfield" });
  const all = { ...bundleOf(track, unnumbered, park("Q3", "Other", { lat: 51 })), source: "f1db" };
  await load(all);
  const report = await load({ ...bundleOf(track, unnumbered), source: "f1db", catalogueKey: "unesco" });
  assert.deepEqual([report.inserted, report.updated, report.membersAdded], [0, 0, 2]);
  assert.equal(await count("public.entities where source = 'f1db' and natural_key = 'circuit/airfield'"), 1);
  assert.equal(await count("public.containment_edges"), 3);
});

test("a log of an event on a race track also counts for the track and its country", options, async () => {
  const event = park("Q5", "24 Hours", { importKey: "race/24-hours", trackQid: "Q1" });
  await assert.rejects(load({ ...bundleOf(event), catalogueKey: "unesco" }), /Load the race tracks first.*Q1/);
  await load(bundleOf(park("Q1", "Track")));
  await load({ ...bundleOf(event), catalogueKey: "unesco" });
  const { rows } = await db.query(`
    select a.natural_key as key from public.containment_closure cc
    join public.entities a on a.id = cc.ancestor_id join public.entities d on d.id = cc.descendant_id
    where d.natural_key = 'race/24-hours' and cc.depth > 0 order by cc.depth`);
  assert.deepEqual(rows.map((r) => r.key), ["Q1", "NL"]);
});

test("when several things share a Wikidata id, the country wins, then the whole site, then its first part", options, async () => {
  await db.query(`insert into public.entities (entity_type_id, canonical_name, slug, source, natural_key, attributes) values
    (2, 'City state site', 'city-state-site', 'unesco', '286', '{"wikidata":"Q55"}'),
    (2, 'Part 2', 'part-2', 'unesco', '50-002', '{"wikidata":"Q60"}'),
    (2, 'Part 1', 'part-1', 'unesco', '50-001', '{"wikidata":"Q60"}'),
    (2, 'Site part', 'site-part', 'unesco', '28-001', '{"wikidata":"Q100"}')`);
  const report = await load(bundleOf(park("Q55", "City state"), park("Q60", "Split park"), park("Q100", "Whole site")));
  assert.equal(report.inserted, 0);
  const { rows } = await db.query("select e.natural_key as key from public.list_members lm join public.entities e on e.id = lm.entity_id where lm.list_id = 1 order by 1");
  assert.deepEqual(rows.map((r) => r.key).sort(), ["28", "50-001", "NL"]);
});

test("several lists load in order, and nothing starts when one of them has no list", options, async () => {
  const tracks = bundleOf(park("Q1", "Track"));
  const event = park("Q5", "24 Hours", { importKey: "race/24-hours", trackQid: "Q1" });
  const events = { ...bundleOf(event), catalogueKey: "unesco" };
  await assert.rejects(loadBundles(db, [tracks, { ...events, catalogueKey: "nope" }], { apply: true, removeStale: false }), /official list/);
  assert.equal(await count("public.entities where natural_key = 'Q1'"), 0);
  const reports = await loadBundles(db, [tracks, events], { apply: true, removeStale: false });
  assert.deepEqual(reports.map((r) => r.inserted), [1, 1]);
});

test("a load that stops halfway keeps what it did, and running it again does the rest", options, async () => {
  const tracks = bundleOf(park("Q1", "Track"));
  const events = { ...bundleOf(park("Q5", "24 Hours", { importKey: "race/24-hours", trackQid: "Q9" })), catalogueKey: "unesco" };
  await assert.rejects(loadBundles(db, [tracks, events], { apply: true, removeStale: false }), /race tracks first/);
  assert.equal(await count("public.entities where natural_key = 'Q1'"), 1);
  assert.equal(await count("public.entities where natural_key = 'race/24-hours'"), 0);
  const reports = await loadBundles(db, [bundleOf(park("Q1", "Track"), park("Q9", "Other")), events], { apply: true, removeStale: false });
  assert.deepEqual(reports.map((r) => r.inserted), [1, 1]);
});

test("a long list goes in several steps, and rows of one thing stay together", options, async () => {
  const many = Array.from({ length: 700 }, (_, i) => park(`Q${1000 + i}`, `Park ${i}`, { rank: i + 1, lat: 50 + i / 1000 }));
  await load(bundleOf(...many));
  // The last one turns out to be the first: its best rank counts, and the countries of both.
  await db.query(`
    insert into public.entity_merges (merged_id, surviving_id) select a.id, b.id from public.entities a, public.entities b where a.natural_key = 'Q1699' and b.natural_key = 'Q1000';
    update public.entities set status = 'merged' where natural_key = 'Q1699';
    delete from public.list_members where entity_id = (select id from public.entities where natural_key = 'Q1699');
    select public.refresh_entities(array(select id from public.entities where natural_key in ('Q1000', 'Q1699')))`);
  const report = await load(bundleOf(...many.reverse()), true, true);
  assert.deepEqual([report.inserted, report.membersAdded, report.membersTotal, report.stale], [0, 0, 699, []]);
  const { rows } = await db.query("select rank from public.list_members m join public.entities e on e.id = m.entity_id where e.natural_key = 'Q1000'");
  assert.deepEqual(rows, [{ rank: 1 }]);
});

test("a log of a place in a city also counts for the city; wrong and stale links are not made", options, async () => {
  await db.query(`
    insert into public.entity_types (key, name, primitive) values ('city', 'City', 'place');
    insert into public.catalogues (key, name, entity_type_id, size_class) values ('capitals', 'capitals', 1, 'finite');
    insert into public.lists (catalogue_id, name, slug, kind, is_official)
      select id, 'Capitals', 'capitals', 'manual', true from public.catalogues where key = 'capitals'`);
  const capitals: Bundle = { ...bundleOf(park("Q727", "Amsterdam")), catalogueKey: "capitals", entityTypeKey: "city" };
  const places = bundleOf(park("Q1", "Arena"), park("Q2", "Dunes"));
  const link = (source: string, key: string, qid: string | null, city = "Q727") => ({ source, key, qid, name: key, cities: [city] });
  const run = (...links: ReturnType<typeof link>[]) =>
    loadBundles(db, [capitals, places], { apply: true, removeStale: false, cityLinks: { builtAt: "", links, review: [] } });
  const inCity = async () =>
    (await db.query<{ name: string }>(`
      select e.canonical_name as name from public.containment_edges ce
      join public.entities e on e.id = ce.child_id join public.entities p on p.id = ce.parent_id
      where p.natural_key = 'Q727' order by 1`)).rows.map((row) => row.name);

  // Heritage Park is Q100, so number 28 with another Wikidata id is a different place.
  await run(link("wikidata", "Q1", "Q1"), link("unesco", "28", "Q999"), link("wikidata", "Q2", "Q2", "Q404"), link("wikidata", "Q3", "Q3"));
  assert.deepEqual(await inCity(), ["Arena"]);
  await db.query(
    `insert into public.logs (user_id, entity_id, status) select $1, id, 'logged' from public.entities where natural_key = 'Q1'`,
    [ALEX],
  );
  await run(link("wikidata", "Q1", "Q1"), link("unesco", "28", "Q100"));
  assert.deepEqual(await inCity(), ["Arena", "Heritage Park"]);
  assert.equal((await counted("capitals")).done, 1);

  // A serial site gets no location, also when it is linked by its Wikidata id.
  await db.query(`
    insert into public.entities (entity_type_id, canonical_name, slug, source, natural_key) values (2, 'Part', 'part', 'unesco', '28-001');
    insert into public.containment_edges (child_id, parent_id, kind)
      select part.id, site.id, 'component' from public.entities part, public.entities site
      where part.natural_key = '28-001' and site.natural_key = '28'`);
  await run(link("wikidata", "Q100", "Q100"));
  assert.deepEqual(await inCity(), []);
});

test("a missing catalogue stops the load", options, async () => {
  await assert.rejects(load({ ...bundleOf(park("Q1", "Veluwe")), catalogueKey: "nope" }), /official list/);
});

test("validation catches a broken bundle", () => {
  const problems = validateBundle(
    bundleOf(park("Q1", "Fine"), park("Q1", "Twice"), park("Q2", "Q2"), park("Q3", "Nowhere", { countries: [] }), park("Q4", "Null Island", { lat: 0, lng: 0 })),
  );
  assert.equal(problems.length, 4);
});

test("cities on no list are added once, inside their country, and a log of a place there counts for both", options, async () => {
  await db.query("insert into public.entity_types (key, name, primitive) values ('city', 'City', 'place')");
  const bundle: Bundle = { ...bundleOf(park("", "Branch", { qid: null, importKey: "b1" })), source: "overture" };
  const loadCity = () =>
    loadBundles(db, [bundle], {
      apply: true, removeStale: false,
      cities: [{ qid: "Q9920", name: "Haarlem", lat: 52.38, lng: 4.63, country: "NL", aliases: ["Haerlem"] }],
      cityLinks: { builtAt: "", review: [], links: [{ source: "overture", key: "b1", qid: null, name: "Branch", cities: ["Q9920"] }] },
    });
  await loadCity();
  await loadCity();
  const { rows } = await db.query<{ name: string }>(`
    select a.canonical_name as name from public.containment_closure c
    join public.entities a on a.id = c.ancestor_id join public.entities d on d.id = c.descendant_id
    where d.natural_key = 'b1' and c.depth > 0 group by 1 order by 1`);
  assert.deepEqual(rows.map((row) => row.name), ["Haarlem", "Netherlands"]);
  assert.equal(await count("public.entities where natural_key = 'Q9920'"), 1);
  assert.equal(await count("public.entity_aliases where alias = 'Haerlem'"), 1);
  assert.equal(await count("public.list_members where list_id = 1"), 1);
});

test("an entry that was wrong in the source is taken off the list and stays an entity", options, async () => {
  await load(bundleOf(park("Q1", "Real"), park("Q2", "Wrong")));
  const report = await load({ ...bundleOf(park("Q1", "Real")), source: "wikidata", takenOff: ["Q2"] });
  assert.equal(report.membersTotal, 1);
  assert.equal(await count("public.entities where natural_key = 'Q2'"), 1);
});

test("a long way to the database isn't taken for work: the steps grow all the same", options, async () => {
  const many = bundleOf(...Array.from({ length: 1500 }, (_, i) => park(`Q${1000 + i}`, `Park ${i}`)));
  await load(many);
  const query = db.query;
  const log = console.log;
  let said = "";
  // Every question takes 40 ms more, about forty questions a step.
  db.query = (async (...args: Parameters<typeof query>) => {
    await new Promise((done) => setTimeout(done, 40));
    return query.apply(db, args);
  }) as unknown as typeof query;
  console.log = (...words: unknown[]) => void (said += `${words.join(" ")}\n`);
  try {
    await load(many);
  } finally {
    db.query = query;
    console.log = log;
  }
  const steps = Number(/(\d+) steps/.exec(said)?.[1]);
  assert.ok(steps <= 6, `${steps} steps`);
});
