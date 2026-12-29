import assert from "node:assert/strict";
import { test } from "node:test";
import { wordsFor } from "../src/lib/missing-words.ts";

test("the name of the chain is left out of a search on its own list, also half typed", () => {
  for (const typed of ["mc", "Mcd", "mcdo", "McDonald", "McDonald's", "mcdonalds", "mc donal", "Mc Donald\u2019s", "maccas "]) assert.equal(wordsFor("mcdonalds", typed), "", typed);
  assert.equal(wordsFor("mcdonalds", "mcdonalds amsterdam"), "amsterdam");
  assert.equal(wordsFor("mcdonalds", "McDonald's  Muntplein 9"), "Muntplein 9");
  assert.equal(wordsFor("mcdonalds", "damrak mcd"), "damrak");
});
test("other names stay whole", () => {
  for (const typed of ["McDonough", "McKinney", "mca", "Madrid", "m", "Donaldson"]) assert.equal(wordsFor("mcdonalds", typed), typed);
  assert.equal(wordsFor("museum", "McDonald Observatory"), "McDonald Observatory");
  assert.equal(wordsFor(null, " mcdonalds "), "mcdonalds");
});
