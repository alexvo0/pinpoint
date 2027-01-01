import "server-only";
import { after } from "next/server";
import { promisify } from "node:util";
import { gunzip } from "node:zlib";
import { noteSlip } from "@/lib/health";
import { fullTitles } from "@/lib/short-names";
import { createClient } from "@/lib/supabase/server";
import { comesClose } from "@/lib/import-goes";
import { filesFor, foundBy, NAME_INDEX, NAME_KINDS, namePath, plainName, searchNames, setOf, type FoundRow, type NameIndex, type NameRow, type NameSet } from "@/lib/name-files";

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
async function packed(set: NameSet, path: string): Promise<Buffer> {
  // A file never changes under its name, so the cache all servers share may keep it.
  const get = () => fetch(`${FILES}/${set}/${path}`, { next: { revalidate: 30 * 86_400 }, signal: AbortSignal.timeout(4000) });
  // A list of a hundred names opens a good sixty files, and one that fails would leave all of them unfound.
  const res = await get().then((r) => (r.status >= 500 ? get() : r), get);
  if (!res.ok) throw new Error(`names: ${res.status} for ${path}`);
  return Buffer.from(await res.arrayBuffer());
}
async function read(set: NameSet, path: string): Promise<FoundRow[]> {
  return (JSON.parse((await open(await packed(set, path))).toString()) as NameRow[]).map((row) => ({ row, plain: plainName(foundBy(row), set) }));
}
function file(set: NameSet, path: string): Promise<FoundRow[]> {
  const key = `${set}/${path}`, have = kept.get(key) ?? read(set, path);
  kept.delete(key); kept.set(key, have);
  for (const old of kept.keys()) { if (kept.size <= ROOM) break; kept.delete(old); }
  have.catch(() => { if (kept.get(key) === have) kept.delete(key); });
  return have;
}

// Getting a file from storage is most of the wait of a first search. So each server, once per release and after it has
// answered, puts some of the files in the shared cache: after a few servers nobody waits for storage any more.
const SOME = 40;
const helped = new Set<string>();
function fillCache(set: NameSet, index: NameIndex) {
  const key = `${set}/${index.release}`;
  if (helped.has(key)) return;
  helped.add(key);
  after(async () => {
    const from = Math.floor(Math.random() * index.starts.length), todo = Array.from({ length: Math.min(SOME, index.starts.length) }, (_, i) => (from + i) % index.starts.length);
    // One that fails is fetched when a search needs it.
    await Promise.all(Array.from({ length: 4 }, async () => { for (let n = todo.pop(); n !== undefined; n = todo.pop()) await packed(set, namePath(index.release, n)).catch(() => {}); }));
  });
}

async function rowsFor(set: NameSet, start: string): Promise<FoundRow[] | null> {
  const began = performance.now(), note = (why: "broke" | null) => { const ms = performance.now() - began; if (why || ms >= 1000) after(() => noteSlip("search_names", ms, why)); };
  try {
    const index = await readIndex(set);
    const rows = index && (await Promise.all(filesFor(index, start).map((n) => file(set, namePath(index.release, n))))).flat();
    note(null);
    if (index) fillCache(set, index);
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

/** The first of those that are no thing of ours yet. Null when the files can't be read. */
export async function namesNotOurs(q: string, set: NameSet, kind: string | null = null, limit = 6): Promise<{ qid: number; name: string; type: string; /** "Christopher Nolan, 2010". */ about: string | null }[] | null> {
  const rows = await findNames(q, set, kind);
  if (!rows?.length) return rows && [];
  const { data, error } = await (await createClient()).rpc("names_ours", { p_qids: rows.map((r) => r[0]) });
  if (error) return null;
  const { ours, kinds } = data as { ours: number[]; kinds: string[] };
  return rows.map(([qid, name, by, year, k]) => ({ qid, name, type: NAME_KINDS[k - 1], about: [by, year].filter(Boolean).join(", ") || null }))
    .filter((r) => !ours.includes(r.qid) && kinds.includes(r.type)).slice(0, limit);
}

/** The row of one name, found by the name itself. */
export async function nameRow(qid: number, name: string, set: NameSet): Promise<NameRow | null> {
  return (await rowsFor(set, plainName(name, set)))?.find((r) => r.row[0] === qid)?.row ?? null;
}

/** For many names at once, from a file: the rows that are called exactly that, of these kinds. A name without any is left out. */
export async function rowsNamed(names: string[], kinds: string[]): Promise<Record<string, NameRow[]>> {
  const out: Record<string, NameRow[]> = {}, only = new Set(kinds.map((k) => NAME_KINDS.indexOf(k as (typeof NAME_KINDS)[number]) + 1));
  for (const set of new Set(kinds.flatMap((k) => setOf(k) ?? []))) {
    const index = await readIndex(set);
    if (!index) continue;
    const at = new Map<number, [name: string, plain: string][]>();
    for (const name of names) {
      const plain = plainName(name, set);
      if (plain) for (const n of filesFor(index, plain)) if (n in index.starts && index.starts[n] <= plain) at.set(n, [...(at.get(n) ?? []), [name, plain]]);
    }
    // Each file is opened once, a few at a time.
    const todo = [...at];
    await Promise.all(Array.from({ length: 4 }, async () => {
      for (let one = todo.pop(); one; one = todo.pop()) {
        const by = new Map<string, NameRow[]>();
        for (const r of await file(set, namePath(index.release, one[0]))) if (only.has(r.row[4])) by.set(r.plain, [...(by.get(r.plain) ?? []), r.row]);
        for (const [name, plain] of one[1]) { const hit = by.get(plain); if (hit) out[name] = [...new Map([...(out[name] ?? []), ...hit].map((r) => [r[0], r])).values()]; }
      }
    }));
  }
  return out;
}

/** For names that nothing is called exactly: the rows that are written a little differently ("Play time", "Anchorman 2"), the best known first. */
export async function rowsNear(names: string[], kinds: string[]): Promise<Record<string, NameRow[]>> {
  const out: Record<string, NameRow[]> = {}, only = new Set(kinds.map((k) => NAME_KINDS.indexOf(k as (typeof NAME_KINDS)[number]) + 1));
  const full = new Map(names.map((n) => [n, fullTitles(n, kinds)]));
  for (const set of new Set(kinds.flatMap((k) => setOf(k) ?? []))) {
    const index = await readIndex(set);
    if (!index) continue;
    const at = new Map<number, string[]>();
    // The beginning is nearly always right, so only the files with that are opened.
    for (const name of names) { const starts = [plainName(name, set).slice(0, 4), ...full.get(name)!.map((t) => plainName(t, set))].filter((s) => s.length > 2); for (const n of new Set(starts.flatMap((s) => filesFor(index, s)))) at.set(n, [...(at.get(n) ?? []), name]); }
    const todo = [...at];
    await Promise.all(Array.from({ length: 4 }, async () => {
      for (let one = todo.pop(); one; one = todo.pop()) for (const r of await file(set, namePath(index.release, one[0]))) {
        if (only.has(r.row[4])) for (const name of one[1]) if (full.get(name)!.includes(r.row[1]) || (r.plain[0] === plainName(name, set)[0] && comesClose(name, foundBy(r.row)))) (out[name] ??= []).push(r.row);
      }
    }));
  }
  for (const [name, rows] of Object.entries(out)) out[name] = [...new Map(rows.map((r) => [r[0], r])).values()].sort((a, b) => Number(full.get(name)!.includes(b[1])) - Number(full.get(name)!.includes(a[1])) || b[5] - a[5]).slice(0, 6);
  return out;
}
