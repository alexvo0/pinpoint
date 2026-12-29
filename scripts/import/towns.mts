import { setTimeout as sleep } from "node:timers/promises";
import { Client } from "pg";
import { allMigrations, connection } from "./connection.mts";
import { cityBy, textsOf, townsOf, type Building, type City } from "./town-of.mts";

/**
 * The town of every building that is linked to no city of ours, from Wikidata (CC0), so each row of a list of buildings says
 * its town ("Liverpool" for Anfield) and not now and then its country. It only fills in `attributes.city`, the words below
 * the name: nothing is ticked by it. What the back-end changed or took off stays, and so does what is there already.
 *   node scripts/import/towns.mts          (DATABASE_URL; without --apply it only shows what it found)
 */
const BUILDINGS = ["stadium", "museum", "castle", "cathedral", "zoo", "theme_park", "wonder"];
const STEP = 200, REST_MS = 500;

const apply = process.argv.includes("--apply"), db = new Client(await connection());
await db.connect();
try {
  await allMigrations(db);
  // Never beside a load of a list, which writes the same things on a small machine (Steps in load.mts takes the same turn).
  if (apply) while (!(await db.query("select pg_try_advisory_lock(hashtext('catalogue-load')) as yes")).rows[0].yes) await sleep(5_000);
  const country = (id: string) => `(select min(c.natural_key) from public.containment_closure x join public.entities c on c.id = x.ancestor_id join public.entity_types y on y.id = c.entity_type_id and y.key in ('country', 'territory')
    where x.descendant_id = ${id} and x.kind = 'geographic' and x.depth > 0)`;
  const cities = (await db.query<City>(`select e.canonical_name as name, e.lat::float8, e.lng::float8, ${country("e.id")} as country from public.entities e
    where e.entity_type_id = (select id from public.entity_types where key = 'city') and e.status = 'active' and e.lat is not null`)).rows;
  await sleep(REST_MS);
  const things: (Building & { id: string; type: string })[] = [];
  for (const type of BUILDINGS) {
    things.push(...(await db.query<Building & { id: string; type: string }>(`select e.id::text, $1::text as type, coalesce(case when e.source = 'wikidata' then e.natural_key end, e.attributes ->> 'wikidata', '') as qid,
      e.canonical_name as name, e.lat::float8, e.lng::float8, ${country("e.id")} as country
      from public.entities e where e.entity_type_id = (select id from public.entity_types where key = $1) and e.status in ('active', 'unchecked') and e.created_by is null
        and coalesce(e.attributes ->> 'city', '') = '' and not coalesce(e.overrides, '{}') ? 'a.city'
        and not exists (select 1 from public.containment_closure x join public.entities c on c.id = x.ancestor_id and c.entity_type_id = (select id from public.entity_types where key = 'city')
          where x.descendant_id = e.id and x.kind = 'geographic' and x.depth > 0 offset 0)`, [type])).rows);
    await sleep(REST_MS);
  }
  const qids = [...new Set(things.map((t) => t.qid).filter((q) => /^Q\d+$/.test(q)))];
  const towns = await townsOf(qids), texts = await textsOf(qids.filter((q) => !towns.has(q)));
  const found = things.flatMap((t) => { const town = towns.get(t.qid) ?? (t.lat === null || !t.country ? null : cityBy(t, texts.get(t.qid) ?? "", cities)); return town ? [{ ...t, town }] : []; });
  for (const type of BUILDINGS) {
    const all = things.filter((t) => t.type === type), some = found.filter((t) => t.type === type);
    console.log(`${type}: ${some.length} of ${all.length}. ${some.filter((_, i) => i % Math.ceil(some.length / 25) === 0).map((t) => `${t.name}: ${t.town}`).join("; ")}`);
  }
  if (qids.length > 1000 && towns.size < qids.length / 4) throw new Error(`Wikidata gave only ${towns.size} towns for ${qids.length} things, so nothing is changed`);
  if (apply) {
    let changed = 0;
    for (let i = 0; i < found.length; i += STEP) {
      const part = found.slice(i, i + STEP);
      changed += (await db.query(`update public.entities e set attributes = e.attributes || jsonb_build_object('city', x.town) from unnest($1::bigint[], $2::text[]) x(id, town)
        where e.id = x.id and coalesce(e.attributes ->> 'city', '') = '' and not coalesce(e.overrides, '{}') ? 'a.city'`, [part.map((t) => t.id), part.map((t) => t.town)])).rowCount ?? 0;
      await sleep(REST_MS);
    }
    console.log(`${changed} towns filled in`);
  }
} finally {
  await db.end();
}
