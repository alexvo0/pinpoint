import "server-only";
import { after } from "next/server";
import { promisify } from "node:util";
import { gunzip } from "node:zlib";
import { noteSlip } from "@/lib/health";
import { filesFor, NAME_INDEX, namePath, plainName, searchNames, type FoundRow, type NameIndex, type NameRow, type NameSet } from "@/lib/name-files";

const FILES = `${process.env.NEXT_PUBLIC_SUPABASE_URL}/storage/v1/object/public/names`;
const open = promisify(gunzip);

/** Null before the first load: storage says so with a 400. */
async function readIndex(set: NameSet): Promise<NameIndex | null> {
  const res = await fetch(`${FILES}/${set}/${NAME_INDEX}`, { next: { revalidate: 3600 }, signal: AbortSignal.timeout(3000) });
  if (res.status === 400 || res.status === 404) return null;
  if (!res.ok) throw new Error(`names: ${res.status} for the index`);
  return res.json();
}

// Opened files stay in memory while this server lives, the last used ones: 1,500 names each, some half a megabyte.
const ROOM = 60;
const kept = new Map<string, Promise<FoundRow[]>>();
async function read(set: NameSet, path: string): Promise<FoundRow[]> {
  // A file never changes under its name, so the cache all servers share may keep it.
  const res = await fetch(`${FILES}/${set}/${path}`, { next: { revalidate: 30 * 86_400 }, signal: AbortSignal.timeout(4000) });
  if (!res.ok) throw new Error(`names: ${res.status} for ${path}`);
  return (JSON.parse((await open(Buffer.from(await res.arrayBuffer()))).toString()) as NameRow[]).map((row) => ({ row, plain: plainName(row[1], set) }));
}
function file(set: NameSet, path: string): Promise<FoundRow[]> {
  const key = `${set}/${path}`, have = kept.get(key) ?? read(set, path);
  kept.delete(key); kept.set(key, have);
  for (const old of kept.keys()) { if (kept.size <= ROOM) break; kept.delete(old); }
  have.catch(() => { if (kept.get(key) === have) kept.delete(key); });
  return have;
}

async function rowsFor(set: NameSet, start: string): Promise<FoundRow[] | null> {
  const began = performance.now(), note = (why: "broke" | null) => { const ms = performance.now() - began; if (why || ms >= 1000) after(() => noteSlip("search_names", ms, why)); };
  try {
    const index = await readIndex(set);
    const rows = index && (await Promise.all(filesFor(index, start).map((n) => file(set, namePath(index.release, n))))).flat();
    note(null);
    return rows;
  } catch (e) {
    console.error(e);
    note("broke");
    return null;
  }
}

/** Names that begin with these words, the best known first. Null when the files can't be read. */
export async function findNames(q: string, set: NameSet, kind: string | null = null): Promise<NameRow[] | null> {
  const start = plainName(q, set);
  if (start.length < 3) return [];
  const rows = await rowsFor(set, start);
  return rows && searchNames(rows, start, kind);
}

/** The row of one name, found by the name itself. */
export async function nameRow(qid: number, name: string, set: NameSet): Promise<NameRow | null> {
  return (await rowsFor(set, plainName(name, set)))?.find((r) => r.row[0] === qid)?.row ?? null;
}
