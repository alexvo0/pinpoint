import { readFile } from "node:fs/promises";
import path from "node:path";
import { Client } from "pg";
import { bringBack } from "../shelves/beside.mts";
import { connection } from "./connection.mts";
import type { WaitingFile } from "./waiting/types.mts";
import { addPrizes, anotherPrizeList } from "./prizes.mts";

/**
 * Puts a list (scripts/import/waiting/<name>.json) in the back-end, where it waits to be looked at. It changes nothing
 * that people can see. A list that is live already comes in as an update with only what differs.
 *   node scripts/import/hand-in.mts <file>
 */
export type HandedIn = { draft: string; kind: "new" | "update"; things: number; pairs: number; /** Somebody removed this list before, so it stays away. */ removed?: true };

/** Nothing to say about an update that brings nothing new. */
export async function handIn(db: Client, file: WaitingFile): Promise<HandedIn | null> {
  const problems = check(file);
  if (problems.length) throw new Error(`${problems.length} problems:\n${problems.slice(0, 30).join("\n")}`);
  await db.query("begin");
  try {
    await db.query("set local statement_timeout = '5min'");
    const done = await inTransaction(db, file);
    await db.query(done ? "commit" : "rollback");
    return done;
  } catch (error) {
    await db.query("rollback");
    throw error;
  }
}

/** Exported for tests. */
export function check(file: WaitingFile): string[] {
  const problems: string[] = [], seen = new Set<string>();
  const groups = new Set(file.groups.map((g) => g.key)), tags = new Set(file.questions.filter((q) => q.kind === "tag").map((q) => q.key));
  if (!file.key || !file.name || !file.things.length) problems.push("A key, a name and things are needed");
  if (file.questions.filter((q) => q.kind === "score").length > 1) problems.push("One question about the score at most");
  if (file.edition !== undefined && !(Number.isInteger(file.edition) && file.edition > 1990 && file.edition < 2100)) problems.push("The edition is a year");
  for (const q of file.questions) if (q.kind === "score" && !q.options.includes(q.start)) problems.push(`${q.key}: starts with something that is not an option`);
  for (const t of file.things) {
    const id = `${t.source} ${t.key}`;
    if (!t.source || !t.key || !t.name?.trim() || t.name.length > 200) problems.push(`${id}: a source, a key and a name are needed`);
    if (seen.has(id)) problems.push(`${id}: twice`);
    seen.add(id);
    if ((t.lat === null) !== (t.lng === null) || Math.abs(t.lat ?? 0) > 90 || Math.abs(t.lng ?? 0) > 180) problems.push(`${id}: not on the map`);
    if (t.hosts && !file.takesHosts) problems.push(`${id}: only on a list that takes hosts`);
    if (t.group && !groups.has(t.group)) problems.push(`${id}: unknown group ${t.group}`);
    for (const tag of t.tags ?? []) if (!tags.has(tag)) problems.push(`${id}: unknown tag ${tag}`);
  }
  return problems;
}

/** The parts of the check a new list came without. */
export function openRules(c: WaitingFile["check"]): string[] {
  const open: string[] = [];
  if (!c?.part_of && !c?.bigger?.trim()) open.push("part_of or bigger");
  if (typeof c?.famous !== "boolean") open.push("famous");
  if (c?.picked_by === undefined) open.push("picked_by");
  if (c?.picked_by && !c.picked_url) open.push("picked_url");
  if (!c?.changes?.trim()) open.push("changes");
  if (typeof c?.missing !== "boolean") open.push("missing");
  if (c?.renews?.length && c.leaves === undefined) open.push("leaves");
  return open;
}

/** What people tick is a golf course, what they are into is Golf. A new list says both, or it would stand under "Golf course". */
async function withoutCategory(db: Client, { category: c, under, newUnder, themes }: WaitingFile): Promise<string | null> {
  const known = (await db.query<{ used_for: string }>("select used_for from public.entity_types where key = $1 and merged_into_id is null", [c.key])).rows[0];
  const own = under === c.key && !known;
  if (!known && !c.heading?.trim() && !c.shown_under && (!under || own)) return `"${c.name ?? c.key}" is a new kind without a category. Say what somebody is into under "heading" ("Golf" for golf courses), or an existing one under "shown_under"`;
  // A set across several sports (Swedish Classic) is in no single category: it names its theme instead.
  if (known?.used_for === "things" && !under && !newUnder && !themes?.length) return `"${c.key}" is only what people tick. Say the category under "under" ("rugby" for rugby venues)`;
  for (const key of [c.shown_under, own ? undefined : under]) {
    if (key && !(await db.query("select 1 from public.entity_types where key = $1 and merged_into_id is null and shown_under_id is null and used_for <> 'things'", [key])).rowCount) return `"${key}" is no category`;
  }
  return null;
}

