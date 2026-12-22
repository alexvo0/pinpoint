import assert from "node:assert/strict";
import { access, readFile } from "node:fs/promises";
import path from "node:path";
import { test } from "node:test";
import { pictureProblems, type Picture } from "../pictures/load.mts";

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
