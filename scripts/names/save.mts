import type { Client } from "pg";
import type { NameIndex, NameSet } from "../../src/lib/name-files.ts";
import { namePath } from "../../src/lib/name-files.ts";
import { bucket, folderOf, putFiles, type Bucket } from "../places/bucket.mts";
import { toNameFiles, type Name } from "./build.mts";

const total = (i: NameIndex) => Object.values(i.names).reduce((a, b) => a + b, 0);

/** Puts the names of one import in the bucket "names", in the folder of their set. */
export async function saveNames(db: Pick<Client, "query">, set: NameSet, names: Name[], to: Bucket = bucket("names")): Promise<string> {
  const { rows } = await db.query<{ secret: string }>("select secret from public.name_secret");
  const { index, files } = toNameFiles(new Date().toISOString().slice(0, 10), set, names, rows[0].secret);
  const said = await putFiles(folderOf(to, set), index, index.starts.map((_, n) => namePath(index.release, n)), async (path) => files.get(path)!, (before) => {
    // Per kind: all series gone would hardly show among the films.
    const short = Object.entries(before.names).find(([k, n]) => (index.names[k] ?? 0) < n * 0.7);
    return short ? `${index.names[short[0]] ?? 0} of ${short[0]} instead of ${short[1]}` : null;
  });
  // How many there are, for "Search all 202,000" and the back-end.
  await db.query(`insert into public.name_counts as c select key, value::int from jsonb_each_text($1)
    on conflict (kind) do update set names = excluded.names where c.names <> excluded.names`, [JSON.stringify(index.names)]);
  return `${total(index)} names: ${said}`;
}
