import { spawn, type ChildProcess } from "node:child_process";
import { createHmac } from "node:crypto";
import { readdir, readFile } from "node:fs/promises";
import http from "node:http";
import path from "node:path";
import { setTimeout as wait } from "node:timers/promises";
import { strToU8, zipSync } from "fflate";
import { Client } from "pg";
import { chromium, type Browser, type BrowserContext, type Page } from "playwright-core";
import { handIn } from "../import/hand-in.mts";
import { toNameFiles, type Name } from "../names/build.mts";
import { category as lookOf } from "../../src/lib/categories.ts";

// Opens the pages of the app in a browser, signed in and signed out, on a phone and a computer, with a small made-up
// database. It fails when a page breaks, a script on it breaks, or the database refuses a question of the app.
// The unit tests can't see that: on 24 December 2026 every list without parts was broken for its followers, with all checks green.
//
//   NEXT_PUBLIC_SUPABASE_URL=http://localhost:3900 NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY=anon npm run build
//   TEST_DATABASE_URL=postgres://postgres:postgres@localhost/postgres POSTGREST=/path/to/postgrest npm run test:pages
//
// It makes and drops its own database. Never point it at Supabase. CHROME is the path of a browser when Google Chrome isn't installed.
const SERVER = process.env.TEST_DATABASE_URL, POSTGREST = process.env.POSTGREST ?? "postgrest";
if (!SERVER) throw new Error("TEST_DATABASE_URL is not set");
if (!["localhost", "127.0.0.1"].includes(new URL(SERVER).hostname)) throw new Error("Only a database on this computer");
const DB = "open_pages_test", APP = 3100, API = 3900, REST = 3901;
const SECRET = "only-for-this-test-and-at-least-32-characters";
/** Of the secret link to the private list. */
const SECRET_LINK = "0123456789abcdef0123456789abcdef", /** The invitation of sam. */ INVITE = "fedcba9876543210fedcba9876543210";
/** A private list of the first person: everybody else has to read that it isn't here. */
const PRIVATE = "/l/theatre-nights";
const root = path.join(import.meta.dirname, "../..");
/** Follows every list and is an admin; has just signed up; nobody. */
const PEOPLE = [
  { id: "11111111-1111-1111-1111-111111111111", name: "sam" },
  { id: "22222222-2222-2222-2222-222222222222", name: "noor" },
  null,
];

const MIA = { id: "33333333-3333-3333-3333-333333333333", name: "mia" }, BO = { id: "44444444-4444-4444-4444-444444444444", name: "bea" };
/** Came in by email just now: nobody knows their names yet. */
const KIM = { id: "55555555-5555-5555-5555-555555555555", name: "kim" }, LEE = { id: "66666666-6666-6666-6666-666666666666", name: "lee" };

// ── The database ─────────────────────────────────────────────────────────────────────────────
async function onServer(...sql: string[]): Promise<void> {
  const c = new Client({ connectionString: SERVER });
  await c.connect();
  for (const q of sql) await c.query(q);
  await c.end();
}

/** One list per kind that has a page of its own: with parts and without, long, very long, ranked, empty, and somebody's own. */
const LISTS: [slug: string, category: string, things: number, places: boolean][] = [
  ["countries", "country", 6, false], ["cities", "city", 40, true], ["stadiums", "stadium", 300, true], ["mcdonalds", "mcdonalds", 10_050, true],
  ["films", "film", 60, false], ["books", "book", 12, false], ["series", "series", 4, false], ["one-city", "museum", 12, true], ["ranked", "restaurant", 50, true], ["cars", "car", 20, false],
  ["circuits", "race_track", 25, true], ["heritage", "whs", 20, true], ["festivals", "festival", 9, true], ["finish", "festival", 8, true], ["ski-resorts", "ski_resort", 60, true], ["birds", "animal", 12, false], ["karting", "karting_track", 9, true], ["runs", "event", 8, false], ["yearly", "museum", 12, true], ["stars", "restaurant", 35, true], ["tracks", "race_track", 9, true], ["concert-venues", "stadium", 30, true], ["empty", "stadium", 0, false], ["musicals", "musical", 8, false], ["artists", "artist", 8, false], ["own", "city", 5, true], ["own-public", "city", 5, true], ["own-visual", "city", 5, true], ["own-visual-too", "city", 6, true],
];

