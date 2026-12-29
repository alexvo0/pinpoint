import assert from "node:assert/strict";
import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import { after, before, test } from "node:test";
import { Client } from "pg";

// Needs a server with PostGIS where a throwaway database may be created. Never point it at Supabase.
const serverUrl = process.env.TEST_DATABASE_URL;
const options = { skip: serverUrl ? false : "TEST_DATABASE_URL is not set" };
const DB_NAME = "for_later_test";
const SANNE = "00000000-0000-0000-0000-000000000002", KAI = "00000000-0000-0000-0000-000000000003";
const root = path.join(import.meta.dirname, "../..");
let db: Client;
const id: Record<string, string> = {};

async function withServer(sql: string) {
  const server = new Client({ connectionString: serverUrl });
  await server.connect();
  await server.query(sql);
  await server.end();
}
const one = async (sql: string, values: unknown[] = []) => Object.values((await db.query(sql, values)).rows[0] ?? {})[0] as string;
type Row = { name: string; category: string; note: string | null; city: { name: string } | null; countries: { code: string }[]; about: Record<string, unknown> | null };
const later = async (who: string) => {
  await db.query("select set_config('request.jwt.claim.sub', $1, false)", [who]);
  await db.query("set role authenticated");
  const rows = await one("select my_later()") as unknown as Row[];
  await db.query("reset role");
  return rows;
};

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
  for (const [key, kind, name, attributes] of [["NL", "country", "Netherlands", {}], ["ams", "city", "Amsterdam", {}], ["museum", "museum", "Rijksmuseum", { museum_type: "Art", website: "https://example.com" }],
    ["airport", "airport", "Schiphol", { iata: "AMS" }], ["lego", "lego_set", "Titanic", { year: 2021, pieces: 9092 }], ["old", "museum", "Rijksmuseum, twice", {}], ["done", "museum", "Eye", {}]] as const) {
    await db.query("insert into entity_types (key, name, primitive) values ($1, $1, 'place') on conflict (key) do nothing", [kind]);
    id[key] = await one(`insert into entities (entity_type_id, canonical_name, slug, source, natural_key, lat, lng, attributes)
      select id, $2, lower($3), 'test', $3, case when $1 <> 'lego_set' then 52 end, case when $1 <> 'lego_set' then 4 end, $4 from entity_types where key = $1 returning id`, [kind, name, key, attributes]);
  }
  for (const [parent, child] of [["NL", "ams"], ["ams", "museum"], ["ams", "done"], ["ams", "airport"]]) {
    await db.query("insert into containment_edges (parent_id, child_id, kind) values ($1, $2, 'geographic')", [id[parent], id[child]]);
  }
  await db.query("select rebuild_containment_closure()");
  await db.query("insert into auth.users (id, email) values ($1, 'sanne@example.com'), ($2, 'kai@example.com')", [SANNE, KAI]);
  await db.query("insert into entity_merges (merged_id, surviving_id) values ($1, $2)", [id.old, id.museum]);
  for (const [i, key] of ["old", "museum", "lego", "airport", "done", "NL"].entries()) {
    await db.query("insert into logs (user_id, entity_id, status, note, created_at) values ($1, $2, 'wishlisted', $3, now() + $4 * interval '1 minute')", [SANNE, id[key], key === "museum" ? "The attic" : null, i]);
  }
  await db.query("insert into logs (user_id, entity_id, status) values ($1, $2, 'logged')", [SANNE, id.done]);
  await db.query("insert into logs (user_id, entity_id, status, visibility) values ($1, $2, 'wishlisted', 'public')", [KAI, id.museum]);
});
after(async () => {
  if (!serverUrl) return;
  await db.end();
  await withServer(`drop database ${DB_NAME}`);
});

test("what you saved comes once, newest first, without what you did since", options, async () => {
  assert.deepEqual((await later(SANNE)).map((r) => r.name), ["Netherlands", "Schiphol", "Titanic", "Rijksmuseum"]);
});

test("each says where it is, and an airport too", options, async () => {
  const by = new Map((await later(SANNE)).map((r) => [r.name, r]));
  assert.equal(by.get("Rijksmuseum")?.city?.name, "Amsterdam");
  assert.deepEqual(by.get("Rijksmuseum")?.countries.map((c) => c.code), ["NL"]);
  assert.equal(by.get("Rijksmuseum")?.note, "The attic");
  assert.deepEqual(by.get("Rijksmuseum")?.about, { museum_type: "Art" });
  assert.equal(by.get("Schiphol")?.city?.name, "Amsterdam");
  assert.equal(by.get("Titanic")?.city, null);
  assert.deepEqual(by.get("Titanic")?.countries, []);
});

test("nobody gets what somebody else saved, and signed out there is nothing to ask", options, async () => {
  assert.deepEqual((await later(KAI)).map((r) => r.name), ["Rijksmuseum"]);
  await db.query("set role anon");
  await assert.rejects(db.query("select my_later()"), /permission denied/);
  await db.query("reset role");
});
