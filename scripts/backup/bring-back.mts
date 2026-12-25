import type { Client } from "pg";
import { columnsOf, HEADER } from "./copy.mts";
import { COPIED, type Table } from "./tables.mts";

const AT_ONCE = 2000;

export type Copy = { at: string; rows: Map<string, string[]> };
export type Options = {
  /** Keep the result. Otherwise everything is tried and undone. */
  apply?: boolean;
  /** Also put back what is still there but differs from the copy. */
  changed?: boolean;
  /** Also bring back accounts that are gone. Off, because somebody may have deleted theirs on purpose. */
  accounts?: boolean;
  /** Only what is of this person. */
  username?: string;
  /** Only these tables, without the schema. */
  tables?: string[];
};
export type Result = { table: string; copied: number; gone: number; differs: number; leftOut: number };

/** Reads a copy and refuses one that was cut off. */
export async function readCopy(lines: AsyncIterable<string>): Promise<Copy> {
  let at = "", last = "", n = 0;
  const rows = new Map<string, string[]>();
  for await (const line of lines) {
    if (!line) continue;
    const tab = line.indexOf("\t");
    const name = line.slice(0, tab), rest = line.slice(tab + 1);
    if (!at) {
      if (name !== HEADER) throw new Error("This is not a copy of Pinpoint");
      const header = JSON.parse(rest);
      if (header.version !== 1) throw new Error(`This copy has version ${header.version}, which this script can't read`);
      at = header.at;
    } else if (name === "end") last = rest;
    else {
      if (!COPIED.some((t) => t.name === name)) throw new Error("This copy has a table that is not in tables.mts");
      const known = rows.get(name);
      if (known) known.push(rest);
      else rows.set(name, [rest]);
      n++;
    }
  }
  if (last !== String(n)) throw new Error("This copy is not complete");
  return { at, rows };
}

/** Puts back what is in the copy and gone from the database, in one transaction. Returns only counts, never what a row says. */
export async function bringBack(db: Client, copy: Copy, options: Options = {}): Promise<Result[]> {
  const known = COPIED.map((t) => t.name.split(".")[1]);
  const wrong = options.tables?.filter((t) => !known.includes(t));
  if (wrong?.length) throw new Error(`Not in a copy: ${wrong.join(", ")}`);
  const results: Result[] = [];
  await db.query("begin");
  try {
    await db.query("set local lock_timeout = '10s'; set local statement_timeout = '10min'");
    let person: string | null = null;
    if (options.username) {
      person = (await db.query("select id from public.profiles where lower(username) = lower($1)", [options.username])).rows[0]?.id
        ?? copy.rows.get("public.profiles")?.map((r) => JSON.parse(r)).find((p) => p.username.toLowerCase() === options.username!.toLowerCase())?.id;
      if (!person) throw new Error("Nobody has that username, now or in the copy");
    }
    await db.query("create temp table touched_people (id uuid primary key) on commit drop; create temp table touched_lists (id bigint primary key) on commit drop; create temp table touched_things (id bigint primary key) on commit drop");
    for (const table of COPIED) {
      const rows = copy.rows.get(table.name) ?? [];
      if (options.tables && !options.tables.includes(table.name.split(".")[1])) continue;
      if (table.name.startsWith("auth.") && !options.accounts) continue;
      if (person && !table.owner) continue;
      results.push(await putBack(db, table, rows, person, options.changed ?? false));
      if (options.apply) await advance(db, table.name);
    }
    // What is worked out from these. New things first, because the lists count them.
    await db.query("select public.refresh_entities(array(select id from touched_things)) where exists (select 1 from touched_things)");
    await db.query("select public.refresh_list(l.id) from touched_lists t join public.lists l on l.id = t.id");
    await db.query("delete from public.user_stat_cache where user_id in (select id from touched_people)");
    await db.query("select public.recompute_user_progress(p.id) from touched_people t join public.profiles p on p.id = t.id");
    await db.query(options.apply ? "commit" : "rollback");
  } catch (e) {
    await db.query("rollback");
    throw e;
  }
  return results;
}

