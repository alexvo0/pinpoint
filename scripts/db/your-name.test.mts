import assert from "node:assert/strict";
import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import { after, before, test } from "node:test";
import { Client } from "pg";

// The name of somebody new: nothing of an email address shows, and a photo and username are asked once.
// Needs a server with PostGIS where a throwaway database may be created. Never point it at Supabase.
const serverUrl = process.env.TEST_DATABASE_URL;
const options = { skip: serverUrl ? false : "TEST_DATABASE_URL is not set" };
const DB_NAME = "your_name_test";
const root = path.join(import.meta.dirname, "../..");
const id = (n: number) => `00000000-0000-0000-0000-00000000000${n}`, [GOOGLE, MAIL, EARLY, OWN, SHY] = [1, 2, 3, 4, 5].map(id);
const NEW = "20270202120000_your_name.sql";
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
  await db.query(await readFile(path.join(root, "scripts/import/test/setup.sql"), "utf8"));
  const migrations = path.join(root, "supabase/migrations");
  for (const file of (await readdir(migrations)).sort()) {
    // Who came in before this migration.
    if (file === NEW) await db.query("insert into auth.users (id, email, raw_user_meta_data) values ($1, 'jan.jansen84@example.com', '{}'), ($2, 'piet@example.com', '{\"full_name\":\"Piet Pot\"}')", [EARLY, id(9)]);
    await db.query((await readFile(path.join(migrations, file), "utf8")).replace(/^create extension .*\bhttp\b.*$/m, ""));
  }
  await db.query(`create or replace function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('test.uid', true), '')::uuid $$;
    grant usage on schema auth, public, extensions to anon, authenticated;
    grant select on public.profiles to authenticated;`);
  const join = (who: string, mail: string, says: object) => db.query("insert into auth.users (id, email, raw_user_meta_data) values ($1, $2, $3)", [who, mail, says]);
  await join(GOOGLE, "zoe.privat@example.com", { full_name: "Zoë van Dijk", avatar_url: "https://lh3.example/x" });
  await join(MAIL, "sam.secret77@example.com", {});
  await join(OWN, "kim@example.com", { email: "kim@example.com" });
  await join(SHY, "lee@example.com", { name: "  " });
});

after(async () => {
  if (!serverUrl) return;
  await db.end();
  await withServer(`drop database if exists ${DB_NAME}`);
});


const as = async <T,>(uid: string, sql: string, values: unknown[] = []): Promise<T> => {
  await db.query("begin");
  try {
    await db.query("select set_config('test.uid', $1, true)", [uid]);
    await db.query("set local role authenticated");
    const { r } = (await db.query(sql, values)).rows[0] ?? {};
    await db.query("commit");
    return r as T;
  } catch (e) { await db.query("rollback"); throw e; }
};
type Ask = { named: boolean; name: string; username: string } | null;
const ask = (uid: string) => as<Ask>(uid, "select public.my_home_welcome() r"), end = (uid: string) => as(uid, "select public.my_home_welcome('end') r");
const says = (uid: string, name: string) => as(uid, "select public.my_first_name($1) r", [name]);
const who = async (uid: string) => (await db.query<{ username: string; display_name: string }>("select username, display_name from public.profiles where id = $1", [uid])).rows[0];
const bell = async (uid: string) => ((await as<{ news: { kind: string; fresh: boolean }[] }>(uid, "select public.my_news() r")).news).filter((n) => n.kind === "profile");

test("a username is a first name and numbers, and without a name nothing of the email shows", options, async () => {
  const google = await who(GOOGLE), mail = await who(MAIL);
  assert.match(google.username, /^zoe\d{4}$/);
  assert.equal(google.display_name, "Zoë van Dijk");
  assert.match(mail.username, /^traveller\d{4}$/);
  assert.equal(mail.display_name, "Traveller");
  assert.match((await who(SHY)).username, /^traveller/);
  assert.equal((await ask(GOOGLE))!.named, true);
  assert.equal((await ask(MAIL))!.named, false);
});

test("a name is given once, and the username follows it", options, async () => {
  await assert.rejects(says(MAIL, "   "));
  await says(MAIL, " Sam   de Vries ");
  const now = await who(MAIL);
  assert.equal(now.display_name, "Sam de Vries");
  assert.match(now.username, /^sam\d{4}$/);
  assert.equal((await ask(MAIL))!.named, true);
  await says(MAIL, "Somebody Else");
  assert.deepEqual(await who(MAIL), now);
  assert.equal((await db.query("select 1 from public.old_usernames where user_id = $1", [MAIL])).rowCount, 0);
});

test("who came in by email before is asked, and the name of their email leads nowhere any more", options, async () => {
  assert.equal((await db.query("select 1 from public.first_profile where user_id = $1", [id(9)])).rowCount, 0);
  assert.equal((await who(EARLY)).username, "janjansen84");
  assert.equal((await ask(EARLY))!.named, false);
  await says(EARLY, "Jan");
  assert.match((await who(EARLY)).username, /^jan\d{4}$/);
  assert.equal((await db.query("select 1 from public.old_usernames where username = 'janjansen84'")).rowCount, 0);
});

test("a username of their own stays when they say their name later", options, async () => {
  await db.query("update public.profiles set username = 'pinguin' where id = $1", [OWN]);
  assert.equal((await ask(OWN))!.named, false);
  await says(OWN, "Kim");
  assert.equal((await who(OWN)).username, "pinguin");
});

test("closed on Home it stands behind the bell, never as new, until it is done", options, async () => {
  assert.equal((await bell(GOOGLE)).length, 0);
  await end(GOOGLE);
  assert.equal(await ask(GOOGLE), null);
  assert.deepEqual((await bell(GOOGLE)).map((n) => n.fresh), [false]);
  assert.equal(await as(GOOGLE, "select public.my_news_count() r"), 0);
  await as(GOOGLE, "update public.profiles set avatar_url = $1 where id = $2 returning 1 r", [`${GOOGLE}/a.jpg`, GOOGLE]);
  assert.equal((await bell(GOOGLE)).length, 0);
});

test("done on Home is gone for good, and without a name it comes again", options, async () => {
  await as(MAIL, "update public.profiles set username = 'samdv' where id = $1 returning 1 r", [MAIL]);
  assert.equal((await ask(MAIL))!.username, "samdv");
  await end(MAIL);
  assert.equal(await ask(MAIL), null);
  assert.equal((await bell(MAIL)).length, 0);
  await end(SHY);
  assert.equal((await ask(SHY))!.named, false);
  // A name given in Settings is a name too.
  await as(SHY, "update public.profiles set display_name = 'Lee' where id = $1 returning 1 r", [SHY]);
  assert.equal(await ask(SHY), null);
});

test("nobody reads who is new, and signed out nothing is asked", options, async () => {
  await assert.rejects(as(MAIL, "select count(*) r from public.first_profile"));
  await db.query("begin");
  await db.query("set local role anon");
  await assert.rejects(db.query("select public.my_home_welcome()"));
  await db.query("rollback");
});