async function fill(db: Client): Promise<void> {
  for (const p of PEOPLE) {
    if (p) await db.query("insert into auth.users (id, email, raw_user_meta_data) values ($1, $2, $3)", [p.id, `${p.name}@example.com`, { full_name: p.name }]);
  }
  const places = ["continent", "country", "city", "stadium", "mcdonalds", "museum", "restaurant", "race_track", "whs", "ski_resort"];
  // With the names the app starts with: the build had no database, so the first page after it still has those.
  for (const key of new Set(["continent", ...LISTS.map((l) => l[1])])) {
    await db.query("insert into entity_types (key, name, primitive, repeatable) values ($1, $2, $3, true) on conflict (key) do nothing",
      [key, lookOf(key).label, places.includes(key) ? "place" : key === "festival" ? "event" : key === "car" ? "product" : "work"]);
  }
  const type = `(select id from entity_types where key = $1)`;
  const thing = async (category: string, name: string, source: string, key: string) => Number((await db.query<{ id: string }>(
    `insert into entities (entity_type_id, canonical_name, slug, source, natural_key) values (${type}, $2, lower($2), $3, $4) returning id`, [category, name, source, key])).rows[0].id);
  const europe = await thing("continent", "Europe", "iso3166", "continent:Europe");
  const countries: number[] = [], cities: number[] = [];
  for (const [name, code] of [["Netherlands", "NL"], ["Belgium", "BE"], ["France", "FR"], ["Spain", "ES"], ["Italy", "IT"], ["Germany", "DE"]]) {
    countries.push(await thing("country", name, "iso3166", code));
  }
  await db.query("insert into containment_edges (parent_id, child_id, kind) select $1, unnest($2::bigint[]), 'geographic'", [europe, countries]);

  for (const [slug, category, n, inPlaces] of LISTS) {
    const own = slug.startsWith("own");
    const cat = own ? null : (await db.query(`insert into catalogues (key, name, entity_type_id, size_class) values ($2, $2, ${type}, 'finite')
      on conflict (key) do update set name = excluded.name returning id`, [category, `test ${slug}`])).rows[0].id;
    const list = Number((await db.query<{ id: string }>(`insert into lists (catalogue_id, name, slug, kind, is_official, visibility, owner_id)
      values ($1, $2, $2, 'manual', $3, $4, $5) returning id`, [cat, slug, !own, slug === "own" ? "private" : "public", own ? PEOPLE[0]!.id : null])).rows[0].id);
    if (category === "country") {
      await db.query("insert into list_members (list_id, entity_id) select $1, unnest($2::bigint[])", [list, countries]);
      continue;
    }
    const made = (await db.query<{ id: string }>(`insert into entities (entity_type_id, canonical_name, slug, source, natural_key, lat, lng, attributes)
      select ${type}, $2 || ' ' || i, $2 || '-' || i, 'test', $2 || ':' || i, case when $4 then 42 + i % 90 / 10.0 end, case when $4 then i % 97 / 10.0 end,
        case when i = 2 then '{"closed": "2019"}' else '{}' end::jsonb
      from generate_series(1, $3::int) i order by i returning id`, [category, slug, n, inPlaces])).rows.map((r) => Number(r.id));
    if (slug === "cities") cities.push(...made);
    await db.query("insert into list_members (list_id, entity_id, rank) select $1, id, case when $3 then n end from unnest($2::bigint[]) with ordinality x (id, n)", [list, made, slug === "ranked"]);
    // Cities lie in a country and the rest in a city; "one-city" as a whole in the first.
    const parents = slug === "cities" || own ? countries : slug === "one-city" ? cities.slice(0, 1) : cities;
    if (inPlaces) await db.query(`insert into containment_edges (parent_id, child_id, kind)
      select ($1::bigint[])[1 + n % cardinality($1::bigint[])], id, 'geographic' from unnest($2::bigint[]) with ordinality x (id, n)`, [parents, made]);
  }

  // Two lists of venues that share some: there a tick asks what somebody saw.
  for (const [slug, category] of [["stadiums", "football"], ["concert-venues", "artist"]]) {
    await db.query("update lists set category_id = (select id from entity_types where key = $2) where slug = $1", [slug, category]);
  }
  await db.query(`insert into list_members (list_id, entity_id) select l.id, e.id from lists l, entities e where l.slug = 'concert-venues' and e.natural_key = any($1)`, [["stadiums:1", "stadiums:2", "stadiums:3"]]);
  // One of them holds only the homes of its sort: a guest is off the list until somebody adds it.
  await db.query("update lists set takes_hosts = true where slug = 'concert-venues'");
  await db.query(`insert into list_members (list_id, entity_id, hosts, excluded) select l.id, e.id, true, true from lists l, entities e where l.slug = 'concert-venues' and e.natural_key = 'stadiums:9'`);

  const [sam, noor] = PEOPLE.map((p) => p?.id);
  await db.query("update profiles set username = 'sam', role = 'admin', profile_public = true, show_lists = true where id = $1", [sam]);
  await db.query("update profiles set username = 'noor' where id = $1", [noor]);
  await db.query(`insert into friendships (asker, asked, status) values ($1, $2, 'friends')`, [sam, noor]);
  // Two who are no friends yet: mia asked sam, bo gets the invitation.
  for (const p of [MIA, BO]) {
    await db.query("insert into auth.users (id, email) values ($1, $2) on conflict do nothing", [p.id, `${p.name}@example.com`]);
    await db.query("update profiles set username = $2, display_name = $2 where id = $1", [p.id, p.name]);
  }
  // The others are here longer; these two are new.
  await db.query("delete from first_profile");
  for (const p of [KIM, LEE]) await db.query("insert into auth.users (id, email) values ($1, $2)", [p.id, `${p.name}@example.com`]);
  await db.query("insert into friendships (asker, asked, status) values ($1, $2, 'asked')", [MIA.id, sam]);
  // Three things on every list, with and without a date (one of them a year ago today), a rating and a wish.
  await db.query(`insert into logs (user_id, entity_id, status, visibility, occurred_on, occurred_precision, rating)
    select $1, entity_id, case when n = 4 then 'wishlisted' else 'logged' end::log_status, 'friends',
      case n when 1 then current_date - interval '1 year' when 2 then date '2020-05-01' end, case n when 1 then 'day' when 2 then 'month' else 'unknown' end::date_precision, case n when 1 then 9 end
    from (select m.entity_id, row_number() over (partition by m.list_id order by m.entity_id) n from list_members m) x where n <= 4`, [sam]);
  await db.query("insert into logs (user_id, entity_id, status, visibility) select $1, unnest($2::bigint[]), 'logged', 'friends'", [noor, cities.slice(0, 3)]);
  await db.query("insert into list_follows (user_id, list_id, position) select $1, id, id from lists", [sam]);
  await db.query("select rebuild_containment_closure()");
  // Two lists that change every year. Sam logged the first thing of both, which is no longer on them, and nobody the ninth restaurant.
  await db.query("update lists set left_rule = 'shows', edition = 2027, renews = '{9}' where slug = 'yearly'");
  await db.query("update lists set left_rule = 'counts', left_as = 'Had a star' where slug = 'stars'");
  await db.query("update list_members m set new_in = 2027 from entities e where e.id = m.entity_id and e.natural_key = 'yearly:5'");
  await db.query("select leave_list(l.id, array[e.id], 2026) from lists l, entities e where (l.slug, e.natural_key) in (('yearly', 'yearly:1'), ('stars', 'stars:1'), ('stars', 'stars:9'))");
  await db.query("insert into notices (user_id, list_id, kind, n) select $1, id, 'renewed', 2027 from lists where slug = 'yearly'", [sam]);
  // What a maker adds to a list: a note, a photo and a pasted name nobody chose yet. And a list that shows as a guide.
  await db.query(`update list_members m set note = repeat('Go early. ', 12), which = m.entity_id = (select min(x.entity_id) from list_members x where x.list_id = m.list_id) from lists l where l.id = m.list_id and l.slug = 'own'`);
  await db.query(`insert into list_photos (list_id, entity_id, user_id, storage_path, width, height)
    select m.list_id, m.entity_id, l.owner_id, l.owner_id || '/' || l.id || '/' || gen_random_uuid() || '.webp', 1200, 800 from list_members m join lists l on l.id = m.list_id where l.slug = 'own' limit 2`);
  // The page for who comes in through a link, public and secret, with a photo.
  await db.query(`insert into list_photos (list_id, entity_id, user_id, storage_path, width, height)
    select m.list_id, m.entity_id, l.owner_id, l.owner_id || '/' || l.id || '/' || gen_random_uuid() || '.webp', 1200, 800 from list_members m join lists l on l.id = m.list_id where l.slug = 'own-public' limit 1`);
  // A visual list: with a cover, a line, a photo with each thing, and a maker with a photo.
  await db.query(`insert into list_photos (list_id, entity_id, user_id, storage_path, width, height)
    select m.list_id, m.entity_id, l.owner_id, l.owner_id || '/' || l.id || '/' || gen_random_uuid() || '.webp', 1200, 800 from list_members m join lists l on l.id = m.list_id where l.slug like 'own-visual%'`);
  await db.query("update profiles set display_name = 'Sam', avatar_url = id || '/a.jpg' where id = $1", [sam]);
  await db.query("update lists l set description = 'Five cities', paid = true, cover_id = (select min(p.id) from list_photos p where p.list_id = l.id) where slug like 'own-visual%'");
  await db.query("select set_config('pinpoint.visual', 'on', false)");
  await db.query("update lists set guide = true where slug like 'own-visual%'");
  await db.query("select set_config('pinpoint.visual', '', false)");
  // So sam has the profile of a maker for everybody else, and noor came in through a list.
  await db.query("update profiles set bio = 'Cities by train', creator = true, instagram = 'sam', website = 'https://example.com' where id = $1", [sam]);
  await db.query("insert into first_steps (user_id) values ($1)", [noor]);
  await db.query("insert into list_links (list_id, code, kind) select id, $1, 'look' from lists where slug = 'own'", [SECRET_LINK]);
  await db.query("insert into friend_links (user_id, code) values ($1, $2)", [PEOPLE[0]!.id, INVITE]);
  // Noor added a place that wasn't on a list, which waits for the back-end.
  await db.query("update lists set takes_missing = true where slug in ('mcdonalds', 'ski-resorts')");
  await db.query(`update entities set canonical_name = 'McDonald''s Chicago, 70 E Garfield', attributes = attributes || '{"brand": "McDonald''s", "city": "Chicago", "address": "70 E Garfield"}' where natural_key = 'mcdonalds:4321'`);
  // Ten ski areas of six resorts: enough for the one pill that opens them.
  await db.query(`update entities set attributes = attributes || jsonb_build_object('ski_areas', jsonb_build_array('Made-up area ' || id % 10)) where entity_type_id = (select id from entity_types where key = 'ski_resort')`);
  // Birds go by their name: the two we have are not offered again.
  await db.query(`update lists set name = 'Animals', yours_first = true where slug = 'birds';
    insert into category_facts (entity_type_id, key, own_name, many, follow_only) select id, 'animal_groups', '{}', true, '{birds,fish}' from entity_types where key = 'animal' on conflict do nothing;
    insert into category_facts (entity_type_id, key, own_name, many, follow_only, said) select id, 'ski_areas', '{}', true, '{}', true from entity_types where key = 'ski_resort' on conflict do nothing;
    update entities set attributes = attributes || '{"animal_groups": ["Birds"]}' where natural_key ~ '^birds:([1-9]|10)$';
    update entities e set canonical_name = x.name, source = 'wikidata', natural_key = x.key from (values ('birds:1', 'Common kingfisher', 'Q79915'), ('birds:3', 'House sparrow', 'Q14683')) x(old, name, key) where e.source = 'test' and e.natural_key = x.old`);
  await db.query("select set_config('request.jwt.claims', $1, false)", [JSON.stringify({ sub: noor, role: "authenticated" })]);
  const added = (await db.query<{ id: string }>(`select my_add_missing(gen_random_uuid(), id, '{"name": "Muntplein 9", "address": "Muntplein 9", "city": "Amsterdam", "country": "NL", "lat": 42.5, "lng": 1.5}', 'map') id from lists where slug = 'mcdonalds'`)).rows[0].id;
  await db.query("select set_config('request.jwt.claims', '', false)");
  await db.query("insert into logs (user_id, entity_id, status) values ($1, $2, 'logged')", [noor, added]);
  // Two people do one of them together, and each sees the ticks of the other.
  await db.query("update lists set together_at = now() where slug = 'own-public'");
  await db.query("insert into list_people (list_id, user_id, can_add) select id, $1, true from lists where slug = 'own-public'", [noor]);
  await db.query("insert into user_list_settings (user_id, list_id, ticks_shown) select u, id, true from lists, unnest($1::uuid[]) u where slug = 'own-public' on conflict (user_id, list_id) do update set ticks_shown = true", [[sam, noor]]);
  await db.query("update lists set guide = true where slug = 'circuits'");
  // In the first minutes a long list shows what is in somebody's city, and what everybody knows.
  await db.query("insert into themes (key, name) values ('travel', 'Travel') on conflict (key) do nothing");
  await db.query("insert into entity_type_themes (entity_type_id, theme_id) select t.id, h.id from entity_types t, themes h where t.key = 'mcdonalds' and h.key = 'travel' on conflict do nothing");
  await db.query("insert into list_well_known (list_id, position, entity_id) select l.id, 1, e.id from lists l, entities e where l.slug = 'mcdonalds' and e.natural_key = 'mcdonalds:7'");
  // A list with types, of which one is followed on its own by noor and stands below the list for sam.
  await db.query(`insert into category_facts (entity_type_id, key, own_name) select id, 'make', '{} cars' from entity_types where key = 'car' on conflict do nothing`);
  await db.query(`insert into detail_answers (entity_type_id, key, kind, asked) select id, 'make', 'pick', 1 from entity_types where key = 'car' on conflict do nothing`);
  await db.query(`update entities set attributes = jsonb_build_object('make', case when split_part(slug, '-', 2)::int <= 12 then 'Citroën' else 'Fiat' end) where slug like 'cars-%'`);
  await db.query("update lists set follow_mode = 'both' where slug = 'cars'");
  // A catalogue: it opens on what they logged, with a button to add.
  await db.query("update lists set yours_first = true where slug in ('films', 'series', 'cars')");
  // One of shows, with names that a file writes a little differently. Noor brought one we don't have, which waits for the back-end.
  await db.query("update lists set yours_first = true, name = 'Musicals' where slug = 'musicals'");
  await db.query("update entities e set canonical_name = n.name from unnest($1::text[]) with ordinality n(name, i) where e.natural_key = 'musicals:' || n.i", [["Hamilton", "Wicked", "Hadestown", "Les Misérables", "The Phantom of the Opera", "The Rocky Horror Show", "Six", "Cabaret"]]);
  await db.query("select set_config('request.jwt.claims', $1, false)", [JSON.stringify({ sub: noor, role: "authenticated" })]);
  await db.query(`select my_import(gen_random_uuid(), id, '[{"name": "Waitress", "logs": [{"status": "logged", "on": "2026-03-03", "precision": "day"}]}]') from lists where slug = 'musicals'`);
  await db.query("select set_config('request.jwt.claims', '', false)");
  // Seats and a stand noor typed: one can be several, one is clear, and one is written down short.
  await db.query(`insert into entity_type_log_fields (entity_type_id, field_key, placement, position, label_override, options_override) select t.id, 'stand', 'first', 2, x.label, x.options from (values
      ('musical', 'Seat area', '["Stalls", "Dress circle", "Royal circle", "Grand circle", "Upper circle", "Balcony", "Box"]'::jsonb), ('race_track', null, null)) x(key, label, options) join entity_types t on t.key = x.key
    on conflict (entity_type_id, field_key) do update set label_override = excluded.label_override, options_override = excluded.options_override`);
  await db.query(`insert into entity_type_log_fields (entity_type_id, field_key, placement, position, label_override) select id, 'venue', 'first', 1, case key when 'artist' then 'Venue' else 'Theatre' end from entity_types where key in ('artist', 'musical') on conflict (entity_type_id, field_key) do update set label_override = excluded.label_override`);
  await db.query(`update entities set attributes = attributes || '{"venues": ["Lyric Theatre", "Walter Kerr Theatre"]}' where natural_key = 'musicals:3'`);
  await db.query(`insert into log_choices (field_key, entity_type_id, name, weight, everywhere) select 'stand', id, 'General Admission', 0, true from entity_types where key = 'race_track' on conflict do nothing`);
  await db.query(`insert into logs (user_id, entity_id, status, visibility, fields) select $1, e.id, 'logged', 'public', jsonb_build_object('stand', x.said) from (values ('musicals:3', 'Circle'), ('musicals:4', 'Dress circel'), ('circuits:3', 'GA')) x(key, said)
    join entities e on e.natural_key = x.key`, [noor]);
  // A lap at karting and on the tracks somebody drove, a finish time on the list of runs.
  await db.query(`insert into entity_type_log_fields (entity_type_id, field_key, placement, position) select t.id, 'lap_time', 'first', 4 from entity_types t where t.key in ('race_track', 'karting_track') on conflict do nothing`);
  await db.query("insert into list_log_fields (list_id, field_key) select id, 'finish_time' from lists where slug = 'runs' on conflict do nothing");
  // Shows sam put on a list before: three of ours and one we don't have, to merge into Musicals.
  await db.query("select set_config('request.jwt.claims', $1, false)", [JSON.stringify({ sub: sam, role: "authenticated" })]);
  await db.query(`select my_new_list(p_name => 'Theatre nights', p_category => 'musical', p_public => false, p_details => '{}', p_ranked => false, p_fields => '{}', p_items =>
    (select jsonb_agg(jsonb_build_object('id', id::text, 'note', 'Front row', 'logs', '[{"status": "logged", "on": "2026-11-08", "precision": "day", "rating": 8}]'::jsonb)) from entities where natural_key in ('musicals:5', 'musicals:7', 'musicals:8'))
      || '[{"name": "Our Village Show", "logs": [{"status": "logged", "on": "2025-06-01", "precision": "month"}]}, {"name": "Les Mis", "logs": [{"status": "logged", "on": "2025-01-01", "precision": "year"}]}]')`);
  await db.query("select set_config('request.jwt.claims', '', false)");
  await db.query("select refresh_list_member_places()");
  // A short list inside a bigger one, with one of its things ticked.
  await db.query(`with l as (insert into lists (catalogue_id, name, slug, kind, is_official, visibility, part_of_id, famous) select catalogue_id, 'inside', 'inside', 'manual', true, 'public', id, true from lists where slug = 'books' returning id)
    insert into list_members (list_id, entity_id) select l.id, m.entity_id from l, lists b join list_members m on m.list_id = b.id where b.slug = 'books' order by m.entity_id limit 5`);
  await db.query("insert into list_follows (user_id, list_id, position, whole) select $1, id, 0, false from lists where slug = 'cars'", [noor]);
  // Sam tracks the cars they spotted and the tracks they drove on.
  await db.query("update entity_types set ways = case key when 'car' then '{driven,spotted}'::text[] else '{visited,driven}' end where key in ('car', 'race_track')");
  await db.query("update list_follows f set way = t.ways[2] from lists l join catalogues c on c.id = l.catalogue_id join entity_types t on t.id = c.entity_type_id where l.id = f.list_id and f.user_id = $1 and l.owner_id is null", [sam]);
  await db.query("insert into way_ticks (user_id, entity_id, way, occurred_on, occurred_precision, note) select $1, min(m.entity_id), f.way, date '2026-05-01', 'month', 'Red one' from list_follows f join list_members m using (list_id) where f.user_id = $1 and f.way is not null group by f.way", [sam]);
  await db.query("insert into way_ticks (user_id, entity_id, way) select $1, min(m.entity_id), 'driven' from list_members m join lists l on l.id = m.list_id where l.slug = 'tracks'", [sam]);
  await db.query(`insert into list_part_choices (user_id, list_id, part_id, shown) select u, c.list_id, c.place_id, true
    from unnest($1::uuid[]) u, list_place_counts c join category_types t on t.id = c.place_id where t.value = 'citroën'`, [[sam, noor]]);
  // A short list that waits in the back-end, with what it was checked on.
  await handIn(db, { key: "runs", name: "World Marathon Majors", description: "The eight great marathons.", source: "Wikidata", credit: { attribution: "Wikidata", licence: "CC0 1.0", sourceUrl: "https://www.wikidata.org" }, builtAt: "2026-12-30", category: { key: "stadium" },
    check: { part_of: null, bigger: "Runs", famous: true, picked_by: "Abbott World Marathon Majors", picked_url: "https://www.worldmarathonmajors.com", changes: "Every year", missing: true },
    questions: [], groups: [], cities: [], things: [{ source: "test", key: "run:1", qid: null, name: "Berlin Marathon", place: "Berlin", score: 3, countries: ["DE"], lat: 52.5, lng: 13.4, city: null, aliases: [], attributes: {} }] });
  for (const name of ["Old huts", "New huts"]) await handIn(db, { key: name, name, description: "Huts.", source: "Wikidata", credit: { attribution: "Wikidata", licence: "CC0 1.0", sourceUrl: "https://www.wikidata.org" }, builtAt: "2026-12-30", category: { key: "stadium" },
    check: { part_of: null, bigger: "none", famous: false, picked_by: null, picked_url: null, changes: "Hardly ever", missing: false },
    questions: [], groups: [], cities: [], things: [1, 2].map((n) => ({ source: "test", key: `${name}:${n}`, qid: null, name: `${name} ${n}`, place: "Berlin", score: 3, countries: ["DE"], lat: 52 + n, lng: 13.4, city: null, aliases: [], attributes: {} })) });
  await db.query("analyze");
}

