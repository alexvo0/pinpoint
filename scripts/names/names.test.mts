import assert from "node:assert/strict";
import { gunzipSync } from "node:zlib";
import { test } from "node:test";
import { filesFor, foundBy, NAME_INDEX, namePath, plainName, searchNames, type NameIndex, type NameRow } from "../../src/lib/name-files.ts";
import { type Bucket } from "../places/bucket.mts";
import { toNameFiles, type Name } from "./build.mts";
import { saveNames } from "./save.mts";

const n = (qid: number, name: string, more: Partial<Name> = {}): Name => ({ qid, name, kind: 1, by: null, year: null, pages: 2, ...more });
const read = (files: Map<string, Buffer>, index: NameIndex, at: number) =>
  (JSON.parse(gunzipSync(files.get(namePath(index.release, at))!).toString()) as NameRow[]).map((row) => ({ row, plain: plainName(row[1], "titles") }));

test("what is compared: no accents, capitals or article; an artist keeps an A in front", () => {
  assert.equal(plainName(" The Übermensch", "titles"), "ubermensch");
  assert.equal(plainName("A Test of Time", "titles"), "test of time");
  assert.equal(plainName("A Flock of Seagulls", "artists"), "a flock of seagulls");
  assert.equal(plainName("Røyksopp", "artists"), "royksopp");
  assert.equal(plainName("Ocean’s Eleven", "titles"), "ocean's eleven");
  assert.equal(plainName("The", "titles"), "the");
});

test("the same name first, then the best known, of one kind when asked", () => {
  const rows = [n(1, "The Test", { pages: 3 }), n(2, "Testament", { pages: 9 }), n(3, "A Test of Time", { pages: 5, kind: 2 }), n(4, "Contest", { pages: 99 })]
    .map((x) => ({ row: [x.qid, x.name, x.by, x.year, x.kind, x.pages, ""] as NameRow, plain: plainName(x.name, "titles") }));
  const find = (q: string, kind: string | null = null) => searchNames(rows, q, kind).map((r) => r[0]);
  assert.deepEqual(find("test"), [1, 2, 3]);
  assert.deepEqual(find("test", "book"), [3]);
  assert.deepEqual(find("test of"), [3]);
});

test("every name is in the files that a search for its beginning opens", () => {
  // Many of one name, so that they run over from one file into the next.
  const names = [...Array.from({ length: 5000 }, (_, i) => n(i + 1, `Name ${(i * 7919) % 5000}`)), ...Array.from({ length: 2000 }, (_, i) => n(10_000 + i, "Name 3"))];
  const { index, files } = toNameFiles("2026-12-28", "titles", names, "s");
  assert.equal(index.starts.length, 5);
  const all = index.starts.map((_, i) => read(files, index, i));
  for (const q of ["nam", "name 3", "name 4999", "name 12", "zzz", "aaa"]) {
    assert.equal(filesFor(index, q).flatMap((i) => all[i]).filter((r) => r.plain.startsWith(q)).length, names.filter((x) => plainName(x.name, "titles").startsWith(q)).length, q);
  }
  assert.ok(filesFor(index, "name 4999").length <= 2);
});

test("a title is found by what it is called where it comes from, and once", () => {
  const { index, files } = toNameFiles("2027-01-01", "titles", [n(1, "The Conformist", { original: "Il conformista", by: "Bernardo Bertolucci" }), n(2, "Akira", { original: "AKIRA" }), n(3, "Amour", { original: "Amour fou" })], "s");
  const rows = read(files, index, 0).map(({ row }) => ({ row, plain: plainName(foundBy(row), "titles") })), find = (q: string) => searchNames(rows, q, null).map((r) => r[1]);
  assert.equal(rows.length, 5);
  assert.deepEqual([find("il con"), find("akira"), find("amour")], [["The Conformist"], ["Akira"], ["Amour"]]);
  assert.deepEqual(index.names, { film: 3 });
});

test("an import saves its own folder, leaves the other alone and stops when a kind is suddenly gone", async () => {
  const has = new Map<string, Buffer>();
  const to: Bucket = {
    ready: async () => {}, get: async (path) => has.get(path) ?? null, put: async (path, body) => { has.set(path, body); },
    list: async (folder) => [...new Set([...has.keys()].filter((k) => k.startsWith(`${folder}/`)).map((k) => k.slice(folder.length + 1).split("/")[0]))],
    remove: async (paths) => { paths.forEach((x) => has.delete(x)); },
  };
  const db = { query: async () => ({ rows: [{ secret: "s" }] }) } as unknown as Parameters<typeof saveNames>[0];
  assert.match(await saveNames(db, "artists", [n(1, "Abba", { kind: 5 })], to), /1 names: 1 files saved/);
  await saveNames(db, "titles", [n(2, "Alien"), n(3, "Lost", { kind: 3 })], to);
  assert.equal(await saveNames(db, "titles", [n(2, "Alien"), n(3, "Lost", { kind: 3 })], to), "2 names: Nothing changed.");
  await saveNames(db, "titles", [n(2, "Alien"), n(4, "Lost", { kind: 3 })], to);
  assert.match(await saveNames(db, "titles", [n(2, "Alien"), n(5, "Lost", { kind: 3 })], to), /1 old ones removed/);
  await assert.rejects(saveNames(db, "titles", [n(2, "Alien"), n(6, "Up"), n(7, "Heat")], to), /0 of series instead of 1/);
  assert.ok(has.has(`artists/${NAME_INDEX}`) && [...has.keys()].filter((k) => k.startsWith("artists/")).length === 2);
});
