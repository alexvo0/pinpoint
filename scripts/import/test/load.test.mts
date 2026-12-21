import assert from "node:assert/strict";
import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import { after, before, beforeEach, test } from "node:test";
import { Client } from "pg";
import { loadBundle } from "../load.mts";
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
    await db.query(await readFile(path.join(migrations, file), "utf8"));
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
    truncate public.topics, public.entity_types, public.catalogues, public.entities, public.lists, auth.users restart identity cascade;
    insert into public.topics (name, emoji, color) values ('Nature', 'x', 'x');
    insert into public.entity_types (key, name, primitive) values
      ('country', 'Country', 'place'), ('whs', 'World Heritage site', 'place'), ('national_park', 'National park', 'place');
    insert into public.catalogues (key, name, entity_type_id, theme_id, size_class)
      select k, k, 1, 1, 'finite' from unnest(array['national_parks', 'unesco']) k;
    insert into public.lists (catalogue_id, name, slug, kind, is_official)
      select id, name, key, 'manual', true from public.catalogues;
    insert into public.entities (entity_type_id, canonical_name, slug, source, natural_key, attributes) values
      (1, 'Netherlands', 'netherlands', 'iso3166', 'NL', '{"wikidata":"Q55"}'),
      (2, 'Heritage Park', 'heritage-park', 'unesco', '28', '{"wikidata":"Q100"}');
    insert into public.list_members (list_id, entity_id) values (2, 2);
    insert into auth.users (id, email) values ('${ALEX}', 'alex@example.com');`);
});

const park = (qid: string, name: string, extra: Partial<EntityInput> = {}): EntityInput => ({
  qid, name, lat: 52, lng: 5, aliases: [], attributes: {}, countries: ["NL"], ...extra,
});
const bundleOf = (...entities: EntityInput[]): Bundle => ({
  catalogueKey: "national_parks", entityTypeKey: "national_park", builtAt: "", entities, review: [], expected: { min: 1, max: 9 },
});
const load = (bundle: Bundle, apply = true, removeStale = false) => loadBundle(db, bundle, { apply, removeStale });
const count = async (sql: string) => (await db.query<{ n: number }>(`select count(*)::int as n from ${sql}`)).rows[0].n;

test("a dry run leaves nothing behind", options, async () => {
  const report = await load(bundleOf(park("Q1", "Veluwe")), false);
  assert.equal(report.inserted, 1);
  assert.equal(await count("public.entities where source = 'wikidata'"), 0);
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

test("something that is its own country gets no edge to itself", options, async () => {
  await load(bundleOf(park("Q55", "City state")));
  assert.equal(await count("public.containment_edges"), 0);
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

test("one log on a park ticks the park list and its country", options, async () => {
  await load(bundleOf(park("Q1", "Veluwe")));
  await db.query("insert into public.logs (user_id, entity_id, status) select $1, id, 'logged' from public.entities where natural_key = 'Q1'", [ALEX]);
  const report = await load(bundleOf(park("Q1", "Veluwe"), park("Q2", "Biesbosch", { lat: 51.7, lng: 4.8 })));
  assert.equal(report.usersRecomputed, 1);
  const { rows } = await db.query("select logged_count, total_count from public.user_list_progress where list_id = 1");
  assert.deepEqual(rows, [{ logged_count: 1, total_count: 2 }]);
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

test("a log on a race also reaches its circuit, country and season, once each", options, async () => {
  const own = (importKey: string, extra: Partial<EntityInput> = {}) => park("Q1", importKey, { qid: null, importKey, ...extra });
  const parents: EntityInput["parents"] = [{ key: "circuit/a", kind: "geographic" }, { key: "season/2021", kind: "temporal" }];
  const races: Bundle = {
    ...bundleOf(own("race/1", { parents }), own("race/2", { parents })),
    source: "f1db",
    containers: { entityTypeKey: "whs", items: [{ key: "season/2021", qid: "Q9", name: "2021 season", attributes: {} }] },
  };
  await assert.rejects(load(races), /Load these first.*circuit\/a/);

  await load({ ...bundleOf(own("circuit/a")), source: "f1db", catalogueKey: "unesco" });
  const report = await load(races);
  assert.deepEqual([report.inserted, report.membersTotal, report.possibleDuplicates], [2, 2, []]);
  const again = await load(races);
  assert.deepEqual([again.inserted, again.updated, again.membersAdded], [0, 0, 0]);
  assert.equal(await count("public.list_members lm join public.entities e on e.id = lm.entity_id where e.natural_key = 'season/2021'"), 0);

  // The country follows from the circuit, so a race has no country edge of its own.
  assert.equal(await count("public.containment_edges x join public.entities e on e.id = x.child_id where e.natural_key like 'race/%'"), 4);
  const { rows } = await db.query(`
    select a.natural_key as key from public.containment_closure cc
    join public.entities a on a.id = cc.ancestor_id join public.entities d on d.id = cc.descendant_id
    where d.natural_key = 'race/1' and cc.depth > 0 order by a.natural_key collate "C"`);
  assert.deepEqual(rows.map((r) => r.key), ["NL", "circuit/a", "season/2021"]);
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
