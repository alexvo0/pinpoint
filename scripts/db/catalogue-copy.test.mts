import assert from "node:assert/strict";
import { mkdtemp, readdir, readFile, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { gunzipSync } from "node:zlib";
import { Client } from "pg";
import { fill, take } from "./catalogue-copy.mts";

// Needs a server with PostGIS where throwaway databases may be created. Never point it at Supabase.
const serverUrl = process.env.TEST_DATABASE_URL;
const root = path.join(import.meta.dirname, "../..");
const NAMES = ["catalogue_copy_from", "catalogue_copy_to"];

async function database(name: string): Promise<Client> {
  const server = new Client({ connectionString: serverUrl });
  await server.connect();
  await server.query(`drop database if exists ${name}`);
  await server.query(`create database ${name}`);
  await server.end();
  const url = new URL(serverUrl!);
  url.pathname = `/${name}`;
  const db = new Client({ connectionString: url.toString() });
  await db.connect();
  await db.query(await readFile(path.join(root, "scripts/import/test/setup.sql"), "utf8"));
  const migrations = path.join(root, "supabase/migrations");
  for (const file of (await readdir(migrations)).sort()) {
    await db.query((await readFile(path.join(migrations, file), "utf8")).replace(/^create extension .*\bhttp\b.*$/m, ""));
  }
  return db;
}

test("a copy holds our catalogue, and nothing of people", { skip: serverUrl ? false : "TEST_DATABASE_URL is not set" }, async () => {
  const [from, to] = [await database(NAMES[0]), await database(NAMES[1])];
  const folder = await mkdtemp(path.join(os.tmpdir(), "copy-"));
  try {
    await from.query(`
      insert into auth.users (id, email) values ('00000000-0000-0000-0000-000000000001', 'someone@example.com');
      insert into public.entity_types (key, name, primitive) values ('country', 'Country', 'place'), ('museum', 'Museum', 'place') on conflict do nothing;
      insert into public.lists (name, slug, kind, is_official, visibility, owner_id) values
        ('Ours', 'ours', 'manual', true, 'public', null), ('Not yet', 'not-yet', 'manual', false, 'private', null),
        ('Theirs', 'theirs', 'manual', false, 'public', '00000000-0000-0000-0000-000000000001');
      insert into public.entities (entity_type_id, canonical_name, slug, source, natural_key, status, created_by, lat, lng)
        select t.id, v.name, lower(v.name), v.source, v.name, v.status::public.entity_status, v.by::uuid, 52, 5 from public.entity_types t,
          (values ('Land', 'iso3166', 'active', null, 'country'), ('Museum1', 'curated', 'active', null, 'museum'), ('Draft1', 'curated', 'draft', null, 'museum'),
            ('Theirs1', 'user', 'unchecked', '00000000-0000-0000-0000-000000000001', 'museum')) v(name, source, status, by, type) where t.key = v.type;
      insert into public.entity_aliases (entity_id, alias, locale, source) select id, canonical_name || ' too', 'en', 'x' from public.entities;
      insert into public.containment_edges (child_id, parent_id, kind) select c.id, p.id, 'geographic' from public.entities c, public.entities p where p.canonical_name = 'Land' and c.id <> p.id;
      insert into public.list_members (list_id, entity_id) select l.id, e.id from public.lists l, public.entities e where e.canonical_name = 'Museum1' or (l.slug = 'theirs' and e.canonical_name = 'Theirs1');
      insert into public.logs (user_id, entity_id, status, note) select '00000000-0000-0000-0000-000000000001', id, 'logged', 'my secret' from public.entities;
      select public.rebuild_containment_closure(); select public.refresh_list_member_places();`);
    await take(from, folder);
    let text = "";
    for (const file of await readdir(folder)) text += gunzipSync(await readFile(path.join(folder, file))).toString();
    for (const theirs of ["someone@", "my secret", "Theirs", "Draft1", "Not yet"]) assert.ok(!text.includes(theirs), `${theirs} is in the copy`);

    await fill(to, folder);
    const state = async (db: Client, ours: string) => (await db.query(`select
      (select array_agg(e.canonical_name order by 1) from public.entities e where ${ours}) things,
      (select array_agg(e.canonical_name || ' in ' || p.canonical_name order by 1) from public.list_member_places m join public.entities e on e.id = m.entity_id
        join public.entities p on p.id = m.place_id join public.lists l on l.id = m.list_id where l.slug = 'ours') places`)).rows[0];
    const kept = await state(to, "true");
    assert.deepEqual(kept.places, ["Museum1 in Land"]);
    assert.deepEqual(kept, await state(from, "status = 'active'"));
    // What is added next gets a number that is free.
    await to.query("insert into public.entities (entity_type_id, canonical_name, slug, source) select id, 'New', 'new', 'curated' from public.entity_types where key = 'museum'");
  } finally {
    await from.end();
    await to.end();
    await rm(folder, { recursive: true });
    const server = new Client({ connectionString: serverUrl });
    await server.connect();
    for (const name of NAMES) await server.query(`drop database if exists ${name}`);
    await server.end();
  }
});
