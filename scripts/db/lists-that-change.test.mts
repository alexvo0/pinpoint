import assert from "node:assert/strict";
import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import { after, before, test } from "node:test";
import { Client } from "pg";
import { handIn } from "../import/hand-in.mts";
import type { ContentCheck, WaitingFile, WaitingThing } from "../import/waiting/types.mts";

// Needs a server with PostGIS where a throwaway database may be created. Never point it at Supabase.
const serverUrl = process.env.TEST_DATABASE_URL;
const options = { skip: serverUrl ? false : "TEST_DATABASE_URL is not set" };
const DB_NAME = "lists_that_change_test";
const ALEX = "00000000-0000-0000-0000-000000000001", SANNE = "00000000-0000-0000-0000-000000000002";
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
  await db.query("insert into entity_types (key, name, primitive, repeatable) values ('restaurant', 'Restaurant', 'place', true) on conflict (key) do update set repeatable = true");
  for (const id of [ALEX, SANNE]) await db.query("insert into auth.users (id, email, raw_user_meta_data) values ($1, $2, '{}')", [id, `${id.slice(-1)}@example.com`]);
  await db.query("update profiles set role = 'admin' where id = $1", [ALEX]);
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

const place = (name: string, rank?: number): WaitingThing => ({
  source: "wikidata", key: `Q-${name}`, qid: null, name, place: "", lat: null, lng: null, countries: [], city: null, aliases: [], attributes: {}, score: 1, ...(rank && { rank }),
});
const file = (key: string, names: string[], more: Partial<WaitingFile> = {}, check: Partial<ContentCheck> = {}): WaitingFile => ({
  key, name: key, source: "Wikidata", credit: { attribution: "Wikidata", licence: "CC0", sourceUrl: "https://www.wikidata.org" }, builtAt: "2027-01-02",
  category: { key: "restaurant" }, questions: [], groups: [], cities: [], things: names.map((n) => place(n)),
  check: { part_of: null, bigger: "none", famous: true, picked_by: "A jury", picked_url: "https://example.com/", changes: "Every year", missing: false, ...check }, ...more,
});
async function steps(draft: string, on: boolean) {
  await answer(ALEX, "admin_draft_start($1, $2)", draft, on);
  for (let i = 0; i < 20; i++) if ((await answer(ALEX, "admin_draft_step($1)", draft) as { ready: boolean }).ready) return;
  assert.fail("never ready");
}
const live = async (f: WaitingFile) => { const d = (await handIn(db, f))!.draft; await steps(d, true); return d; };
const id = async (name: string) => String((await db.query("select id from entities where natural_key = $1", [`Q-${name}`])).rows[0].id);
const listId = async (key: string) => String((await db.query("select list_id from list_drafts where key = $1 and list_id is not null limit 1", [key])).rows[0].list_id);
const log = (who: string, thing: string, on: string | null = null) => answer(who, "my_save_log($1)", JSON.stringify({ entity: thing, status: "logged", visibility: "friends", another: true, on, ...(on && { precision: "day" }), fields: {} }));
const page = async (who: string | null, list: string) => await answer(who, "my_list_page($1, null, 'all', 'az', null, 50, 0)", list) as { done: number; total: number; rows: { id: string; name: string; rank: number | null }[] };
const names = async (who: string | null, list: string) => (await page(who, list)).rows.map((r) => r.name).sort();
const count = async (who: string, list: string) => { const p = await page(who, list); return [p.done, p.total]; };
const left = async (who: string, list: string) => (await answer(who, "my_list_left($1)", list) as { name: string; until: number; done: boolean }[]).map((r) => [r.name, r.until]);
const news = async (who: string) => ((await answer(who, "my_news()") as { news: Row[] }).news).filter((n) => n.kind === "renewed");
const wipe = () => db.query("truncate logs, list_had, list_waiting, notices, list_follows, list_drafts, list_past, lists, catalogues, entities restart identity cascade");

