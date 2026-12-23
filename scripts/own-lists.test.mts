import assert from "node:assert/strict";
import { test } from "node:test";
import { autoPick, guessCategory, leadingType, splitNames, type CategoryOption, type Found, type NameMatch } from "../src/lib/own-lists.ts";

const opt = (key: string, under: string | null = null): CategoryOption => ({ key, name: key, under, asks: [], themes: [] });
const options = [opt("country"), opt("city"), opt("restaurant"), opt("mcdonalds", "restaurant"), opt("other")];
const f = (id: string, type: string): Found => ({ id, name: "x", type, country: null });

test("pasted names lose bullets and numbers, and double lines", () => {
  assert.deepEqual(splitNames("1. Rome\n- Paris\r\n• Oslo\n\nRome\n1984\n24 Hours"), ["Rome", "Paris", "Oslo", "1984", "24 Hours"]);
});
test("the category most things share, else something else", () => {
  assert.equal(guessCategory([], options), "other");
  assert.equal(guessCategory(["country", "country", "city"], options), "country");
  assert.equal(guessCategory(["country", "city", "restaurant"], options), "other");
  assert.equal(guessCategory(["mcdonalds", "mcdonalds"], options), "mcdonalds");
  assert.equal(guessCategory(["mcdonalds", "restaurant"], options), "restaurant");
  assert.equal(guessCategory(["whs_component"], options), "other");
});
test("a name with one meaning is picked, one with several only when the rest shows which", () => {
  const rows: NameMatch[] = [{ name: "a", exact: [f("1", "country")], like: null }];
  const two: NameMatch = { name: "Georgia", exact: [f("2", "country"), f("3", "city")], like: null };
  assert.equal(leadingType(rows), "country");
  assert.equal(autoPick(rows[0], null), "1");
  assert.equal(autoPick(two, "country"), "2");
  assert.equal(autoPick(two, null), null);
  assert.equal(autoPick({ name: "b", exact: null, like: [f("4", "city")] }, "city"), null);
  assert.equal(autoPick({ name: "c", exact: null, like: null }, null), "new");
});