type Draft = { id: string; status: string; kind: string; list_id: string | null; answers: object };

async function inTransaction(db: Client, file: WaitingFile): Promise<HandedIn | null> {
  await db.query("select pg_advisory_xact_lock(hashtext('hand-in'))");
  // Of lists that are live for a week only goes on what a next version needs.
  await db.query("select public.shorten_drafts()");
  const drafts = (await db.query<Draft>("select id, status, kind, list_id, answers from public.list_drafts where key = $1 order by id for update", [file.key])).rows;
  const open = drafts.find((d) => d.status !== "live");
  // Removed in the back-end: a list stays away, whatever a new file brings. An update that was removed says nothing about the next one.
  const twin = (await db.query<{ name: string }>("select name from public.list_drafts where status = 'removed' and kind = 'new' and key <> $1 and lower(name) = lower($2)", [file.key, file.name])).rows[0];
  if (twin) throw new Error(`${twin.name} was removed in the back-end. Ask before you hand it in again`);
  if (open && open.status !== "waiting" && open.status !== "removed") throw new Error("This list is on its way in or out. Try again when that is ready");
  const live = drafts.findLast((d) => d.status === "live" && d.list_id);
  const listed = file.list ? (await db.query<{ id: string }>("select id from public.lists where slug = $1", [file.list])).rows[0]?.id : undefined;
  if (file.list && !listed) throw new Error(`There is no list ${file.list}`);
  const list = live?.list_id ?? listed ?? null;
  const kind = list ? "update" : "new";
  if (file.fixes && !list) throw new Error(`${file.name}: fixes are for a list that is live`);

  const unchecked = kind === "new" && !file.yoursFirst ? openRules(file.check) : [];
  if (unchecked.length) throw new Error(`${file.name}: not checked against the rules for content yet. Fill in under "check": ${unchecked.join(", ")}`);

  if (file.check?.city && !(await db.query("select 1 from public.entities e join public.entity_types t on t.id = e.entity_type_id and t.key = 'city' where e.source = 'wikidata' and e.natural_key = $1", [file.check.city])).rowCount) throw new Error(`${file.name}: we have no city ${file.check.city}`);
  const homeless = kind === "new" ? await withoutCategory(db, file) : null;
  if (homeless) throw new Error(`${file.name}: ${homeless}`);

  await db.query(`create temp table incoming (source text, key text, qid text, name text, place text, what text, lat float8, lng float8, countries text[], city text,
    aliases text[], attributes jsonb, rank int, score int, tags text[], grp text, hosts boolean, entity_id bigint, primary key (source, key)) on commit drop`);
  await db.query(
    `insert into incoming
     select x.source, x.key, x.qid, trim(x.name), coalesce(x.place, ''), coalesce(x.what, ''), x.lat, x.lng, array(select jsonb_array_elements_text(x.countries)), x.city,
       array(select jsonb_array_elements_text(x.aliases)), x.attributes, x.rank, x.score, array(select jsonb_array_elements_text(coalesce(x.tags, '[]'))), x."group", coalesce(x.hosts, false)
     from jsonb_to_recordset($1::jsonb) as x(source text, key text, qid text, name text, place text, what text, lat float8, lng float8, countries jsonb, city text,
       aliases jsonb, attributes jsonb, rank int, score int, tags jsonb, "group" text, hosts boolean)`,
    [JSON.stringify(file.things)],
  );

  // A newer version takes the place of the one that waits, with the answers given so far.
  const about = { category: file.category, ...(file.under && { under: file.under }), ...(file.yoursFirst && { yours_first: true }), ...(file.takesHosts && { takes_hosts: true }), ...(file.takesMissing && { takes_missing: true }), ...(file.tickWord && { tick_word: file.tickWord }), ...(file.asks && { asks: file.asks }), ...(file.icon && { icon: file.icon }), ...(file.hue && { hue: file.hue }), ...(file.themes && { themes: file.themes }), ...(file.words && { words: file.words }), ...(file.quiet && { quiet: true }), ...(file.fixes && { fixes: true }), ...(file.edition && { edition: file.edition, ...(file.things.some((t) => t.rank) && { ranks: Object.fromEntries(file.things.flatMap((t) => (t.rank ? [[`${t.source} ${t.key}`, t.rank]] : []))) }) }), ...(file.partOf && { part_of: file.partOf, famous: file.famous ?? false }), ...(file.check && { check: file.check }), credit: { attribution: file.credit.attribution, licence: file.credit.licence, url: file.credit.sourceUrl }, description: file.description, order: file.order, score: file.score };
  const first = { groups: Object.fromEntries(file.groups.flatMap((g) => (g.start ? [[g.key, g.start]] : []))), ...(file.newUnder && { under: file.newUnder }) };
  const row = [kind, file.source, file.builtAt, about, kind === "new" ? file.questions : [], kind === "new" ? file.groups : [], file.cities].map((v) => (typeof v === "string" ? v : JSON.stringify(v)));
  let id = open?.id;
  if (open?.status === "removed" && open.kind === "update") await db.query("update public.list_drafts set status = 'waiting', removed_at = null where id = $1", [id]);
  if (id) await db.query("update public.list_drafts set kind = $2, source = $3, prepared_at = $4, about = $5, questions = $6, groups = $7, cities = $8 where id = $1", [id, ...row]);
  else {
    id = (await db.query<{ id: string }>(
      `insert into public.list_drafts (kind, source, prepared_at, about, questions, groups, cities, key, name, answers, list_id)
       values ($1, $2, $3, $4, $5, $6, $7, $8, coalesce((select name from public.lists where id = $11), $9), $10, $11) returning id`,
      [...row, file.key, file.name, JSON.stringify(first), list])).rows[0].id;
  }
  await db.query(`create temp table earlier on commit drop as select source, key, answer from public.list_draft_things where draft_id = $1 and answer is not null`, [id]);
  await db.query(`create temp table earlier_pairs on commit drop as select a.source as as_, a.key as ak, b.source as bs, b.key as bk, p.answer
    from public.list_draft_pairs p join public.list_draft_things a on a.id = p.a join public.list_draft_things b on b.id = p.b where p.draft_id = $1 and p.answer is not null`, [id]);
  // Something that somebody logged and that stayed when this list was taken back is still there.
  await db.query("delete from public.list_draft_things where draft_id = $1 and not done", [id]);

  const columns = "draft_id, source, key, qid, name, place, what, lat, lng, countries, city, aliases, attributes, rank, score, hosts";
  const values = "$1, i.source, i.key, i.qid, i.name, i.place, i.what, i.lat, i.lng, i.countries, i.city, i.aliases, i.attributes, i.rank, i.score, i.hosts";
  if (kind === "new") {
    await db.query(`insert into public.list_draft_things (${columns}, tags, grp) select ${values}, i.tags, i.grp from incoming i on conflict do nothing`, [id]);
    await db.query(
      `insert into public.list_draft_pairs (draft_id, a, b)
       select $1, a.id, b.id from public.list_draft_things a join public.list_draft_things b
         on b.draft_id = a.draft_id and lower(public.f_unaccent(b.name)) = lower(public.f_unaccent(a.name)) and b.city = a.city and (a.score, b.id) > (b.score, a.id)
       where a.draft_id = $1`, [id]);
  } else {
    await update(db, id, list!, live, file, columns, values);
  }
  await db.query("update public.list_draft_things t set answer = e.answer from earlier e where t.draft_id = $1 and t.source = e.source and t.key = e.key and not t.done", [id]);
  await db.query(`update public.list_draft_pairs p set answer = e.answer from earlier_pairs e, public.list_draft_things a, public.list_draft_things b
    where p.draft_id = $1 and a.id = p.a and b.id = p.b and (a.source, a.key, b.source, b.key) = (e.as_, e.ak, e.bs, e.bk)`, [id]);
  const n = (await db.query<{ things: number; pairs: number }>(
    "select (select count(*)::int from public.list_draft_things where draft_id = $1) as things, (select count(*)::int from public.list_draft_pairs where draft_id = $1) as pairs", [id])).rows[0];
  if (!n.things) return null;
  return { draft: id, kind, ...n, ...(open?.status === "removed" && open.kind === "new" && { removed: true as const }) };
}