test("a yearly list: what left counts no more and stands apart for who went, and everything can be undone", options, async () => {
  await wipe();
  const best = (year: number, all: string[]) => file("best", [], { edition: year, things: all.map((n, i) => place(n, i + 1)) }, { renews: [9], leaves: "shows" });
  await live(best(2026, ["Noma", "Central", "Maido"]));
  const list = await listId("best");
  assert.deepEqual((await db.query("select left_rule, edition, renews from lists where id = $1", [list])).rows[0], { left_rule: "shows", edition: 2026, renews: [9] });
  assert.deepEqual(await answer(null, "list_new_ones($1)", list), [], "the first version says nothing is new");
  await log(SANNE, await id("Noma"), "2025-05-05"); await log(SANNE, await id("Maido"));
  await answer(SANNE, "my_follow($1)", list).catch(() => db.query("insert into list_follows (user_id, list_id, position) values ($1, $2, 1)", [SANNE, list]));
  assert.deepEqual(await count(SANNE, list), [2, 3]);

  const next = (await handIn(db, best(2027, ["Maido", "Central", "Asador"])))!.draft;
  assert.deepEqual((await db.query("select name, change, answer from list_draft_things where draft_id = $1 order by name", [next])).rows, [{ name: "Asador", change: "new", answer: "on" }, { name: "Noma", change: "gone", answer: "off" }]);
  await steps(next, true);
  assert.deepEqual(await count(SANNE, list), [1, 3]);
  assert.deepEqual(await names(null, list), ["Asador", "Central", "Maido"]);
  assert.deepEqual((await page(null, list)).rows.map((r) => [r.name, r.rank]).sort(), [["Asador", 3], ["Central", 2], ["Maido", 1]]);
  assert.deepEqual(await left(SANNE, list), [["Noma", 2026]]);
  assert.deepEqual(await left(ALEX, list), []);
  assert.deepEqual(await answer(null, "list_new_ones($1)", list), [await id("Asador")]);
  assert.deepEqual((await news(SANNE)).map((n) => [n.n, n.been]), [[2027, 1]]);
  assert.deepEqual(await news(ALEX), []);
  assert.equal(await handIn(db, best(2027, ["Maido", "Central", "Asador"])), null);

  // It comes back the year after: an ordinary row again, and the tick counts at once.
  const back = await live(best(2028, ["Maido", "Central", "Noma"]));
  assert.deepEqual(await count(SANNE, list), [2, 3]);
  assert.deepEqual(await left(SANNE, list), []);
  assert.deepEqual(await answer(null, "list_new_ones($1)", list), [await id("Noma")]);
  await steps(back, false);
  await db.query("delete from list_drafts where id = $1", [back]);
  assert.deepEqual(await left(SANNE, list), [["Noma", 2026]]);
  assert.deepEqual(await count(SANNE, list), [1, 3]);
  await steps(next, false);
  assert.deepEqual(await count(SANNE, list), [2, 3]);
  assert.deepEqual((await page(null, list)).rows.map((r) => [r.name, r.rank]).sort(), [["Central", 2], ["Maido", 3], ["Noma", 1]]);
  assert.deepEqual(await left(SANNE, list), []);
  assert.deepEqual(await news(SANNE), []);
  assert.deepEqual((await db.query("select (select edition from lists where id = $1) as edition, (select count(*)::int from list_past) as past", [list])).rows[0], { edition: 2026, past: 0 });
});

test("a list that only grows asks as before", options, async () => {
  await wipe();
  await live(file("grows", ["A", "B"]));
  const d = (await handIn(db, file("grows", ["A", "C"])))!.draft;
  assert.deepEqual((await db.query("select name, answer from list_draft_things where draft_id = $1 and change = 'gone'", [d])).rows, [{ name: "B", answer: "on" }]);
  await steps(d, true);
  assert.deepEqual(await names(null, await listId("grows")), ["A", "B", "C"]);
});

