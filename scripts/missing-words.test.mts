import assert from "node:assert/strict";
import { test } from "node:test";
import { addWord } from "../src/lib/categories.ts";
import { askMap, branchName, branchOut, chainIn, chainOf, wordsFor } from "../src/lib/missing-words.ts";

const on = (list: string) => chainOf("mcdonalds", list);
test("the name of the chain is left out of a search on its own list, also half typed", () => {
  for (const typed of ["mc", "Mcd", "mcdo", "McDonald", "McDonald's", "mcdonalds", "mc donal", "Mc Donald\u2019s", "maccas "]) assert.equal(wordsFor(on("mcdonalds"), typed), "", typed);
  assert.equal(wordsFor(on("mcdonalds"), "mcdonalds amsterdam"), "amsterdam");
  assert.equal(wordsFor(on("mcdonalds"), "McDonald's  Muntplein 9"), "Muntplein 9");
  assert.equal(wordsFor(on("mcdonalds"), "damrak mcd"), "damrak");
  for (const [list, words] of [["starbucks", ["starbucks", "Star bucks", "starbu"]], ["hard-rock-cafe", ["hard", "hard r", "hard rock", "Hard Rock Caf\u00e9"]], ["in-n-out-burger", ["in n out", "In-N-Out Burger", "in-n"]], ["buc-ees", ["buc", "bucees", "Buc-ee\u2019s"]]] as const)
    for (const typed of words) assert.equal(wordsFor(on(list), typed), "", typed);
  assert.equal(wordsFor(on("hard-rock-cafe"), "hard rock cafe amsterdam"), "amsterdam");
});
test("other names stay whole", () => {
  for (const typed of ["McDonough", "McKinney", "mca", "Madrid", "m", "Donaldson"]) assert.equal(wordsFor(on("mcdonalds"), typed), typed);
  for (const typed of ["star", "Star Street", "mcdonalds"]) assert.equal(wordsFor(on("starbucks"), typed), typed);
  for (const typed of ["Orchard Road", "Hardwick"]) assert.equal(wordsFor(on("hard-rock-cafe"), typed), typed);
  assert.equal(wordsFor(on("buc-ees"), "Buckley"), "Buckley");
  assert.equal(wordsFor(chainOf("museum", "mcdonalds"), "McDonald Observatory"), "McDonald Observatory");
  assert.equal(wordsFor(null, " mcdonalds "), "mcdonalds");
});
test("a list of one chain adds that chain, and asks the map for it", () => {
  assert.equal(addWord("mcdonalds", null, "mcdonalds"), "a McDonald\u2019s");
  assert.equal(addWord("mcdonalds", null, "starbucks"), "a Starbucks");
  assert.equal(addWord("mcdonalds", null, "in-n-out-burger"), "an In-N-Out");
  assert.equal(askMap(on("starbucks"), "damrak"), "Starbucks damrak");
  assert.equal(askMap(null, "Rijksmuseum"), "Rijksmuseum");
});
test("a branch by its street on its own list, with its chain elsewhere", () => {
  const name = "Starbucks Amsterdam, Damrak 8";
  assert.equal(branchName("mcdonalds", name, "Damrak 8"), "Damrak 8");
  assert.equal(branchOut("mcdonalds", name, "Damrak 8"), "Starbucks, Damrak 8");
  // This is what people call it, so its street never takes its place.
  for (const f of [branchName, branchOut]) assert.equal(f("mcdonalds", "Hard Rock Cafe Amsterdam", "Max Euweplein 57"), "Hard Rock Cafe Amsterdam");
  assert.equal(branchOut("museum", "Rijksmuseum", "Museumstraat 1"), "Rijksmuseum");
  assert.equal(chainIn("museum", "Starbucks Museum"), null);
});