/** Only what differs from the list as it is now. */
async function update(db: Client, id: string, list: string, last: Draft | undefined, file: WaitingFile, columns: string, values: string): Promise<void> {
  await db.query("update incoming i set entity_id = public.resolve_entity(e.id) from public.entities e where e.source = i.source and e.natural_key = i.key");
  await db.query(`update incoming i set entity_id = e.id from public.list_members m join public.entities e on e.id = m.entity_id
    where m.list_id = $1 and i.entity_id is null and i.qid is not null and e.attributes ->> 'wikidata' = i.qid`, [list]);
  // New: not on it, and never offered before. The answers about the whole list still hold; what needs a look starts as skipped.
  const answers = (last?.answers ?? {}) as { questions?: Record<string, string | number>; groups?: Record<string, string> };
  const least = file.questions.flatMap((q) => (q.kind === "score" ? [Number(answers.questions?.[q.key] ?? q.start)] : []))[0] ?? 0;
  const without = file.questions.flatMap((q) => (q.kind === "tag" && (answers.questions?.[q.key] ?? q.start) === "off" ? [q.key] : []));
  // What the question about the score kept off an earlier version was never on it, also when its group said "Keep all": nobody chose against it.
  const kept = `(select coalesce(max(coalesce(d.answers -> 'questions' ->> (q ->> 'key'), q ->> 'start')::int), 0) from jsonb_array_elements(d.questions) q where q ->> 'kind' = 'score')`;
  const never = file.groups.flatMap((g) => ((answers.groups?.[g.key] ?? g.start) === "off" ? [g.key] : []));
  await db.query(
    `insert into public.list_draft_things (${columns}, change, answer)
     select ${values}, 'new', case when i.grp is null then 'on' else 'off' end from incoming i
     where i.score >= $3 and not i.tags && $4::text[] and (i.grp is null or not i.grp = any($5::text[]))
       and not exists (select 1 from public.list_members m where m.list_id = $2 and m.entity_id = i.entity_id and (i.hosts or not m.hosts))
       and not exists (select 1 from public.list_draft_things t join public.list_drafts d on d.id = t.draft_id
         where (d.key = $6 or d.list_id = $2) and d.id <> $1 and t.source = i.source and t.key = i.key and not (t.answer is null and not t.done and (t.grp is null and t.score < $3 or t.grp is not null and coalesce(d.answers -> 'groups' ->> t.grp = 'on', false) and t.score < ${kept}))
           -- A guest that is a home now.
           and not exists (select 1 from public.list_members m where m.list_id = $2 and m.entity_id = i.entity_id and m.hosts and not i.hosts))
     on conflict do nothing`,
    [id, list, least, without, never, file.key]);
  // Changed: the source says something else than it did. What it said is under overrides where somebody changed it by hand.
  await db.query(
    `insert into public.list_draft_things (${columns}, change, fields, own, answer, entity_id)
     select ${values}, 'changed', f.fields, f.own, case when f.own then 'off' else 'on' end, i.entity_id
     from incoming i
     join public.list_members m on m.list_id = $2 and m.entity_id = i.entity_id and not m.excluded and not i.hosts
     join public.entities e on e.id = i.entity_id and e.source = i.source and e.natural_key = i.key
     cross join lateral (select public.entity_fields(e.id) as ours) o
     -- A country that is not on here can't be told apart from none.
     cross join lateral (select jsonb_agg(c.natural_key order by c.natural_key) as codes from public.entities c where c.source = 'iso3166' and c.natural_key = any(i.countries)) known
     -- Another list vouches for this thing too: it has a prize this file doesn't know, or gets its first one from it.
     cross join lateral (select ${anotherPrizeList("e.attributes -> 'awards'", "i.attributes -> 'awards'")} as second) other
     cross join lateral (
       select jsonb_object_agg(n.k, jsonb_build_object('was', coalesce(o.ours -> n.k, 'null'), 'now', m.v)) as fields, bool_or(e.overrides ? n.k) as own
       from (select 'name' as k, to_jsonb(i.name) as v
         union all select 'place', jsonb_build_array(i.lat, i.lng) where i.lat is not null
         union all select 'countries', known.codes where known.codes is not null and not exists (
           select 1 from public.containment_edges x where x.parent_id = e.id and x.kind = 'component')
         union all select 'a.' || key, value from jsonb_each(i.attributes)
         union all select 'a.' || k, 'null'::jsonb from unnest(array['closed', 'reopens']) k where not $3 and not i.attributes ? k and e.attributes ? k) n
       cross join lateral (select coalesce(e.overrides -> n.k, o.ours -> n.k, 'null') as said) s
       -- Prizes add up.
       cross join lateral (select case when n.k = 'a.awards' then ${addPrizes("s.said", "n.v")} else n.v end as v) m
       where m.v is distinct from s.said
         -- A second list fills in what is empty and never changes what is there, or two files would undo each other for ever.
         and not (other.second and not $3 and n.k not in ('a.awards', 'a.closed', 'a.reopens') and s.said not in ('null', '[null, null]', '[]', '""'))
         -- A few metres is nobody's news.
         and not (n.k = 'place' and s.said ->> 0 is not null and extensions.st_dwithin(extensions.st_makepoint(i.lng, i.lat)::extensions.geography,
           extensions.st_makepoint((s.said ->> 1)::float8, (s.said ->> 0)::float8)::extensions.geography, 300))) f
     where f.fields is not null on conflict do nothing`, [id, list, !!file.fixes]);
  // Fixes name only a few things: the rest of the list is not gone, and none of them is a guest.
  if (file.fixes) return;
  // On the list, and only a guest there: off it, for whoever logs it there to add. Not what was looked at before.
  await db.query(
    `insert into public.list_draft_things (${columns}, change, answer, entity_id)
     select ${values}, 'aside', 'on', i.entity_id from incoming i
     join public.list_members m on m.list_id = $2 and m.entity_id = i.entity_id and not m.excluded and not m.hosts and not m.pinned
     where i.hosts and not exists (select 1 from public.list_waiting w where w.list_id = m.list_id and w.entity_id = m.entity_id)
     on conflict do nothing`, [id, list]);
  // Gone: only things that come from this source, and not those looked at before. On a list that changes with the years they go
  // off it unless somebody keeps them, and what only stays there for who had it is not asked again.
  await db.query(
    `insert into public.list_draft_things (draft_id, source, key, qid, name, place, attributes, change, answer, entity_id)
     select $1, e.source, coalesce(e.natural_key, e.id::text), e.attributes ->> 'wikidata', e.canonical_name,
       concat_ws(', ', (select c.canonical_name from public.containment_edges x join public.entities c on c.id = x.parent_id join public.entity_types t on t.id = c.entity_type_id and t.key = 'city'
         where x.child_id = e.id limit 1), (select c ->> 'name' from jsonb_array_elements(public.thing_countries(e.id)) c limit 1)),
       case when e.attributes ? 'closed' then jsonb_build_object('closed', e.attributes -> 'closed') else '{}' end, 'gone', case when (select l.left_rule from public.lists l where l.id = m.list_id) is null then 'on' else 'off' end, e.id
     from public.list_members m join public.entities e on e.id = m.entity_id
     where m.list_id = $2 and not m.pinned and not m.excluded and not m.hosts and e.source in (select distinct source from incoming)
       and not exists (select 1 from incoming i where i.entity_id = e.id)
     on conflict do nothing`, [id, list]);
}

if (process.argv[1] === import.meta.filename) {
  const names = process.argv.slice(2);
  if (!names.length) throw new Error("Usage: node scripts/import/hand-in.mts <file>...");
  const db = new Client(await connection());
  await db.connect();
  try {
    for (const name of names) {
      const file = JSON.parse(await readFile(path.resolve(name), "utf8")) as WaitingFile;
      // What is only in files (scripts/shelves) has to be there to compare with.
      await bringBack(db, file.things, file.list);
      const done = await handIn(db, file);
      console.log(done?.removed ? `${file.name}: removed in the back-end before, so it stays under Removed` : done ? `${file.name}: ${done.things} things wait in the back-end (${done.kind}), ${done.pairs} may be there twice` : `${file.name}: nothing changed`);
    }
  } finally {
    await db.end();
  }
}
