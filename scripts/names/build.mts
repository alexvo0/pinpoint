import { createHash } from "node:crypto";
import { gzipSync } from "node:zlib";
import { NAME_INDEX, NAME_KINDS, namePath, plainName, type NameIndex, type NameRow, type NameSet } from "../../src/lib/name-files.ts";

/** A name as the imports make it. kind: its place in NAME_KINDS, from 1. */
export type Name = { qid: number; kind: number; name: string; by: string | null; year: number | null; pages: number; /** What it is called where it comes from, when that is something else. */ original?: string };

/** Names per file: some 50 KB to fetch, and few files, because every file is a row in the database too. */
const PER_FILE = 1500;
const sha = (s: string | Buffer) => createHash("sha256").update(s).digest();
/** Proof that a name comes from our file, so nobody can make a thing of ours with a name of their own. The same sum as name_mark() in the database. */
export const markOf = (secret: string, n: Name) =>
  sha(secret + sha(secret + [n.qid, n.kind, n.name, n.by ?? "", n.year ?? ""].join("\u001f")).toString("hex")).subarray(0, 6).toString("base64");

/** The files as they go into the bucket, in alphabetical order, and last the index that points at them. */
export function toNameFiles(day: string, set: NameSet, names: Name[], secret: string): { index: NameIndex; files: Map<string, Buffer> } {
  const all = names.flatMap((n) => { const plain = plainName(n.name, set), also = n.original && plainName(n.original, set); return [{ n, plain, also: false }, ...(also && also !== plain ? [{ n, plain: also, also: true }] : [])]; }).sort((a, b) => (a.plain < b.plain ? -1 : a.plain > b.plain ? 1 : a.n.qid - b.n.qid));
  const starts: string[] = [], texts: string[] = [], hash = createHash("sha256");
  for (let i = 0; i < all.length; i += PER_FILE) {
    const part = all.slice(i, i + PER_FILE);
    starts.push(part[0].plain);
    texts.push(JSON.stringify(part.map(({ n, also }): NameRow => [n.qid, n.name, n.by, n.year, n.kind, n.pages, markOf(secret, n), ...(also ? [n.original!] : []) as [string?]])));
    hash.update(texts.at(-1)!);
  }
  const release = `${day}-${hash.digest("hex").slice(0, 8)}`, count: Record<string, number> = {};
  for (const n of names) { const k = NAME_KINDS[n.kind - 1]; count[k] = (count[k] ?? 0) + 1; }
  const index: NameIndex = { release, starts, names: count };
  const files = new Map(texts.map((t, i) => [namePath(release, i), gzipSync(t, { level: 9 })]));
  files.set(NAME_INDEX, Buffer.from(JSON.stringify(index)));
  return { index, files };
}
