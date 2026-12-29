import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import { after, before, beforeEach, test } from "node:test";
import { Client } from "pg";

// A list somebody made goes into one of ours or another of theirs: nothing they logged is lost, and Undo puts all of it back.
// Needs a server with PostGIS where a throwaway database may be created. Never point it at Supabase.
const serverUrl = process.env.TEST_DATABASE_URL;
const options = { skip: serverUrl ? false : "TEST_DATABASE_URL is not set" };
const DB_NAME = "merge_lists_test";
const SAM = "00000000-0000-0000-0000-000000000001", NOOR = "00000000-0000-0000-0000-000000000002", BOSS = "00000000-0000-0000-0000-000000000003";
const root = path.join(import.meta.dirname, "../..");
// Ids in the order they are inserted below.
const HAMILTON = 1, CABARET = 2, LION = 3, HAMLET = 4, MUSICALS = 1, PLAYS = 2, HERITAGE = 4;

let db: Client;
const withServer = async (sql: string) => { const server = new Client({ connectionString: serverUrl }); await server.connect(); await server.query(sql); await server.end(); };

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
    grant select on all tables in schema public to anon, authenticated;
    grant select, insert, update, delete on public.logs, public.way_ticks to authenticated;`);
});
after(async () => { if (!serverUrl) return; await db.end(); await withServer(`drop database ${DB_NAME}`); });

beforeEach(async () => {
  if (!serverUrl) return;
  await db.query(`
    reset role; select set_config('test.uid', '', false);
    truncate public.entity_types, public.catalogues, public.entities, public.lists, auth.users, public.catalogue_edits restart identity cascade;
    insert into public.entity_types (key, name, primitive, repeatable, ways, shown_under_id) values ('musical', 'Musical', 'work', true, null, null), ('play', 'Play', 'work', true, null, 1), ('car', 'Car', 'product', true, '{driven,spotted}', null),
      ('whs', 'World Heritage Site', 'place', false, null, null), ('film', 'Film', 'work', true, null, null), ('other', 'Other', 'work', true, null, null);
    insert into public.entities (entity_type_id, canonical_name, slug, source, natural_key) values
      (1, 'Hamilton', 'hamilton', 'curated', 'a'), (1, 'Cabaret', 'cabaret', 'curated', 'b'), (1, 'The Lion King', 'lion', 'curated', 'c'), (2, 'Hamlet', 'hamlet', 'wikidata', 'Q41567'),
      (4, 'Stonehenge', 'stone', 'unesco', '1'), (3, 'Golf', 'golf', 'curated', 'd');
    insert into public.catalogues (key, name, entity_type_id, size_class) values ('musicals', 'Musicals', 1, 'finite'), ('plays', 'Plays', 2, 'finite'), ('cars', 'Cars', 3, 'large'), ('whs', 'World Heritage', 4, 'large');
    insert into public.lists (name, slug, kind, is_official, catalogue_id, yours_first) values ('Musicals', 'musicals', 'manual', true, 1, true), ('Plays', 'plays', 'manual', true, 2, true), ('Cars', 'cars', 'manual', true, 3, true), ('World Heritage', 'whs', 'manual', true, 4, false);
    insert into public.list_members (list_id, entity_id) values (1, 1), (1, 2), (1, 3), (2, 4), (3, 6), (4, 5);
    select public.rebuild_containment_closure();
    insert into auth.users (id, email) values ('${SAM}', 's@x'), ('${NOOR}', 'n@x'), ('${BOSS}', 'b@x');
    update public.profiles set role = 'admin' where id = '${BOSS}';`);
});

const as = async (user: string) => { await db.query("reset role"); await db.query("select set_config('test.uid', $1, false)", [user]); await db.query(`set role ${user ? "authenticated" : "anon"}`); };
const one = async <T,>(sql: string, args: unknown[] = []): Promise<T> => (await db.query(sql, args)).rows[0]?.x as T;
const free = async <T,>(sql: string, args: unknown[] = []): Promise<T> => { await db.query("reset role"); return one<T>(sql, args); };
const seen = { status: "logged", on: "2026-11-08", precision: "day", rating: 8 };
const onList = async (user: string, list = MUSICALS) => { await as(user); return one<string[]>("select coalesce(jsonb_agg(e.canonical_name order by e.canonical_name), '[]') as x from list_members m join entities e on e.id = m.entity_id where m.list_id = $1", [list]); };

const logs = async (user: string) => free<unknown[]>("select coalesce(jsonb_agg(to_jsonb(l) - 'updated_at' order by l.id), '[]') as x from logs l where l.user_id = $1", [user]);
const short = async (user: string) => free<string[]>("select coalesce(jsonb_agg(e.canonical_name || ' ' || l.status || coalesce(' ' || l.occurred_on, '') || coalesce(' ' || l.rating, '') || coalesce(' ' || l.note, '') order by e.canonical_name, l.id), '[]') as x from logs l join entities e on e.id = l.entity_id where l.user_id = $1", [user]);
/** Everything about a list, as it stands. */
const whole = async (list: number) => {
  const w = await free<{ size: number; rows: Record<string, unknown[]> }>("select save_list(l) || jsonb_build_object('places', (select jsonb_agg(p.place_id order by p.place_id) from list_member_places p where p.list_id = l.id), 'size', (select members from list_sizes where list_id = l.id)) as x from lists l where id = $1", [list]);
  return { ...w, rows: Object.fromEntries(Object.entries(w.rows).map(([k, r]) => [k, r.map((x) => JSON.stringify(k === "user_list_settings" ? { ...(x as object), merge_asked: null, updated_at: null } : x)).filter((x) => k !== "user_list_settings" || /"pin_position":\d/.test(x)).sort()]).filter(([, r]) => r.length)) };
};
const things = () => free<unknown[]>("select jsonb_agg(jsonb_build_object('id', id, 'name', canonical_name, 'type', entity_type_id, 'status', status) order by id) as x from entities");
const make = async (user: string, name: string, items: unknown[], more: { open?: boolean; ranked?: boolean; category?: string } = {}) => {
  await as(user);
  const made = await one<{ id: string; slug: string }>("select my_new_list(p_name => $1, p_category => $2, p_items => $3, p_public => $4, p_details => '{}', p_ranked => $5, p_fields => $6) as x", [name, more.category ?? "musical", JSON.stringify(items), !!more.open, !!more.ranked, JSON.stringify({ numbers: !!more.ranked })]);
  return { id: Number(made.id), slug: made.slug };
};
const idOf = (name: string) => free<string>("select id::text as x from entities where canonical_name = $1 and status <> 'merged' order by id desc limit 1", [name]);
type Item = { mine: string; id?: string };
const merge = (key: string, list: number, into: { list: number; items: Item[] }[], keep = false) => one<{ slug: string; name: string; gone: boolean; photos: { path: string; log?: string; list?: string }[] }>("select my_merge_list($1, $2, $3, $4) as x", [key, list, JSON.stringify(into), keep]);
const undo = (key: string, all: boolean) => one<{ slug: string; files: { bucket: string; path: string }[] }>("select my_undo_merge($1, $2) as x", [key, all]);
const photo = (user: string, n: number) => `${user}/9/00000000-0000-4000-8000-00000000000${n}.webp`;
const wrong = (p: Promise<unknown>, why: RegExp) => assert.rejects(p, why);

/** Sam's list: two of ours, one typed that we have, one that is new, one still to see. */
async function nights() {
  const list = await make(SAM, "Theatre nights", [{ id: String(HAMILTON), logs: [seen] }, { id: String(CABARET), note: "Front row", logs: [{ status: "logged", on: "2025-01-02", precision: "day" }] }, { name: "Lion Kng", note: "With Mum", logs: [{ ...seen, on: "2024-05-05" }] }, { name: "Waitress", logs: [seen] }, { id: String(LION) }]);
  return { ...list, lion: await idOf("Lion Kng"), waitress: await idOf("Waitress") };
}

test("a list goes into ours: every log stays as it is, and what is new counts and waits", options, async () => {
  const l = await nights(), before = await logs(SAM) as { id: number }[], key = randomUUID();
  await as(SAM);
  const look = await one<{ things: { name: string; mine?: boolean; done?: boolean }[]; others: number; notes: number; numbered: boolean }>("select my_merge_look($1) as x", [l.id]);
  assert.deepEqual(look.things.map((t) => [t.name, !!t.mine, !!t.done]), [["Hamilton", false, true], ["Cabaret", false, true], ["Lion Kng", true, true], ["Waitress", true, true], ["The Lion King", false, false]]);
  assert.deepEqual([look.others, look.notes, look.numbered], [0, 2, false]);
  // What they typed is looked for among ours only, also what comes close.
  assert.deepEqual((await one<{ exact: null; like: { name: string }[] | null }[]>("select my_match_ours('{Lion Kng,Waitress}') as x")).map((m) => [m.exact, m.like?.[0].name ?? null]), [[null, "The Lion King"], [null, null]]);
  assert.deepEqual((await one<{ exact: { mine: boolean }[]; like: { name: string }[] | null }[]>("select my_match('{Lion Kng}') as x")).map((m) => [m.exact.map((x) => x.mine), m.like?.map((x) => x.name)]), [[[true], ["The Lion King"]]], "and beside it when a file has the same word");
  const r = await merge(key, l.id, [{ list: MUSICALS, items: [{ mine: "1" }, { mine: "2" }, { mine: l.lion, id: String(LION) }, { mine: l.waitress }, { mine: String(LION) }] }]);
  assert.deepEqual([r.slug, r.gone], ["musicals", true]);
  assert.deepEqual(await onList(SAM), ["Cabaret", "Hamilton", "The Lion King", "Waitress"]);
  assert.deepEqual(await onList(NOOR), ["Cabaret", "Hamilton", "The Lion King"]);
  assert.deepEqual(await short(SAM), ["Cabaret logged 2025-01-02 Front row", "Hamilton logged 2026-11-08 8", "The Lion King logged 2024-05-05 8 With Mum", "Waitress logged 2026-11-08 8"]);
  assert.deepEqual((await logs(SAM) as { id: number }[]).map((x) => x.id), before.map((x) => x.id));
  assert.equal(await free("select count(*)::int as x from lists where id = $1", [l.id]), 0);
  assert.equal(await free("select count(*)::int as x from list_waiting"), 1);
  assert.deepEqual(await free("select jsonb_agg(list_id) as x from list_follows where user_id = $1", [SAM]), [MUSICALS]);
  // The same tap twice, and old links.
  await as(SAM);
  assert.equal((await merge(key, l.id, [{ list: MUSICALS, items: [{ mine: "1" }] }])).slug, "musicals");
  assert.equal(await one("select list_went($1) as x", [l.slug]), "musicals");
  await as(NOOR);
  assert.equal(await one("select list_went($1) as x", [l.slug]), null, "a list only its maker saw says nothing to others");
});

test("Undo puts all of it back as it was", options, async () => {
  const l = await nights();
  await as(SAM);
  const other = await make(SAM, "Best ever", [{ id: l.lion }, { id: "1" }]);
  await free("insert into list_photos (list_id, entity_id, user_id, storage_path, width, height) values ($1, $2, $3, $4, 9, 9) returning 1 as x", [l.id, l.lion, SAM, photo(SAM, 1)]);
  await free("update lists set address = 'nights', address_own = true, cover_id = (select max(id) from list_photos) where id = $1 returning 1 as x", [l.id]);
  await free("insert into profile_layouts (user_id, lists, pins) values ($1, $2, $3) returning 1 as x", [SAM, [other.id, l.id], [String(l.id)]]);
  await free("insert into user_list_settings (user_id, list_id, pin_position) values ($1, $2, 1) on conflict (user_id, list_id) do update set pin_position = 1 returning 1 as x", [SAM, l.id]);
  const was = [await logs(SAM), await things(), await whole(l.id), await whole(other.id), await free("select to_jsonb(p) - 'updated_at' as x from profile_layouts p"), await free("select jsonb_agg(to_jsonb(f) order by list_id) as x from list_follows f")];
  const key = randomUUID();
  await as(SAM);
  const r = await merge(key, l.id, [{ list: MUSICALS, items: [{ mine: "1" }, { mine: "2" }, { mine: l.lion, id: String(LION) }, { mine: l.waitress }, { mine: String(LION) }] }]);
  assert.equal(await free("select pin_position as x from user_list_settings where list_id = 1 and user_id = $1", [SAM]), 1);
  assert.deepEqual(await free("select jsonb_build_array(lists, pins) as x from profile_layouts"), [[other.id, MUSICALS], [String(MUSICALS)]]);
  assert.equal(r.photos.length, 1);
  await as(SAM);
  assert.equal(await one("select my_merge_photo($1, $2, $3) as x", [key, r.photos[0].path, photo(SAM, 2)]), true);
  assert.equal(await one("select my_merge_photo($1, $2, $3) as x", [key, r.photos[0].path, photo(SAM, 3)]), false);
  assert.equal(await free("select count(*)::int as x from log_photos"), 1);
  await as(SAM);
  assert.deepEqual((await undo(key, true)).files, [{ bucket: "log-photos", path: photo(SAM, 2) }]);
  const now = [await logs(SAM), await things(), await whole(l.id), await whole(other.id), await free("select to_jsonb(p) - 'updated_at' as x from profile_layouts p"), await free("select jsonb_agg(to_jsonb(f) order by list_id) as x from list_follows f")];
  for (const [i, w] of was.entries()) assert.deepEqual(now[i], w, `part ${i}`);
  assert.deepEqual(await onList(SAM), ["Cabaret", "Hamilton", "The Lion King"]);
  assert.equal(await free("select count(*)::int as x from list_merges"), 0);
});

test("brought back weeks later: the list is there again and Musicals keeps what it got", options, async () => {
  const l = await nights(), key = randomUUID();
  await as(SAM);
  await merge(key, l.id, [{ list: MUSICALS, items: [{ mine: "1" }, { mine: "2" }, { mine: l.lion, id: String(LION) }, { mine: l.waitress }, { mine: String(LION) }] }]);
  const after = await short(SAM);
  await free("update list_merges set merged_at = now() - interval '20 days' returning 1 as x");
  await as(SAM);
  assert.deepEqual((await one<{ name: string }[]>("select my_merged_into(1) as x")).map((m) => m.name), ["Theatre nights"]);
  await as(NOOR);
  assert.deepEqual(await one("select my_merged_into(1) as x"), []);
  await wrong(undo(key, false), /can't be undone/);
  await as(SAM);
  await wrong(undo(key, true), /can't be undone/);
  assert.equal((await undo(key, false)).slug, l.slug);
  assert.deepEqual(await onList(SAM, l.id), ["Cabaret", "Hamilton", "The Lion King", "Waitress"]);
  assert.deepEqual(await onList(SAM), ["Cabaret", "Hamilton", "The Lion King", "Waitress"]);
  assert.deepEqual(await short(SAM), after);
  assert.equal(await one("select my_merge_offer($1) as x", [l.id]), null, "it isn't offered again");
});

test("plays go to Plays, and what fits nowhere stays on the list", options, async () => {
  const l = await make(SAM, "Out", [{ id: "1", logs: [seen] }, { id: String(HAMLET), logs: [seen] }, { name: "Dinner at Mum's", note: "Lasagne", logs: [seen] }, { name: "Six", logs: [seen] }], { category: "other" });
  const six = await idOf("Six"), key = randomUUID(), was = [await logs(SAM), await things(), await whole(l.id)];
  await as(SAM);
  const r = await merge(key, l.id, [{ list: MUSICALS, items: [{ mine: "1" }, { mine: six }] }, { list: PLAYS, items: [{ mine: String(HAMLET) }] }]);
  assert.equal(r.gone, false);
  assert.deepEqual(await onList(SAM, l.id), ["Dinner at Mum's"]);
  assert.deepEqual(await onList(SAM), ["Cabaret", "Hamilton", "Six", "The Lion King"]);
  assert.deepEqual(await free("select jsonb_agg(list_id order by list_id) as x from list_follows where user_id = $1", [SAM]), [MUSICALS, PLAYS, l.id]);
  assert.equal(await free("select t.key as x from entities e join entity_types t on t.id = e.entity_type_id where e.id = $1", [six]), "musical");
  await as(SAM);
  await undo(key, true);
  assert.deepEqual([await logs(SAM), await things(), await whole(l.id)], was);
  assert.deepEqual(await onList(SAM, l.id), ["Dinner at Mum's", "Hamilton", "Hamlet", "Six"]);
});

test("a list that takes nothing new only gets what is on it", options, async () => {
  const l = await make(SAM, "Old stones", [{ id: "5", logs: [seen] }, { name: "My own stone", logs: [seen] }], { category: "whs" }), mine = await idOf("My own stone");
  await as(SAM);
  const r = await merge(randomUUID(), l.id, [{ list: HERITAGE, items: [{ mine: "5" }, { mine }] }]);
  assert.equal(r.gone, false);
  assert.deepEqual(await onList(SAM, l.id), ["My own stone"]);
  assert.deepEqual(await onList(SAM, HERITAGE), ["Stonehenge"]);
  await wrong(merge(randomUUID(), l.id, [{ list: HERITAGE, items: [{ mine }] }]), /Nothing on this list fits/);
});

test("with others on it the list stays, for them and for you", options, async () => {
  const l = await make(SAM, "Our shows", [{ id: "1", note: "Wow", logs: [seen] }, { name: "Waitress", logs: [seen] }], { open: true }), w = await idOf("Waitress");
  await as(NOOR);
  await db.query("select my_follow($1, true)", [l.id]).catch(async () => { await free("insert into list_follows (user_id, list_id) values ($1, $2) returning 1 as x", [NOOR, l.id]); });
  const was = await whole(l.id), key = randomUUID();
  await as(SAM);
  const r = await merge(key, l.id, [{ list: MUSICALS, items: [{ mine: "1" }, { mine: w }] }]);
  assert.deepEqual([r.gone, r.photos], [false, []]);
  assert.deepEqual(await onList(NOOR, l.id), ["Hamilton", "Waitress"]);
  assert.deepEqual((await whole(l.id)).size, was.size);
  assert.deepEqual((await logs(SAM) as { note: string | null }[]).map((g) => g.note), [null, null], "its note is still on the list, so nowhere else");
  await as(SAM);
  assert.deepEqual(await one("select my_merged_into(1) as x"), [], "nothing to bring back");
  await undo(key, true);
  assert.deepEqual(await onList(SAM), ["Cabaret", "Hamilton", "The Lion King"]);
  assert.deepEqual(await onList(SAM, l.id), ["Hamilton", "Waitress"]);
});

test("Undo on a list that was kept gives back the name they typed", options, async () => {
  const l = await nights(), key = randomUUID(), was = [await logs(SAM), await things(), await onList(SAM, l.id)];
  await as(SAM);
  await merge(key, l.id, [{ list: MUSICALS, items: [{ mine: l.lion, id: String(LION) }] }], true);
  assert.deepEqual(await onList(SAM, l.id), ["Cabaret", "Hamilton", "The Lion King", "Waitress"]);
  await as(SAM);
  await undo(key, true);
  assert.deepEqual([await logs(SAM), await things(), await onList(SAM, l.id)], was);
});

test("into another list you made: notes and photos go along, once each", options, async () => {
  const l = await nights(), t = await make(SAM, "London shows", [{ id: "2", note: "Loved it" }, { id: String(HAMLET) }], { ranked: true }), key = randomUUID();
  await free("insert into list_photos (list_id, entity_id, user_id, storage_path, width, height) values ($1, $2, $3, $4, 9, 9) returning 1 as x", [l.id, l.waitress, SAM, photo(SAM, 1)]);
  const was = [await logs(SAM), await things(), await whole(l.id), await whole(t.id)];
  await as(SAM);
  const all = (await one<{ things: { id: string }[] }>("select my_merge_look($1) as x", [l.id])).things.map((x) => ({ mine: x.id }));
  const r = await merge(key, l.id, [{ list: t.id, items: all }]);
  assert.deepEqual([r.gone, r.slug, r.photos[0].list], [true, t.slug, String(t.id)]);
  assert.deepEqual(await free("select jsonb_agg(e.canonical_name || coalesce(': ' || m.note, '') order by m.rank) as x from list_members m join entities e on e.id = m.entity_id where m.list_id = $1", [t.id]),
    ["Cabaret: Loved it. Front row", "Hamlet", "Hamilton", "Lion Kng: With Mum", "Waitress", "The Lion King"]);
  assert.deepEqual(await logs(SAM), was[0]);
  await as(SAM);
  assert.equal(await one("select my_merge_photo($1, $2, $3) as x", [key, r.photos[0].path, photo(SAM, 2)]), true);
  assert.equal(await free("select count(*)::int as x from list_photos where list_id = $1", [t.id]), 1);
  await as(SAM);
  await undo(key, true);
  assert.deepEqual([await logs(SAM), await things(), await whole(l.id), await whole(t.id)], was);
});

test("only your own list, and only into one you may change", options, async () => {
  const l = await nights(), theirs = await make(NOOR, "Noor's shows", [{ id: "1" }], { open: true });
  await as(NOOR);
  assert.equal(await one("select my_merge_look($1) as x", [l.id]), null);
  await wrong(merge(randomUUID(), l.id, [{ list: MUSICALS, items: [{ mine: "1" }] }]), /not a list of yours/);
  await as(SAM);
  await wrong(merge(randomUUID(), l.id, [{ list: theirs.id, items: [{ mine: "1" }] }]), /not there any more/);
  await wrong(merge(randomUUID(), l.id, [{ list: l.id, items: [{ mine: "1" }] }]), /not there any more/);
  await as("");
  await wrong(merge(randomUUID(), l.id, [{ list: MUSICALS, items: [{ mine: "1" }] }]), /permission denied/);
});

test("the line on the list: only when eight in ten fit, once, and never on a ranking", options, async () => {
  const offer = async (id: number, who = SAM) => { await as(who); return one<{ name: string; n: number; of: number } | null>("select my_merge_offer($1) as x", [id]); };
  const l = await nights();
  assert.deepEqual(await offer(l.id), { id: "1", name: "Musicals", type: "musical", n: 5, of: 5 });
  assert.equal(await offer(l.id, NOOR), null);
  await as(SAM); await db.query("select my_merge_asked($1)", [l.id]);
  assert.equal(await offer(l.id), null);
  assert.equal(await offer((await make(SAM, "Best three", [{ id: "1" }, { id: "2" }, { id: "3" }], { ranked: true })).id), null);
  assert.equal(await offer((await make(SAM, "Mixed", [{ id: "1" }, { id: "2" }, { id: "5" }])).id), null);
  assert.equal(await offer((await make(SAM, "Two", [{ id: "1" }, { id: "2" }])).id), null);
});

test("a public list leads on for everybody, by its address too", options, async () => {
  const l = await make(SAM, "Sam shows", [{ id: "1", logs: [seen] }], { open: true });
  await free("update profiles set username = 'sam' where id = $1 returning 1 as x", [SAM]);
  const at = async () => { await as(""); return one("select list_at('sam', 'sam-shows') as x"); };
  assert.equal(await at(), l.slug);
  await as(SAM); await merge(randomUUID(), l.id, [{ list: MUSICALS, items: [{ mine: "1" }] }]);
  assert.equal(await at(), "musicals");
  assert.equal(await one("select list_went($1) as x", [l.slug]), "musicals");
  // A new list with that address goes first.
  const again = await make(SAM, "Sam shows", [{ id: "2" }], { open: true });
  assert.equal(await at(), again.slug);
});
