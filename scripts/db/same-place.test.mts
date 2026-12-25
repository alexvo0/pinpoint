import assert from "node:assert/strict";
import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import { after, before, test } from "node:test";
import { Client } from "pg";

// What every row of a list has in common (one city, one country), and what the rows say instead.
// Needs a server with PostGIS where a throwaway database may be created. Never point it at Supabase.
const serverUrl = process.env.TEST_DATABASE_URL;
const options = { skip: serverUrl ? false : "TEST_DATABASE_URL is not set" };
const DB_NAME = "same_place_test";
const root = path.join(import.meta.dirname, "../..");
let db: Client;
type Same = { city: string | null; country: string | null; things: Record<string, [string | null, string | null]> };

async function withServer(sql: string): Promise<void> {
  const server = new Client({ connectionString: serverUrl });
  await server.connect();
  await server.query(sql);
  await server.end();
}
/** Things by name instead of by number. */
async function same(list: string, part: string | null = null): Promise<Same> {
  await db.query("set role anon");
  const { rows } = await db.query<{ v: Same }>(`select public.list_same_place((select id from public.lists where slug = $1),
    (select id from public.entities where canonical_name = $2)) v`, [list, part]);
  await db.query("reset role");
  const v = rows[0].v, names = await db.query<{ id: string; n: string }>("select id::text, canonical_name n from public.entities where id::text = any ($1)", [Object.keys(v.things)]);
  return { ...v, things: Object.fromEntries(names.rows.map((r) => [r.n, v.things[r.id]])) };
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
  // Eleven things in Hier and one in Elders (both in Land) on 'trip'; two museums on a list that a computer made, one of them also on 'trip'.
  await db.query(`
    insert into public.entity_types (key, name, primitive) values ('wonder', 'Landmark', 'place'), ('museum', 'Museum', 'place'), ('city', 'City', 'place'), ('country', 'Country', 'place') on conflict (key) do nothing;
    insert into public.entities (entity_type_id, canonical_name, slug, source, natural_key)
      select t.id, v.n, lower(v.n), 'test', v.n from (values ('country', 'Land'), ('country', 'Ver'), ('city', 'Hier'), ('city', 'Elders'), ('city', 'Daar')) v(k, n) join public.entity_types t on t.key = v.k;
    insert into public.entities (entity_type_id, canonical_name, slug, source, natural_key, attributes)
      select t.id, 'Thing ' || n, 'thing-' || n, 'test', 't' || n, case n when 1 then '{"landmark_type":"Road","area":"Harbour"}' when 2 then '{"area":" "}' else '{}' end::jsonb
      from public.entity_types t, generate_series(1, 11) n where t.key = 'wonder';
    insert into public.entities (entity_type_id, canonical_name, slug, source, natural_key, attributes)
      select t.id, v.n, lower(v.n), 'test', v.n, '{"museum_type":"Art"}' from public.entity_types t, (values ('Known'), ('Guessed'), ('Far')) v(n) where t.key = 'museum';
    insert into public.containment_edges (parent_id, child_id, kind)
      select p.id, c.id, 'geographic' from public.entities p join public.entities c on c.source = 'test' and case p.canonical_name
        when 'Land' then c.canonical_name in ('Hier', 'Elders') when 'Ver' then c.canonical_name = 'Daar' when 'Daar' then c.canonical_name = 'Far'
        when 'Elders' then c.canonical_name = 'Thing 11' when 'Hier' then c.canonical_name like 'Thing %' and c.canonical_name <> 'Thing 11' or c.canonical_name in ('Known', 'Guessed') end
      where p.source = 'test';
    insert into public.catalogues (key, name, entity_type_id, size_class) select 'test-' || key, key, id, 'finite' from public.entity_types where key in ('wonder', 'museum');
    insert into public.lists (catalogue_id, name, slug, kind, is_official, visibility, review_state)
      select c.id, v.s, v.s, 'manual', true, 'public', v.r from (values ('trip', 'test-wonder', 'none'), ('guesses', 'test-museum', 'unchecked')) v(s, c, r) join public.catalogues c on c.key = v.c;
    insert into public.list_members (list_id, entity_id) select l.id, e.id from public.lists l, public.entities e
      where e.source = 'test' and (l.slug = 'trip' and (e.canonical_name like 'Thing %' or e.canonical_name = 'Known') or l.slug = 'guesses' and e.canonical_name in ('Known', 'Guessed', 'Far'));
    select public.rebuild_containment_closure();
    select public.refresh_list_member_places();
    grant usage on schema public, extensions to anon;
    grant select on all tables in schema public to anon;`);
});
after(async () => { if (serverUrl) { await db.end(); await withServer(`drop database if exists ${DB_NAME}`); } });

test("nearly everything in one city: the things say what they are, and all are in one country", options, async () => {
  assert.deepEqual(await same("trip"), { city: "Hier", country: "Land", things: { "Thing 1": ["Road", "Harbour"], Known: ["Art", null] } });
});
test("a list all over the world has nothing in common", options, async () => {
  assert.deepEqual(await same("guesses"), { city: null, country: null, things: {} });
});
test("one city of a longer list: the kind of museum only when somebody checked it", options, async () => {
  assert.deepEqual(await same("guesses", "Hier"), { city: "Hier", country: "Land", things: { Known: ["Art", null] } });
});
test("one country of a list: no city", options, async () => {
  assert.deepEqual(await same("guesses", "Land"), { city: null, country: "Land", things: {} });
});
