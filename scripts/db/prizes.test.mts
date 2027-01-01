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
const DB_NAME = "prizes_test";
const ALEX = "00000000-0000-0000-0000-000000000001";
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
    await db.query((await readFile(path.join(migrations, file), "utf8")).replace(/^create extension .*\bhttp\b.*$/m, ""));
  }
  // Live has films since the first lists.
  await db.query("insert into entity_types (key, name, primitive, repeatable) values ('film', 'Film', 'work', true) on conflict do nothing");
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

type Prize = { name: string; year: number } | string;
const film = (name: string, attributes: Record<string, unknown>, awards: Prize[]): WaitingThing => ({
  source: "wikidata", key: `Q-${name}`, qid: null, name, place: "", lat: null, lng: null, countries: [], city: null, aliases: [], attributes: { ...attributes, awards }, score: 1,
});
const file = (key: string, name: string, things: WaitingThing[]): WaitingFile => ({
  key, name, source: "Wikidata", credit: { attribution: "Wikidata", licence: "CC0", sourceUrl: "https://www.wikidata.org" }, builtAt: "2026-12-30",
  category: { key: "film", primitive: "work", name: "Film", plural: "films", heading: "Films", icon: "FilmSlate", hue: "screen", logged: "Seen", wishlisted: "Want to see", counted: "seen", repeatable: true, themes: [], details: [] },
  under: "film", order: "newest", questions: [], groups: [], cities: [], things,
  check: { part_of: null, bigger: "Films", famous: true, picked_by: "A jury", picked_url: "https://example.com/", changes: "Every year", missing: false },
});
async function live(draft: string) {
  await answer(ALEX, "admin_draft_start($1, true)", draft);
  for (let i = 0; i < 20; i++) if ((await answer(ALEX, "admin_draft_step($1)", draft) as { ready: boolean }).ready) return;
  assert.fail("never ready");
}
const facts = async (name: string) => (await db.query("select attributes as a from entities where natural_key = $1", [`Q-${name}`])).rows[0].a;
const offered = async (draft: string, name: string) => (await db.query("select fields from list_draft_things where draft_id = $1 and name = $2 and change = 'changed'", [draft, name])).rows[0]?.fields;

test("a second prize list adds its prize and leaves what is there", options, async () => {
  await db.query("insert into auth.users (id, email) values ($1, 'a@example.com')", [ALEX]);
  await db.query("update profiles set role = 'admin' where id = $1", [ALEX]);
  const oscar = { name: "Best Picture", year: 2025 }, palme = { name: "Palme d'Or", year: 2024 };
  const oscars = file("oscars", "Oscar winners", [film("Anora", { year: 2025 }, [oscar])]);
  const cannes = file("cannes", "Cannes winners", [film("Anora", { year: 2024, director: "Sean Baker" }, [palme])]);
  await live((await handIn(db, oscars))!.draft);
  await live((await handIn(db, cannes))!.draft);
  assert.deepEqual((await facts("Anora")).awards, [oscar, palme]);
  const again = (await handIn(db, cannes))!.draft;
  // The year it has stays.
  assert.deepEqual(Object.keys(await offered(again, "Anora")), ["a.director"]);
  await live(again);
  assert.deepEqual(await facts("Anora"), { year: 2025, director: "Sean Baker", awards: [oscar, palme] });
  assert.equal(await handIn(db, oscars), null);
  assert.equal(await handIn(db, cannes), null);
  // The list says another year of its own prize: that one is put right, the other prize stays.
  const right = (await handIn(db, file("cannes", "Cannes winners", [film("Anora", { year: 2024, director: "Sean Baker" }, [{ ...palme, year: 2023 }])])))!.draft;
  assert.deepEqual((await offered(right, "Anora"))["a.awards"].now, [oscar, { ...palme, year: 2023 }]);
});

test("prizes written as words add up too", options, async () => {
  await live((await handIn(db, file("olivier", "Olivier winners", [film("Art", {}, ["Olivier Best New Play 1997"])])))!.draft);
  await live((await handIn(db, file("tony", "Tony winners", [film("Art", {}, ["Tony Best Play 1998"])])))!.draft);
  assert.deepEqual((await facts("Art")).awards, ["Olivier Best New Play 1997", "Tony Best Play 1998"]);
  assert.equal(await handIn(db, file("tony", "Tony winners", [film("Art", {}, ["Tony Best Play 1998"])])), null);
});

test("going live adds the prize to what we had, and undo takes off only that", options, async () => {
  const hugo = { name: "Hugo", year: 2001 }, nebula = { name: "Nebula", year: 2002 };
  await live((await handIn(db, file("hugo", "Hugo winners", [film("Dune", { year: 2000 }, [hugo])])))!.draft);
  const second = (await handIn(db, file("nebula", "Nebula winners", [film("Dune", { year: 2000 }, [nebula])])))!.draft;
  await live(second);
  assert.deepEqual((await facts("Dune")).awards, [hugo, nebula]);
  await answer(ALEX, "admin_draft_start($1, false)", second);
  for (let i = 0; i < 20; i++) if ((await answer(ALEX, "admin_draft_step($1)", second) as { ready: boolean }).ready) break;
  assert.deepEqual((await facts("Dune")).awards, [hugo]);
});

test("fixes touch only what they name, are kept from later imports, and can be undone", options, async () => {
  const list = file("noir", "Noir winners", [film("The Third Man Long", { year: 1949 }, []), film("Laura", { year: 1944 }, [])]);
  await live((await handIn(db, list))!.draft);
  const slug = (await db.query("select slug from lists where name = 'Noir winners'")).rows[0].slug as string;
  const fixes: WaitingFile = { ...file("noir_fixes", "Noir winners", [{ ...film("The Third Man Long", {}, []), name: "The Third Man", attributes: { closed: "2025" } }, film("Gilda", { year: 1946 }, [])]), list: slug, fixes: true, check: undefined };
  const thing = async () => (await db.query("select canonical_name as name, attributes ->> 'closed' as closed, overrides, public.entity_alias_names(id) as other from entities where natural_key = 'Q-The Third Man Long'")).rows[0];
  const before = await thing(), draft = (await handIn(db, fixes))!.draft;
  assert.deepEqual((await db.query("select name, change from list_draft_things where draft_id = $1 order by name", [draft])).rows, [{ name: "Gilda", change: "new" }, { name: "The Third Man", change: "changed" }]);
  await live(draft);
  assert.deepEqual(await thing(), { name: "The Third Man", closed: "2025", overrides: { name: "The Third Man Long", "a.closed": null }, other: ["The Third Man Long"] });
  // The source still says the old name: nothing to answer. The new thing isn't in that file, so it is looked at.
  const again = (await handIn(db, list))!;
  assert.deepEqual((await db.query("select name, change from list_draft_things where draft_id = $1", [again.draft])).rows, [{ name: "Gilda", change: "gone" }]);
  await answer(ALEX, "admin_draft_start($1, false)", draft);
  for (let i = 0; i < 20; i++) if ((await answer(ALEX, "admin_draft_step($1)", draft) as { ready: boolean }).ready) break;
  const undone = await thing();
  assert.deepEqual([undone.name, undone.closed, undone.overrides], [before.name, before.closed, before.overrides]);
});
