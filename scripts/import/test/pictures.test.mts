import assert from "node:assert/strict";
import { access, readFile } from "node:fs/promises";
import path from "node:path";
import { test } from "node:test";
import { Client } from "pg";
import { pictureProblems, removeOldSizes, type Picture } from "../pictures/load.mts";

const dir = path.join(import.meta.dirname, "../pictures");
const pictures = JSON.parse(await readFile(path.join(dir, "pictures.json"), "utf8")) as Picture[];
const photo: Picture = {
  entity: { source: "wikidata", key: "Q1" }, kind: "photo", file: "x", sizes: [384], source: "wikimedia-commons",
  sourceUrl: "https://example.org", author: "A", licence: "CC BY 4.0", licenceUrl: "https://example.org",
};

test("the committed pictures are complete and their files exist", async () => {
  assert.deepEqual(pictureProblems(pictures), []);
  for (const p of pictures) for (const size of p.file ? p.sizes! : []) await access(path.join(dir, "files", `${p.file}-${size}.webp`));
});

test("a photo needs an allowed licence and a full credit", () => {
  assert.deepEqual(pictureProblems([photo]), []);
  assert.equal(pictureProblems([{ ...photo, licence: "CC BY-NC 4.0" }]).length, 1);
  assert.equal(pictureProblems([{ ...photo, licence: "CC BY-ND 4.0" }]).length, 1);
  assert.equal(pictureProblems([{ ...photo, author: undefined }]).length, 1);
  assert.equal(pictureProblems([{ ...photo, licence: "CC0", author: undefined, licenceUrl: undefined }]).length, 0);
});

test("a downloaded photo is one size from Wikimedia, with a crop point inside it", () => {
  const download: Picture = { ...photo, file: undefined, download: "https://upload.wikimedia.org/a.jpg", sizes: [1280] };
  assert.deepEqual(pictureProblems([{ ...download, focus: [0.5, 0.2] }]), []);
  assert.equal(pictureProblems([{ ...download, download: "https://example.org/a.jpg" }]).length, 1);
  assert.equal(pictureProblems([{ ...download, sizes: [384, 1280] }]).length, 1);
  assert.equal(pictureProblems([{ ...download, focus: [0.5, 2] }]).length, 1);
});

test("an entity has one picture, and a drawing is only a path", () => {
  assert.equal(pictureProblems([photo, photo]).length, 1);
  const shape: Picture = { ...photo, kind: "shape", svgPath: "M0 0L1 1Z", svgViewbox: "0 0 1 1" };
  assert.deepEqual(pictureProblems([shape]), []);
  assert.equal(pictureProblems([{ ...shape, svgPath: '"><script>' }]).length, 1);
});

test("only a size that a photo no longer has is removed, and never many at once", { skip: !process.env.TEST_DATABASE_URL && "needs TEST_DATABASE_URL" }, async () => {
  const db = new Client({ connectionString: process.env.TEST_DATABASE_URL });
  await db.connect();
  try {
    await db.query("begin");
    await db.query("create schema if not exists storage");
    await db.query("drop table if exists storage.objects, public.entity_images cascade");
    await db.query("create table storage.objects (bucket_id text, name text)");
    await db.query("create table public.entity_images (storage_path text, sizes int[])");
    await db.query("insert into public.entity_images values ('1', '{1000}'), ('2', '{1280}'), ('3', '{}')");
    await db.query(`insert into storage.objects values ('entity-images', '1/384.webp'), ('entity-images', '1/1000.webp'),
      ('entity-images', '2/1280.webp'), ('entity-images', '3/384.webp'), ('entity-images', '4/384.webp'), ('avatars', '1/384.webp')`);
    const gone: string[] = [];
    const remove = async (names: string[]) => void gone.push(...names);
    assert.deepEqual(await removeOldSizes(db), ["1/384.webp"]);
    assert.deepEqual(gone, []);
    await removeOldSizes(db, remove);
    assert.deepEqual(gone, ["1/384.webp"]);
    await db.query("insert into storage.objects select 'entity-images', '1/' || n || '.webp' from generate_series(1, 30) n");
    await assert.rejects(removeOldSizes(db, remove), /nothing removed/);
    assert.equal(gone.length, 1);
  } finally {
    await db.query("rollback");
    await db.end();
  }
});
