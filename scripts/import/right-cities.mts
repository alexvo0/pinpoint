import { readFile } from "node:fs/promises";
import path from "node:path";
import { Client } from "pg";
import { allMigrations, connection } from "./connection.mts";
import { Steps } from "./load.mts";

/**
 * Counties, districts and ancient cities that stood in as a city go into the city people mean ("Yes, one big city", Alex,
 * 30 December 2026): "Kadıköy" into Istanbul, "Hispalis" into Seville. The pairs are in right-cities.tsv. Each merge is
 * written down as one of the back-end, and can be undone there.
 *
 *   node scripts/import/right-cities.mts                          says what is still to do, changes nothing
 *   node scripts/import/right-cities.mts --apply --most 5         does five steps and stops
 *   node scripts/import/right-cities.mts --apply --minutes 30     goes on until done, or for half an hour
 *
 * By hand and in a quiet hour: a step counts whole countries again. As one migration it took over five minutes and made
 * searching slow, so now a step is one city with at most PER_STEP of its districts, in a transaction of its own, and the
 * database rests after it for as long as it worked. Stopped halfway it goes on where it was: what was merged is left out.
 */
const PER_STEP = 4;

export interface RightCity {
  qid: string;
  name: string;
  lat: string;
  lng: string;
  olds: string[];
}

export async function rightCities(): Promise<RightCity[]> {
  const text = await readFile(path.join(import.meta.dirname, "right-cities.tsv"), "utf8");
  const lines = text.split("\n").filter((line) => line && !line.startsWith("#")).slice(1);
  return lines.map((line) => {
    const [qid, name, lat, lng, olds] = line.split("\t");
    return { qid, name, lat, lng, olds: olds ? olds.split(" ") : [] };
  });
}

/** What is still to do, in steps: names first, then the cities with little to merge. */
export async function stepsToDo(db: Client, cities: RightCity[]): Promise<RightCity[]> {
  const { rows } = await db.query<{ key: string; name: string; byHand: boolean }>(`
    select e.natural_key as key, e.canonical_name as name, e.overrides ? 'name'
      or exists (select 1 from public.catalogue_edits c where c.entity_id = e.id and c.action = 'edit_entity') as "byHand" from public.entities e join public.entity_types t on t.id = e.entity_type_id and t.key = 'city'
    where e.source = 'wikidata' and e.natural_key = any($1) and e.status in ('active', 'unchecked')
      and not exists (select 1 from public.entity_merges m where m.merged_id = e.id)`, [cities.flatMap((city) => [city.qid, ...city.olds])]);
  const names = new Map(rows.map((row) => [row.key, row]));
  const todo: RightCity[] = [];
  for (const city of cities) {
    if (city.olds.length === 0) {
      const now = names.get(city.qid);
      if (now && !now.byHand && now.name !== city.name) todo.push(city);
      continue;
    }
    const olds = city.olds.filter((qid) => names.has(qid));
    for (let at = 0; at < olds.length; at += PER_STEP) todo.push({ ...city, olds: olds.slice(at, at + PER_STEP) });
  }
  return todo.sort((a, b) => a.olds.length - b.olds.length);
}

/** One step. Gives back the things to work out again. */
export async function putRight(db: Client, city: RightCity): Promise<string[]> {
  if (city.olds.length === 0) {
    await db.query(`
      with old as (
        select e.id, e.canonical_name, e.overrides from public.entities e join public.entity_types t on t.id = e.entity_type_id and t.key = 'city'
        where e.source = 'wikidata' and e.natural_key = $1
      ), noted as (
        select public.note_edit('edit_entity', id, null, $2, 'Name', jsonb_build_object('fields', jsonb_build_object('name', canonical_name), 'overrides', overrides)) from old
      ), called as (
        insert into public.entity_aliases (entity_id, alias, source) select id, canonical_name, 'pinpoint' from old on conflict do nothing
      )
      update public.entities e set canonical_name = $2, slug = public.slugify($2), overrides = e.overrides || jsonb_build_object('name', old.canonical_name)
      from old where e.id = old.id and (select count(*) from noted) > 0`, [city.qid, city.name]);
    return [];
  }
  const { rows: olds } = await db.query<{ id: string }>(`
    select e.id from public.entities e join public.entity_types t on t.id = e.entity_type_id and t.key = 'city'
    where e.source = 'wikidata' and e.natural_key = any($1) order by e.id`, [city.olds]);
  const ids = olds.map((row) => row.id);
  const find = `select public.resolve_entity(e.id) as id from public.entities e join public.entity_types t on t.id = e.entity_type_id and t.key = 'city'
    where e.source = 'wikidata' and e.natural_key = $1`;
  let into = (await db.query<{ id: string }>(find, [city.qid])).rows[0]?.id;
  const touched: string[] = [];
  if (!into) {
    into = (await db.query<{ id: string }>(`
      insert into public.entities (entity_type_id, canonical_name, slug, source, source_ref, natural_key, lat, lng, attributes)
      select t.id, $2, public.slugify($2), 'wikidata', 'https://www.wikidata.org/wiki/' || $1, $1, $3, $4, jsonb_build_object('wikidata', $1::text)
      from public.entity_types t where t.key = 'city' returning id`, [city.qid, city.name, city.lat, city.lng])).rows[0].id;
    await db.query(`insert into public.containment_edges (child_id, parent_id, kind)
      select $1, parent_id, kind from public.containment_edges where child_id = $2 on conflict do nothing`, [into, ids[0]]);
    touched.push(into);
  }
  const { rows } = await db.query<{ ids: string[] }>("select public.merge_places($1::bigint[], $2) as ids", [ids, into]);
  return [...touched, ...rows[0].ids];
}

if (process.argv[1] === import.meta.filename) {
  const after = (name: string) => (process.argv.includes(name) ? Number(process.argv[process.argv.indexOf(name) + 1]) : Infinity);
  const apply = process.argv.includes("--apply");
  const until = Date.now() + after("--minutes") * 60_000;
  const db = new Client(await connection());
  await db.connect();
  try {
    if (apply) await allMigrations(db);
    const todo = await stepsToDo(db, await rightCities());
    console.log(`${todo.length} steps to do, ${todo.reduce((sum, city) => sum + city.olds.length, 0)} places to merge`);
    if (apply) {
      const steps = new Steps(db, true);
      await steps.start();
      let done = 0;
      try {
        for (const city of todo.slice(0, Math.min(todo.length, after("--most")))) {
          if (Date.now() > until) break;
          const from = Date.now();
          await steps.one(async () => {
            const ids = await putRight(db, city);
            await db.query("insert into touched select distinct unnest($1::bigint[])", [ids]);
          });
          done++;
          console.log(`${city.name}: ${city.olds.length || "name"}, ${Date.now() - from} ms with the rest after it`);
        }
      } finally {
        await steps.end();
      }
      console.log(`${done} steps done, ${todo.length - done} left`);
    }
  } finally {
    await db.end();
  }
}
