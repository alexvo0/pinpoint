import type { Client } from "pg";
import { COPIED } from "./tables.mts";

export const HEADER = "pinpoint-copy";
const AT_ONCE = 2000;
/** What signs somebody in is never copied. Supabase wants an empty text there, not nothing. */
const SECRET = /password|token/;

/** The columns of a table that can be written: not those the database works out itself. */
export async function columnsOf(db: Client, table: string): Promise<{ name: string; text: boolean }[]> {
  const { rows } = await db.query(
    `select attname as name, atttypid in ('text'::regtype, 'varchar'::regtype) as text from pg_attribute
     where attrelid = $1::regclass and attnum > 0 and not attisdropped and attgenerated = '' order by attnum`, [table]);
  return rows;
}

/**
 * Writes the copy line by line: a header, then `<table>\t<row as JSON>`, then a last line with the number of rows, so a copy
 * that was cut off is noticed. The rows stay text all the way, because JavaScript would round the large numbers.
 * Everything is read at one moment and nothing is written.
 */
export async function writeCopy(db: Client, write: (line: string) => Promise<void> | void): Promise<Map<string, number>> {
  const counts = new Map<string, number>();
  await db.query("begin isolation level repeatable read read only");
  try {
    const { rows: [now] } = await db.query("select to_char(now() at time zone 'utc', 'YYYY-MM-DD\"T\"HH24:MI:SS\"Z\"') as at");
    await write(`${HEADER}\t${JSON.stringify({ version: 1, at: now.at })}`);
    for (const { name, rows } of COPIED) {
      const columns = (await columnsOf(db, name)).map((c) =>
        name.startsWith("auth.") && SECRET.test(c.name) ? (c.text ? `'' as "${c.name}"` : null) : `t."${c.name}"`);
      await db.query(`declare lines no scroll cursor for
        select row_to_json(r)::text as line from (select ${columns.filter(Boolean).join(", ")} from ${name} t ${rows ? `where ${rows}` : ""}) r`);
      let n = 0;
      while (true) {
        const { rows: found } = await db.query(`fetch ${AT_ONCE} from lines`);
        for (const { line } of found) await write(`${name}\t${line}`);
        n += found.length;
        if (found.length < AT_ONCE) break;
      }
      await db.query("close lines");
      counts.set(name, n);
    }
    await write(`end\t${[...counts.values()].reduce((a, b) => a + b, 0)}`);
  } finally {
    await db.query("rollback");
  }
  return counts;
}