async function makeDatabase(): Promise<{ lists: string[]; things: string[]; edit: string[]; /** A country. */ place: string }> {
  await onServer(`drop database if exists ${DB} with (force)`, `create database ${DB}`, `alter database ${DB} set jit = off`);
  const url = new URL(SERVER!);
  url.pathname = `/${DB}`;
  const db = new Client({ connectionString: url.toString() });
  // A mistake below ends this connection from outside; the mistake itself is what should be shown.
  db.on("error", () => {});
  await db.connect();
  await db.query(await readFile(path.join(root, "scripts/import/test/setup.sql"), "utf8"));
  // What Supabase has by itself: the role that asks, and rights on everything that is made later.
  await db.query(`
    create or replace function auth.uid() returns uuid language sql stable as $$ select (nullif(current_setting('request.jwt.claims', true), '')::json ->> 'sub')::uuid $$;
    do $$ begin create role authenticator login noinherit; exception when duplicate_object then null; end $$;
    alter role authenticator password 'test';
    do $$ begin create role service_role bypassrls; exception when duplicate_object then null; end $$;
    grant anon, authenticated, service_role to authenticator;
    grant usage on schema public, extensions, auth, storage to anon, authenticated, service_role;
    grant execute on all functions in schema auth to anon, authenticated;
    alter default privileges in schema public grant all on tables to anon, authenticated, service_role;
    alter default privileges in schema public grant all on sequences to anon, authenticated, service_role;
    alter default privileges in schema public grant execute on functions to anon, authenticated, service_role;`);
  const migrations = path.join(root, "supabase/migrations");
  for (const file of (await readdir(migrations)).sort()) {
    await db.query((await readFile(path.join(migrations, file), "utf8")).replace(/^create extension .*\bhttp\b.*$/m, ""));
  }
  await fill(db);
  const col = async (sql: string) => (await db.query<{ v: string }>(sql)).rows.map((r) => r.v);
  const found = {
    lists: await col("select slug v from lists order by id"),
    things: await col("select (min(id))::text v from entities group by entity_type_id order by 1"),
    edit: await col("select id::text v from lists where owner_id is not null"),
    place: (await col("select id::text v from entities where natural_key = 'NL'"))[0],
  };
  // Names to search, as they stand in the bucket: films of which one is known by its own title too.
  const secret = (await db.query<{ secret: string }>("select secret from name_secret")).rows[0].secret;
  const film = ([name, by, year, original, kind = 1]: (typeof NAMES)[number], i: number): Name => ({ qid: 900_001 + i, kind, name, by, year, pages: 50, original });
  for (const [at, file] of toNameFiles("2027-01-01", "titles", NAMES.map(film), secret).files) names.set(`/storage/v1/object/public/names/titles/${at}`, file);
  await db.end();
  return found;
}

// ── In between: PostgREST, and a stand-in for signing in ─────────────────────────────────────
const refused: string[] = [], names = new Map<string, Buffer>();
const NAMES: [name: string, by: string, year: number, original?: string, kind?: number][] = [["Parasite", "Bong Joon-ho", 2019], ["Memories of Murder", "Bong Joon-ho", 2003], ["Seven Samurai", "Akira Kurosawa", 1954], ["The Conformist", "Bernardo Bertolucci", 1970, "Il conformista"],
  ["Past Lives", "Celine Song", 2023], ["The King of Comedy", "Martin Scorsese", 1982], ["Aftersun", "Charlotte Wells", 2022], ["Left-Handed Girl", "Shih-Ching Tsou", 2025], ["Chernobyl", "Craig Mazin", 2019, undefined, 3]];
const b64 = (o: object) => Buffer.from(JSON.stringify(o)).toString("base64url");
function token(role: string, sub?: string): string {
  const body = `${b64({ alg: "HS256", typ: "JWT" })}.${b64({ role, sub, aud: "authenticated", iat: 1, exp: 2e9 })}`;
  return `${body}.${createHmac("sha256", SECRET).update(body).digest("base64url")}`;
}
const userOf = (id: string) => ({ id, email: "test@example.com", aud: "authenticated", role: "authenticated", user_metadata: {}, app_metadata: {} });

function standIn(): http.Server {
  return http.createServer((req, res) => {
    const url = req.url ?? "/", sent = (req.headers.authorization ?? "").replace("Bearer ", "");
    if (url.startsWith("/auth/v1/user")) {
      const claims = JSON.parse(Buffer.from(sent.split(".")[1] ?? "", "base64url").toString() || "{}");
      return void res.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify(userOf(claims.sub)));
    }
    const file = names.get(url);
    if (file) return void res.writeHead(200).end(file);
    if (!url.startsWith("/rest/v1")) return void res.writeHead(404).end();
    const ask = http.request({
      host: "127.0.0.1", port: REST, path: url.slice(8) || "/", method: req.method,
      headers: { ...req.headers, authorization: `Bearer ${sent.split(".").length === 3 ? sent : token("anon")}` },
    }, (answer) => {
      const status = answer.statusCode ?? 502;
      // 300 too: that is PostgREST not knowing which way to go from one table to another.
      if (status >= 300 && status !== 304) {
        let text = "";
        answer.on("data", (d) => (text += d)).on("end", () => refused.push(`${status} ${url.slice(8, 90)} ${text.slice(0, 200)}`));
      }
      res.writeHead(status, answer.headers);
      answer.pipe(res);
    });
    ask.on("error", () => void res.writeHead(502).end());
    req.pipe(ask);
  }).listen(API);
}

async function until(url: string): Promise<void> {
  for (let i = 0; i < 120; i++) {
    if (await fetch(url).then((r) => r.status < 500, () => false)) return;
    await wait(250);
  }
  throw new Error(`Nothing answers at ${url}`);
}

// ── The pages ────────────────────────────────────────────────────────────────────────────────
async function open(browser: Browser, person: (typeof PEOPLE)[number], phone: boolean, pages: string[]): Promise<string[]> {
  const context = await browser.newContext(phone ? { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true } : { viewport: { width: 1360, height: 860 } });
  // Map tiles and the like come from elsewhere: not part of this test.
  await context.route((u) => u.hostname !== "localhost", (r) => r.abort());
  if (person) await signIn(context, person);
  const who = `${person?.name ?? "signed out"}, ${phone ? "phone" : "computer"}`, bad: string[] = [], queue = [...pages];
  await Promise.all([1, 2, 3, 4].map(async () => {
    const page = await context.newPage();
    let at = "";
    // On a page that isn't here React also says that the server gave up (419), when the reason comes in a moment later than that. Nobody sees it.
    const closed = () => at === PRIVATE && person !== PEOPLE[0];
    page.on("pageerror", (e) => closed() && e.message.includes("#419") ? undefined : bad.push(`${at} (${who}): ${e.message.slice(0, 200)} [while on ${page.url()}]`));
    for (let next = queue.shift(); next; next = queue.shift()) {
      at = next;
      try {
        const answer = await page.goto(`http://localhost:${APP}${at}`, { waitUntil: "load" });
        // What the server sends later, and the scripts of the page.
        await page.waitForLoadState("networkidle", { timeout: 5000 }).catch(() => {});
        if (!answer || answer.status() >= 400) bad.push(`${at} (${who}): status ${answer?.status()}`);
        // Sent somewhere else, such as to sign in: then the page itself was not looked at.
        else if (new URL(page.url()).pathname.split("/")[1] !== at.split(/[/?]/)[1]) bad.push(`${at} (${who}): went to ${new URL(page.url()).pathname}`);
        else if (closed() && !(await page.getByText(/This page isn.t here/).count())) bad.push(`${at} (${who}): somebody else's private list doesn't say that it isn't here`);
        else if (await page.getByText(/This page couldn.t load/).count()) bad.push(`${at} (${who}): this page couldn't load`);
      } catch (e) {
        bad.push(`${at} (${who}): ${(e as Error).message.split("\n")[0]}`);
      }
    }
  }));
  await context.close();
  return bad;
}

/** Something done on a page by the first person, on a phone. */
/** The number beside "To review" comes after the page elsewhere, and is the same as on To review itself. */
async function waiting(page: Page): Promise<void> {
  const number = page.locator('nav[aria-label="Back-end"] a[href="/admin"] span');
  await number.waitFor({ timeout: 10_000 });
  const there = await number.textContent();
  await page.goto(`http://localhost:${APP}/admin`, { waitUntil: "networkidle" });
  await number.waitFor({ timeout: 10_000 });
  if (!Number(there) || (await number.textContent()) !== there) throw new Error(`${there} waiting, but To review says ${await number.textContent()}`);
}

async function signIn(context: BrowserContext, person: NonNullable<(typeof PEOPLE)[number]>) {
  const session = { access_token: token("authenticated", person.id), refresh_token: "r", token_type: "bearer", expires_in: 3e6, expires_at: 2e9, user: userOf(person.id) };
  await context.addCookies([{ name: "sb-localhost-auth-token", value: `base64-${b64(session)}`, url: `http://localhost:${APP}` }]);
}

async function act(browser: Browser, what: string, path: string, run: (page: Page) => Promise<void>, person: (typeof PEOPLE)[number] = PEOPLE[0]): Promise<string[]> {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 } });
  await context.route((u) => u.hostname !== "localhost", (r) => r.abort());
  if (person) await signIn(context, person);
  try {
    const page = await context.newPage();
    await page.goto(`http://localhost:${APP}${path}`, { waitUntil: "networkidle" });
    await run(page);
    return [];
  } catch (e) {
    return [`${what} on ${path}: ${(e as Error).message.split("\n")[0]}`];
  } finally {
    await context.close();
  }
}

/** Without an account a tick stays on the device, on any list of ours, and the button that keeps it comes up. */
async function openTick(page: Page) {
  const at = page.url(), bar = page.locator(".glass").filter({ has: page.getByRole("button", { name: "Save my list" }) });
  await page.locator('main li button[aria-label^="Tick "]:visible').first().click();
  await bar.getByText(/^1 /).waitFor({ timeout: 10_000 });
  await page.locator('main li button[aria-label^="Tick "]:visible').first().click();
  await bar.getByText(/^2 /).waitFor({ timeout: 10_000 });
  await page.goto(at, { waitUntil: "networkidle" });
  await bar.getByText(/^2 /).waitFor({ timeout: 10_000 });
  await bar.getByRole("button", { name: "Save my list" }).click();
  await page.getByRole("dialog").getByText(/your 2 ticks/).waitFor({ timeout: 10_000 });
  // The email goes in at once, without a button that opens a field first. Then only the code is asked.
  const pop = page.getByRole("dialog"), code = pop.getByLabel("Code of 6 digits"), json = { contentType: "application/json" };
  let asked = 0;
  await page.route("**/auth/v1/otp**", (r) => ++asked === 1 ? r.fulfill({ status: 200, ...json, body: "{}" }) : r.fulfill({ status: 429, ...json, body: JSON.stringify({ code: 429, error_code: "over_email_send_rate_limit", msg: "For security purposes, you can only request this after 30 seconds." }) }));
  await page.route("**/auth/v1/verify**", (r) => r.fulfill({ status: 403, ...json, body: JSON.stringify({ code: 403, error_code: "otp_expired", msg: "Token has expired or is invalid" }) }));
  const send = async () => { await pop.getByLabel("Your email").fill("sam@example.com"); await pop.getByRole("button", { name: "Email me a code" }).click(); await pop.getByText("We sent a code to sam@example.com").waitFor({ timeout: 10_000 }); };
  await send();
  await pop.getByRole("button", { name: "Other email" }).click();
  // Asked again within the minute: the first email is on its way, so no error.
  await send();
  await pop.getByText(/Send again in 0:(30|2\d)/).waitFor({ timeout: 10_000 });
  await code.pressSequentially("123456");
  await pop.getByText("That code isn\u2019t right.").waitFor({ timeout: 10_000 });
  await code.pressSequentially("7");
  if (await code.inputValue() !== "7") throw new Error("after a wrong code a digit doesn't start a new one");
  // The phone closed the page while they looked in their mail.
  await page.goto(at, { waitUntil: "networkidle" });
  await bar.getByRole("button", { name: "Save my list" }).click();
  await code.waitFor({ timeout: 10_000 });
  await pop.getByRole("button", { name: "Other email" }).click();
  // Explore first, and the ticks are still there afterwards.
  await page.getByRole("dialog").getByRole("link", { name: "Look around first" }).click();
  await page.waitForURL(/\/explore$/, { timeout: 15_000 });
  await page.goto(at, { waitUntil: "networkidle" });
  await bar.getByText(/^2 /).waitFor({ timeout: 10_000 });
}

