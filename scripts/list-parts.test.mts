import assert from "node:assert/strict";
import { test } from "node:test";
import { factTitle, typeItems } from "../src/lib/list-parts.ts";

const facts = (key: string, names: string[]) => ({ total: 0, facts: [{ key, known: 9, values: names.map((name, i) => ({ id: String(i), value: name.toLowerCase(), name, members: 9 - i, all: 9 - i, own: null })) }] });

test("stars go from most to least, whatever there are most of", () => {
  assert.equal(factTitle("michelin"), "Stars");
  assert.deepEqual(typeItems(facts("michelin", ["1 star", "Bib Gourmand", "Had a star", "2 stars", "3 stars"])).map((t) => t.name), ["3 stars", "2 stars", "1 star", "Bib Gourmand", "Had a star"]);
});

test("distances go from short to long, and the rest keeps its order", () => {
  assert.deepEqual(typeItems(facts("distance", ["Marathon", "Half marathon"])).map((t) => t.name), ["Half marathon", "Marathon"]);
  assert.deepEqual(typeItems(facts("make", ["Ferrari", "BMW"])).map((t) => t.name), ["Ferrari", "BMW"]);
});