test("a star that was lost stays and counts for who went there while it had one", options, async () => {
  await wipe();
  const stars = (all: string[], year?: number) => file("stars", all, { edition: year }, { renews: [2], leaves: "counts", left_as: "Had a star" });
  await live(stars(["Gavroche", "Core", "Ledbury"], 2026));
  const list = await listId("stars"), gavroche = await id("Gavroche");
  await log(SANNE, gavroche);
  await live(stars(["Core", "Ledbury"], 2027));
  assert.deepEqual(await count(SANNE, list), [1, 3]);
  assert.deepEqual(await names(ALEX, list), ["Core", "Ledbury"]);
  assert.deepEqual(await names(null, list), ["Core", "Ledbury"]);
  assert.deepEqual(await left(SANNE, list), [], "it is on the list itself");
  assert.equal(await handIn(db, stars(["Core", "Ledbury"], 2027)), null, "what somebody keeps isn't asked again");

  // Adding it: found with the year, also when nothing is logged.
  const found = async () => (await answer(ALEX, "my_list_past($1, 'gavro')", list) as { name: string; until: number }[]).map((r) => [r.name, r.until]);
  assert.deepEqual(await found(), [["Gavroche", 2026]]);
  assert.deepEqual(await answer(SANNE, "thing_past($1)", gavroche), [{ had: "Had a star", list, until: 2026, yours: true }]);
  assert.deepEqual(await answer(null, "thing_past($1)", gavroche), [{ had: "Had a star", list, until: 2026, yours: false }]);
  assert.deepEqual(await answer(null, "thing_past($1)", await id("Core")), []);
  // After it lost its star: only Restaurants. Before: on by itself.
  await log(ALEX, gavroche, "2027-06-01");
  assert.deepEqual(await names(ALEX, list), ["Core", "Ledbury"]);
  await log(ALEX, gavroche, "2019-06-01");
  assert.deepEqual(await names(ALEX, list), ["Core", "Gavroche", "Ledbury"]);
  assert.deepEqual(await found(), []);
  // Off with the log, and back with it (Undo).
  await as(ALEX, "delete from logs");
  assert.deepEqual(await names(ALEX, list), ["Core", "Ledbury"]);
  assert.deepEqual(await names(SANNE, list), ["Core", "Gavroche", "Ledbury"]);
  await log(ALEX, gavroche);
  assert.deepEqual(await names(ALEX, list), ["Core", "Gavroche", "Ledbury"]);
  await as(ALEX, "delete from logs");
  await db.query("truncate list_had");
  await log(ALEX, gavroche);
  assert.deepEqual(await names(ALEX, list), ["Core", "Ledbury"]);
  assert.equal(await answer(ALEX, "my_had($1, $2)", list, gavroche), true);
  assert.equal(await answer(ALEX, "my_had($1, $2)", list, await id("Core")), false, "only what had one");
  assert.deepEqual(await count(ALEX, list), [1, 3]);
  await assert.rejects(answer(null, "my_had($1, $2)", list, gavroche), /permission denied/);
  await assert.rejects(answer(ALEX, "leave_list($1, $2)", list, [gavroche]), /permission denied/);

  // The star is back: an ordinary row for everybody, and nobody loses a count.
  const back = await live(stars(["Core", "Ledbury", "Gavroche"], 2028));
  assert.deepEqual(await names(null, list), ["Core", "Gavroche", "Ledbury"]);
  assert.deepEqual(await count(SANNE, list), [1, 3]);
  await steps(back, false);
  assert.deepEqual(await names(null, list), ["Core", "Ledbury"]);
  assert.deepEqual(await count(SANNE, list), [1, 3]);
  await db.query("delete from auth.users where id = $1", [SANNE]);
  await db.query("insert into auth.users (id, email, raw_user_meta_data) values ($1, 's@example.com', '{}')", [SANNE]);
});

test("what an update brings to a part comes on the bigger list too, without what one person keeps", options, async () => {
  await wipe();
  await live(file("restaurants", ["A", "B"], { yoursFirst: true, takesMissing: true }));
  const big = await listId("restaurants"), slug = (await db.query("select slug from lists where id = $1", [big])).rows[0].slug as string;
  await live(file("part", ["A", "B"], { edition: 2026 }, { part_of: slug, bigger: null, leaves: "counts" }));
  await live(file("part", ["A", "New one"], { edition: 2027 }, { part_of: slug, bigger: null, leaves: "counts" }));
  assert.deepEqual(await names(ALEX, big), ["A", "B", "New one"]);
  assert.deepEqual(await names(ALEX, await listId("part")), ["A", "New one"]);
});

test("the back-end keeps the settings, and undo gives them back", options, async () => {
  const list = await listId("part");
  await answer(ALEX, "admin_save_list($1, $2)", list, JSON.stringify({ left_rule: "shows", renews: [3, 2], left_as: "Had it" }));
  const now = async () => (await db.query("select left_rule, left_as, renews from lists where id = $1", [list])).rows[0];
  assert.deepEqual(await now(), { left_rule: "shows", left_as: "Had it", renews: [2, 3] });
  await assert.rejects(answer(ALEX, "admin_save_list($1, $2)", list, JSON.stringify({ left_rule: "never" })), /Unknown choice/);
  await answer(ALEX, "admin_undo($1)", (await db.query("select max(id) as id from catalogue_edits")).rows[0].id);
  assert.deepEqual(await now(), { left_rule: "counts", left_as: null, renews: null });
});
