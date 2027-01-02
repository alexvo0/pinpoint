// A copy of the catalogue for a throwaway database, so what a pull request changes is tried there and never on the live one.
//   node scripts/db/catalogue-copy.mts take <folder>   from DATABASE_URL, a little at a time; it only reads
//   node scripts/db/catalogue-copy.mts fill <folder>   into DATABASE_URL, only on this computer
// It holds our own lists and what is on them, and nothing that people made, logged or keep to themselves: this repository
// is public. So a new table goes in COPIED only when that holds for it.
import { mkdir, readdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { gunzipSync, gzipSync } from "node:zlib";
import { Client } from "pg";
import { connection } from "../import/connection.mts";

const OURS = "owner_id is null and (visibility <> 'private' or is_official)";
const OUR_LIST = `list_id in (select id from public.lists where ${OURS})`;
const SEEN = "status <> 'draft' and created_by is null";
/** Everything a load, a migration or a trigger looks at, with the rows that are ours. What follows from these is worked out by `fill`. */
export const COPIED: Record<string, string> = {
  entity_types: "true", themes: "true", entity_type_themes: "true", organisations: "true", catalogues: "true",
  lists: OURS, list_themes: OUR_LIST, list_types: OUR_LIST, list_log_fields: OUR_LIST, list_sizes: OUR_LIST, list_closed: OUR_LIST, list_past: OUR_LIST, list_searches: OUR_LIST,
  entities: SEEN, entity_aliases: `entity_id in (select id from public.entities where ${SEEN})`, entity_merges: "true", entity_images: "true", entity_locations: "true",
  containment_edges: "true", list_members: OUR_LIST, category_facts: "true", category_types: "true", detail_answers: "true",
  shelves: "true", shelf_counts: "true", shelf_places: "true",
  log_field_defs: "true", known_things: `entity_id in (select id from public.entities where ${SEEN})`, list_well_known: `${OUR_LIST} and entity_id in (select id from public.entities where ${SEEN})`, entity_type_log_fields: "true", log_choices: "true", log_choice_things: "true", log_choice_names: "true", currency_rates: "true",
  came_by_hand: `entity_id in (select id from public.entities where ${SEEN})`,
};
/** Which things came in through the back-end, because a load leaves their city alone. Only that, of things that are live. */
const DRAFT_THINGS = "list_draft_things";
const DRAFT_COLUMNS = ["id", "draft_id", "source", "key", "name", "entity_id", "made"];
const DRAFTS_LIVE = `made and entity_id in (select id from public.entities where ${SEEN})`;
const AT_ONCE = 2_000;

export async function take(db: Client, folder: string): Promise<Record<string, number>> {
  await mkdir(folder, { recursive: true });
  const counts: Record<string, number> = {};
  await db.query("begin transaction isolation level repeatable read read only");
  const read = async (table: string, names: string[], where: string) => {
    const columns = names.map((name) => `t."${name}"`).join(", ");
    await db.query(`declare rows no scroll cursor for select to_jsonb(r) as row from (select ${columns} from public.${table} t where ${where}) r`);
    const lines: string[] = [];
    for (;;) {
      const from = performance.now();
      const { rows } = await db.query<{ row: unknown }>(`fetch ${AT_ONCE} from rows`);
      lines.push(...rows.map(({ row }) => JSON.stringify(row)));
      if (rows.length < AT_ONCE) break;
      // The app uses the same machine: leave it alone for twice as long as this took.
      await sleep(2 * (performance.now() - from));
    }
    await db.query("close rows");
    await writeFile(path.join(folder, `${table}.jsonl.gz`), gzipSync(lines.join("\n")));
    counts[table] = lines.length;
  };
  try {
    await db.query("set local statement_timeout = '30s'");
    await read(DRAFT_THINGS, DRAFT_COLUMNS, DRAFTS_LIVE);
    for (const [table, ours] of Object.entries(COPIED)) {
      // A table can be newer than the live database.
      const columns = await columnsOf(db, table);
      if (columns.length) await read(table, columns, ours);
    }
    return counts;
  } finally {
    await db.query("rollback");
  }
}

/** Puts a copy in a database that has our tables, in place of what is in them, and works out the rest. */
export async function fill(db: Client, folder: string): Promise<void> {
  const { host } = db;
  if (!["localhost", "127.0.0.1"].includes(host)) throw new Error("Only a database on this computer is filled");
  // No triggers and no checks between tables: the rows are right already, in whichever order they come.
  await db.query("set session_replication_role = replica");
  const files = (await readdir(folder)).filter((file) => file.endsWith(".jsonl.gz")).map((file) => file.replace(".jsonl.gz", ""));
  for (const table of files.filter((name) => name in COPIED || name === DRAFT_THINGS)) {
    const lines = gunzipSync(await readFile(path.join(folder, `${table}.jsonl.gz`))).toString("utf8").split("\n").filter(Boolean);
    await db.query(`delete from public.${table}`);
    if (lines.length === 0) continue;
    // A copy can be older than the newest columns.
    const known = Object.keys(JSON.parse(lines[0]) as object);
    const columns = (await columnsOf(db, table)).filter((name) => known.includes(name)).map((name) => `"${name}"`).join(", ");
    for (let at = 0; at < lines.length; at += AT_ONCE) {
      await db.query(
        `insert into public.${table} (${columns}) overriding system value select ${columns} from jsonb_populate_recordset(null::public.${table}, $1::jsonb)`,
        [`[${lines.slice(at, at + AT_ONCE).join(",")}]`],
      );
    }
    if (known.includes("id")) {
      await db.query(`select setval(s, (select max(id) from public.${table})) from pg_get_serial_sequence('public.${table}', 'id') s where s is not null`);
    }
  }
  // Loose ends of what was left out.
  await db.query(`
    delete from public.entity_aliases x where not exists (select 1 from public.entities e where e.id = x.entity_id);
    delete from public.list_members x where not exists (select 1 from public.entities e where e.id = x.entity_id);
    delete from public.entity_images x where not exists (select 1 from public.entities e where e.id = x.entity_id);
    delete from public.entity_locations x where not exists (select 1 from public.entities e where e.id = x.entity_id);
    delete from public.containment_edges x where not exists (select 1 from public.entities e where e.id = x.child_id)
      or not exists (select 1 from public.entities e where e.id = x.parent_id);
    delete from public.entity_merges x where not exists (select 1 from public.entities e where e.id = x.merged_id)
      or not exists (select 1 from public.entities e where e.id = x.surviving_id)`);
  await db.query("set session_replication_role = origin");
  await db.query("vacuum analyze");
  await db.query("select public.rebuild_containment_closure()");
  await db.query("analyze public.containment_closure");
  // Into an empty table, which the database doesn't expect: it would go through all of it again for every row.
  await db.query("set enable_nestloop = off");
  await db.query("select public.refresh_list_member_places()");
  await db.query("reset enable_nestloop");
  await db.query("vacuum analyze");
}

async function columnsOf(db: Client, table: string): Promise<string[]> {
  const { rows } = await db.query<{ name: string }>(
    "select attname::text as name from pg_attribute where attrelid = to_regclass('public.' || $1) and attnum > 0 and not attisdropped and attgenerated = '' order by attnum",
    [table],
  );
  return rows.map((row) => row.name);
}

if (process.argv[1] === import.meta.filename) {
  const [command, folder] = process.argv.slice(2);
  if (!["take", "fill"].includes(command) || !folder) {
    console.error("usage: node scripts/db/catalogue-copy.mts take|fill <folder>");
    process.exit(2);
  }
  const db = new Client(await connection());
  await db.connect();
  try {
    if (command === "take") console.log(JSON.stringify(await take(db, folder)));
    else await fill(db, folder);
  } finally {
    await db.end();
  }
}