/** The code from the email signs in on the sign-in page: Home, or choosing first for somebody who follows nothing yet. */
const codeSignsIn = (who: NonNullable<(typeof PEOPLE)[number]>, to: RegExp, name?: string) => async (page: Page) => {
  const json = { contentType: "application/json" };
  let sent = "";
  await page.route("**/auth/v1/otp**", (r) => r.fulfill({ status: 200, ...json, body: "{}" }));
  await page.route("**/auth/v1/verify**", (r) => { sent = r.request().postData() ?? ""; return r.fulfill({ status: 200, ...json, body: JSON.stringify({ access_token: token("authenticated", who.id), refresh_token: "r", token_type: "bearer", expires_in: 3e6, expires_at: 2e9, user: userOf(who.id) }) }); });
  await page.getByLabel("Your email").fill("code@example.com");
  await page.getByRole("button", { name: "Email me a code" }).click();
  await page.getByRole("heading", { name: "Check your email" }).waitFor({ timeout: 10_000 });
  await page.getByLabel("Code of 6 digits").pressSequentially("482916");
  if (name) {
    await page.getByRole("textbox", { name: "Your name" }).fill(name);
    await page.getByRole("button", { name: "Continue", exact: true }).click();
  }
  await page.waitForURL(to, { timeout: 15_000 });
  if (!sent.includes("482916") || !sent.includes("code@example.com")) throw new Error(`the wrong code went out: ${sent}`);
};

/** The first time on Home: closed, the photo and username stand behind the bell, not as new, and open in Settings from there. */
async function laterOnHome(page: Page) {
  const box = page.getByRole("dialog", { name: "Photo and username" });
  await box.waitFor({ timeout: 10_000 });
  if (!/^kim\d{4}$/.test(await box.getByLabel("Your username").inputValue())) throw new Error("the username isn't their first name and numbers");
  await box.getByRole("button", { name: "Later" }).click();
  await page.waitForTimeout(500);
  await page.reload({ waitUntil: "networkidle" });
  if (await page.getByRole("dialog").count()) throw new Error("it asks again");
  await page.getByRole("link", { name: "Notifications", exact: true }).click();
  await page.getByRole("link", { name: /^Add a photo and username/ }).click();
  await page.getByRole("dialog", { name: "Name and photo" }).waitFor({ timeout: 10_000 });
}

/** Closed the question for a name after the code: Home asks it, and goes on with the username. */
async function nameOnHome(page: Page) {
  await page.getByRole("textbox", { name: "Your name" }).fill("Lee Harper");
  await page.getByRole("button", { name: "Continue", exact: true }).click();
  const box = page.getByRole("dialog", { name: "Photo and username" });
  await box.getByLabel("Your username").fill("lee_goes", { timeout: 10_000 });
  await box.getByRole("button", { name: "Done" }).click();
  await box.waitFor({ state: "hidden", timeout: 10_000 });
  await page.waitForTimeout(500);
  await page.goto(new URL("/me", page.url()).toString(), { waitUntil: "networkidle" });
  if (!page.url().endsWith("/u/lee_goes")) throw new Error(`the profile is at ${page.url()}`);
  await page.goto(new URL("/", page.url()).toString(), { waitUntil: "networkidle" });
  if (await page.getByRole("dialog").count()) throw new Error("it asks again");
}

