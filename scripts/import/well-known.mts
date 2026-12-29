import { setTimeout as sleep } from "node:timers/promises";
import { Client } from "pg";
import { perItem } from "./catalogues/museums.mts";
import { allMigrations, connection } from "./connection.mts";
import * as wd from "./wikidata.mts";

/**
 * How well known the things on our long lists are: in how many languages Wikipedia writes about them (Wikidata, CC0). The
 * first minutes put them in that order (start_things()).
 *   node scripts/import/well-known.mts          (DATABASE_URL; without --apply it only shows the best known ones)
 * It reads a list at a time and writes only what differs, in small steps with a rest after each.
 */
/** A shorter list comes whole there (WHOLE in src/app/start-actions.ts). */
const LONG = 500;
const FROM = 3, BEST = 24, STEP = 1000, REST_MS = 300;
/** Passengers in a year. */
const BUSY = 25_000_000;
/** Nothing on these is well known by itself. */
const NOTHING_KNOWN = ["mcdonalds", "karting_track"];

const apply = process.argv.includes("--apply"), db = new Client(await connection());
await db.connect();
type Thing = { id: string; qid: string | null; iata: string | null; name: string; closed: boolean };
try {
  await allMigrations(db);
  // Never beside a load of a list, which reads and writes the same things on a small machine (Steps in load.mts takes the same turn).
  if (apply) while (!(await db.query("select pg_try_advisory_lock(hashtext('catalogue-load')) as yes")).rows[0].yes) await sleep(5_000);
  const { rows: lists } = await db.query<{ id: string; slug: string; type: string }>(`select l.id::text, l.slug, t.key as type from public.lists l
    join public.list_sizes z on z.list_id = l.id and z.members > $1 join public.catalogues c on c.id = l.catalogue_id join public.entity_types t on t.id = c.entity_type_id
    where l.is_official and l.visibility = 'public' and l.taken_down_at is null and l.derived_from_entity_id is null and not t.key = any($2) order by l.id`, [LONG, NOTHING_KNOWN]);
  const pages = new Map<string, number>(), best = new Map<string, string[]>(), read = new Map<string, Thing[]>();
  for (const list of lists) {
    const { rows } = await db.query<Thing>(`select e.id::text, coalesce(case when e.source = 'wikidata' then e.natural_key end, e.attributes ->> 'wikidata') as qid,
      case when e.source = 'ourairports' then e.attributes ->> 'iata' end as iata, e.canonical_name as name, public.is_closed(e.attributes) as closed
      from public.list_members m join public.entities e on e.id = m.entity_id where m.list_id = $1 and not m.excluded`, [list.id]);
    read.set(list.id, rows);
    await sleep(REST_MS);
  }
  const things = [...read.values()].flat();
  const qids = [...new Set(things.flatMap((t) => (/^Q\d+$/.test(t.qid ?? "") ? [t.qid!] : [])))];
  const count = new Map((await perItem(qids, "?i wikibase:sitelinks ?n")).map((r) => [r.i, Number(r.n)]));
  // Airports come from OurAirports and are known there by their code.
  const byCode = new Map<string, number>();
  if (things.some((t) => t.iata)) for (const r of await wd.sparql("SELECT ?c ?n WHERE { ?i wdt:P238 ?c ; wikibase:sitelinks ?n . }")) byCode.set(r.c, Math.max(byCode.get(r.c) ?? 0, Number(r.n)));
  for (const t of things) {
    const n = (t.qid && count.get(t.qid)) || (t.iata && byCode.get(t.iata)) || 0;
    if (n >= FROM) pages.set(t.id, Math.min(n, 999));
  }
  // Somebody who died long ago is well known, but hardly anybody saw them play.
  const artists = lists.filter((l) => l.type === "artist").flatMap((l) => read.get(l.id)!.filter((t) => pages.has(t.id)).sort((a, b) => pages.get(b.id)! - pages.get(a.id)!).slice(0, 400));
  const gone = new Set((await perItem(artists.flatMap((t) => t.qid ?? []), "{ ?i wdt:P570 [] } UNION { ?i wdt:P576 [] }")).map((r) => r.i));
  // Actors and politicians who also sang have a page everywhere: a musician first of all is one.
  const musical = new Set((await perItem(artists.flatMap((t) => t.qid ?? []), "{ ?i wdt:P106 wd:Q177220 } UNION { ?i wdt:P31/wdt:P279* wd:Q2088357 }")).map((r) => r.i));
  // Vietnamese airports have a page in a hundred languages and more, so there it has to be a busy one too.
  const busy = new Set((await wd.sparql(`SELECT DISTINCT ?c WHERE { ?i wdt:P238 ?c ; wdt:P3872 ?n . FILTER(?n >= ${BUSY}) }`)).map((r) => r.c));
  for (const list of lists) {
    const some = read.get(list.id)!.filter((t) => pages.has(t.id) && !t.closed && (list.type !== "airport" || busy.has(t.iata!)) && (list.type !== "artist" || (artists.includes(t) && musical.has(t.qid!) && !gone.has(t.qid!))));
    const top = some.sort((a, b) => pages.get(b.id)! - pages.get(a.id)! || Number(a.id) - Number(b.id)).slice(0, BEST);
    best.set(list.id, top.map((t) => t.id));
    console.log(`${list.slug}: ${read.get(list.id)!.length}, ${some.length} known. ${top.map((t) => `${t.name} ${pages.get(t.id)}`).join(", ")}`);
  }
  const found = count.size / Math.max(qids.length, 1);
  if (found < 0.9) throw new Error(`Wikidata gave only ${Math.round(found * 100)}% of them, so nothing is changed`);
  if (apply) {
    const all = [...pages], ids = all.map(([id]) => id), numbers = all.map(([, n]) => n);
    let changed = 0;
    for (let i = 0; i < all.length; i += STEP) {
      changed += (await db.query(`insert into public.known_things as k (entity_id, pages) select e.id, x.n from unnest($1::bigint[], $2::smallint[]) x(id, n) join public.entities e on e.id = x.id
        on conflict (entity_id) do update set pages = excluded.pages where k.pages <> excluded.pages`, [ids.slice(i, i + STEP), numbers.slice(i, i + STEP)])).rowCount ?? 0;
      await sleep(REST_MS);
    }
    changed += (await db.query("delete from public.known_things where entity_id <> all ($1::bigint[])", [ids])).rowCount ?? 0;
    await db.query("begin");
    await db.query("delete from public.list_well_known where list_id <> all ($1::bigint[])", [[...best.keys()]]);
    for (const [list, top] of best) {
      await db.query("delete from public.list_well_known where list_id = $1", [list]);
      await db.query("insert into public.list_well_known (list_id, position, entity_id) select $1, x.nr, e.id from unnest($2::bigint[]) with ordinality x(id, nr) join public.entities e on e.id = x.id", [list, top]);
    }
    await db.query("commit");
    console.log(`${all.length} known things, ${changed} changed`);
  }
} finally {
  await db.end();
}
