import { Client } from "pg";
import { perItem } from "./catalogues/museums.mts";
import { allMigrations, connection } from "./connection.mts";

/**
 * Cast, length, seasons and platforms of the titles that people picked from `known_titles` in the past week, from
 * Wikidata (CC0). The table itself has only the maker and the year, or it would not fit. Only what is missing is filled
 * in, never a detail somebody changed or took off in the back-end.
 *   node scripts/import/title-details.mts          (DATABASE_URL; without --apply it only shows them)
 */
type Title = { id: string; qid: string; kind: "film" | "book" | "series" | "video_game"; attributes: Record<string, unknown>; overrides: Record<string, unknown> | null };
const WANTS = { film: ["cast", "length_min"], series: ["cast", "seasons"], video_game: ["platforms"], book: [] } as const;

const db = new Client(await connection());
await db.connect();
try {
  await allMigrations(db);
  const { rows } = await db.query<Title>(`select e.id::text, e.natural_key as qid, t.key as kind, e.attributes, e.overrides
    from public.entity_types t join public.entities e on e.entity_type_id = t.id
    where t.key in ('film', 'series', 'video_game') and e.source = 'wikidata' and e.natural_key ~ '^Q[0-9]+$' and e.created_at > now() - interval '8 days'
    order by e.id desc limit 5000`);
  const open = rows.filter((t) => WANTS[t.kind].some((k) => t.attributes[k] === undefined));
  const of = (kind: Title["kind"]) => open.filter((t) => t.kind === kind).map((t) => t.qid);
  /** The names behind a property, best known first: Wikidata keeps no order of its own for a cast. */
  const names = async (ids: string[], property: string) => {
    const all = new Map<string, Map<string, number>>();
    for (const { i, a, n } of await perItem(ids, `?i ${property} ?p . ?p wikibase:sitelinks ?n ; rdfs:label ?a FILTER(LANG(?a) IN ("en", "mul"))`)) all.set(i, (all.get(i) ?? new Map<string, number>()).set(a, Number(n)));
    return new Map([...all].map(([i, m]) => [i, [...m].sort((a, b) => b[1] - a[1]).slice(0, 8).map(([a]) => a)]));
  };
  /** Cuts and sources differ: the middle one. */
  const amounts = async (ids: string[], where: string) => {
    const all = new Map<string, number[]>();
    for (const { i, v } of await perItem(ids, where)) all.set(i, [...(all.get(i) ?? []), Number(v)]);
    return new Map([...all].map(([i, v]) => [i, v.sort((a, b) => a - b)[Math.floor((v.length - 1) / 2)]]));
  };
  const cast = await names([...of("film"), ...of("series")], "wdt:P161|wdt:P725"), platforms = await names(of("video_game"), "wdt:P400");
  const seconds = await amounts(of("film"), "?i p:P2047/psn:P2047/wikibase:quantityAmount ?v"), seasons = await amounts(of("series"), "?i wdt:P2437 ?v");
  let filled = 0;
  for (const t of open) {
    const time = seconds.get(t.qid);
    const found = { cast: cast.get(t.qid), length_min: time && Math.round(time / 60), seasons: seasons.get(t.qid), platforms: platforms.get(t.qid) };
    const fresh = Object.fromEntries(Object.entries(found).filter(([k, v]) => v && t.attributes[k] === undefined && !(`a.${k}` in (t.overrides ?? {}))));
    if (!Object.keys(fresh).length) continue;
    filled++;
    // What came in since goes before what we found.
    if (process.argv.includes("--apply")) await db.query("update public.entities set attributes = $2::jsonb || attributes where id = $1", [t.id, JSON.stringify(fresh)]);
  }
  console.log(`${rows.length} new titles, ${open.length} without all details, ${filled} ${process.argv.includes("--apply") ? "filled in" : "to fill in"}`);
} finally {
  await db.end();
}