async function putBack(db: Client, table: Table, rows: string[], person: string | null, changed: boolean): Promise<Result> {
  const none = { table: table.name, copied: rows.length, gone: 0, differs: 0, leftOut: 0 };
  if (!rows.length) return none;
  // Columns that came later get their default, and those that are gone since are passed over.
  const inCopy = new Set(Object.keys(JSON.parse(rows[0])));
  const columns = (await columnsOf(db, table.name)).map((c) => c.name).filter((c) => inCopy.has(c));
  const list = (of: string) => columns.map((c) => `${of}"${c}"`).join(", ");

  await db.query(`drop table if exists wanted; create temp table wanted on commit drop as select ${list("")} from ${table.name} with no data`);
  for (let i = 0; i < rows.length; i += AT_ONCE)
    await db.query(`insert into wanted select ${list("r.")} from json_populate_recordset(null::${table.name}, $1::json) r`, [`[${rows.slice(i, i + AT_ONCE).join(",")}]`]);
  if (person) await db.query(`delete from wanted t where ${table.owner} is distinct from $1::uuid`, [person]);
  const wanted = await count(db, "select count(*) n from wanted");

  // What a row points at may be gone since: then the link is emptied where the database would do that too, else the row stays out.
  const { rows: links } = await db.query(
    `select a.attname as col, f.confrelid::regclass::text as parent, p.attname as key, f.confdeltype = 'n' as empties, f.confrelid = f.conrelid as self
     from pg_constraint f join pg_attribute a on a.attrelid = f.conrelid and a.attnum = f.conkey[1]
     join pg_attribute p on p.attrelid = f.confrelid and p.attnum = f.confkey[1]
     where f.conrelid = $1::regclass and f.contype = 'f' and cardinality(f.conkey) = 1`, [table.name]);
  const lost = (l: (typeof links)[number]) => `w."${l.col}" is not null and not exists (select 1 from ${l.parent} p where p."${l.key}" = w."${l.col}")
    ${l.self ? `and not exists (select 1 from wanted s where s."${l.key}" = w."${l.col}")` : ""}`;
  for (const l of links.filter((l) => l.empties && columns.includes(l.col))) await db.query(`update wanted w set "${l.col}" = null where ${lost(l)}`);
  for (let left = 1; left; ) {
    left = 0;
    // Again as long as a row goes, since another row may point at it.
    for (const l of links.filter((l) => !l.empties && columns.includes(l.col))) left += (await db.query(`delete from wanted w where ${lost(l)}`)).rowCount ?? 0;
  }
  if (table.needs) await db.query(`delete from wanted t where not (${table.needs})`);
  const possible = await count(db, "select count(*) n from wanted");

  const { rows: key } = await db.query(
    `select a.attname as name from pg_index i join pg_attribute a on a.attrelid = i.indrelid and a.attnum = any(i.indkey::int2[]) where i.indrelid = $1::regclass and i.indisprimary`, [table.name]);
  const same = key.map((k) => `t."${k.name}" = w."${k.name}"`).join(" and ");
  const differs = `row(${list("t.")})::text is distinct from row(${list("w.")})::text`;
  const gone = await count(db, `select count(*) n from wanted w where not exists (select 1 from ${table.name} t where ${same})`);
  const other = table.neverChanged ? 0 : await count(db, `select count(*) n from wanted w join ${table.name} t on ${same} where ${differs}`);

  await db.query(`set local session_replication_role = ${table.quiet ? "replica" : "origin"}`);
  await db.query(`drop table if exists done; create temp table done on commit drop as select * from ${table.name} with no data`);
  if (changed && other)
    await db.query(`with d as (update ${table.name} t set ${columns.map((c) => `"${c}" = w."${c}"`).join(", ")} from wanted w where ${same} and ${differs} returning t.*) insert into done select * from d`);
  // Something newer can be in the way, such as another "want to go" for the same thing: that one stays.
  const back = await db.query(`with d as (insert into ${table.name} as t (${list("")}) select ${list("w.")} from wanted w where not exists (select 1 from ${table.name} t where ${same})
    on conflict do nothing returning t.*) insert into done select * from d`);
  await db.query("set local session_replication_role = origin");

  if (table.owner) await db.query(`insert into touched_people select distinct ${table.owner} from done t where ${table.owner} is not null on conflict do nothing`);
  for (const [column, into] of [["list_id", "touched_lists"], ["entity_id", "touched_things"], ["child_id", "touched_things"]])
    if (columns.includes(column) && ["public.list_members", "public.containment_edges", "public.entity_locations"].includes(table.name))
      if (into === "touched_lists" || table.name !== "public.list_members") await db.query(`insert into ${into} select distinct "${column}" from done on conflict do nothing`);
  if (table.name === "public.entities") await db.query("insert into touched_things select id from done on conflict do nothing");
  return { ...none, copied: wanted, gone: back.rowCount ?? 0, differs: other, leftOut: wanted - possible + (gone - (back.rowCount ?? 0)) };
}

/** In a new database the numbering starts at one again: it goes on after what was put back. A rollback would not undo this, so only for real. */
async function advance(db: Client, table: string): Promise<void> {
  const { rows: [has] } = await db.query("select a.attname as col from pg_attribute a where a.attrelid = $1::regclass and a.attidentity <> ''", [table]);
  if (!has) return;
  const { rows: [{ seq }] } = await db.query("select pg_get_serial_sequence($1, $2) as seq", [table, has.col]);
  await db.query(`select setval($1::regclass, m.top) from (select max("${has.col}") as top from ${table}) m
    where m.top > (select last_value from ${seq})`, [seq]);
}

async function count(db: Client, sql: string): Promise<number> {
  return Number((await db.query(sql)).rows[0].n);
}