/** Inside Instagram the Google button opens Safari; when that doesn't happen the steps by hand come. In Safari signing in goes on by itself. */
async function insideInstagram(page: Page) {
  const at = page.url();
  await page.addInitScript("if (!location.search.includes('go=1')) Object.defineProperty(navigator, 'userAgent', { get: () => 'iPhone AppleWebKit Mobile Instagram 400' })");
  await page.goto(at, { waitUntil: "networkidle" });
  await page.locator('main li button[aria-label^="Tick "]:visible').first().click();
  await page.locator(".glass").getByRole("button", { name: "Save my list" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Continue with Google" }).click();
  await page.getByRole("dialog").getByText("Open in external browser").waitFor({ timeout: 10_000 });
  const asked = page.waitForRequest((r) => r.url().includes("/auth/v1/authorize") && r.url().includes("google"), { timeout: 10_000 });
  await page.goto(`${at}?save=1&go=1`, { waitUntil: "commit" });
  await asked;
}

/** Safari opened from inside Instagram where they were signed in already: the ticks out of the address are theirs, on the list they now follow. */
async function arrivesSignedIn(page: Page) {
  const at = page.url(), row = page.locator("main li[data-id]:visible").filter({ has: page.locator('button[aria-label^="Tick "]') }).first();
  const id = (await row.getAttribute("data-id"))!;
  await page.goto(`${at}?save=1&t=${Number(id).toString(36)}&go=1`, { waitUntil: "commit" });
  await page.waitForURL(`http://localhost:${APP}/`, { timeout: 15_000 });
  await page.goto(at, { waitUntil: "networkidle" });
  await page.locator(`main li[data-id="${id}"] button[aria-label$=", done"]`).first().waitFor({ timeout: 10_000 });
  await page.getByRole("button", { name: /^Following/ }).first().waitFor({ timeout: 10_000 });
}

/** On a computer a row opens in its place, and a cross closes it again. */
async function closeTheRow(page: Page) {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.reload({ waitUntil: "networkidle" });
  await page.locator("main li[data-id] a[data-opens]:visible").first().click();
  const open = page.locator("li[data-unfolded]");
  await open.getByRole("button", { name: /^Close / }).click();
  await open.waitFor({ state: "detached", timeout: 5000 });
}

/** A tap in Explore opens the list itself, and back returns to the card somebody had swiped to. */
async function straightToList(page: Page) {
  const cards = page.locator(".cards-of-three:visible").filter({ has: page.locator("li:nth-child(4)") }).first(), at = () => cards.evaluate((e) => Math.round(e.scrollLeft));
  await cards.evaluate((e) => { e.scrollLeft = e.clientWidth; });
  await page.waitForTimeout(600);
  const was = await at(), seen = await cards.evaluateHandle((e) => [...e.querySelectorAll("a")].find((x) => x.getBoundingClientRect().x > 0)!);
  if (!was) throw new Error("there is nothing to swipe to in Explore");
  await seen.click();
  await page.waitForURL(/\/l\//, { timeout: 15_000 });
  await page.getByRole("link", { name: "Back", exact: true }).first().click();
  await page.waitForURL(/\/explore$/, { timeout: 15_000 });
  await cards.waitFor({ timeout: 10_000 });
  if (Math.abs(await at() - was) > 2) throw new Error(`Explore stood at ${was} and is now at ${await at()}`);
}

/** The button of a shared list is there before anything is ticked, and asks to sign in to follow it. */
async function followFirst(page: Page) {
  await page.getByRole("button", { name: "Follow", exact: true }).click();
  await page.getByRole("dialog").getByRole("heading", { name: "Follow this list" }).waitFor({ timeout: 10_000 });
}

/** Ticked without an account and then signed in through another door: saved, and Home without the first questions. */
async function ticksSkipStart(page: Page) {
  await page.locator('main li button[aria-label^="Tick "]:visible').first().click();
  await page.locator(".glass").getByRole("button", { name: "Save my list" }).waitFor({ timeout: 10_000 });
  await signIn(page.context(), PEOPLE[1]!);
  await page.goto(`http://localhost:${APP}/start`, { waitUntil: "commit" });
  await page.waitForURL(`http://localhost:${APP}/`, { timeout: 15_000 });
  if (await page.evaluate(() => Object.keys(localStorage).some((k) => k.startsWith("open:")))) throw new Error("the ticks are still on the device");
}

/** A time in three boxes, there at once behind the pencil, and back as it was typed when that opens again. */
const typedTime = (box: string, typed: string, whole: string) => async (page: Page) => {
  const at = page.url(), pencil = () => page.locator('main li a[aria-label*=" details of "]:visible').first();
  await pencil().click();
  const field = page.locator("dialog[open]").getByLabel(box, { exact: true });
  await field.click({ timeout: 10_000 });
  await Promise.all([page.waitForResponse((r) => r.url().endsWith("/details/save") && r.ok()), page.keyboard.type(typed, { delay: 40 })]);
  await page.goto(at, { waitUntil: "networkidle" });
  await pencil().click();
  await field.waitFor({ timeout: 10_000 });
  const boxes = await page.locator('dialog[open] [role="group"] input[inputmode="numeric"]').evaluateAll((all) => all.map((e) => (e as HTMLInputElement).value).join(" "));
  if (boxes !== whole) throw new Error(`typed ${typed}, and it says ${boxes}`);
};

/** On the page of a part only the ticks in it count, also when it is too long to know by heart. */
const partTick = (inPart: string) => async (page: Page) => {
  await openTick(page);
  await page.goto(`http://localhost:${APP}${inPart}`, { waitUntil: "networkidle" });
  const count = page.locator(".glass").getByRole("status"), from = Number((await count.textContent({ timeout: 10_000 }).catch(() => "0"))!.replace(/\D.*/, ""));
  if (from > 2) throw new Error(`${from} of 2 ticks in a part`);
  await page.locator('main li button[aria-label^="Tick "]:visible').first().click();
  await page.locator(".glass").getByText(new RegExp(`^${from + 1} `)).waitFor({ timeout: 10_000 });
};

/** A tick leaves every row where it is, also on a list with what was logged last on top. */
async function staysPut(page: Page) {
  const rows = page.locator("main [data-rows] li[data-id]:visible"), names = () => rows.evaluateAll((all) => all.map((e) => (e as HTMLElement).dataset.id).join());
  await rows.nth(9).waitFor({ timeout: 10_000 });
  const before = await names();
  await page.locator('main [data-rows] li button[aria-label^="Tick "]:visible').nth(5).click();
  // The page is drawn again a moment later.
  await page.waitForResponse((r) => r.url().includes("_rsc"), { timeout: 10_000 });
  await wait(1500);
  if (await names() !== before) throw new Error("a ticked row moved");
}

/** A tick on a list nobody follows brings the bar at once; following from there takes it away. The plus never asks on Home. */
async function followAfter(page: Page) {
  await page.getByRole("button", { name: /^Following / }).first().click();
  await page.getByRole("menuitem", { name: "Stop following" }).click();
  await page.locator("main").getByRole("button", { name: /^Follow / }).first().waitFor({ timeout: 10_000 });
  await page.locator('main li button[aria-label^="Tick "]:visible').first().click();
  const bar = page.locator("[data-follow-ask]:visible");
  await bar.getByText(/^\d+ of \d+ /).waitFor({ timeout: 2000 });
  await bar.getByRole("button", { name: "Follow", exact: true }).click();
  await bar.waitFor({ state: "detached", timeout: 10_000 });
  await page.getByRole("button", { name: /^Following / }).first().waitFor({ timeout: 10_000 });
}

/** What friends see, in Settings: only the pins takes everybody else along, and a request says what was chosen. */
async function whoSees(page: Page) {
  const pick = async (row: string, choice: string) => {
    const open = page.locator("dialog[open]");
    if (!(await open.isVisible())) await page.getByRole("button", { name: new RegExp(`^${row}`) }).click();
    await open.getByRole("radio", { name: choice }).click();
    await open.getByRole("radio", { name: choice, checked: true }).waitFor({ timeout: 10_000 });
    await page.waitForLoadState("networkidle");
    await page.keyboard.press("Escape");
    await open.waitFor({ state: "detached", timeout: 10_000 });
  };
  await pick("Friends see", "Only my pins");
  await page.getByRole("button", { name: "Everyone else sees Only my pins" }).waitFor({ timeout: 10_000 });
  await page.goto(`http://localhost:${APP}/friends`, { waitUntil: "networkidle" });
  await page.getByText("Friends see only your pins.").waitFor({ timeout: 10_000 });
  await page.getByRole("link", { name: "Change" }).click();
  await page.locator("dialog[open]").waitFor({ timeout: 10_000 });
  await pick("Friends see", "My lists and ticks");
  await pick("Everyone else sees", "My lists and counts");
}

/** "Others see it" under Following: off gives the crossed-out eye, and on takes it away. */
async function hideOne(page: Page) {
  const eye = page.locator("main").getByRole("img", { name: "Only you see this" }), flip = async () => { await page.getByRole("button", { name: /^Following / }).first().click(); await page.getByRole("menuitemcheckbox", { name: "Others see it" }).click(); };
  await flip();
  await eye.waitFor({ timeout: 10_000 });
  await page.keyboard.press("Escape");
  await flip();
  await eye.waitFor({ state: "detached", timeout: 10_000 });
}

/** A star that was lost stays marked for who went, and is found by who wants to add it. */
async function lostStar(page: Page) {
  await page.locator("main li").filter({ hasText: /stars 1\D.*Had a star/ }).first().waitFor({ timeout: 10_000 });
  await page.getByRole("button", { name: /^Add a/ }).first().click();
  const box = page.locator("dialog[open]");
  await box.locator("input").first().fill("stars 9");
  await box.getByText("Had a star until 2026").waitFor({ timeout: 10_000 });
  await box.getByRole("button", { name: /^Tick stars 9$/i }).click();
  await box.getByText("Done, 1 added").waitFor({ timeout: 10_000 });
  await wait(1500);
  await page.reload({ waitUntil: "networkidle" });
  await page.locator("main li").filter({ hasText: /stars 9\D.*Had a star/ }).first().waitFor({ timeout: 10_000 });
}

/** A list with a new version: what came says so, and what left stands apart for who logged it. */
async function newVersion(page: Page) {
  await page.getByText(/New in 2027/).first().waitFor({ timeout: 10_000 });
  const left = page.getByRole("region", { name: "No longer on it" });
  await left.getByText(/On it until 2026/).waitFor({ timeout: 10_000 });
  await page.goto(new URL("/notifications", page.url()).href, { waitUntil: "networkidle" });
  await page.getByText(/yearly 2027 is out/).first().waitFor({ timeout: 10_000 });
}

/** "Add a McDonald's" on the very long list: typed in two goes, only the answer to all the words counts. */
async function addSearch(page: Page) {
  await page.getByRole("button", { name: /^Add a/ }).first().click();
  const box = page.locator("dialog[open]"), field = box.locator("input").first();
  await field.fill("mcdonalds");
  await wait(300);
  await field.fill("1077 mcdonalds");
  await box.getByText(/^mcdonalds 1077$/i).first().waitFor({ timeout: 10_000 });
  // A tap on the name adds it, and the next one asks for its details there: adding never leads to the page of the thing.
  const name = box.locator('li button[title="mcdonalds 1077" i]').first();
  await name.click();
  await box.getByRole("button", { name: /^mcdonalds 1077, done$/i }).first().waitFor({ timeout: 10_000 });
  await name.click();
  await box.getByRole("button", { name: "Today", exact: true }).waitFor({ timeout: 10_000 });
}

/** The pop-up behind the pencil: two answers right after each other are both kept, and opening it again shows them. */
async function pencil(page: Page) {
  const pencils = page.locator('main li a[aria-label*=" details of "]:visible'), of = (await pencils.first().getAttribute("aria-label"))!.replace(/^.* details of /, "");
  const open = page.locator(`main li a[aria-label$=" details of ${of}"]:visible`).first(), box = page.locator("dialog.panel[open]");
  await open.click();
  const today = box.getByRole("button", { name: "Today", exact: true }), secret = box.getByRole("button", { name: /^Private/ });
  await today.click();
  await secret.click();
  await page.waitForLoadState("networkidle");
  await wait(1500);
  await box.getByRole("button", { name: "Done" }).click();
  await box.waitFor({ state: "detached" });
  await open.click();
  await box.locator('[aria-pressed="true"]').nth(1).waitFor({ timeout: 10_000 });
}

/** After a concert the question for the venue is there at once, and it is behind its icon again once it is answered. */
async function venueAtOnce(page: Page) {
  await page.locator('main li button[aria-label^="Tick "]:visible').first().click();
  const fresh = page.locator('main li a[aria-label^="Add date or photo of "]:visible').first(), box = page.locator("dialog.panel[open]");
  const name = (await fresh.getAttribute("aria-label"))!.slice("Add date or photo of ".length);
  await fresh.click();
  const venue = box.getByRole("button", { name: "Venue", exact: true });
  // The cursor is in it on a computer, and a phone keeps its keyboard away until somebody taps the field.
  const field = box.getByRole("combobox"), closed = box.locator("button:visible", { hasText: "Search a place" });
  await field.or(closed).waitFor({ timeout: 10_000 });
  if (await closed.isVisible()) await closed.click();
  await field.fill("stadiums 7");
  await box.getByRole("option", { name: /^stadiums 7\b/ }).first().click();
  await page.waitForLoadState("networkidle");
  await wait(1500);
  await box.getByRole("button", { name: "Done" }).click();
  await box.waitFor({ state: "detached" });
  await page.locator(`main li a[aria-label$=" of ${name}"]:visible`).first().click();
  await venue.waitFor({ timeout: 10_000 });
  if ((await venue.getAttribute("aria-expanded")) !== "false") throw new Error("a venue that is filled in was asked again");
}

/** Behind the plus a musical asks for its theatre at once, with those it plays in to pick from. */
async function theatreAtOnce(page: Page) {
  await page.locator("[data-log]:visible").first().click();
  const box = page.getByRole("dialog", { name: "Log something" });
  await box.getByRole("searchbox").fill("Hadestown");
  await box.getByRole("button", { name: /Hadestown/ }).first().click();
  const today = box.getByRole("button", { name: "Today", exact: true });
  // It was logged before, so another visit starts with its date.
  await today.click({ timeout: 10_000 });
  await box.getByText("Theatre", { exact: true }).waitFor({ timeout: 10_000 });
  const field = box.getByRole("combobox"), closed = box.locator("button:visible", { hasText: /Search a place|Pick one/ });
  await field.or(closed).waitFor({ timeout: 10_000 });
  if (await closed.isVisible()) await closed.click();
  await box.getByRole("option", { name: /^Lyric Theatre/ }).click({ timeout: 10_000 });
  await box.getByText("Lyric Theatre").waitFor({ timeout: 10_000 });
}

/** A row pulled aside is saved for later, and stands on that page. A phone has no other way on a list. */
async function pullAside(page: Page) {
  const row = page.locator("main li[data-id]:has([data-pull]):visible").first();
  await row.scrollIntoViewIfNeeded();
  const name = (await row.locator("a[title]").first().getAttribute("title"))!, id = await row.getAttribute("data-id"), at = (await row.boundingBox())!;
  const phone = await page.context().newCDPSession(page), y = at.y + at.height / 2;
  const touch = (type: string, x?: number) => phone.send("Input.dispatchTouchEvent" as never, { type, touchPoints: x === undefined ? [] : [{ x, y }] } as never);
  await touch("touchStart", at.x + 60);
  for (let dx = 10; dx <= 100; dx += 10) await touch("touchMove", at.x + 60 + dx);
  await touch("touchEnd");
  await page.locator(`li[data-id="${id}"] button[aria-pressed="true"][aria-label$="saved for later"]`).waitFor({ timeout: 10_000 });
  await page.waitForLoadState("networkidle");
  await page.goto(`http://localhost:${APP}/later`, { waitUntil: "networkidle" });
  await page.locator("main").getByText(name, { exact: true }).first().waitFor({ timeout: 10_000 });
}

/** All ticks go off a list in one go, and come back behind the three dots. */
async function allTicksOff(page: Page) {
  const dots = async (item: RegExp) => { await page.getByRole("button", { name: "More about this list" }).click(); await page.getByRole("menuitem", { name: item }).click({ timeout: 10_000 }); };
  const ticked = page.locator('main button[aria-label$=", done"]:visible');
  await ticked.first().waitFor({ timeout: 10_000 });
  await dots(/^Remove all my logs/);
  await page.locator("dialog[open]").getByRole("button", { name: /^Remove \d/ }).click({ timeout: 10_000 });
  await page.getByText(/^\d+ books? removed$/).waitFor({ timeout: 10_000 });
  await ticked.first().waitFor({ state: "detached", timeout: 10_000 });
  await dots(/^Bring back \d/);
  await page.getByText(/^\d+ books? (is|are) back$/).waitFor({ timeout: 10_000 });
  await ticked.first().waitFor({ timeout: 10_000 });
}
/** What is ticked goes to the left: a bare tick at once, a log with more only after a pop-up. Undo brings both back. */
async function slideOff(page: Page) {
  const phone = await page.context().newCDPSession(page), box = page.getByRole("dialog", { name: "Remove your log?" });
  const row = page.locator('main li[data-id]:has(button[aria-label$=", done"]):not(:has-text("Closed")):visible').last();
  const id = await row.getAttribute("data-id"), it = page.locator(`main li[data-id="${id}"]:visible`).first(), on = it.locator('button[aria-label$=", done"]'), off = it.locator('button[aria-label^="Tick "]');
  const left = async () => {
    await it.scrollIntoViewIfNeeded();
    const at = (await it.boundingBox())!, y = at.y + at.height / 2, from = at.x + at.width - 40;
    const touch = (type: string, x?: number) => phone.send("Input.dispatchTouchEvent" as never, { type, touchPoints: x === undefined ? [] : [{ x, y }] } as never);
    await touch("touchStart", from);
    for (let dx = 10; dx <= 140; dx += 10) await touch("touchMove", from - dx);
    await touch("touchEnd");
  };
  const undo = async () => {
    await off.waitFor({ timeout: 10_000 });
    await page.getByRole("button", { name: "Undo" }).click({ timeout: 10_000 });
    await on.waitFor({ timeout: 10_000 });
    await page.waitForLoadState("networkidle");
  };
  await left();
  await undo();
  await it.locator('a[aria-label*=" details of "]').first().click();
  const pencil = page.locator("dialog.panel[open]");
  await pencil.getByRole("button", { name: "Today", exact: true }).click();
  await page.waitForLoadState("networkidle");
  await wait(1500);
  await pencil.getByRole("button", { name: "Done" }).click();
  await pencil.waitFor({ state: "detached" });
  await left();
  await box.getByRole("button", { name: "Remove" }).click({ timeout: 10_000 });
  await undo();
}

/** The last tick of a list gives its badge, once, and the page says so from then on. */
async function finishList(page: Page) {
  const open = page.locator("main li[data-id]").getByRole("button", { name: /^Tick / });
  for (let left = await open.count(); left > 0; left--) {
    await open.first().click();
    await page.waitForFunction((n) => document.querySelectorAll('main li[data-id] button[aria-label^="Tick "]').length < n, left, { timeout: 10_000 });
  }
  const badge = page.getByRole("dialog").getByText("Finished", { exact: true });
  await badge.waitFor({ timeout: 10_000 });
  await page.goto(`http://localhost:${APP}/l/finish`, { waitUntil: "networkidle" });
  await page.locator("main").getByText(/^Finished/).first().waitFor({ timeout: 10_000 });
  if (await badge.isVisible()) throw new Error("the badge came up twice");
}

/** Without an account "Add friend" asks to sign in, and afterwards the request is there without a second tap. An address alone asks nobody. */
async function invited(page: Page) {
  const at = page.url();
  await page.getByRole("button", { name: "Add friend" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Continue with Google" }).waitFor({ timeout: 10_000 });
  const kept = await page.evaluate(() => { const v = localStorage.getItem("ask-later")!; localStorage.removeItem("ask-later"); return v; });
  await signIn(page.context(), BO);
  await page.goto(`${at}?add=1`, { waitUntil: "networkidle" });
  if (!(await page.getByRole("button", { name: "Add friend" }).isVisible())) throw new Error("the address alone sent a request");
  await page.evaluate((v) => localStorage.setItem("ask-later", v), kept);
  await page.goto(`${at}?add=1`, { waitUntil: "networkidle" });
  await page.getByRole("heading", { name: /^You asked / }).waitFor({ timeout: 10_000 });
}

/** The number on the bell goes once the page behind it was open, the request stays there until it is answered. */
async function theBell(page: Page) {
  await page.getByRole("link", { name: /^Notifications, \d+ new$/ }).click();
  await page.getByRole("button", { name: /^Yes, be friends with / }).first().waitFor({ timeout: 10_000 });
  await page.getByRole("link", { name: "Back to Home" }).click();
  await page.getByRole("link", { name: "Notifications", exact: true }).waitFor({ timeout: 10_000 });
  await page.goto(new URL("/notifications", page.url()).toString(), { waitUntil: "networkidle" });
  await page.getByText("Friends see your lists and ticks.").waitFor({ timeout: 10_000 });
  await page.getByRole("button", { name: /^Yes, be friends with / }).first().click();
  await page.getByText(/^You and .* are friends$/).waitFor({ timeout: 10_000 });
}

/** On Home: a list to the left is unfollowed and comes back with Undo, to the right it goes to Other lists and back up, and your own list that somebody helps with stays. */
async function swipeAway(page: Page) {
  const phone = await page.context().newCDPSession(page);
  const row = (slug: string) => page.locator(`main li:has(a[href="/l/${slug}"]) [data-swipe]:visible`).first();
  const swipe = async (slug: string, way: 1 | -1) => {
    await row(slug).evaluate((e) => e.scrollIntoView({ block: "center" }));
    const at = (await row(slug).boundingBox())!, y = at.y + at.height / 2, from = way < 0 ? at.x + at.width - 60 : at.x + 60;
    const touch = (type: string, x?: number) => phone.send("Input.dispatchTouchEvent" as never, { type, touchPoints: x === undefined ? [] : [{ x, y }] } as never);
    await touch("touchStart", from);
    for (let dx = 10; dx <= 150; dx += 10) await touch("touchMove", from + way * dx);
    await touch("touchEnd");
  };
  const left = (slug: string) => swipe(slug, -1), right = (slug: string) => swipe(slug, 1);
  await left("books");
  await page.getByText("Unfollowed").waitFor({ timeout: 10_000 });
  await row("books").waitFor({ state: "detached", timeout: 10_000 });
  await page.getByRole("button", { name: "Undo" }).click();
  await row("books").waitFor({ timeout: 10_000 });
  // To the right it goes under Other lists, folded at the bottom. Unfollowed there and back with Undo it is there still, and to the right again it moves up.
  await right("books");
  await page.getByText("books moved to Other lists").waitFor({ timeout: 10_000 });
  await row("books").waitFor({ state: "detached", timeout: 10_000 });
  await page.getByRole("button", { name: /^Other lists/ }).click();
  const other = page.getByRole("region", { name: "Other lists" }).locator("a[href='/l/books']");
  await other.waitFor({ timeout: 10_000 });
  await left("books");
  await page.getByText("Unfollowed").waitFor({ timeout: 10_000 });
  await page.getByRole("button", { name: "Undo" }).click();
  await other.waitFor({ timeout: 10_000 });
  await right("books");
  await page.getByText("books moved up").waitFor({ timeout: 10_000 });
  await other.waitFor({ state: "detached", timeout: 10_000 });
  await row("books").waitFor({ timeout: 10_000 });
  await left("own-public");
  await page.getByRole("heading", { name: "This list stays" }).waitFor({ timeout: 10_000 });
}

/** Somebody new: Home leads to the themes, and at the end the pop-up stands over their lists; with only one list over that list. */
async function signingUp(page: Page) {
  await page.waitForURL(/\/start$/, { timeout: 10_000 });
  const next = () => page.getByRole("button", { name: /^Next/ }), pop = page.getByRole("dialog");
  for (const theme of ["Travel", "Sports", "Music"]) await page.getByRole("group", { name: "Themes" }).getByRole("button", { name: theme }).click();
  await next().click();
  await page.getByRole("heading", { name: "Lists for you" }).waitFor({ timeout: 10_000 });
  const lists = page.locator("main section li button[aria-pressed]:visible");
  await lists.nth(0).click();
  await lists.nth(1).click();
  await next().click();
  await page.getByRole("heading", { name: "What did you do before?" }).waitFor({ timeout: 10_000 });
  await next().click();
  await pop.getByRole("heading", { name: "Save my 2 lists" }).waitFor({ timeout: 10_000 });
  await pop.getByLabel("Your email").waitFor({ timeout: 10_000 });
  // Only one: that list itself, with what they ticked.
  const only = await page.evaluate(async (api) => (await (await fetch(`${api}/rest/v1/lists?slug=eq.stadiums&select=id`, { headers: { apikey: "anon" } })).json())[0].id as number, `http://localhost:${API}`);
  await page.evaluate((id) => { const d = JSON.parse(localStorage.getItem("start")!); localStorage.setItem("start", JSON.stringify({ ...d, lists: [String(id)], ticks: {} })); }, only);
  await page.goto(`http://localhost:${APP}/start?step=ticks`, { waitUntil: "networkidle" });
  await page.getByRole("checkbox").first().click();
  await next().click();
  await page.waitForURL(/\/l\/stadiums\?save=1/, { timeout: 15_000 });
  await pop.getByText(/your tick/).waitFor({ timeout: 10_000 });
}

/** Two waiting lists live in one go, one after the other. */
async function severalLive(page: Page) {
  for (const name of [/^Old huts/, /^New huts/]) await page.getByRole("checkbox", { name }).check();
  await page.getByRole("button", { name: "Put 2 live" }).click();
  await page.getByText("2 lists are live").waitFor({ timeout: 40_000 });
  if (await page.getByRole("link", { name: /^Old huts/ }).count()) throw new Error("a list that is live still waits");
}

/** Save in the back-end: only there once something changed, asks before leaving, saves, and Undo puts back. */
async function saveFloats(page: Page) {
  const save = page.getByRole("button", { name: "Save", exact: true }), line = page.getByLabel("One line about it"), was = await line.inputValue();
  if (await save.count()) throw new Error("Save is there before anything changed");
  await line.fill("A line from the back-end");
  await page.getByText("Line about it", { exact: true }).waitFor({ timeout: 5_000 });
  await page.getByRole("link", { name: /^What is on it/ }).click();
  await page.getByText("Leave without saving?").waitFor({ timeout: 5_000 });
  await save.click();
  await page.getByText("Saved", { exact: true }).waitFor({ timeout: 10_000 });
  await save.waitFor({ state: "detached", timeout: 10_000 });
  await page.reload({ waitUntil: "networkidle" });
  if (await line.inputValue() !== "A line from the back-end") throw new Error("the line wasn't kept");
  await line.fill("Something else");
  await page.getByRole("button", { name: "Undo" }).last().click();
  if (await line.inputValue() !== "A line from the back-end") throw new Error("Undo left the change");
  await line.fill(was); await save.click(); await save.waitFor({ state: "detached", timeout: 10_000 });
}

/** The order of the first minutes in the back-end: one step down with the keys, saved and still there afterwards. */
async function orderStart(page: Page) {
  const rows = page.locator("main ol li:visible"), name = (i: number) => rows.nth(i).locator(".line-clamp-2").textContent();
  const [a, b] = [await name(0), await name(1)];
  await rows.nth(1).getByRole("button", { name: /^Move / }).press("ArrowUp");
  await page.getByText("Order saved").waitFor({ timeout: 10_000 });
  await page.reload({ waitUntil: "networkidle" });
  if (await name(0) !== b || await name(1) !== a) throw new Error("the order wasn't kept");
}

/** The page Search of the back-end: a list put first stands on top there and in the app. */
async function searchOrder(page: Page) {
  const rows = page.locator("main ul li a[href^='/admin/lists/']");
  // What everybody shares can still be empty right after a build without a database.
  for (let i = 0; i < 5 && (await rows.count()) < 2; i++) { await wait(1000); await page.reload({ waitUntil: "networkidle" }); }
  const second = (await rows.nth(1).textContent())!;
  await page.getByRole("button", { name: `Put ${second} first` }).first().click();
  await page.getByText(`${second} first`, { exact: true }).waitFor({ timeout: 10_000 });
  await page.reload({ waitUntil: "networkidle" });
  if (await rows.nth(0).textContent() !== second) throw new Error("the list didn't go first");
  await page.goto(`http://localhost:${APP}/explore?find=city`, { waitUntil: "networkidle" });
  const top = await page.getByRole("region", { name: "Lists" }).locator("li a:visible").first().textContent();
  if (!top?.includes(second)) throw new Error(`the app has ${top} on top`);
}

/** Things to tick on a long list before anything is typed, there and in another city. */
async function firstTicks(page: Page) {
  const [list, theme] = await page.evaluate(async (api) => {
    const get = async (q: string) => (await (await fetch(`${api}/rest/v1/${q}`, { headers: { apikey: "anon" } })).json())[0].id as number;
    return [await get("lists?slug=eq.mcdonalds&select=id"), await get("themes?key=eq.travel&select=id")];
  }, `http://localhost:${API}`);
  await page.evaluate((d) => localStorage.setItem("start", d), JSON.stringify({ themes: [theme], lists: [String(list)] }));
  // What everybody shares can still be empty right after a build without a database.
  const known = page.getByRole("heading", { name: /^Well known/ });
  for (let i = 0; i < 5 && !(await known.isVisible()); i++) {
    if (i) await wait(1000);
    await page.goto(`http://localhost:${APP}/start?step=ticks`, { waitUntil: "networkidle" });
  }
  await known.waitFor({ timeout: 10_000 });
  await page.getByRole("checkbox", { name: /^mcdonalds 7\b/i }).first().waitFor({ timeout: 10_000 });
  await page.getByRole("button", { name: /another city|^Choose a city/ }).click();
  // Before typing: the cities they ticked last.
  // Everything sam ticked has the same moment here, so any of those cities can be the last.
  await page.getByRole("button", { name: /^(cities|own)\S* \d+$/ }).first().waitFor({ timeout: 10_000 });
  await page.getByLabel("Another city").fill("cities 3");
  await page.getByRole("button", { name: "cities 3", exact: true }).click();
  await page.getByRole("heading", { name: /^In cities 3/ }).waitFor({ timeout: 10_000 });
  await page.getByRole("checkbox", { name: /^mcdonalds \d+/i }).first().click();
  await page.waitForFunction(() => Object.keys(JSON.parse(localStorage.getItem("start") ?? "{}").ticks ?? {}).length === 1, null, { timeout: 10_000 });
}

/** A search without an answer offers the map, and one form to add it by hand. */
async function addMissing(page: Page) {
  await page.getByRole("button", { name: /^Add a/ }).first().click();
  const box = page.locator("dialog[open]");
  // An address as a map gives it, with more words than ours has: what is there already comes up.
  await box.locator("input").first().fill("70 E Garfield Blvd, Chicago, IL 60615, United States");
  await box.getByText("70 E Garfield", { exact: true }).first().waitFor({ timeout: 10_000 });
  await box.locator("input").first().fill("nowhere at all");
  await box.getByRole("button", { name: "Search the map" }).waitFor({ timeout: 10_000 });
  await box.getByRole("button", { name: "Add it yourself" }).click();
  // Only the address here: the name of a branch is its street. Nothing can be added before it has a spot.
  await box.getByLabel("Address", { exact: true }).fill("Damrak 8, Amsterdam");
  await box.getByRole("button", { name: "Search the map" }).waitFor({ timeout: 10_000 });
  if (await box.getByRole("button", { name: /^Add this/ }).isEnabled()) throw new Error("it can be added without a spot");
  await box.getByRole("button", { name: "Point to it on the map" }).waitFor({ timeout: 10_000 });
}

/** A search on the page itself that finds nothing offers to add it: a village with lifts, out of our own file. */
async function addResort(page: Page) {
  await page.getByText("Nothing on this list with that name").first().waitFor({ timeout: 10_000 });
  await page.getByRole("button", { name: /^Add a/ }).first().click();
  const box = page.locator("dialog[open]");
  await box.getByRole("button", { name: "Add Kirchberg in Tirol" }).click();
  // It is on the page then, and the pop-up is gone.
  await page.locator("main:visible").getByRole("link", { name: /^Kirchberg in Tirol/ }).first().waitFor({ timeout: 10_000 });
}

/** A bird has no spot: one out of our own file with a tap, and any other by the name somebody typed. No map. */
async function addBird(page: Page) {
  await page.getByRole("button", { name: "Add an animal" }).first().click();
  const box = page.locator("dialog[open]"), field = box.locator("input[type=search]");
  await field.fill("pied kingfisher");
  await box.getByRole("button", { name: "Add Pied kingfisher" }).click();
  await box.getByRole("button", { name: "Done, 1 added" }).waitFor({ timeout: 10_000 });
  await field.fill("blue swan");
  await box.getByRole("button", { name: "Add \u201cBlue swan\u201d" }).click();
  await box.getByRole("button", { name: "Done, 2 added" }).waitFor({ timeout: 10_000 });
  if (await box.getByText(/map|Add it yourself/).count()) throw new Error("a map is asked for");
}

/** So has a musical, a film or a car: whatever our names don't have goes on as typed. */
const addNamed = (word: string, typed: string) => async (page: Page) => {
  await page.getByRole("button", { name: `Add ${word}` }).first().click();
  const box = page.locator("dialog[open]");
  await box.locator("input[type=search]").fill(typed);
  await box.getByRole("button", { name: `Add \u201c${typed}\u201d` }).click();
  await box.getByRole("button", { name: "Done, 1 added" }).waitFor({ timeout: 10_000 });
};

/** Of a car we also ask the make, out of those we have, and never as a must. */
async function addCar(page: Page) {
  await page.getByRole("button", { name: "Add a car" }).first().click();
  const box = page.locator("dialog[open]");
  await box.locator("input[type=search]").fill("spyker C8");
  await box.getByRole("button", { name: "Add \u201cspyker C8\u201d" }).click();
  await box.getByRole("button", { name: "Make", exact: true }).click();
  await box.getByRole("button", { name: /^Citroën$/i }).click();
  await box.getByRole("button", { name: "Add this car" }).click();
  await box.getByRole("button", { name: "Done, 1 added" }).waitFor({ timeout: 10_000 });
}

/** A list that takes nothing says why, and brings what was typed to the pop-up behind the plus: from the page, and from its own pop-up. */
const logAnyway = (why: string | null) => async (page: Page) => {
  if (!why) {
    await page.getByRole("button", { name: /^Add a/ }).first().click();
    await page.locator("dialog[open] input[type=search]").fill("zaanse schans");
  } else await page.getByText(why).first().waitFor({ timeout: 10_000 });
  await page.getByRole("button", { name: "Log it anyway" }).click();
  const field = page.getByRole("dialog", { name: "Log something" }).getByRole("searchbox");
  await field.waitFor({ timeout: 10_000 });
  if (!/^zaanse/.test(await field.inputValue())) throw new Error("what was typed did not come along");
  await page.getByRole("button", { name: /^Add zaanse.* yourself/ }).waitFor({ timeout: 10_000 });
};

const SHOWS = `Musical,Date,Stars,Theatre
Hamilton,20/10/2025,5,Victoria Palace
Wicked,1/2/2024,4,
Six,9/2/2025,4,
Cabaret,14/6/2025,3,Kit Kat Club
Les Mis,11/1/2026,5,
Rocky,5/5/2023,3,
Come From Away,3/9/2022,5,
`;
/** Behind the plus: a file of musicals goes straight into ours, asks what comes close, and Undo takes it back. */
async function bringMany(page: Page) {
  await page.locator("[data-log]:visible").first().click();
  await page.getByRole("button", { name: /Bring in a lot at once/ }).click();
  await page.locator('dialog[open] input[type="file"]').setInputFiles({ name: "Theatre log.csv", mimeType: "text/csv", buffer: Buffer.from(SHOWS) });
  await page.getByText("6 we have, 1 is new").first().waitFor({ timeout: 10_000 });
  await page.getByRole("button", { name: "Change", exact: true }).click();
  await page.getByRole("radio", { name: /A new list of your own/ }).click();
  await page.getByRole("button", { name: "Done", exact: true }).last().click();
  await page.getByText("A new list, only you see it").waitFor({ timeout: 10_000 });
  await page.getByRole("button", { name: "Change", exact: true }).click();
  await page.getByRole("radio", { name: /^Musicals/ }).click();
  await page.getByRole("button", { name: "Done", exact: true }).last().click();
  await page.getByText("6 we have, 1 is new").first().waitFor({ timeout: 10_000 });
  await page.getByRole("button", { name: "Add 7" }).click();
  await page.getByRole("heading", { name: "Are these the same?" }).waitFor({ timeout: 10_000 });
  if ((await page.getByRole("checkbox", { name: /^Les Mis is/ }).getAttribute("aria-checked")) !== "true" || (await page.getByRole("checkbox", { name: /^Rocky is/ }).getAttribute("aria-checked")) !== "false") throw new Error("the wrong ones are ticked");
  await page.getByRole("button", { name: "Add 7" }).last().click();
  await page.waitForURL(/\/l\/musicals$/, { timeout: 15_000 });
  await page.locator("main").getByText("Come From Away").first().waitFor({ timeout: 10_000 });
  await page.getByRole("button", { name: "Undo" }).click();
  await page.getByText("All of it is taken back").waitFor({ timeout: 10_000 });
  await page.locator("main").getByText("Come From Away").first().waitFor({ state: "detached", timeout: 10_000 });
}
const LETTERBOXD = {
  "diary.csv": "Date,Name,Year,Letterboxd URI,Rating,Rewatch,Tags,Watched Date\n2020-02-10,Parasite,2019,https://boxd.it/2,4.5,,,2020-02-09\n2024-05-10,Parasite,2019,https://boxd.it/3,5,Yes,,2024-05-09\n2024-06-10,Our Camping Film,2020,https://boxd.it/5,4,,,2024-06-09",
  "reviews.csv": "Date,Name,Year,Letterboxd URI,Rating,Rewatch,Review,Tags,Watched Date\n2020-02-10,Parasite,2019,https://boxd.it/2,4.5,,What a house,,2020-02-09",
  "watched.csv": "Date,Name,Year,Letterboxd URI\n2020-02-10,Parasite,2019,https://boxd.it/2\n2020-02-10,Chernobyl,2019,https://boxd.it/7\n2020-02-10,The Conformist,1970,https://boxd.it/4",
  "watchlist.csv": "Date,Name,Year,Letterboxd URI\n2020-02-10,Seven Samurai,1954,https://boxd.it/6",
  "lists/rainy-days.csv": "Letterboxd list export v7\nDate,Name,Tags,URL,Description\n2024-01-02,Rainy days,,https://boxd.it/l,\n\nPosition,Name,Year,URL,Description\n1,Parasite,2019,https://boxd.it/x,\n2,Memories of Murder,2003,https://boxd.it/y,With tea",
};
/** Behind the plus: everything of Letterboxd in one file, with a short series among the films, with switches for what comes along (Alex, 2 Jan 2027). */
async function fromLetterboxd(page: Page) {
  const file = { name: "letterboxd-sam.zip", mimeType: "application/zip", buffer: Buffer.from(zipSync(Object.fromEntries(Object.entries(LETTERBOXD).map(([k, v]) => [k, strToU8(v)])))) };
  await page.locator("[data-log]:visible").first().click();
  await page.getByRole("button", { name: /Bring in a lot at once/ }).click();
  await page.getByRole("button", { name: "From Letterboxd, Goodreads or another app" }).click();
  await page.getByRole("button", { name: "Letterboxd", exact: true }).click();
  await page.getByText("Tap Export your data").waitFor();
  await page.locator('dialog[open] input[type="file"]').setInputFiles(file);
  const row = (name: RegExp) => page.getByRole("switch", { name });
  for (const [name, on] of [[/^4 films you saw/, "true"], [/^1 on your watchlist/, "true"], [/^1 review/, "true"], [/^1 list/, "false"]] as const)
    if ((await row(name).getAttribute("aria-checked", { timeout: 10_000 })) !== on) throw new Error(`${name} is not ${on}`);
  await row(/^1 list/).click();
  await page.getByRole("button", { name: "Add to Films" }).click();
  await page.getByText("5 and 1 list added").waitFor({ timeout: 15_000 });
  await page.waitForURL(/\/l\/films$/, { timeout: 15_000 });
  for (const name of ["The Conformist", "Our Camping Film"]) await page.locator("main:visible").getByText(name).first().waitFor({ timeout: 10_000 });
  await page.getByRole("button", { name: "Undo" }).click();
  await page.getByText("All of it is taken back").waitFor({ timeout: 10_000 });
  await page.locator("main:visible").getByText("Our Camping Film").first().waitFor({ state: "detached", timeout: 10_000 });
}
const LIKED = "1. Parasite (9)\n2. Memories of murders (8)\n3. Seven samurai (7)\n4. Il conformista (6.5)\n5. Past lives (6.5)\n6. King of comedy (3)\n7. Left-hand girl (7.5)\n8. Our Holiday Film (8)";
/** A list out of Notes with a score behind each title, pasted on Films: read apart, all ticked, and what comes close is asked (Alex, 1 Jan 2027). */
/** The card to bring in a list is only there the first time somebody opens a catalogue without anything logged. */
async function cardOnce(page: Page) {
  const card = page.locator("main").getByRole("button", { name: /^Bring in a lot at once/ });
  await card.waitFor({ timeout: 10_000 });
  await page.waitForFunction(() => localStorage.getItem("paste-seen"), null, { timeout: 10_000 });
  await card.click();
  await page.locator("dialog[open] textarea").waitFor({ timeout: 10_000 });
  await page.reload({ waitUntil: "networkidle" });
  if (await card.count()) throw new Error("the card is there a second time");
}
async function pasteFilms(page: Page) {
  await page.getByRole("button", { name: "Add a film" }).first().click();
  await page.getByRole("button", { name: "Paste a list", exact: true }).click();
  const box = page.locator("dialog[open]").last();
  await box.locator("textarea").fill(LIKED);
  await box.getByRole("button", { name: "Next" }).click();
  await page.getByText("6 found, 2 to check").waitFor({ timeout: 10_000 });
  await page.getByText("They all have stars").waitFor();
  await page.getByRole("button", { name: "Add 8" }).click();
  await page.getByRole("heading", { name: "Are these the same?" }).waitFor({ timeout: 10_000 });
  await page.getByRole("button", { name: "Add 8" }).last().click();
  await page.getByText("8 added").waitFor({ timeout: 15_000 });
  await page.locator("main").getByText("The Conformist").first().waitFor({ timeout: 10_000 });
  await page.getByRole("button", { name: "Undo" }).click();
  await page.getByText("All of it is taken back").waitFor({ timeout: 10_000 });
}
/** "Musicals I've seen" needs no list of your own. */
async function logThere(page: Page) {
  await page.getByLabel("Name of your list").fill("Musicals I\u2019ve seen");
  await page.getByText("Log these in Musicals").waitFor({ timeout: 10_000 });
  await page.getByRole("button", { name: "Yes", exact: true }).click();
  await page.waitForURL(/\/l\/musicals$/, { timeout: 15_000 });
}
/** A list for everyone: the pop-up asks what others see, all of it is kept, and the list then offers notes and photos. */
async function forEveryone(page: Page) {
  await page.getByLabel("Name of your list").fill("Amsterdam on a rainy day");
  await page.getByLabel(/^Add things to the list/).fill("The little reading room");
  await page.getByRole("button", { name: /^Add .*The little reading room/ }).click();
  await page.getByText("1 on your list").waitFor({ timeout: 15_000 });
  await page.getByRole("button", { name: /^Who sees it/ }).click();
  const box = page.locator("dialog[open]").last();
  await box.getByRole("radio", { name: /^Everyone/ }).click();
  await box.getByLabel("One line about it").fill("Where it stays dry");
  await box.getByText("Advanced settings").click();
  await box.getByRole("switch", { name: "I\u2019m paid for this list" }).click();
  await box.getByLabel("A tick means").selectOption("seen");
  await box.getByRole("button", { name: "Done", exact: true }).click();
  await page.getByRole("button", { name: "Make the list" }).click();
  await page.waitForURL(/\/l\/amsterdam-on-a-rainy-day/, { timeout: 15_000 });
  for (const t of ["Everyone can find it now", "Where it stays dry", "Sponsored", "seen"]) await page.locator("main:visible").getByText(t).first().waitFor({ timeout: 10_000 });
  await page.getByRole("link", { name: "Notes and photos" }).click();
  await page.waitForURL(/\/make\/\d+$/, { timeout: 15_000 });
  // An older list asks the same when it goes to everyone, and keeps what it has.
  await page.goto(`${page.url()}?tab=people`, { waitUntil: "networkidle" });
  const who = page.getByRole("radiogroup", { name: "Who sees it" });
  await who.locator("label:visible", { hasText: "Only me" }).first().click();
  await page.getByText("Only you see it now").first().waitFor({ timeout: 10_000 });
  await who.locator("label:visible", { hasText: "Everyone" }).first().click();
  await box.getByLabel("One line about it").waitFor({ timeout: 10_000 });
  if ((await box.getByLabel("One line about it").inputValue()) !== "Where it stays dry") throw new Error("the line is gone");
  await box.getByLabel("One line about it").fill("Dry all day");
  await box.getByRole("button", { name: "Done", exact: true }).click();
  await box.waitFor({ state: "hidden", timeout: 10_000 });
  await page.waitForTimeout(1500);
  await page.reload({ waitUntil: "networkidle" });
  await page.goto(page.url().replace("people", "settings"), { waitUntil: "networkidle" });
  await page.getByRole("button", { name: /Dry all day/ }).waitFor({ timeout: 10_000 });
}
/** A name from a file: without Wikidata nothing is filled in, so it is answered by hand. */
async function mergeShows(page: Page) {
  await page.getByText("Merge with Musicals").waitFor({ timeout: 10_000 });
  await page.getByRole("button", { name: "Look", exact: true }).click();
  const box = page.locator("dialog[open]").last();
  await box.getByText(/we have, 1 is new/).waitFor({ timeout: 10_000 });
  await box.getByRole("button", { name: "Merge", exact: true }).click();
  // "Les Mis" is asked first.
  await page.getByText("Are these the same?").waitFor({ timeout: 10_000 });
  await page.locator("dialog[open]").last().getByRole("button", { name: "Merge", exact: true }).click();
  await page.waitForURL(/\/l\/musicals/, { timeout: 15_000 });
  await page.locator("main:visible").getByText("Our Village Show").first().waitFor({ timeout: 10_000 });
  // An old link leads on, and all of it comes back.
  await page.getByRole("button", { name: "Undo", exact: true }).click();
  await page.waitForURL(/theatre-nights/, { timeout: 15_000 });
  await page.getByRole("link", { name: /^Les Mis\b(?!é)/ }).first().waitFor({ timeout: 10_000 });
}

async function newNames(page: Page) {
  await page.getByRole("button", { name: /^Missing/ }).click();
  await page.getByRole("button", { name: /^Waitress: / }).click();
  await page.getByRole("radio", { name: "Add to Musicals" }).click();
  await page.getByRole("button", { name: "Done", exact: true }).click();
  await page.getByRole("button", { name: "Save 1" }).click();
  await page.getByText("Saved", { exact: true }).waitFor({ timeout: 10_000 });
}

/** What people typed when they logged: the clear ones are filled in, the other is chosen from what is there. */
async function typedAnswers(page: Page) {
  await page.getByRole("button", { name: /^Answers/ }).click();
  await page.getByRole("button", { name: "GA: same as General Admission" }).waitFor({ timeout: 10_000 });
  await page.getByRole("button", { name: "Dress circel: same as Dress circle" }).waitFor();
  await page.getByRole("button", { name: "Circle: Choose" }).click();
  const box = page.locator("dialog[open]");
  await box.getByRole("radiogroup", { name: "Comes close" }).getByRole("radio", { name: "Upper circle" }).click();
  await box.getByRole("button", { name: "Same as Upper circle" }).click();
  await page.getByRole("button", { name: "Save 3" }).click();
  await page.getByText("3 saved").waitFor({ timeout: 10_000 });
  await page.getByText("No new answers.").waitFor({ timeout: 10_000 });
}

/** Two edits to one thing go in one go, stay when the pop-up closes, and are answered on one card. */
async function severalEdits(page: Page) {
  const box = page.locator("dialog[open]"), open = async () => { await page.getByRole("button", { name: /^More about/ }).first().click(); await page.getByText("Suggest an edit").first().click(); };
  await open();
  await box.getByRole("button", { name: /^Name/ }).click();
  await box.getByLabel("Name", { exact: true }).fill("Better name");
  await box.getByRole("button", { name: "Other names" }).click();
  await box.getByRole("textbox", { name: "Other names" }).fill("Old name");
  await page.keyboard.press("Escape");
  await open();
  await box.getByRole("button", { name: "Send 2 edits" }).click();
  await box.getByText("Thank you").waitFor({ timeout: 10_000 });
  await page.goto(`http://localhost:${APP}/admin`, { waitUntil: "networkidle" });
  await page.getByRole("button", { name: /^Things/ }).click();
  await page.getByLabel("Use the name").uncheck();
  await page.getByRole("button", { name: /^Use 1, decline 1/ }).click();
  await page.getByText("Used 1 of 2").waitFor({ timeout: 10_000 });
  await page.goto(`http://localhost:${APP}/suggestions`, { waitUntil: "networkidle" });
  await page.getByText("Not used").waitFor({ timeout: 10_000 });
}

/** What somebody added goes on the list for everybody. */
async function missing(page: Page) {
  await page.getByRole("button", { name: /^Missing/ }).click();
  await page.getByRole("button", { name: "Put it on the list" }).click();
  await page.getByText(/Muntplein 9 is on/).waitFor({ timeout: 10_000 });
}

/** The second time a page opens, its last version is there first, and the real one takes its place (src/lib/last-page.ts). */
async function lastVersions(browser: Browser, pages: string[]): Promise<string[]> {
  const sam = PEOPLE[0]!, context = await browser.newContext({ viewport: { width: 390, height: 844 } }), bad: string[] = [];
  await context.route((u) => u.hostname !== "localhost", (r) => r.abort());
  const session = { access_token: token("authenticated", sam.id), refresh_token: "r", token_type: "bearer", expires_in: 3e6, expires_at: 2e9, user: userOf(sam.id) };
  await context.addCookies([{ name: "sb-localhost-auth-token", value: `base64-${b64(session)}`, url: `http://localhost:${APP}` }]);
  // Remembers whether a box was filled, because the real page can be there before this looks.
  await context.addInitScript(`let fill;Object.defineProperty(window,"fillPage",{get:()=>fill,set:(f)=>{fill=(b,p,a)=>{f(b,p,a);if(b.hasAttribute("data-last"))window.sawLast=true}}})`);
  const page = await context.newPage();
  for (const at of pages) {
    try {
      await page.goto(`http://localhost:${APP}${at}`, { waitUntil: "networkidle" });
      await page.waitForFunction(() => localStorage.getItem(`page:${location.pathname}`), null, { timeout: 10_000 });
      await page.goto(`http://localhost:${APP}${at}`, { waitUntil: "networkidle" });
      if (!(await page.evaluate("window.sawLast === true"))) bad.push(`${at}: its last version didn't show`);
      await page.waitForFunction(() => !document.querySelector("[data-last]"), null, { timeout: 10_000 });
    } catch (e) {
      bad.push(`the last version of ${at}: ${(e as Error).message.split("\n")[0]}`);
    }
  }
  await context.close();
  return bad;
}

const running: ChildProcess[] = [];
let api: http.Server | undefined, browser: Browser | undefined;
try {
  const { lists, things, edit, place } = await makeDatabase();
  const url = new URL(SERVER);
  running.push(spawn(POSTGREST, [], { stdio: "ignore", env: {
    ...process.env, PGRST_DB_URI: `postgres://authenticator:test@${url.host}/${DB}`, PGRST_DB_SCHEMAS: "public", PGRST_DB_EXTRA_SEARCH_PATH: "public, extensions",
    PGRST_DB_ANON_ROLE: "anon", PGRST_DB_MAX_ROWS: "1000", PGRST_JWT_SECRET: SECRET, PGRST_SERVER_PORT: String(REST), PGRST_LOG_LEVEL: "crit",
  } }));
  api = standIn();
  await until(`http://127.0.0.1:${REST}/lists?limit=1`);
  running.push(spawn(process.execPath, ["node_modules/next/dist/bin/next", "start", "-p", String(APP)], { cwd: root, stdio: ["ignore", "ignore", "inherit"] }));
  await until(`http://localhost:${APP}/login`);
  browser = await chromium.launch(process.env.CHROME ? { executablePath: process.env.CHROME } : { channel: "chrome" });

  const everybody = ["/", "/explore", "/explore?tab=popular", "/explore?theme=travel", "/explore?find=", "/explore?find=stadiums", "/explore?find=ferrari", "/explore?find=amsterdam", "/explore?find=venues", "/explore?find=made-up+area+4", "/l/ski-resorts?fact=ski_areas:made-up%20area%204", "/l/ski-resorts/ski_areas:made-up%20area%204", "/explore?find=nothing+like+this", "/u/sam", "/start", "/start?step=examples", "/start?step=own", "/login", "/privacy", "/terms",
    ...lists.filter((l) => !l.startsWith("own")).map((l) => `/l/${l}`), ...things.map((t) => `/e/${t}`), `/l/cars?fact=${encodeURIComponent("make:citroën")}`, `/l/cars/make:${encodeURIComponent("citroën")}`, "/l/cars/nothing",
    `/l/stadiums/${place}`, "/sam/l/own-public", "/sam/l/own-visual", `/s/${SECRET_LINK}`, "/i/nothing", "/l/own-public/picture", `/s/${SECRET_LINK}/picture`, "/u/sam/card", "/u/sam/picture", "/u/sam/picture?look=light"];
  const signedIn = [...everybody.filter((p) => p !== "/login"), "/?edit=1", /* The pop-up behind the plus. */ "/?log=1", "/explore?tab=friends", "/explore?tab=nearby",
    "/diary", "/later", "/later?c=stadium", "/friends", "/notifications", "/settings", "/suggestions", "/make", "/made", "/?show=travel,sports", "/side", "/side/made", "/notifications/list"];
  const admin = ["/l/own", "/l/finish/badge", "/u/sam?look=1", "/u/sam?look=friends", "/u/sam?edit=1", ...edit.flatMap((e) => [`/make/${e}`, `/make/${e}?tab=settings`, `/make/${e}?tab=people`, `/make/${e}/followers`, `/make/${e}/preview`, `/make/${e}/story?kind=boxes`]), "/admin", "/admin/lists", "/admin/lists?theme=sports&shown=badge&q=a", "/admin/lists/1", "/admin/lists/1?tab=things", "/admin/lists/new", "/admin/things",
    `/admin/things/${things[0]}`, "/admin/categories", "/admin/categories/city", "/admin/history", "/admin/history?about=lists&q=a", "/admin/health", "/admin/things?missing=whs.year", "/admin/lists?f=missed", "/admin/lists?f=popular", "/admin/lists?f=start", "/admin/lists?f=search", "/admin/lists?f=search&q=ferrari", "/admin/lists?f=search&q=nothing+like+this", "/admin/lists?f=alone", "/admin/drafts/1"];
  const outside = ["films", "stadiums", "festivals", "cars", "countries", `stadiums/${place}`];
  const bad: string[] = [...(await act(browser, "signing in with a code", "/login", codeSignsIn(PEOPLE[1]!, /:\d+\/$/), null)), ...(await act(browser, "a first time with a code", "/login", codeSignsIn(MIA, /\/start$/), null)), ...(await act(browser, "a name after the code", "/login", codeSignsIn(KIM, /\/start$/, "Kim Smit"), null)), ...(await act(browser, "a photo and username later", "/", laterOnHome, KIM)), ...(await act(browser, "a name on Home", "/", nameOnHome, LEE)), ...(await act(browser, "saving a list inside Instagram", "/l/festivals", insideInstagram, null)), ...(await act(browser, "arriving signed in from Instagram", "/l/ski-resorts", arrivesSignedIn, PEOPLE[1])), ...(await act(browser, "signing up", "/", signingUp, null)), ...(await act(browser, "the order when signing up", "/admin/lists?f=start&t=sports", orderStart)), ...(await act(browser, "the order of a search", "/admin/lists?f=search&q=city", searchOrder)), ...(await act(browser, "several lists live in one go", "/admin", severalLive)), ...(await act(browser, "saving a list in the back-end", "/admin/lists/1", saveFloats)), ...(await act(browser, "ticks that skip the first minutes", "/l/festivals", ticksSkipStart, null)), ...(await act(browser, "sliding a log off", "/l/festivals", slideOff)), ...(await act(browser, "removing all ticks", "/l/books", allTicksOff)), ...(await Promise.all(outside.map((l) => act(browser!, "ticking without an account", `/l/${l}`, openTick, null)))).flat(), ...(await act(browser, "ticking a long part without an account", "/l/mcdonalds", partTick(`/l/mcdonalds/${place}`), null)),
    ...(await act(browser, "a star that was lost", "/l/stars?all=1", lostStar)), ...(await act(browser, "a new version of a list", "/l/yearly", newVersion)),
    ...(await act(browser, 'searching in "Add a"', "/l/mcdonalds", addSearch)), ...(await act(browser, "the pencil", "/l/stadiums", pencil)), ...(await act(browser, "the venue of a concert", "/l/artists", venueAtOnce)), ...(await act(browser, "a lap time", "/l/karting", typedTime("sec", "45312", "0 45 312"))), ...(await act(browser, "a lap on a track somebody drove", "/l/tracks", typedTime("min", "83214", "8 32 14"))), ...(await act(browser, "a finish time", "/l/runs", typedTime("h", "35820", "3 58 20"))), ...(await act(browser, "the theatre of a musical", "/explore", theatreAtOnce)), ...(await act(browser, "following after a tick", "/l/ranked", followAfter)), ...(await act(browser, "a row that stays where it is", "/l/ski-resorts?all=1", staysPut)), ...(await act(browser, "finishing a list", "/l/finish", finishList)), ...(await act(browser, "pulling a row aside", "/l/stadiums", pullAside)),
    ...(await act(browser, "closing a row", "/l/stadiums", closeTheRow)), ...(await act(browser, "from Explore to a list and back", "/explore", straightToList, null)), ...(await act(browser, "following without a tick", "/sam/l/own-public", followFirst, null)), ...(await act(browser, "an invitation", `/i/${INVITE}`, invited, null)), ...(await act(browser, "what friends see", "/settings#friends", whoSees)), ...(await act(browser, "hiding a list", "/l/stadiums", hideOne)), ...(await act(browser, "the bell", "/", theBell)), ...(await act(browser, "swiping a list away", "/", swipeAway)), ...(await act(browser, "adding what is missing", "/l/mcdonalds", addMissing)), ...(await act(browser, "adding a ski resort", "/l/ski-resorts?q=kirchberg", addResort)), ...(await act(browser, "a closed list", "/l/heritage?q=zaanse", logAnyway("Only UNESCO\u2019s own sites are on this list"))), ...(await act(browser, "the pop-up of a closed list", "/l/stadiums", logAnyway(null))), ...(await act(browser, "the number beside To review", "/admin/things", waiting)), ...(await act(browser, "the first ticks", "/start", firstTicks)), ...(await act(browser, "To review, Missing", "/admin", missing)),
    ...(await act(browser, "bringing in a file behind the plus", "/explore", bringMany)), ...(await act(browser, "bringing in Letterboxd", "/explore", fromLetterboxd)), ...(await act(browser, "pasting films with a score", "/l/films?filter=logged", pasteFilms)), ...(await act(browser, "the card to paste a list", "/l/films", cardOnce, PEOPLE[1])), ...(await act(browser, "logging a list in ours", "/make", logThere)), ...(await act(browser, "a new list for everyone", "/make", forEveryone)), ...(await act(browser, "names from a file", "/admin", newNames)), ...(await act(browser, "To review, Answers", "/admin", typedAnswers)), ...(await act(browser, "suggesting several edits", `/e/${things[0]}`, severalEdits)), ...(await act(browser, "merging a list", "/l/theatre-nights", mergeShows)), ...(await act(browser, "adding an animal", "/l/birds?filter=logged", addBird)), ...(await act(browser, "adding a musical by name", "/l/musicals?filter=logged", addNamed("a musical", "The Village Show"))), ...(await act(browser, "adding a film by name", "/l/films?filter=logged", addNamed("a film", "Our Holiday Film"))), ...(await act(browser, "adding a car by name", "/l/cars?filter=logged", addCar)),
    ...(await lastVersions(browser, ["/l/stadiums", `/e/${things[0]}`, "/explore", "/u/sam", "/diary"]))];
  let opened = 0;
  for (const phone of [true, false]) {
    for (const [i, pages] of [[...signedIn, ...admin], signedIn, [...everybody, /* Its maker and their friends go on from it. */ `/i/${INVITE}`]].entries()) {
      // The new person can't open somebody's private list, and its maker goes from the secret link to the list itself. Without an account Home leads to /start.
      const lists = pages.filter((p) => p !== (i === 0 ? `/s/${SECRET_LINK}` : "/l/own") && !(p === "/" && !PEOPLE[i]));
      // Explore with the map on as well.
      const mine = [...lists, ...lists.filter((p) => p.startsWith("/explore")).map((p) => `${p}${p.includes("?") ? "&" : "?"}map=1`)];
      bad.push(...(await open(browser, PEOPLE[i], phone, mine)));
      opened += mine.length;
    }
  }
  for (const line of new Set(bad)) console.error(`BROKEN  ${line}`);
  for (const line of new Set(refused)) console.error(`REFUSED ${line}`);
  console.log(`${opened} pages opened, ${new Set(bad).size} broken, ${new Set(refused).size} questions refused by the database`);
  if (bad.length || refused.length) process.exitCode = 1;
} finally {
  await browser?.close();
  for (const p of running) p.kill();
  api?.close();
  await onServer(`drop database if exists ${DB} with (force)`);
}
